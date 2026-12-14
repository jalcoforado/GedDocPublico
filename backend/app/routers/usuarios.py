import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import delete, func, null, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id
from ..auth.password import hash_password
from ..auth.perms import require_permission
from ..config import get_settings
from ..database import get_db, tenant_filter
from ..models import Usuario, UsuarioGrupo, UsuarioUnidadeTrabalho
from ..schemas.common import Paginated
from ..schemas.tenant import ResetSenhaResponse
from ..schemas.usuario import (
    UsuarioCreate,
    UsuarioDetail,
    UsuarioOut,
    UsuarioUpdate,
)
from ..services.audit import log as audit_log
from ..services.conta_email import conta_por_email_ativa, enviar_convite
from ..services.papeis import (
    MSG_PROPRIOS_GRUPOS,
    alvo_e_super_usuario,
    exigir_super_usuario,
    niveis_dos_grupos,
)
from ..services.permissoes import load_permissions
from ..services.usuario_senha import resetar_senha_usuario

router = APIRouter(prefix="/usuarios", tags=["usuarios"])


@router.get(
    "",
    dependencies=[Depends(require_permission("usuario"))],
    response_model=Paginated[UsuarioOut],
)
async def list_usuarios(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    q: str | None = Query(None, description="Busca por nome ou email"),
) -> Paginated[UsuarioOut]:
    base = select(Usuario).where(Usuario.excluido.is_(False))
    base = tenant_filter(base, Usuario, tenant_id)
    if q:
        like = f"%{q.lower()}%"
        base = base.where(
            or_(func.lower(Usuario.nome).like(like), func.lower(Usuario.email).like(like))
        )

    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()

    stmt = base.order_by(Usuario.nome).offset((page - 1) * page_size).limit(page_size)
    items = [UsuarioOut.model_validate(u) for u in (await db.execute(stmt)).scalars().all()]

    return Paginated(items=items, total=total, page=page, page_size=page_size)


async def _load_links(
    db: AsyncSession, usuario_id: int, tenant_id: int
) -> tuple[list[int], list[int]]:
    grupos = (
        await db.execute(
            select(UsuarioGrupo.id_grupo).where(
                UsuarioGrupo.id_usuario == usuario_id,
                UsuarioGrupo.tenant_id == tenant_id,
                UsuarioGrupo.excluido.is_(False),
            )
        )
    ).scalars().all()
    unidades = (
        await db.execute(
            select(UsuarioUnidadeTrabalho.id_unidade_trabalho).where(
                UsuarioUnidadeTrabalho.id_usuario == usuario_id,
                UsuarioUnidadeTrabalho.tenant_id == tenant_id,
                UsuarioUnidadeTrabalho.excluido.is_(False),
            )
        )
    ).scalars().all()
    return list(grupos), list(unidades)


async def _get_usuario_or_404(
    db: AsyncSession, usuario_id: int, tenant_id: int
) -> Usuario:
    user = (
        await db.execute(
            select(Usuario).where(
                Usuario.id == usuario_id,
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuário não encontrado")
    return user


def _foto_vinculos(links: list[UsuarioGrupo]) -> list[dict]:
    return sorted(
        (
            {"id_grupo": l.id_grupo, "id_unidade_trabalho": l.id_unidade_trabalho}
            for l in links
        ),
        key=lambda d: (d["id_grupo"], d["id_unidade_trabalho"] or 0),
    )


async def _proteger_conta_de_su(
    db: AsyncSession, *, alvo_id: int, ator_id: int, tenant_id: int
) -> None:
    """SI-94 — conta de Super Usuário só é alterada por outro SU. Sem isto,
    `usuario:atualizar` trocava a senha do SU e entrava na conta dele."""
    if await alvo_e_super_usuario(db, alvo_id, tenant_id=tenant_id):
        await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)


@router.get(
    "/{usuario_id}",
    dependencies=[Depends(require_permission("usuario"))],
    response_model=UsuarioDetail,
)
async def get_usuario(
    usuario_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> UsuarioDetail:
    user = await _get_usuario_or_404(db, usuario_id, tenant_id)
    grupos, unidades = await _load_links(db, usuario_id, tenant_id)
    return UsuarioDetail(
        **UsuarioOut.model_validate(user).model_dump(),
        grupos=grupos,
        unidades_extras=unidades,
    )


@router.post("", response_model=UsuarioDetail, status_code=status.HTTP_201_CREATED)
async def create_usuario(
    payload: UsuarioCreate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> UsuarioDetail:
    dup = (
        await db.execute(
            select(Usuario).where(
                Usuario.email == payload.email,
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="E-mail já cadastrado")

    # SI-94 — grupo tem de ser deste tenant, e pôr alguém em grupo de nível 0
    # (Super Usuário) é ato de SU. Antes aceitava qualquer `id_grupo`.
    niveis = await niveis_dos_grupos(db, set(payload.grupos), tenant_id=tenant_id)
    if 0 in niveis.values():
        await exigir_super_usuario(db, current.id, tenant_id=tenant_id)

    # SEC-1 (Commit 3): novo usuário nasce com must_change_password=true
    # (senha do payload é tratada como temporária — definida pelo admin) e
    # apenas bcrypt; MD5 legado fica vazio para alinhar com provisionamento e
    # reset administrativo. O usuário será obrigado a trocar a senha no
    # primeiro acesso (guard em get_current_user, Commit 2).
    #
    # 0137 — sem `senha` no payload (o que a tela manda agora) a conta nasce
    # por CONVITE: senha aleatória que ninguém conhece, e-mail não verificado,
    # e o link do e-mail leva a pessoa a escolher a dela. Login fica recusado
    # até o convite ser aceito.
    convite = payload.senha is None
    if convite and not conta_por_email_ativa():
        # Conta por e-mail desligada: não há convite, então vale o rito de
        # antes — o admin define a senha temporária.
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Informe a senha temporária do usuário.",
        )
    user = Usuario(
        nome=payload.nome,
        email=payload.email,
        cpf=payload.cpf,
        senha="",  # MD5 legado limpo — só bcrypt
        senha_bcrypt=hash_password(secrets.token_urlsafe(32) if convite else payload.senha),
        id_unidade_trabalho=payload.id_unidade_trabalho,
        cargo=payload.cargo,
        ativo=payload.ativo,
        excluido=False,
        app=get_settings().app_name,
        tenant_id=tenant_id,
        must_change_password=not convite,
    )
    if convite:
        # `null()`, não `None` — ver o comentário do campo em `models/usuario.py`.
        user.email_verificado_em = null()
    db.add(user)
    await db.flush()

    novos = [
        UsuarioGrupo(
            id_usuario=user.id,
            id_grupo=gid,
            tenant_id=tenant_id,
            ativo=True,
            excluido=False,
            app=get_settings().app_name,
            id_usuario_auditoria=current.id,
        )
        for gid in sorted(set(payload.grupos))
    ]
    db.add_all(novos)
    if novos:
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=current.id,
            acao="usuario.grupos_alterados",
            entidade="usuario",
            id_entidade=user.id,
            payload={"antes": [], "depois": _foto_vinculos(novos), "via": "post_usuario"},
            request=request,
        )
    await db.commit()
    await db.refresh(user)
    if convite:
        await enviar_convite(db, request, user)
        await db.refresh(user)
    grupos, unidades = await _load_links(db, user.id, tenant_id)
    return UsuarioDetail(
        **UsuarioOut.model_validate(user).model_dump(),
        grupos=grupos,
        unidades_extras=unidades,
    )


@router.post("/{usuario_id}/reenviar-convite", status_code=status.HTTP_204_NO_CONTENT)
async def reenviar_convite(
    usuario_id: int,
    request: Request,
    _: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Manda o convite de novo (o link anterior deixa de valer)."""
    user = (
        await db.execute(
            select(Usuario).where(
                Usuario.id == usuario_id,
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuário não encontrado")
    if user.email_verificado_em is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Este usuário já ativou a conta. Para trocar a senha, use a redefinição.",
        )
    await enviar_convite(db, request, user)


@router.put("/{usuario_id}", response_model=UsuarioDetail)
async def update_usuario(
    usuario_id: int,
    payload: UsuarioUpdate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> UsuarioDetail:
    user = await _get_usuario_or_404(db, usuario_id, tenant_id)

    data = payload.model_dump(exclude_unset=True)
    # SI-94 — senha, e-mail (reabre a conta pelo "esqueci a senha") e ativação
    # de um SU só outro SU altera. Olha MUDANÇA: a tela reenvia o formulário
    # inteiro, e salvar nome/cargo de um SU continua liberado.
    if (
        data.get("senha")
        or ("email" in data and data["email"] != user.email)
        or ("ativo" in data and data["ativo"] != user.ativo)
    ):
        await _proteger_conta_de_su(
            db, alvo_id=user.id, ator_id=current.id, tenant_id=tenant_id
        )
    # SEC-1 follow-up (PR1): alteração administrativa de senha via PUT segue a
    # mesma regra do reset (Commit 3) — zera MD5 legado, grava só bcrypt e
    # marca must_change_password=true. Vale inclusive quando o admin altera a
    # própria senha por esta rota (auto-serviço seguro continua sendo
    # /auth/alterar-senha, que exige senha atual).
    senha_alterada = False
    if "senha" in data and data["senha"]:
        plain = data["senha"]
        data["senha"] = ""  # zera MD5 legado — antiga deixa de valer
        data["senha_bcrypt"] = hash_password(plain)
        data["must_change_password"] = True
        senha_alterada = True
        # Senha definida pelo admin ativa convite pendente: quem entrega a
        # senha responde pela conta (mesma regra do "Resetar senha").
        if user.email_verificado_em is None:
            data["email_verificado_em"] = datetime.utcnow()
    elif "senha" in data:
        data.pop("senha")

    # Sigilo gradual — só super-usuário concede/altera credencial de acesso.
    if "nivel_acesso_sigilo" in data:
        from ..services.sigilo import is_nivel_valido

        perms = await load_permissions(db, current.id, tenant_id=tenant_id)
        if not perms.is_super_usuario:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Apenas super-usuário pode alterar a credencial de sigilo",
            )
        if not is_nivel_valido(data["nivel_acesso_sigilo"]):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nível de credencial inválido",
            )

    for k, v in data.items():
        setattr(user, k, v)

    if senha_alterada:
        # Mesma transação do UPDATE — se o commit falhar, audit volta junto.
        perms_afetado = await load_permissions(db, user.id, tenant_id=tenant_id)
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=current.id,
            acao="usuario.senha_alterada_por_admin",
            entidade="usuario",
            id_entidade=user.id,
            payload={
                "id_usuario_afetado": user.id,
                "afetado_super_usuario": perms_afetado.is_super_usuario,
                "via": "put_usuario",
            },
            request=request,
        )

    await db.commit()
    await db.refresh(user)
    grupos, unidades = await _load_links(db, user.id, tenant_id)
    return UsuarioDetail(
        **UsuarioOut.model_validate(user).model_dump(),
        grupos=grupos,
        unidades_extras=unidades,
    )


@router.post("/{usuario_id}/resetar-senha", response_model=ResetSenhaResponse)
async def resetar_senha(
    usuario_id: int,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ResetSenhaResponse:
    """Gera senha temporária para o usuário (do tenant). Retorna a senha **uma
    única vez**; persiste só o hash moderno; audita. Sem cross-tenant."""
    # SI-94 — mesmo caminho de tomada de conta que o PUT com senha.
    await _get_usuario_or_404(db, usuario_id, tenant_id)
    await _proteger_conta_de_su(
        db, alvo_id=usuario_id, ator_id=current.id, tenant_id=tenant_id
    )
    user, senha_temp = await resetar_senha_usuario(
        db,
        usuario_id=usuario_id,
        tenant_id=tenant_id,
        ator_usuario_id=current.id,
        request=request,
    )
    return ResetSenhaResponse(
        id_usuario=user.id,
        senha_temporaria=senha_temp,
        aviso="Copie agora: esta senha temporária só é exibida uma vez.",
    )


@router.delete("/{usuario_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_usuario(
    usuario_id: int,
    current: Usuario = Depends(require_permission("usuario", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    if usuario_id == current.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Não pode excluir a si mesmo")
    user = await _get_usuario_or_404(db, usuario_id, tenant_id)
    await _proteger_conta_de_su(
        db, alvo_id=user.id, ator_id=current.id, tenant_id=tenant_id
    )
    user.excluido = True
    user.ativo = False
    await db.commit()


@router.put("/{usuario_id}/grupos", response_model=UsuarioDetail)
async def set_grupos(
    usuario_id: int,
    grupos: list[int],
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> UsuarioDetail:
    """Define o CONJUNTO de grupos do usuário.

    SI-94 — antes apagava fisicamente todos os vínculos e recriava sem
    `id_unidade_trabalho`: um papel que valia só para um setor passava a valer
    em todos, e não ficava rastro. Agora é diferença: vínculo de grupo que
    continua fica intacto (com a lotação dele), o que saiu é marcado
    `excluido`, o que entrou nasce global — e a mudança vai para a auditoria.
    """
    user = await _get_usuario_or_404(db, usuario_id, tenant_id)

    pedidos = set(grupos)
    niveis = await niveis_dos_grupos(db, pedidos, tenant_id=tenant_id)

    atuais = list(
        (
            await db.execute(
                select(UsuarioGrupo).where(
                    UsuarioGrupo.id_usuario == usuario_id,
                    UsuarioGrupo.tenant_id == tenant_id,
                    UsuarioGrupo.excluido.is_(False),
                )
            )
        ).scalars().all()
    )
    ids_atuais = {l.id_grupo for l in atuais}
    entram = pedidos - ids_atuais
    saem = ids_atuais - pedidos

    if entram or saem:
        if usuario_id == current.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN, detail=MSG_PROPRIOS_GRUPOS
            )
        saindo = await niveis_dos_grupos(db, saem, tenant_id=tenant_id, validar=False)
        mexe_em_nivel_zero = any(niveis[g] == 0 for g in entram) or 0 in saindo.values()
        if mexe_em_nivel_zero or await alvo_e_super_usuario(
            db, usuario_id, tenant_id=tenant_id
        ):
            await exigir_super_usuario(db, current.id, tenant_id=tenant_id)

        antes = _foto_vinculos(atuais)
        for link in atuais:
            if link.id_grupo in saem:
                link.excluido = True
                link.id_usuario_auditoria = current.id
        novos = [
            UsuarioGrupo(
                id_usuario=usuario_id,
                id_grupo=gid,
                tenant_id=tenant_id,
                ativo=True,
                excluido=False,
                app=get_settings().app_name,
                id_usuario_auditoria=current.id,
            )
            for gid in sorted(entram)
        ]
        db.add_all(novos)
        depois = _foto_vinculos(
            [l for l in atuais if l.id_grupo not in saem] + novos
        )
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=current.id,
            acao="usuario.grupos_alterados",
            entidade="usuario",
            id_entidade=usuario_id,
            payload={"antes": antes, "depois": depois, "via": "put_grupos"},
            request=request,
        )
        await db.commit()

    g, u = await _load_links(db, usuario_id, tenant_id)
    return UsuarioDetail(
        **UsuarioOut.model_validate(user).model_dump(),
        grupos=g,
        unidades_extras=u,
    )


@router.put("/{usuario_id}/unidades", response_model=UsuarioDetail)
async def set_unidades(
    usuario_id: int,
    unidades: list[int],
    _: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> UsuarioDetail:
    user = await _get_usuario_or_404(db, usuario_id, tenant_id)

    await db.execute(
        delete(UsuarioUnidadeTrabalho).where(
            UsuarioUnidadeTrabalho.id_usuario == usuario_id,
            UsuarioUnidadeTrabalho.tenant_id == tenant_id,
        )
    )
    for uid in unidades:
        db.add(
            UsuarioUnidadeTrabalho(
                id_usuario=usuario_id,
                id_unidade_trabalho=uid,
                tenant_id=tenant_id,
                excluido=False,
            )
        )
    await db.commit()
    g, u = await _load_links(db, usuario_id, tenant_id)
    return UsuarioDetail(
        **UsuarioOut.model_validate(user).model_dump(),
        grupos=g,
        unidades_extras=u,
    )
