"""Corresponsáveis pelo processo (SI-76, RF-09).

O processo continua com UM responsável (`processo.id_usuario_responsavel`,
F2). Corresponsável é quem acompanha junto. Regras (card + decisões de
2026-11-29, em `docs/corresponsaveis.md`):

- só faz o processo aparecer no "Meus" da pessoa e conta como VÍNCULO do
  sigilo restrito (`sigilo.corresponsavel_ativo_sql`, usado pelos dois). Não
  dá poder de encaminhar, arquivar nem nada mais: nenhuma regra de ação olha
  esta tabela;
- servidor ATIVO do mesmo município, sem precisar ser da unidade. A FK de
  `utils.usuario` não confere município: a consulta filtra o tenant;
- sigilo: no restrito qualquer servidor serve (ser corresponsável dá o
  vínculo); nos demais níveis a credencial da pessoa tem de alcançar o do
  processo — senão ela veria o processo no "Meus" e levaria 404;
- quem adiciona/remove: quem pode atribuir responsável (router); o próprio
  corresponsável pode sair;
- remover não apaga a linha (histórico de quem adicionou e quem removeu) e
  tudo vai para a auditoria; quem é adicionado recebe aviso no sino.
"""
from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..models import Processo, ProcessoCorresponsavel, Usuario
from ..schemas.corresponsavel import CorresponsavelOpcao, CorresponsavelOut
from .sigilo import NIVEL_RESTRITO, pode_acessar

log = logging.getLogger(__name__)


class CorresponsavelError(Exception):
    """400 genérico."""


class CorresponsavelNaoEncontrado(CorresponsavelError):
    """404."""


class CorresponsavelInvalido(CorresponsavelError):
    """422 — pessoa que não pode ser corresponsável deste processo."""


class CorresponsavelConflito(CorresponsavelError):
    """409 — já é corresponsável / processo em rascunho."""


class CorresponsavelProibido(CorresponsavelError):
    """403 — vê o processo, mas não pode mexer na lista dos outros."""


async def _processo(db: AsyncSession, processo_id: int, tenant_id: int) -> Processo:
    processo = (
        await db.execute(
            select(Processo).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
                Processo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if processo is None:
        raise CorresponsavelNaoEncontrado("Processo não encontrado")
    return processo


async def _motivo_inelegivel(
    db: AsyncSession, usuario: Usuario, processo: Processo, *, tenant_id: int
) -> str | None:
    """`None` se a pessoa pode ser corresponsável. Regra única da inclusão e
    do seletor (como `avaliacoes._motivo_inelegivel`)."""
    from .permissoes import load_permissions  # lazy: evita ciclo de import

    if usuario.id == processo.id_usuario_responsavel:
        return f"{usuario.nome} já é o responsável pelo processo."
    if processo.nivel_sigilo == NIVEL_RESTRITO:
        return None  # ser corresponsável dá o vínculo (decisão 1)
    perms = await load_permissions(db, usuario.id, tenant_id=tenant_id)
    if not pode_acessar(
        usuario.nivel_acesso_sigilo, processo.nivel_sigilo, is_super=perms.is_super_usuario
    ):
        return f"{usuario.nome} não tem credencial de acesso para o sigilo deste processo."
    return None


async def _ativo(
    db: AsyncSession, *, tenant_id: int, processo_id: int, id_usuario: int
) -> ProcessoCorresponsavel | None:
    return (
        await db.execute(
            select(ProcessoCorresponsavel).where(
                ProcessoCorresponsavel.tenant_id == tenant_id,
                ProcessoCorresponsavel.id_processo == processo_id,
                ProcessoCorresponsavel.id_usuario == id_usuario,
                ProcessoCorresponsavel.removido_em.is_(None),
            )
        )
    ).scalar_one_or_none()


async def listar(
    db: AsyncSession, processo_id: int, *, tenant_id: int
) -> list[CorresponsavelOut]:
    """Atuais e removidos (histórico), os ativos primeiro, do mais recente."""
    from ..models import UnidadeTrabalho

    await _processo(db, processo_id, tenant_id)
    Pessoa = aliased(Usuario)
    Adicionou = aliased(Usuario)
    Removeu = aliased(Usuario)
    PC = ProcessoCorresponsavel
    rows = (
        await db.execute(
            select(
                PC,
                Pessoa.nome,
                UnidadeTrabalho.unidade_trabalho,
                Adicionou.nome,
                Removeu.nome,
            )
            .join(Pessoa, Pessoa.id == PC.id_usuario)
            .outerjoin(
                UnidadeTrabalho,
                (UnidadeTrabalho.id == Pessoa.id_unidade_trabalho)
                & (UnidadeTrabalho.tenant_id == tenant_id),
            )
            .join(Adicionou, Adicionou.id == PC.id_usuario_adicionou)
            .outerjoin(Removeu, Removeu.id == PC.id_usuario_removeu)
            .where(PC.tenant_id == tenant_id, PC.id_processo == processo_id)
            .order_by(PC.removido_em.is_not(None), PC.adicionado_em.desc(), PC.id.desc())
        )
    ).all()
    return [
        CorresponsavelOut(
            id=pc.id,
            id_usuario=pc.id_usuario,
            nome=nome,
            unidade=unidade,
            ativo=pc.removido_em is None,
            id_usuario_adicionou=pc.id_usuario_adicionou,
            nome_adicionou=nome_add,
            adicionado_em=pc.adicionado_em,
            id_usuario_removeu=pc.id_usuario_removeu,
            nome_removeu=nome_rem,
            removido_em=pc.removido_em,
        )
        for pc, nome, unidade, nome_add, nome_rem in rows
    ]


# Mesmo teto do seletor de avaliadores (SI-74): a elegibilidade é conferida
# um a um com a regra da inclusão; quem não aparece, aparece digitando.
_EXAMINADOS = 300
_DEVOLVIDOS = 20


async def listar_candidatos(
    db: AsyncSession, processo_id: int, *, tenant_id: int, busca: str | None
) -> list[CorresponsavelOpcao]:
    """Servidores que podem ser adicionados a ESTE processo (seletor)."""
    from ..models import UnidadeTrabalho

    processo = await _processo(db, processo_id, tenant_id)
    ja = select(ProcessoCorresponsavel.id_usuario).where(
        ProcessoCorresponsavel.tenant_id == tenant_id,
        ProcessoCorresponsavel.id_processo == processo_id,
        ProcessoCorresponsavel.removido_em.is_(None),
    )
    stmt = (
        select(Usuario, UnidadeTrabalho.unidade_trabalho)
        .outerjoin(
            UnidadeTrabalho,
            (UnidadeTrabalho.id == Usuario.id_unidade_trabalho)
            & (UnidadeTrabalho.tenant_id == tenant_id),
        )
        .where(
            Usuario.tenant_id == tenant_id,
            Usuario.excluido.is_(False),
            Usuario.ativo.is_(True),
            Usuario.id.not_in(ja),
        )
        .order_by(Usuario.nome, Usuario.id)
        .limit(_EXAMINADOS)
    )
    termo = (busca or "").strip()
    if termo:
        termo = termo.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(Usuario.nome.ilike(f"%{termo}%", escape="\\"))
    saida: list[CorresponsavelOpcao] = []
    for u, unidade in (await db.execute(stmt)).all():
        if await _motivo_inelegivel(db, u, processo, tenant_id=tenant_id) is None:
            saida.append(CorresponsavelOpcao(id=u.id, nome=u.nome, unidade=unidade, cargo=u.cargo))
            if len(saida) >= _DEVOLVIDOS:
                break
    return saida


async def adicionar(
    db: AsyncSession,
    processo_id: int,
    id_usuario: int,
    *,
    tenant_id: int,
    usuario_id: int,
) -> list[CorresponsavelOut]:
    from .audit import log as audit_log

    processo = await _processo(db, processo_id, tenant_id)
    if processo.situacao == "rascunho":
        # Rascunho é só de quem o criou (SI-16): ninguém mais o veria.
        raise CorresponsavelConflito("Rascunho não tem corresponsáveis. Abra o processo primeiro.")
    alvo = (
        await db.execute(
            select(Usuario).where(
                Usuario.id == id_usuario,
                # Same-tenant explícito: a FK não confere município.
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
                Usuario.ativo.is_(True),
            )
        )
    ).scalar_one_or_none()
    if alvo is None:
        raise CorresponsavelInvalido("Servidor não encontrado entre os servidores do município.")
    if await _ativo(db, tenant_id=tenant_id, processo_id=processo_id, id_usuario=id_usuario):
        raise CorresponsavelConflito(f"{alvo.nome} já é corresponsável pelo processo.")
    motivo = await _motivo_inelegivel(db, alvo, processo, tenant_id=tenant_id)
    if motivo:
        raise CorresponsavelInvalido(motivo)

    db.add(
        ProcessoCorresponsavel(
            tenant_id=tenant_id,
            id_processo=processo_id,
            id_usuario=id_usuario,
            id_usuario_adicionou=usuario_id,
            adicionado_em=datetime.now(),
        )
    )
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.corresponsavel_adicionado",
        entidade="processo",
        id_entidade=processo_id,
        payload={"id_usuario_corresponsavel": id_usuario},
    )
    try:
        await db.commit()
    except IntegrityError:
        # Duplo clique: o índice único parcial pegou a segunda inclusão.
        await db.rollback()
        raise CorresponsavelConflito(f"{alvo.nome} já é corresponsável pelo processo.")

    if id_usuario != usuario_id:
        await _avisar(
            db,
            tenant_id=tenant_id,
            destinatario=id_usuario,
            processo_id=processo_id,
            numero=processo.numero_processo,
        )
    return await listar(db, processo_id, tenant_id=tenant_id)


async def remover(
    db: AsyncSession,
    processo_id: int,
    id_usuario: int,
    *,
    tenant_id: int,
    usuario_id: int,
    pode_editar: bool,
) -> list[CorresponsavelOut]:
    """`pode_editar` = quem pergunta tem `processo:atualizar` (router). Sem
    isso, só pode tirar a si mesmo."""
    from .audit import log as audit_log

    await _processo(db, processo_id, tenant_id)
    if id_usuario != usuario_id and not pode_editar:
        raise CorresponsavelProibido(
            "Sem permissão para remover outro corresponsável. Você pode sair da lista."
        )
    linha = await _ativo(db, tenant_id=tenant_id, processo_id=processo_id, id_usuario=id_usuario)
    if linha is None:
        raise CorresponsavelNaoEncontrado("Corresponsável não encontrado neste processo.")
    linha.removido_em = datetime.now()
    linha.id_usuario_removeu = usuario_id
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.corresponsavel_removido",
        entidade="processo",
        id_entidade=processo_id,
        payload={"id_usuario_corresponsavel": id_usuario},
    )
    await db.commit()
    return await listar(db, processo_id, tenant_id=tenant_id)


async def _avisar(
    db: AsyncSession, *, tenant_id: int, destinatario: int, processo_id: int, numero: str | None
) -> None:
    """Notificação in-app DEPOIS do commit; nunca desfaz a inclusão (mesmo
    contrato de `acoes_processo.avisar_recusa`)."""
    from . import notificacoes
    from .notificacoes import Destinatario

    try:
        await notificacoes.enviar(
            db,
            tenant_id=tenant_id,
            destinatarios=[Destinatario(id_usuario=destinatario)],
            canais=("in_app",),
            tipo="corresponsavel_adicionado",
            titulo="Você é corresponsável por um processo",
            mensagem=(
                f"Você foi incluído como corresponsável pelo processo "
                f"{numero or f'#{processo_id}'}. Ele passa a aparecer em \"Meus\"."
            )[:500],
            link_url=f"/m/protocolo/processos/{processo_id}",
            payload={"id_processo": processo_id},
        )
    except Exception:  # noqa: BLE001 — notificação é cortesia
        await db.rollback()
        log.exception("falha ao notificar corresponsável do processo %s", processo_id)
