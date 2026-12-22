"""Autorização de Pagamentos (R2) — autorizar em lote (saldo/alçada/segregação),
Ordem de Pagamento e consultas. Pagamento/estorno de parcela na Task 5."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    Alcada, ContaBancaria, Debito, DebitoHistorico, LotePagamentoParcela, MovimentacaoConta,
    OrdemPagamento, OrdemPagamentoDebito, Parcela,
)
from ..schemas.pagamentos import ContaElegivelOut, GrupoAutorizacaoIn
from . import audit
from . import pagamentos_cadastros as cad
from . import pagamentos_caixa as caixa
from . import pagamentos_cronologia as cron
from . import pagamentos_estados as est
from .pagamentos_debitos import (
    PagamentoDebitoError, _registrar_transicao, listar_parcelas, obter_debito,
    validadores_do_debito,
)
from .pagamentos_guardas import assert_lock_version, assert_segregacao
from ..utils.relogio import hoje_brasilia

# Traduções de status legado (§4.5) para as três dimensões — F5. Só o que
# este arquivo precisa; não viraram funções compartilhadas em
# pagamentos_debitos.py de propósito, para não reabrir esse módulo enquanto
# outros consumidores (filas, excecoes, conciliacao, export, dashboard)
# ainda não migraram (ver plano da F5, ruling de sequenciamento).
_EM_TESOURARIA = (est.PROGRAMADA, est.ENVIADA_BANCO, est.EM_PROCESSAMENTO, est.PAGA_PARCIAL,
                  est.FALHOU)


def _mascarar_conta(conta: str) -> str:
    """Exibe apenas os últimos 4 dígitos da conta (RF-AUT-05/09)."""
    limpa = (conta or "").strip()
    return ("****" + limpa[-4:]) if len(limpa) > 4 else (limpa or "****")


async def contas_elegiveis(db: AsyncSession, *, tenant_id: int, id_fonte: int) -> list[ContaElegivelOut]:
    """Contas ATIVAS da fonte, com saldo/disponível — candidatas a conta pagadora."""
    contas = list((await db.execute(select(ContaBancaria).where(
        ContaBancaria.tenant_id == tenant_id, ContaBancaria.id_fonte_recursos == id_fonte,
        ContaBancaria.ativa.is_(True), ContaBancaria.excluido.is_(False),
        ContaBancaria.modo_movimentacao == "PAGA")  # só contas que admitem pagamento (RF-CTA-08)
        .order_by(ContaBancaria.nome))).scalars().all())
    out: list[ContaElegivelOut] = []
    for c in contas:
        saldo = await caixa.saldo_conta(db, tenant_id=tenant_id, conta_id=c.id)
        minimo = c.saldo_minimo_alerta or Decimal("0")
        atualizado = await caixa.ultima_atualizacao_conta(db, tenant_id=tenant_id, conta_id=c.id)
        out.append(ContaElegivelOut(
            id_conta=c.id, nome=c.nome, banco=c.banco, agencia=c.agencia,
            conta_mascarada=_mascarar_conta(c.conta), saldo_atual=saldo.saldo_atual,
            disponivel=saldo.disponivel, abaixo_minimo=saldo.saldo_atual < minimo,
            reservado=saldo.comprometido, bloqueado=saldo.bloqueado,
            saldo_conciliado=saldo.saldo_conciliado,
            disponivel_projetado=saldo.disponivel_projetado, atualizado_em=atualizado))
    return out


def _utcnow() -> datetime:
    return datetime.utcnow()


async def _alcada_do_usuario(db, *, tenant_id: int, usuario_id: int, id_natureza: int,
                             id_fonte: int | None = None, id_unidade: int | None = None) -> Decimal:
    """Limite de alçada do usuário para o débito (RF-CAD-06). Cada alçada pode
    escopar por natureza, fonte e unidade (órgão); dimensão NULA = curinga. Vence
    a alçada MAIS ESPECÍFICA compatível (mais dimensões casadas); empate → maior
    limite. Sem nenhuma alçada compatível → 403.

    Obs.: `tipo_despesa` só casa quando NULO — o débito ainda não carrega esse
    atributo; alçadas escopadas por tipo_despesa entram em vigor quando ele existir."""
    alcadas = (await db.execute(select(Alcada).where(
        Alcada.tenant_id == tenant_id, Alcada.id_usuario == usuario_id,
        Alcada.excluido.is_(False)))).scalars().all()

    def _compat(a: Alcada) -> bool:
        return (
            (a.id_natureza is None or a.id_natureza == id_natureza)
            and (a.id_fonte is None or a.id_fonte == id_fonte)
            and (a.id_unidade is None or a.id_unidade == id_unidade)
            and a.tipo_despesa is None
        )

    def _especificidade(a: Alcada) -> int:
        return sum(x is not None for x in (a.id_natureza, a.id_fonte, a.id_unidade))

    candidatas = [a for a in alcadas if _compat(a)]
    if not candidatas:
        raise PagamentoDebitoError("Usuário sem alçada cadastrada para autorizar este débito.",
                                   status.HTTP_403_FORBIDDEN)
    melhor = max(candidatas, key=lambda a: (_especificidade(a), a.valor_maximo))
    return melhor.valor_maximo


async def _proximo_numero_op(db, *, tenant_id: int) -> str:
    ano = _utcnow().year
    prefixo = f"OP-{ano}-"
    ultimo = (await db.execute(select(func.max(OrdemPagamento.numero)).where(
        OrdemPagamento.tenant_id == tenant_id,
        OrdemPagamento.numero.like(f"{prefixo}%")))).scalar_one_or_none()
    seq = int(ultimo.rsplit("-", 1)[1]) + 1 if ultimo else 1
    return f"{prefixo}{seq:04d}"


async def _obter_conta_pagadora(db, *, tenant_id: int, conta_id: int) -> ContaBancaria:
    c = (await db.execute(select(ContaBancaria).where(
        ContaBancaria.id == conta_id, ContaBancaria.tenant_id == tenant_id,
        ContaBancaria.excluido.is_(False)))).scalar_one_or_none()
    if c is None:
        raise PagamentoDebitoError("Conta pagadora não encontrada.", status.HTTP_404_NOT_FOUND)
    if not c.ativa:
        raise PagamentoDebitoError(
            f"Conta pagadora {conta_id} não está ativa.", status.HTTP_422_UNPROCESSABLE_ENTITY)
    if c.modo_movimentacao != "PAGA":
        raise PagamentoDebitoError(
            f"Conta {conta_id} não admite pagamento (modo '{c.modo_movimentacao}').",
            status.HTTP_422_UNPROCESSABLE_ENTITY)
    return c


async def autorizar_debito(db: AsyncSession, *, tenant_id: int, debito_id: int,
                           usuario_id: int, lock_version: int, id_conta_pagadora: int,
                           permitir_saldo_insuficiente: bool = False,
                           justificativa_excecao: str | None = None,
                           ip: str | None = None) -> Debito:
    """Autoridade aprova UM débito a partir do detalhe — um lote de um.

    Existe para que haja uma porta só. Até 2026-10-10 o detalhe chamava
    `pagamentos_debitos.autoridade_aprovar`, que levava o débito a AUTORIZADA
    sem conta pagadora, sem ordem de pagamento e sem conferir alçada, saldo,
    empenho ou situação do fornecedor. O débito ficava autorizado e impagável,
    e `autorizar_lote` já não o aceitava (só parte de AGUARDANDO_AUTORIDADE).

    Tudo o que decide está em `autorizar_lote`; aqui só se confere a versão
    otimista, que a tela de lote não usa."""
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id, for_update=True)
    assert_lock_version(d, esperado=lock_version)
    await autorizar_lote(
        db, tenant_id=tenant_id, usuario_id=usuario_id, ip=ip,
        grupos=[GrupoAutorizacaoIn(
            id_fonte=d.id_fonte_recursos, id_conta_pagadora=id_conta_pagadora,
            debito_ids=[d.id], permitir_saldo_insuficiente=permitir_saldo_insuficiente,
            justificativa_excecao=justificativa_excecao)])
    await db.refresh(d)
    return d


async def autorizar_lote(db: AsyncSession, *, tenant_id: int, usuario_id: int,
                         grupos: list[GrupoAutorizacaoIn], ip: str | None = None) -> list[OrdemPagamento]:
    """Autoriza por grupo {fonte, conta_pagadora, débitos} — v2.0 (RF-AUT-02..15).
    All-or-nothing sobre TODOS os grupos: valida tudo (fonte↔conta, segregação,
    alçada, saldo projetado) antes de gravar conta pagadora / criar qualquer OP.
    A conta pagadora é escolhida aqui e gravada imutável em debito.id_conta_pagadora."""
    if not grupos:
        raise PagamentoDebitoError("Nenhum grupo informado para autorização.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)

    # 1) valida cada grupo e coleta os débitos; acumula necessidade por conta pagadora.
    grupos_val: list[tuple[GrupoAutorizacaoIn, ContaBancaria, list[Debito], Decimal]] = []
    necessidade_por_conta: dict[int, Decimal] = {}
    # RN-15: justificativa da exceção de saldo insuficiente, por conta (se autorizada).
    excecao_por_conta: dict[int, str] = {}
    vistos: set[int] = set()
    for g in grupos:
        conta = await _obter_conta_pagadora(db, tenant_id=tenant_id, conta_id=g.id_conta_pagadora)
        if g.permitir_saldo_insuficiente:
            if not (g.justificativa_excecao or "").strip():
                raise PagamentoDebitoError(
                    "Exceção de saldo insuficiente exige justificativa (RN-15).",
                    status.HTTP_422_UNPROCESSABLE_ENTITY)
            excecao_por_conta[conta.id] = g.justificativa_excecao.strip()
        if conta.id_fonte_recursos != g.id_fonte:
            raise PagamentoDebitoError(
                f"Conta pagadora {conta.id} não pertence à fonte {g.id_fonte} (RN-06).",
                status.HTTP_422_UNPROCESSABLE_ENTITY)
        debitos: list[Debito] = []
        for did in g.debito_ids:
            if did in vistos:
                raise PagamentoDebitoError(
                    f"Débito {did} informado em mais de um grupo.", status.HTTP_409_CONFLICT)
            vistos.add(did)
            d = await obter_debito(db, tenant_id=tenant_id, debito_id=did, for_update=True)
            if d.situacao_tramitacao != est.AGUARDANDO_AUTORIDADE:
                raise PagamentoDebitoError(
                    f"Débito {did} não está aguardando autorização "
                    f"(está em '{d.situacao_tramitacao}').",
                    status.HTTP_409_CONFLICT)
            if d.id_fonte_recursos != g.id_fonte:
                raise PagamentoDebitoError(
                    f"Débito {did} não pertence à fonte {g.id_fonte} do grupo (RF-AUT-15).",
                    status.HTTP_422_UNPROCESSABLE_ENTITY)
            if not (d.numero_ne or "").strip():
                raise PagamentoDebitoError(
                    f"Débito {did} não pode ser autorizado sem número de empenho (RN-01).",
                    status.HTTP_422_UNPROCESSABLE_ENTITY)
            if not d.liquidacao_confirmada:
                raise PagamentoDebitoError(
                    f"Débito {did} não pode ser autorizado sem liquidação confirmada (RN-01).",
                    status.HTTP_422_UNPROCESSABLE_ENTITY)
            forn = await cad.obter_fornecedor(db, tenant_id=tenant_id, fornecedor_id=d.id_fornecedor)
            if forn.situacao_cadastral == "IRREGULAR":
                raise PagamentoDebitoError(
                    f"Fornecedor do débito {did} está IRREGULAR — pagamento bloqueado (RF-VAL-03).",
                    status.HTTP_422_UNPROCESSABLE_ENTITY)
            if usuario_id == d.id_usuario_solicitante:
                raise PagamentoDebitoError(
                    f"Segregação de funções: o solicitante do débito {did} não pode autorizá-lo.",
                    status.HTTP_403_FORBIDDEN)
            if usuario_id in await validadores_do_debito(db, tenant_id=tenant_id, debito_id=did):
                raise PagamentoDebitoError(
                    f"Segregação de funções: quem validou o débito {did} não pode autorizá-lo.",
                    status.HTTP_403_FORBIDDEN)
            id_unidade = None
            if d.id_contrato is not None:  # órgão/unidade da despesa via contrato (RF-CAD-06)
                contrato = await cad.obter_contrato(db, tenant_id=tenant_id, contrato_id=d.id_contrato)
                id_unidade = contrato.id_unidade
            limite = await _alcada_do_usuario(db, tenant_id=tenant_id, usuario_id=usuario_id,
                                              id_natureza=d.id_natureza, id_fonte=d.id_fonte_recursos,
                                              id_unidade=id_unidade)
            if d.valor_total > limite:
                raise PagamentoDebitoError(
                    f"Débito {did} (R$ {d.valor_total}) excede a alçada do autorizador (R$ {limite}).",
                    status.HTTP_403_FORBIDDEN)
            debitos.append(d)
        total = sum((d.valor_total for d in debitos), Decimal("0"))
        necessidade_por_conta[conta.id] = necessidade_por_conta.get(conta.id, Decimal("0")) + total
        grupos_val.append((g, conta, debitos, total))

    # 2) saldo disponível projetado de cada conta pagadora cobre o Σ que ela receberá.
    #    RN-15: se a autoridade autorizou expressamente a exceção (com justificativa),
    #    o bloqueio é dispensado e a exceção fica registrada no histórico.
    disponivel_corrente: dict[int, Decimal] = {}
    for conta_id, necessario in necessidade_por_conta.items():
        saldo = await caixa.saldo_conta(db, tenant_id=tenant_id, conta_id=conta_id)
        disponivel_corrente[conta_id] = saldo.disponivel
        if saldo.disponivel < necessario and conta_id not in excecao_por_conta:
            raise PagamentoDebitoError(
                f"Saldo disponível insuficiente na conta {conta_id}: "
                f"disponível R$ {saldo.disponivel}, necessário R$ {necessario}.",
                status.HTTP_422_UNPROCESSABLE_ENTITY)

    # 3) grava: uma OP por grupo, reserva na conta pagadora escolhida (imutável).
    ordens: list[OrdemPagamento] = []
    for g, conta, debitos, total in grupos_val:
        # RF-AUT-16: saldo antes e projetado após esta reserva (sequencial por conta).
        antes = disponivel_corrente[conta.id]
        apos = antes - total
        disponivel_corrente[conta.id] = apos
        op = OrdemPagamento(tenant_id=tenant_id,
                            numero=await _proximo_numero_op(db, tenant_id=tenant_id),
                            id_usuario_autorizador=usuario_id,
                            id_conta_pagadora=conta.id, valor_reservado=total,
                            saldo_antes=antes, saldo_projetado_apos=apos,
                            valor_total=total, ip_origem=ip, criado_em=_utcnow())
        db.add(op); await db.flush()
        justificativa = f"OP {op.numero}"
        if conta.id in excecao_por_conta:
            # Coluna E texto, desde a migration 0091. A coluna é o que o
            # relatório de exceções consulta; o texto continua porque
            # `debito_historico` é registro histórico — quem lê a trilha tem de
            # ver a mesma justificativa de sempre, inclusive nas linhas
            # anteriores à coluna.
            op.excecao_saldo = True
            op.justificativa_excecao = excecao_por_conta[conta.id]
            justificativa += f" — EXCEÇÃO DE SALDO (RN-15): {excecao_por_conta[conta.id]}"
        for d in debitos:
            d.id_conta_pagadora = conta.id
            db.add(OrdemPagamentoDebito(tenant_id=tenant_id, id_ordem=op.id, id_debito=d.id))
            # A dimensão fila NÃO muda nesta linha (ruling do review, Task 4):
            # `reavaliar_debito`, logo abaixo, é quem grava o rótulo real —
            # senão AUTORIZADO carrega ELEGIVEL mesmo quando a conta escolhida
            # não tem disponível, e o caminho feliz duplica a transição.
            _registrar_transicao(db, debito=d, acao="AUTORIZADO",
                                 tramitacao=est.AUTORIZADA,
                                 usuario_id=usuario_id, justificativa=justificativa[:255], ip=ip)
            d.atualizado_em = _utcnow()
        for d in debitos:
            await cron.reavaliar_debito(db, tenant_id=tenant_id, debito_id=d.id, usuario_id=usuario_id)
        ordens.append(op)
        # Trilha de auditoria (aprimora_py.audit_log), na MESMA transação: o
        # ato e o registro de quem o praticou entram ou saem juntos. O
        # `debito_historico` conta a história de cada débito; esta linha é a
        # que responde "quem ordenou qual pagamento" sem varrer débito a débito.
        await audit.log(
            db, tenant_id=tenant_id, id_usuario=usuario_id,
            acao="pagamento.autorizado", entidade="ordem_pagamento", id_entidade=op.id,
            payload={"numero": op.numero, "id_conta_pagadora": conta.id,
                     "valor_total": str(total), "debito_ids": [d.id for d in debitos],
                     "excecao_saldo": conta.id in excecao_por_conta})
    await db.commit()
    for op in ordens:
        await db.refresh(op)
    return ordens


async def listar_ordens(db: AsyncSession, *, tenant_id: int) -> list[OrdemPagamento]:
    return list((await db.execute(select(OrdemPagamento).where(
        OrdemPagamento.tenant_id == tenant_id)
        .order_by(OrdemPagamento.id.desc()))).scalars().all())


async def obter_ordem(db: AsyncSession, *, tenant_id: int, ordem_id: int) -> OrdemPagamento:
    op = (await db.execute(select(OrdemPagamento).where(
        OrdemPagamento.id == ordem_id,
        OrdemPagamento.tenant_id == tenant_id))).scalar_one_or_none()
    if op is None:
        raise PagamentoDebitoError("Ordem de pagamento não encontrada", status.HTTP_404_NOT_FOUND)
    return op


async def debitos_da_ordem(db: AsyncSession, *, tenant_id: int, ordem_id: int) -> list[Debito]:
    return list((await db.execute(select(Debito)
        .join(OrdemPagamentoDebito, OrdemPagamentoDebito.id_debito == Debito.id)
        .where(OrdemPagamentoDebito.tenant_id == tenant_id,
               OrdemPagamentoDebito.id_ordem == ordem_id)
        .order_by(Debito.id))).scalars().all())


async def obter_parcela(db: AsyncSession, *, tenant_id: int, parcela_id: int) -> Parcela:
    p = (await db.execute(select(Parcela).where(Parcela.id == parcela_id,
        Parcela.tenant_id == tenant_id, Parcela.excluido.is_(False)).with_for_update())
        ).scalar_one_or_none()
    if p is None:
        raise PagamentoDebitoError("Parcela não encontrada", status.HTTP_404_NOT_FOUND)
    return p


async def liberar_parcelas(db: AsyncSession, *, tenant_id: int, usuario_id: int,
                           parcela_ids: list[int], data_prevista: date | None = None,
                           ip: str | None = None) -> list[Parcela]:
    """Liberação de pagamento (2º ato do rito): parcela A_PAGAR de débito
    AUTORIZADO|PAGO_PARCIAL → LIBERADA. Lote all-or-nothing: valida (com lock)
    TODAS as parcelas e débitos antes de mudar qualquer status. Histórico: uma
    ação LIBERADO por débito envolvido, agrupando os números das parcelas.

    A guarda de ordem cronológica (F3, Task 5) é checada DÉBITO A DÉBITO, na
    ordem de primeira aparição no lote, intercalada com a escrita (com
    `flush` logo depois de cada um) — não antes de tudo, como as demais
    validações. É isso que faz a vez de um débito anterior do MESMO lote já
    contar como cumprida para o próximo (FIX WAVE F3, item 2, teste b:
    liberar o 1º e o 2º da fila numa chamada só). Se algum débito do meio do
    lote furar a ordem, nada fica gravado — nunca há `commit` até o fim, e a
    sessão desfaz o que foi `flush`ado (mesma atomicidade de antes)."""
    parcelas_por_id: dict[int, Parcela] = {}
    debitos_por_id: dict[int, Debito] = {}
    ordem_debitos: list[int] = []
    for pid in parcela_ids:
        p = await obter_parcela(db, tenant_id=tenant_id, parcela_id=pid)
        parcelas_por_id[pid] = p
        d = debitos_por_id.get(p.id_debito)
        if d is None:
            d = await obter_debito(db, tenant_id=tenant_id, debito_id=p.id_debito, for_update=True)
            debitos_por_id[d.id] = d
            ordem_debitos.append(d.id)
        # "Tem reserva" é sobre a dimensão PAGAMENTO, não FILA — a fila pode
        # estar BLOQUEADA/EXCECAO_AUTORIZADA/AGUARDANDO_DISPONIBILIDADE sem
        # que a reserva na conta pagadora deixe de existir; só PAGA consome a
        # reserva de verdade (mesmo domínio do ST_PAGO/ST_CONCILIADO ausentes
        # de COM_RESERVA no legado).
        tem_reserva = (d.situacao_tramitacao == est.AUTORIZADA
                      and d.situacao_pagamento not in (est.PAGA, est.CONCILIADA))
        if not tem_reserva:
            raise PagamentoDebitoError(
                f"Débito {d.id} não autorizado para liberação de pagamento "
                f"(tramitação '{d.situacao_tramitacao}').",
                status.HTTP_409_CONFLICT)
        if p.status != "A_PAGAR":
            raise PagamentoDebitoError(
                f"Parcela {pid} não está a pagar (está '{p.status}').", status.HTTP_409_CONFLICT)

    numeros_por_debito: dict[int, list[int]] = {}
    for pid in parcela_ids:
        p = parcelas_por_id[pid]
        numeros_por_debito.setdefault(p.id_debito, []).append(p.numero)

    for d_id in ordem_debitos:
        d = debitos_por_id[d_id]
        await cron.assert_ordem_respeitada(db, tenant_id=tenant_id, debito_id=d.id)
        for pid in parcela_ids:
            p = parcelas_por_id[pid]
            if p.id_debito != d_id:
                continue
            p.status = "LIBERADA"; p.data_liberacao = hoje_brasilia()
            p.id_usuario_liberacao = usuario_id; p.data_prevista_pagamento = data_prevista
            p.atualizado_em = _utcnow()

        justificativa = f"Parcelas {', '.join(str(n) for n in sorted(numeros_por_debito[d_id]))}"
        if d.situacao_pagamento in (est.NAO_INICIADA, est.ESTORNADA):  # entra na tesouraria
            _registrar_transicao(db, debito=d, acao="ENVIADO_TESOURARIA",
                                 pagamento=est.PROGRAMADA,
                                 usuario_id=usuario_id, justificativa=justificativa, ip=ip)
        else:  # já em tesouraria: apenas registra a liberação adicional
            status_atual = est.status_legado(d.situacao_tramitacao, d.situacao_fila,
                                             d.situacao_pagamento)
            db.add(DebitoHistorico(tenant_id=tenant_id, id_debito=d.id, status_anterior=status_atual,
                                   status_novo=status_atual, acao="LIBERADO", justificativa=justificativa,
                                   id_usuario=usuario_id, ip_origem=ip, criado_em=_utcnow()))
        d.atualizado_em = _utcnow()
        # Torna a liberação deste débito visível para a guarda do PRÓXIMO
        # débito do lote, dentro da mesma transação (ver docstring).
        await db.flush()

    await audit.log(
        db, tenant_id=tenant_id, id_usuario=usuario_id,
        acao="pagamento.parcelas_liberadas", entidade="parcela", id_entidade=None,
        payload={"parcela_ids": sorted(parcela_ids),
                 "debito_ids": sorted({parcelas_por_id[pid].id_debito for pid in parcela_ids})})
    await db.commit()
    for pid in parcela_ids:
        await db.refresh(parcelas_por_id[pid])
    return [parcelas_por_id[pid] for pid in parcela_ids]


async def revogar_liberacao(db: AsyncSession, *, tenant_id: int, usuario_id: int, parcela_id: int,
                            justificativa: str, ip: str | None = None) -> Parcela:
    """Reverte a liberação: LIBERADA → A_PAGAR, limpa os campos de liberação.
    Histórico do débito: ação LIBERACAO_REVOGADA."""
    p = await obter_parcela(db, tenant_id=tenant_id, parcela_id=parcela_id)
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=p.id_debito, for_update=True)
    if p.status != "LIBERADA":
        raise PagamentoDebitoError(f"Parcela não está liberada (está '{p.status}').",
                                   status.HTTP_409_CONFLICT)
    p.status = "A_PAGAR"; p.data_liberacao = None
    p.id_usuario_liberacao = None; p.data_prevista_pagamento = None
    p.atualizado_em = _utcnow()
    status_atual = est.status_legado(d.situacao_tramitacao, d.situacao_fila, d.situacao_pagamento)
    db.add(DebitoHistorico(tenant_id=tenant_id, id_debito=d.id, status_anterior=status_atual,
                           status_novo=status_atual, acao="LIBERACAO_REVOGADA", justificativa=justificativa,
                           id_usuario=usuario_id, ip_origem=ip, criado_em=_utcnow()))
    # sem parcelas liberadas e nada pago → volta da tesouraria para AUTORIZADO
    todas = await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id)
    if (d.situacao_pagamento == est.PROGRAMADA
            and not any(x.status in ("LIBERADA", "PAGA") for x in todas)):
        _registrar_transicao(db, debito=d, acao="REVOGADO",
                             tramitacao=est.AUTORIZADA, pagamento=est.NAO_INICIADA,
                             usuario_id=usuario_id, justificativa="Todas as liberações revogadas", ip=ip)
    await audit.log(
        db, tenant_id=tenant_id, id_usuario=usuario_id,
        acao="pagamento.liberacao_revogada", entidade="parcela", id_entidade=p.id,
        payload={"id_debito": d.id, "numero": p.numero, "valor": str(p.valor),
                 "justificativa": justificativa})
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(p)
    return p


async def pagar_parcela(db: AsyncSession, *, tenant_id: int, usuario_id: int, parcela_id: int,
                        forma_pagamento: str, data_pagamento: date | None = None,
                        ip: str | None = None) -> Parcela:
    """Atômico: movimentação SAIDA/PAGAMENTO + parcela PAGA + status do débito, num commit."""
    p = await obter_parcela(db, tenant_id=tenant_id, parcela_id=parcela_id)
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=p.id_debito, for_update=True)
    # Guarda de ordem cronológica (F3, Task 5) — no início, antes de qualquer
    # escrita.
    await cron.assert_ordem_respeitada(db, tenant_id=tenant_id, debito_id=d.id)
    if d.situacao_pagamento not in _EM_TESOURARIA:
        raise PagamentoDebitoError(
            f"Débito não está na tesouraria para pagamento "
            f"(pagamento '{d.situacao_pagamento}').",
            status.HTTP_409_CONFLICT)
    if p.status != "LIBERADA":
        raise PagamentoDebitoError(
            f"Parcela não liberada para pagamento (está '{p.status}').", status.HTTP_409_CONFLICT)
    # O lote (F4) não muda `Parcela.status` — ela continua LIBERADA até o
    # retorno do banco. Pagar aqui uma parcela que está num lote ativo gerava
    # uma SAIDA agora e outra no `processar_retorno`: saldo descontado em dobro.
    # "Ativo" = qualquer vínculo que não seja FALHOU (cancelar apaga o vínculo),
    # o mesmo critério de `pagamentos_lotes._validar_parcelas_para_lote`.
    em_lote = (await db.execute(select(LotePagamentoParcela.id).where(
        LotePagamentoParcela.tenant_id == tenant_id, LotePagamentoParcela.id_parcela == p.id,
        LotePagamentoParcela.situacao != "FALHOU"))).scalar_one_or_none()
    if em_lote is not None:
        raise PagamentoDebitoError(
            "Parcela está num lote de pagamento ativo — o pagamento sai pelo retorno do "
            "lote, não pelo pagamento avulso.", status.HTTP_409_CONFLICT)
    # Mesma segregação que `enviar_lote` exige: sem ela o avulso, com a mesma
    # permissão `pagamento_pagar`, era um desvio trivial da regra do lote.
    assert_segregacao(d, usuario_id=usuario_id, ato="PAGAR")
    quando = data_pagamento or hoje_brasilia()
    if d.id_conta_pagadora is None:
        raise PagamentoDebitoError(
            "Débito sem conta pagadora definida (não autorizado corretamente).",
            status.HTTP_409_CONFLICT)
    mov = MovimentacaoConta(tenant_id=tenant_id, id_conta=d.id_conta_pagadora, tipo="SAIDA",
                            valor=p.valor, origem="PAGAMENTO", id_debito=d.id, id_parcela=p.id,
                            data=quando, id_usuario=usuario_id,
                            descricao=f"Pagamento parcela {p.numero} — débito #{d.id}"[:255],
                            criado_em=_utcnow())
    db.add(mov); await db.flush()
    p.status = "PAGA"; p.data_pagamento = quando
    p.forma_pagamento = forma_pagamento; p.id_movimentacao = mov.id; p.atualizado_em = _utcnow()
    todas = await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id)
    pendentes = [x for x in todas if x.id != p.id and x.status == "A_PAGAR"]
    integral = not pendentes
    fila_destino = est.CONCLUIDA if integral else d.situacao_fila
    _registrar_transicao(db, debito=d, acao="PAGO", usuario_id=usuario_id,
                         pagamento=est.PAGA if integral else est.PAGA_PARCIAL,
                         fila=fila_destino,
                         justificativa=f"Parcela {p.numero} — {forma_pagamento}", ip=ip)
    if integral:
        # CONCLUIDA não é rótulo que `avaliar_elegibilidade` produz — quem
        # espelha isso na fila é o pagamento, não a reavaliação (Task 4).
        await cron.concluir_na_fila(db, tenant_id=tenant_id, id_debito=d.id)
    elif d.id_conta_pagadora is not None:
        # Pagar consome comprometido e saldo bancário juntos — o disponível
        # de outros débitos da MESMA conta pode ter mudado.
        await cron.reavaliar_por_conta(db, tenant_id=tenant_id, conta_id=d.id_conta_pagadora)
    await audit.log(
        db, tenant_id=tenant_id, id_usuario=usuario_id,
        acao="pagamento.parcela_paga", entidade="parcela", id_entidade=p.id,
        payload={"id_debito": d.id, "numero": p.numero, "valor": str(p.valor),
                 "forma_pagamento": p.forma_pagamento,
                 "data_pagamento": p.data_pagamento.isoformat() if p.data_pagamento else None,
                 "id_conta_pagadora": d.id_conta_pagadora, "id_movimentacao": p.id_movimentacao})
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(p)
    return p


async def marcar_em_processamento(db: AsyncSession, *, tenant_id: int, usuario_id: int,
                                  debito_id: int, ip: str | None = None) -> Debito:
    """Tesouraria marca o pagamento como despachado ao banco, aguardando confirmação
    (ENVIADO_TESOURARIA → EM_PROCESSAMENTO). Etapa opcional antes de dar baixa."""
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id, for_update=True)
    if d.situacao_pagamento != est.PROGRAMADA:
        raise PagamentoDebitoError(
            f"Débito não está pronto para processamento "
            f"(pagamento '{d.situacao_pagamento}').",
            status.HTTP_409_CONFLICT)
    _registrar_transicao(db, debito=d, acao="PROCESSANDO",
                         pagamento=est.EM_PROCESSAMENTO,
                         usuario_id=usuario_id, justificativa="Pagamento em processamento", ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def estornar_parcela(db: AsyncSession, *, tenant_id: int, usuario_id: int, parcela_id: int,
                           justificativa: str, ip: str | None = None) -> Parcela:
    p = await obter_parcela(db, tenant_id=tenant_id, parcela_id=parcela_id)
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=p.id_debito, for_update=True)
    if p.status != "PAGA":
        raise PagamentoDebitoError("Só parcelas pagas podem ser estornadas.", status.HTTP_409_CONFLICT)
    mov = MovimentacaoConta(tenant_id=tenant_id, id_conta=d.id_conta_pagadora, tipo="ENTRADA",
                            valor=p.valor, origem="ESTORNO", id_debito=d.id, id_parcela=p.id,
                            data=hoje_brasilia(), id_usuario=usuario_id,
                            descricao=f"Estorno parcela {p.numero} — débito #{d.id}: {justificativa}"[:255],
                            criado_em=_utcnow())
    db.add(mov)
    p.status = "A_PAGAR"; p.data_pagamento = None
    p.forma_pagamento = None; p.id_movimentacao = None
    p.data_liberacao = None; p.id_usuario_liberacao = None; p.data_prevista_pagamento = None
    p.atualizado_em = _utcnow()
    todas = await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id)
    alguma_paga = any(x.id != p.id and x.status == "PAGA" for x in todas)
    # nenhuma parcela paga restante → pagamento integralmente revertido (ESTORNADO)
    pagamento_estado = est.ESTORNADA if not alguma_paga else est.PAGA_PARCIAL
    _registrar_transicao(db, debito=d, acao="ESTORNADO", usuario_id=usuario_id,
                         pagamento=pagamento_estado,
                         justificativa=justificativa, ip=ip)
    # Reversão pode "reviver" o débito na fila cronológica: se ele tinha
    # posição CONCLUIDA (pagamento integral), a reavaliação normal faz no-op
    # em terminal — este é o caso deliberado que precisa reabrir (FIX WAVE
    # F3, item 1). Sem isso a fila mentia que o débito havia terminado e
    # parava de preterir quem está atrás dele na mesma chave.
    await cron.reavaliar_debito(db, tenant_id=tenant_id, debito_id=d.id,
                                usuario_id=usuario_id, reabrir_terminal=True)
    if d.id_conta_pagadora is not None:
        # Estorno devolve saldo à conta — pode reabilitar outros débitos que
        # estavam AGUARDANDO_DISPONIBILIDADE ali.
        await cron.reavaliar_por_conta(db, tenant_id=tenant_id, conta_id=d.id_conta_pagadora)
    await audit.log(
        db, tenant_id=tenant_id, id_usuario=usuario_id,
        acao="pagamento.parcela_estornada", entidade="parcela", id_entidade=p.id,
        payload={"id_debito": d.id, "numero": p.numero, "valor": str(p.valor),
                 "id_conta_pagadora": d.id_conta_pagadora, "justificativa": justificativa})
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(p)
    return p
