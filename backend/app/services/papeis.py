"""Guardas de papel (SI-94) — quem pode mexer em grupo, vínculo e conta de SU.

Até o SI-94 bastava `usuario:atualizar` para administrar papéis, e quem tinha
isso virava Super Usuário por três caminhos: se colocar num grupo de nível 0,
criar/converter um grupo em nível 0, ou trocar a senha de um SU e entrar na
conta dele. SU recebe TODAS as transações — inclusive Pagamentos, que depende
de segregação de funções. As regras daqui fecham os três:

- **Só SU mexe em nível 0.** Criar, editar ou apontar grupo para nível 0;
  pôr ou tirar alguém de grupo de nível 0.
- **Só SU mexe na conta de um SU** — senha, e-mail (que reabre a conta pelo
  "esqueci a senha") e ativação, e os grupos dele.
- **Ninguém altera os próprios grupos**, nem SU. Quem altera papel é sempre
  outra pessoa, e a trilha (`audit_log`) mostra quem.

As guardas olham MUDANÇA, não payload: a tela de usuários reenvia o formulário
inteiro e chama `PUT /usuarios/{id}/grupos` em todo salvamento. Salvar sem
mudar nada continua passando — inclusive para o próprio usuário.

"É SU" do ALVO conta qualquer vínculo ativo com grupo de nível 0, com ou sem
lotação: proteger a conta é o lado conservador. Do ATOR vale o que o
`load_permissions` decide (vínculo global), o mesmo critério que a rota de
credencial de sigilo já usava.
"""
from __future__ import annotations

from fastapi import HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..models import Grupo, Nivel, UsuarioGrupo
from .audit import log as audit_log
from .permissoes import load_permissions

MSG_SO_SU = "Apenas super-usuário pode fazer esta alteração."
MSG_PROPRIOS_GRUPOS = "Você não pode alterar os próprios grupos."


async def ator_e_super_usuario(db: AsyncSession, usuario_id: int, *, tenant_id: int) -> bool:
    return (await load_permissions(db, usuario_id, tenant_id=tenant_id)).is_super_usuario


async def exigir_super_usuario(
    db: AsyncSession, usuario_id: int, *, tenant_id: int, detail: str = MSG_SO_SU
) -> None:
    if not await ator_e_super_usuario(db, usuario_id, tenant_id=tenant_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


async def alvo_e_super_usuario(db: AsyncSession, usuario_id: int, *, tenant_id: int) -> bool:
    """Qualquer vínculo ativo do usuário com grupo de nível 0 (com ou sem lotação)."""
    stmt = (
        select(UsuarioGrupo.id)
        .join(Grupo, Grupo.id == UsuarioGrupo.id_grupo)
        .join(Nivel, Nivel.id == Grupo.id_nivel)
        .where(
            UsuarioGrupo.id_usuario == usuario_id,
            UsuarioGrupo.tenant_id == tenant_id,
            UsuarioGrupo.excluido.is_(False),
            UsuarioGrupo.ativo.is_(True),
            Grupo.tenant_id == tenant_id,
            Grupo.excluido.is_(False),
            Nivel.valor == 0,
        )
        .limit(1)
    )
    return (await db.execute(stmt)).first() is not None


async def valor_do_nivel(db: AsyncSession, id_nivel: int) -> int:
    """`nivel.valor` de um id de nível — 422 se não existir (antes, FK → 500)."""
    valor = (
        await db.execute(
            select(Nivel.valor).where(Nivel.id == id_nivel, Nivel.excluido.is_(False))
        )
    ).scalar_one_or_none()
    if valor is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Nível inválido."
        )
    return valor


async def niveis_dos_grupos(
    db: AsyncSession, ids: set[int], *, tenant_id: int, validar: bool = True
) -> dict[int, int]:
    """`{id_grupo: nivel.valor}` dos grupos do tenant. Com `validar`, 422 se
    algum id não for grupo ativo DESTE tenant — antes a rota aceitava qualquer
    inteiro. Sem `validar` (grupos que o usuário está DEIXANDO), aceita grupo
    já excluído: sair dele não pode travar."""
    if not ids:
        return {}
    stmt = (
        select(Grupo.id, Nivel.valor)
        .join(Nivel, Nivel.id == Grupo.id_nivel)
        .where(Grupo.id.in_(ids), Grupo.tenant_id == tenant_id)
    )
    if validar:
        stmt = stmt.where(Grupo.excluido.is_(False))
    encontrados = dict((await db.execute(stmt)).all())
    if not validar:
        return encontrados
    faltando = sorted(ids - encontrados.keys())
    if faltando:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Grupo inválido: {', '.join(map(str, faltando))}.",
        )
    return encontrados


def foto_vinculos(links: list[UsuarioGrupo]) -> list[dict]:
    """Retrato dos vínculos para o `audit_log` (antes/depois)."""
    return sorted(
        (
            {"id_grupo": l.id_grupo, "id_unidade_trabalho": l.id_unidade_trabalho}
            for l in links
        ),
        key=lambda d: (d["id_grupo"], d["id_unidade_trabalho"] or 0),
    )


async def definir_grupos_do_usuario(
    db: AsyncSession,
    *,
    usuario_id: int,
    grupos: set[int],
    ator_id: int,
    tenant_id: int,
    request: Request | None,
    via: str,
) -> bool:
    """Define o CONJUNTO de grupos do usuário. Não comita; devolve se mudou.

    Antes do SI-94 apagava fisicamente todos os vínculos e recriava sem
    `id_unidade_trabalho`: um papel que valia só para um setor passava a valer
    em todos, e não ficava rastro. Agora é diferença: vínculo de grupo que
    continua fica intacto (com a lotação dele), o que saiu é marcado
    `excluido`, o que entrou nasce global — e a mudança vai para a auditoria.

    Mora aqui (e não no router) desde a tela "Usuários e acessos": o
    `PUT /usuarios/{id}/grupos` e o `PUT /acessos/pessoas/{id}/perfis` passam
    pelas MESMAS guardas. `via` distingue os dois na trilha.
    """
    niveis = await niveis_dos_grupos(db, grupos, tenant_id=tenant_id)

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
    entram = grupos - ids_atuais
    saem = ids_atuais - grupos
    if not (entram or saem):
        return False

    if usuario_id == ator_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=MSG_PROPRIOS_GRUPOS)
    saindo = await niveis_dos_grupos(db, saem, tenant_id=tenant_id, validar=False)
    mexe_em_nivel_zero = any(niveis[g] == 0 for g in entram) or 0 in saindo.values()
    if mexe_em_nivel_zero or await alvo_e_super_usuario(db, usuario_id, tenant_id=tenant_id):
        await exigir_super_usuario(db, ator_id, tenant_id=tenant_id)

    antes = foto_vinculos(atuais)
    for link in atuais:
        if link.id_grupo in saem:
            link.excluido = True
            link.id_usuario_auditoria = ator_id
    novos = [
        UsuarioGrupo(
            id_usuario=usuario_id,
            id_grupo=gid,
            tenant_id=tenant_id,
            ativo=True,
            excluido=False,
            app=get_settings().app_name,
            id_usuario_auditoria=ator_id,
        )
        for gid in sorted(entram)
    ]
    db.add_all(novos)
    depois = foto_vinculos([l for l in atuais if l.id_grupo not in saem] + novos)
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=ator_id,
        acao="usuario.grupos_alterados",
        entidade="usuario",
        id_entidade=usuario_id,
        payload={"antes": antes, "depois": depois, "via": via},
        request=request,
    )
    return True
