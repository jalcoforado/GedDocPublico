"""Fluxo de caixa mensal com a secretaria (SI-107).

Decisão do usuário (2026-12-20): com `?unidade=`, o fluxo de caixa recorta
SÓ as saídas — ficam os pagamentos das despesas daquela secretaria. As
entradas seguem consolidadas (dinheiro que entra na conta não tem
secretaria), e a saída sem despesa (tarifa, ajuste) sai do recorte.

O que importa:

- a barra de saídas do mês com a secretaria é só o que é dela;
- a barra de entradas não muda com a secretaria;
- o drill de cada barra, com a secretaria, soma a barra filtrada;
- as secretarias mais a saída sem despesa somam a barra sem filtro.

Pela porta HTTP e com usuário COMUM (auditor, só leitura).
"""
from __future__ import annotations

from decimal import Decimal

import pytest
from sqlalchemy import select, text

from app.models import Debito
from tests.test_pagamentos_dashboard_drill_http import _limpar, _soma
from tests.test_pagamentos_f3_elegibilidade import _debito_autorizado_em_lote, _provisionar, _sm
from tests.test_pagamentos_f4_retencao import _get, _usuario_com

DASH = "/api/v2/pagamentos/dashboard"
DRILL = f"{DASH}/drill/fluxo"


@pytest.mark.asyncio
async def test_http_secretaria_recorta_so_as_saidas_do_fluxo(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        da_a, conta = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")
        da_b, _conta_b = await _debito_autorizado_em_lote(admin_engine, t.id, valor="300.00")
        async with _sm(admin_engine)() as s:
            sec = dict((await s.execute(select(Debito.id, Debito.id_unidade).where(
                Debito.id.in_((da_a.id, da_b.id))))).all())
            sec_a, sec_b = sec[da_a.id], sec[da_b.id]
            assert sec_a != sec_b
            # Neste mês: um pagamento de cada secretaria, um ajuste (saída sem
            # despesa) e um aporte (entrada).
            for tipo, origem, valor, id_debito in (
                ("SAIDA", "PAGAMENTO", "120.00", da_a.id),
                ("SAIDA", "PAGAMENTO", "45.00", da_b.id),
                ("SAIDA", "AJUSTE", "7.50", None),
                ("ENTRADA", "APORTE", "5000.00", None),
            ):
                await s.execute(text("""
                    INSERT INTO pagamentos.movimentacao_conta
                        (tenant_id, id_conta, tipo, valor, origem, id_debito, data, criado_em, excluido)
                    VALUES (:t, :c, :tipo, :v, :o, :d, current_date, now(), false)"""),
                    {"t": t.id, "c": conta.id, "tipo": tipo, "v": valor, "o": origem, "d": id_debito})
            await s.commit()

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r.json()

        async with _sm(admin_engine)() as s:
            mes = (await s.execute(text("SELECT to_char(current_date, 'YYYY-MM')"))).scalar_one()

        def do_mes(painel):
            [m] = [m for m in painel["fluxo_mensal"] if m["mes"] == mes]
            return Decimal(m["entradas"]), Decimal(m["saidas"])

        todas = do_mes(await get(f"{DASH}?meses=3"))
        a = do_mes(await get(f"{DASH}?meses=3&unidade={sec_a}"))
        b = do_mes(await get(f"{DASH}?meses=3&unidade={sec_b}"))

        # Saídas: só o pagamento da secretaria.
        assert a[1] == Decimal("120.00")
        assert b[1] == Decimal("45.00")
        # Partição: secretarias + a saída sem despesa = a barra sem filtro.
        assert a[1] + b[1] + Decimal("7.50") == todas[1]
        # Entradas: consolidadas, iguais com ou sem secretaria.
        assert a[0] == b[0] == todas[0] >= Decimal("5000.00")

        # Drill com a secretaria: soma a barra filtrada e traz só o que é dela.
        saidas_a = (await get(f"{DRILL}/{mes}/SAIDA?meses=3&unidade={sec_a}"))["itens"]
        assert _soma(saidas_a) == a[1]
        assert [i["id_debito"] for i in saidas_a] == [da_a.id]
        entradas_a = (await get(f"{DRILL}/{mes}/ENTRADA?meses=3&unidade={sec_a}"))["itens"]
        assert _soma(entradas_a) == a[0]
        # Sem secretaria, o drill segue consolidado.
        assert _soma((await get(f"{DRILL}/{mes}/SAIDA?meses=3"))["itens"]) == todas[1]

        r = await _get(admin_engine, t.id, t.slug, auditor, f"{DRILL}/{mes}/SAIDA?unidade=0")
        assert r.status_code == 422, r.text
    finally:
        await _limpar(admin_engine, t.id)
