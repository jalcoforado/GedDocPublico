"""Pedido de prioridade de pagamento à tesouraria (SI-109).

Quem autoriza vê, no card "Autorizado e não pago" da Visão geral, o que já
autorizou e ainda não foi pago, e pede prioridade à tesouraria pelo sistema,
"sem depender de ligar", com uma mensagem opcional.

Regras (decididas no card, 2026-12-20):

1. **Um pedido por despesa.** Vale para a despesa inteira, e todas as parcelas
   dela mostram a marca. Pedir de novo devolve o pedido que já existe: sem
   linha nova no histórico e sem aviso novo.
2. **Só despesa autorizada e não paga** (o mesmo "tem reserva" do card 2):
   antes da autorização não há o que pagar; depois de paga não há o que
   priorizar. Fora disso, 409.
3. **A mensagem é da tesouraria e de quem pediu.** O histórico do débito,
   que todos os que abrem a despesa veem, ganha a linha PRIORIDADE_PEDIDA SEM
   o texto. As listas devolvem `mensagem=None` para quem não tem
   `pagamento_pagar` e não é o autor; `tem_mensagem` diz só que existe.
4. **O aviso vai para a tesouraria** (quem tem `pagamento_pagar` por grupo não
   super-usuário, a mesma régua de `pagamentos_notificacoes`), depois do
   commit, e nunca desfaz o pedido.
"""
from __future__ import annotations

import logging
from datetime import datetime

from fastapi import status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import DebitoHistorico, PedidoPrioridade
from ..schemas.pagamentos import PrioridadePedidaOut
from . import notificacoes
from . import pagamentos_debitos as svc
from . import pagamentos_estados as est
from . import pagamentos_notificacoes as notif
from .notificacoes import Destinatario

logger = logging.getLogger(__name__)

ACAO = "PRIORIDADE_PEDIDA"
TRANSACAO_TESOURARIA = "pagamento_pagar"


def _utcnow() -> datetime:
    return datetime.utcnow()


def pode_pedir(debito) -> bool:
    """Autorizada e ainda não paga: o mesmo "tem reserva" do card 2."""
    return (debito.situacao_tramitacao == est.AUTORIZADA
            and debito.situacao_pagamento not in (est.PAGA, est.CONCILIADA))


async def _do_debito(db: AsyncSession, *, tenant_id: int, debito_id: int) -> PedidoPrioridade | None:
    return (await db.execute(select(PedidoPrioridade).where(
        PedidoPrioridade.tenant_id == tenant_id,
        PedidoPrioridade.id_debito == debito_id))).scalar_one_or_none()


async def pedir(db: AsyncSession, *, tenant_id: int, debito_id: int, usuario_id: int,
                mensagem: str | None, ip: str | None = None) -> tuple[PedidoPrioridade, bool]:
    """Grava o pedido (e a linha do histórico, sem o texto). Devolve
    `(pedido, criado)`: `criado=False` quando a despesa já tinha pedido."""
    d = await svc.obter_debito(db, tenant_id=tenant_id, debito_id=debito_id, for_update=True)
    existente = await _do_debito(db, tenant_id=tenant_id, debito_id=d.id)
    if existente is not None:
        return existente, False
    if not pode_pedir(d):
        raise svc.PagamentoDebitoError(
            "Só se pede prioridade para despesa autorizada e ainda não paga.",
            status.HTTP_409_CONFLICT)
    texto = (mensagem or "").strip() or None
    agora = _utcnow()
    pedido = PedidoPrioridade(tenant_id=tenant_id, id_debito=d.id, mensagem=texto,
                              id_usuario=usuario_id, criado_em=agora)
    db.add(pedido)
    # Não muda nenhuma situação nem o lock_version: pedir prioridade não pode
    # derrubar, por conflito otimista, a tesouraria que está mexendo na despesa.
    legado = est.status_legado(d.situacao_tramitacao, d.situacao_fila, d.situacao_pagamento)
    db.add(DebitoHistorico(
        tenant_id=tenant_id, id_debito=d.id, status_anterior=legado, status_novo=legado,
        acao=ACAO, justificativa=None, id_usuario=usuario_id, ip_origem=ip, criado_em=agora,
        versao_debito=d.versao,
        situacao_tramitacao_anterior=d.situacao_tramitacao,
        situacao_tramitacao_nova=d.situacao_tramitacao,
        situacao_fila_anterior=d.situacao_fila, situacao_fila_nova=d.situacao_fila,
        situacao_pagamento_anterior=d.situacao_pagamento,
        situacao_pagamento_nova=d.situacao_pagamento))
    try:
        await db.commit()
    except IntegrityError:
        # Dois cliques ao mesmo tempo: o índice único segura, e vale o primeiro.
        await db.rollback()
        existente = await _do_debito(db, tenant_id=tenant_id, debito_id=debito_id)
        if existente is None:
            raise
        return existente, False
    await db.refresh(pedido)
    return pedido, True


async def notificar_tesouraria(db: AsyncSession, *, tenant_id: int, pedido: PedidoPrioridade,
                               ator_id: int | None) -> int:
    """Um aviso por pessoa da tesouraria, com a mensagem (eles podem lê-la)."""
    debito_id, texto = pedido.id_debito, pedido.mensagem
    d = await svc.obter_debito(db, tenant_id=tenant_id, debito_id=debito_id)
    credor = (await svc.nomes_fornecedores(db, tenant_id=tenant_id, ids={d.id_fornecedor})
              ).get(d.id_fornecedor)
    quem_pediu = (await svc.nomes_usuarios(db, tenant_id=tenant_id, ids={pedido.id_usuario})
                  ).get(pedido.id_usuario)
    quem = await notif.usuarios_com_transacao(db, tenant_id=tenant_id, codigo=TRANSACAO_TESOURARIA)
    quem -= {ator_id}
    if not quem:
        return 0
    de_quem = f" — {credor}" if credor else ""
    por = f" por {quem_pediu}" if quem_pediu else ""
    frase = f"Pedida prioridade{por} para a solicitação de pagamento #{debito_id}{de_quem}."
    if texto:
        frase += f" Mensagem: “{texto}”"
    criadas = await notificacoes.enviar(
        db, tenant_id=tenant_id,
        destinatarios=[Destinatario(id_usuario=u) for u in sorted(quem)],
        canais=notif.CANAIS, tipo=notif.PENDENTE, titulo="Prioridade de pagamento pedida",
        mensagem=frase, link_url=f"/m/pagamentos/solicitacoes/{debito_id}",
        payload={"id_debito": debito_id}, prioridade="alta",
    )
    return len(criadas)


async def apos_pedido(db: AsyncSession, *, tenant_id: int, pedido: PedidoPrioridade,
                      ator_id: int | None) -> None:
    """Aviso é cortesia: falhou, vira log; o pedido já está gravado."""
    try:
        await notificar_tesouraria(db, tenant_id=tenant_id, pedido=pedido, ator_id=ator_id)
    except Exception:  # noqa: BLE001
        logger.exception("prioridade_notificacao_falhou", extra={"tenant_id": tenant_id})
        await db.rollback()


async def prioridades(db: AsyncSession, *, tenant_id: int, debito_ids: set[int],
                      usuario_id: int, ve_mensagens: bool) -> dict[int, PrioridadePedidaOut]:
    """A marca de cada despesa que tem pedido, por id do débito. A mensagem só
    sai para a tesouraria (`ve_mensagens`) e para quem pediu."""
    if not debito_ids:
        return {}
    pedidos = list((await db.execute(select(PedidoPrioridade).where(
        PedidoPrioridade.tenant_id == tenant_id,
        PedidoPrioridade.id_debito.in_(debito_ids)))).scalars().all())
    nomes = await svc.nomes_usuarios(db, tenant_id=tenant_id, ids={p.id_usuario for p in pedidos})
    return {p.id_debito: saida(p, nome=nomes.get(p.id_usuario), usuario_id=usuario_id,
                               ve_mensagens=ve_mensagens) for p in pedidos}


def saida(p: PedidoPrioridade, *, nome: str | None, usuario_id: int,
          ve_mensagens: bool) -> PrioridadePedidaOut:
    pode_ler = ve_mensagens or p.id_usuario == usuario_id
    return PrioridadePedidaOut(
        pedida_em=p.criado_em, id_usuario=p.id_usuario, pedida_por=nome,
        tem_mensagem=bool(p.mensagem), mensagem=p.mensagem if pode_ler else None)
