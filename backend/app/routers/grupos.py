from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..database import get_db, tenant_filter
from ..models import Grupo, GrupoTransacao, Usuario
from ..schemas.grupo import (
    GrupoCreate,
    GrupoOut,
    GrupoTransacaoOut,
    GrupoTransacoesUpdate,
    GrupoUpdate,
    TelaInicialOut,
)
from ..services.audit import log as audit_log
from ..services.modulos import codigos_bloqueados
from ..services.papeis import exigir_super_usuario, valor_do_nivel
from ..services.tela_inicial import TELAS

router = APIRouter(prefix="/grupos", tags=["grupos"])


async def _get_grupo_or_404(db: AsyncSession, grupo_id: int, tenant_id: int) -> Grupo:
    g = (
        await db.execute(
            select(Grupo).where(
                Grupo.id == grupo_id,
                Grupo.tenant_id == tenant_id,
                Grupo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if g is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Grupo não encontrado")
    return g


@router.get(
    "",
    response_model=list[GrupoOut],
    dependencies=[Depends(require_modulo("administracao")), Depends(require_permission("usuario"))],
)
async def list_grupos(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[GrupoOut]:
    stmt = select(Grupo).where(Grupo.excluido.is_(False))
    stmt = tenant_filter(stmt, Grupo, tenant_id).order_by(Grupo.grupo)
    return [GrupoOut.model_validate(g) for g in (await db.execute(stmt)).scalars().all()]


# Literal antes da paramétrica: `/{grupo_id}` engoliria este caminho.
@router.get(
    "/telas-iniciais",
    response_model=list[TelaInicialOut],
    dependencies=[Depends(require_modulo("administracao")), Depends(require_permission("usuario"))],
)
async def list_telas_iniciais(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[TelaInicialOut]:
    """SI-111 — telas que um perfil pode ter como inicial, só dos módulos contratados."""
    bloqueados = await codigos_bloqueados(db, tenant_id)
    return [TelaInicialOut.model_validate(t) for t in TELAS if t.codigos - bloqueados]


@router.get(
    "/{grupo_id}",
    response_model=GrupoOut,
    dependencies=[Depends(require_modulo("administracao")), Depends(require_permission("usuario"))],
)
async def get_grupo(
    grupo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> GrupoOut:
    g = await _get_grupo_or_404(db, grupo_id, tenant_id)
    return GrupoOut.model_validate(g)


def _foto_grupo(g: Grupo) -> dict:
    return {
        "grupo": g.grupo,
        "id_nivel": g.id_nivel,
        "id_sistema": g.id_sistema,
        "tela_inicial": g.tela_inicial,
    }


@router.post("", response_model=GrupoOut, status_code=status.HTTP_201_CREATED)
async def create_grupo(
    payload: GrupoCreate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> GrupoOut:
    # SI-94 — grupo de nível 0 é Super Usuário: só SU cria.
    if await valor_do_nivel(db, payload.id_nivel) == 0:
        await exigir_super_usuario(db, current.id, tenant_id=tenant_id)
    g = Grupo(**payload.model_dump(), tenant_id=tenant_id, excluido=False)
    db.add(g)
    await db.flush()
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=current.id,
        acao="grupo.criado",
        entidade="grupo",
        id_entidade=g.id,
        payload={"antes": None, "depois": _foto_grupo(g)},
        request=request,
    )
    await db.commit()
    await db.refresh(g)
    return GrupoOut.model_validate(g)


@router.put("/{grupo_id}", response_model=GrupoOut)
async def update_grupo(
    grupo_id: int,
    payload: GrupoUpdate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> GrupoOut:
    g = await _get_grupo_or_404(db, grupo_id, tenant_id)
    data = payload.model_dump(exclude_unset=True)
    # SI-94 — editar grupo que JÁ é de nível 0, ou convertê-lo em nível 0, é
    # ato de SU. Renomear o grupo dos administradores também: quem não é SU
    # não mexe nele.
    nivel_zero = await valor_do_nivel(db, g.id_nivel) == 0
    if data.get("id_nivel") is not None and data["id_nivel"] != g.id_nivel:
        nivel_zero = nivel_zero or await valor_do_nivel(db, data["id_nivel"]) == 0
    if nivel_zero:
        await exigir_super_usuario(db, current.id, tenant_id=tenant_id)

    antes = _foto_grupo(g)
    for k, v in data.items():
        setattr(g, k, v)
    depois = _foto_grupo(g)
    if depois != antes:
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=current.id,
            acao="grupo.alterado",
            entidade="grupo",
            id_entidade=g.id,
            payload={"antes": antes, "depois": depois},
            request=request,
        )
    await db.commit()
    await db.refresh(g)
    return GrupoOut.model_validate(g)


@router.get(
    "/{grupo_id}/transacoes",
    response_model=list[GrupoTransacaoOut],
    dependencies=[Depends(require_modulo("administracao")), Depends(require_permission("usuario"))],
)
async def list_grupo_transacoes(
    grupo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[GrupoTransacaoOut]:
    stmt = select(GrupoTransacao).where(
        GrupoTransacao.id_grupo == grupo_id,
        GrupoTransacao.tenant_id == tenant_id,
        GrupoTransacao.excluido.is_(False),
    )
    return [
        GrupoTransacaoOut.model_validate(gt)
        for gt in (await db.execute(stmt)).scalars().all()
    ]


def _foto_transacoes(rows: list[GrupoTransacao]) -> list[dict]:
    return sorted(
        (
            {
                "id_transacao": gt.id_transacao,
                "inserir": gt.inserir,
                "atualizar": gt.atualizar,
                "excluir": gt.excluir,
            }
            for gt in rows
            if not gt.excluido
        ),
        key=lambda d: d["id_transacao"],
    )


@router.put("/{grupo_id}/transacoes", response_model=list[GrupoTransacaoOut])
async def set_grupo_transacoes(
    grupo_id: int,
    payload: GrupoTransacoesUpdate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[GrupoTransacaoOut]:
    await _get_grupo_or_404(db, grupo_id, tenant_id)

    # SI-94 — antes era DELETE físico + INSERT, sem trilha. Agora atualiza no
    # lugar (a unique `uk_grupo_transacao` é por grupo+transação, então cada
    # par tem uma linha só), marca `excluido` no que saiu e audita antes/depois.
    existentes = {
        gt.id_transacao: gt
        for gt in (
            await db.execute(
                select(GrupoTransacao).where(
                    GrupoTransacao.id_grupo == grupo_id,
                    GrupoTransacao.tenant_id == tenant_id,
                )
            )
        ).scalars().all()
    }
    antes = _foto_transacoes(list(existentes.values()))

    pedidas = {t.id_transacao: t for t in payload.transacoes}
    for id_transacao, gt in existentes.items():
        if id_transacao not in pedidas:
            gt.excluido = True
    for id_transacao, t in pedidas.items():
        gt = existentes.get(id_transacao)
        if gt is None:
            gt = GrupoTransacao(
                id_grupo=grupo_id, id_transacao=id_transacao, tenant_id=tenant_id
            )
            db.add(gt)
            existentes[id_transacao] = gt
        gt.inserir = t.inserir
        gt.atualizar = t.atualizar
        gt.excluir = t.excluir
        gt.excluido = False

    depois = _foto_transacoes(list(existentes.values()))
    if depois != antes:
        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=current.id,
            acao="grupo.permissoes_alteradas",
            entidade="grupo",
            id_entidade=grupo_id,
            payload={"antes": antes, "depois": depois},
            request=request,
        )
    await db.commit()

    stmt = select(GrupoTransacao).where(
        GrupoTransacao.id_grupo == grupo_id,
        GrupoTransacao.tenant_id == tenant_id,
        GrupoTransacao.excluido.is_(False),
    )
    return [
        GrupoTransacaoOut.model_validate(gt)
        for gt in (await db.execute(stmt)).scalars().all()
    ]
