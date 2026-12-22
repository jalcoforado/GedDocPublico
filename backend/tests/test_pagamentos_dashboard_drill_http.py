"""Drill-down dos números da aba Indicadores (`/pagamentos/dashboard/drill/*`, SI-85).

O que importa: a lista de cada drill soma EXATAMENTE o número que o painel
mostra — cartões de parcela, de despesa, de pagamento, o total do recorte, as
barras do fluxo mensal e o comprometido de cada conta.

Pela porta HTTP e com usuário COMUM (auditor, só leitura): o bypass de
super-usuário não exercita o gate de leitura.
"""
from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.services import pagamentos_debitos as svc
from tests.test_pagamentos_f3_elegibilidade import (
    _base, _debito_ate_autoridade, _debito_autorizado_em_lote, _novo_usuario,
    _payload_debito, _provisionar, _sm,
)
from tests.test_pagamentos_f4_retencao import _cleanup, _get, _usuario_com

DASH = "/api/v2/pagamentos/dashboard"
DRILL = f"{DASH}/drill"


async def _limpar(engine, tenant_id: int) -> None:
    async with _sm(engine)() as s:
        await s.execute(text("DELETE FROM pagamentos.alcada WHERE tenant_id=:t"), {"t": tenant_id})
        await s.commit()
    await _cleanup(engine, tenant_id)


def _soma(itens) -> Decimal:
    return sum((Decimal(i["valor"]) for i in itens), Decimal("0"))


@pytest.mark.asyncio
async def test_http_cada_drill_do_painel_soma_o_numero_que_ele_explica(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        vencida, conta_a = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")
        a_vencer, conta_b = await _debito_autorizado_em_lote(admin_engine, t.id, valor="300.00")
        forn, nat, fonte, conta, unidade = await _base(admin_engine, t.id)
        autor = await _novo_usuario(admin_engine, t.id, f"sol{uuid.uuid4().hex[:6]}")
        async with _sm(admin_engine)() as s:
            no_gestor = await svc.criar_debito(
                s, tenant_id=t.id, usuario_id=autor,
                payload=_payload_debito(forn, nat, fonte, conta, unidade, valor="250.00"))
            no_gestor = await svc.enviar_para_gestor(
                s, tenant_id=t.id, debito_id=no_gestor.id, usuario_id=autor,
                lock_version=no_gestor.lock_version)
        a_autorizar, _aut = await _debito_ate_autoridade(
            admin_engine, t.id, forn, nat, fonte, conta, unidade, valor="700.00")
        async with _sm(admin_engine)() as s:
            # A parcela do 2º autorizado vence daqui a 10 dias: "A vencer 30 dias".
            await s.execute(text(
                "UPDATE pagamentos.parcela SET vencimento = current_date + 10 "
                "WHERE tenant_id=:t AND id_debito=:d"), {"t": t.id, "d": a_vencer.id})
            # Um pagamento e um aporte neste mês, direto no caixa.
            for tipo, origem, valor, id_debito in (("SAIDA", "PAGAMENTO", "120.00", vencida.id),
                                                   ("ENTRADA", "APORTE", "5000.00", None)):
                await s.execute(text("""
                    INSERT INTO pagamentos.movimentacao_conta
                        (tenant_id, id_conta, tipo, valor, origem, id_debito, data, criado_em, excluido)
                    VALUES (:t, :c, :tipo, :v, :o, :d, current_date, now(), false)"""),
                    {"t": t.id, "c": conta_a.id, "tipo": tipo, "v": valor, "o": origem, "d": id_debito})
            await s.commit()

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r.json()

        painel = await get(DASH)
        k = painel["kpis"]

        # Saldo total e Disponível: as contas ativas, linha a linha.
        contas = (await get(f"{DRILL}/contas"))["itens"]
        assert sum(Decimal(c["saldo_atual"]) for c in contas) == Decimal(k["saldo_total"])
        assert sum(Decimal(c["disponivel"]) for c in contas) == Decimal(k["disponivel_total"])
        assert {conta_a.id, conta_b.id} <= {c["id_conta"] for c in contas}

        # Cartões de parcela.
        for tipo, campo in (("comprometido", "comprometido_total"), ("a_vencer_30d", "a_pagar_30d"),
                            ("vencidas", "vencidas_valor")):
            itens = (await get(f"{DRILL}/parcelas/{tipo}"))["itens"]
            assert _soma(itens) == Decimal(k[campo]), tipo
        vencidas = (await get(f"{DRILL}/parcelas/vencidas"))["itens"]
        assert len(vencidas) == k["vencidas_qtd"]
        assert [i["id_debito"] for i in vencidas] == [vencida.id]
        assert [i["id_debito"] for i in (await get(f"{DRILL}/parcelas/a_vencer_30d"))["itens"]] == [a_vencer.id]

        # Comprometido de cada conta da "Disponibilidade por conta".
        for c in painel["disponibilidade_contas"]:
            itens = (await get(f"{DRILL}/parcelas/comprometido?conta={c['id_conta']}"))["itens"]
            assert _soma(itens) == Decimal(c["comprometido"]), c["nome"]
        itens_b = (await get(f"{DRILL}/parcelas/comprometido?conta={conta_b.id}"))["itens"]
        assert [i["id_debito"] for i in itens_b] == [a_vencer.id]

        # Cartões de despesa.
        aprov = (await get(f"{DRILL}/despesas/aguardando_aprovacao"))["itens"]
        assert len(aprov) == k["aguardando_aprovacao_qtd"]
        assert [i["id_debito"] for i in aprov] == [no_gestor.id]
        autor_ = (await get(f"{DRILL}/despesas/aguardando_autorizacao"))["itens"]
        assert [i["id_debito"] for i in autor_] == [a_autorizar.id]

        # Pagamentos: o cartão do mês e o total do período (com e sem recorte).
        mes = await get(f"{DRILL}/pago-no-mes")
        assert _soma(mes["itens"]) == Decimal(k["pago_no_mes"]) == Decimal("120.00")
        [pag] = mes["itens"]
        assert pag["id_debito"] == vencida.id and pag["nome_fornecedor"] and pag["nome_conta"]
        periodo = await get(f"{DRILL}/pago-no-periodo?meses=6")
        assert _soma(periodo["itens"]) == Decimal((await get(f"{DASH}?meses=6"))["total_filtrado"])
        recorte = f"meses=6&fornecedor={vencida.id_fornecedor}"
        com_recorte = await get(f"{DRILL}/pago-no-periodo?{recorte}")
        assert _soma(com_recorte["itens"]) == Decimal((await get(f"{DASH}?{recorte}"))["total_filtrado"])
        outro = f"meses=6&fornecedor={no_gestor.id_fornecedor}"
        assert (await get(f"{DRILL}/pago-no-periodo?{outro}"))["itens"] == []

        # Fluxo de caixa mensal: cada barra de cada mês.
        fluxo = (await get(f"{DASH}?meses=3"))["fluxo_mensal"]
        for m in fluxo:
            for tipo, campo in (("ENTRADA", "entradas"), ("SAIDA", "saidas")):
                itens = (await get(f"{DRILL}/fluxo/{m['mes']}/{tipo}?meses=3"))["itens"]
                assert _soma(itens) == Decimal(m[campo]), (m["mes"], tipo)

        for ruim, esperado in ((f"{DRILL}/parcelas/outra", 404), (f"{DRILL}/despesas/outra", 404),
                               (f"{DRILL}/parcelas/vencidas?conta={conta_a.id}", 404),
                               (f"{DRILL}/fluxo/2026-12/OUTRO", 404),
                               (f"{DRILL}/fluxo/dezembro/SAIDA", 422)):
            r = await _get(admin_engine, t.id, t.slug, auditor, ruim)
            assert r.status_code == esperado, (ruim, r.status_code)
    finally:
        await _limpar(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_drill_do_painel_exige_permissao_de_leitura(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        sem_despesa = await _usuario_com(admin_engine, t.id, ["processo"])
        for caminho in ("contas", "parcelas/vencidas", "despesas/aguardando_aprovacao", "pago-no-mes",
                        "pago-no-periodo", "fluxo/2026-12/SAIDA"):
            r = await _get(admin_engine, t.id, t.slug, sem_despesa, f"{DRILL}/{caminho}")
            assert r.status_code == 403, (caminho, r.text)
    finally:
        await _limpar(admin_engine, t.id)
