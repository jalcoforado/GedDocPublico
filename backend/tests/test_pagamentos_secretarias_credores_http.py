"""Secretarias e maiores credores na Visão geral da Despesa (SI-108).

O que importa:

- cada barra de secretaria tem três partes — em tramitação (aguardando E em
  ajuste), autorizado e não pago, pago no mês — e é a soma do detalhe que o
  clique abre;
- "autorizado e não pago" é o mesmo número do card 2 do topo;
- maiores credores: em aberto = tramitação + autorizado; sem folha nem
  benefício a pessoa física (pela natureza), que continuam contando na
  secretaria;
- o filtro de secretaria recorta tudo.

Pela porta HTTP e com usuário COMUM.
"""
from __future__ import annotations

from decimal import Decimal

import pytest
from sqlalchemy import text

from tests.test_pagamentos_f3_elegibilidade import (
    _aprovar, _base, _debito_ate_autoridade, _provisionar, _sm,
)
from tests.test_pagamentos_f4_retencao import _get, _usuario_com
from tests.test_pagamentos_topo_visao_geral_http import TOPO, _limpar_topo

RESUMO = "/api/v2/pagamentos/panorama/secretarias-credores"
DETALHE = f"{RESUMO}/detalhe"
D = Decimal


@pytest.mark.asyncio
async def test_http_secretarias_e_credores_batem_com_o_detalhe(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        # Secretaria A: R$ 700 aguardando a autoridade e R$ 300 devolvidos
        # para ajuste (contam como "em tramitação", decisão de 2026-12-20).
        forn_a, nat_a, fonte_a, conta_a, sec_a = await _base(admin_engine, t.id)
        aguardando, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_a, nat_a, fonte_a, conta_a, sec_a, valor="700.00")
        em_ajuste, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_a, nat_a, fonte_a, conta_a, sec_a, valor="300.00")
        # Também na secretaria A, R$ 5 mil de FOLHA (natureza 3.1.90.11) e
        # R$ 400 de auxílio a pessoa física (3390.48): somam na secretaria,
        # ficam fora dos credores.
        forn_f, nat_f, fonte_f, conta_f, _ = await _base(admin_engine, t.id)
        folha, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_f, nat_f, fonte_f, conta_f, sec_a, valor="5000.00")
        forn_b, nat_b, fonte_b, conta_b, _ = await _base(admin_engine, t.id)
        auxilio, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_b, nat_b, fonte_b, conta_b, sec_a, valor="400.00")
        # Secretaria C: R$ 900 autorizados e não pagos, e R$ 250 pagos no mês.
        forn_c, nat_c, fonte_c, conta_c, sec_c = await _base(admin_engine, t.id)
        d_aut, autoridade = await _debito_ate_autoridade(
            admin_engine, t.id, forn_c, nat_c, fonte_c, conta_c, sec_c, valor="900.00")
        autorizado = await _aprovar(admin_engine, t.id, d_aut, autoridade, conta_c)

        async with _sm(admin_engine)() as s:
            await s.execute(text(
                "UPDATE pagamentos.debito SET situacao_tramitacao='AJUSTE_AUTORIDADE' WHERE id=:d"),
                {"d": em_ajuste.id})
            await s.execute(text(
                "UPDATE pagamentos.natureza_despesa SET codigo='3.1.90.11' WHERE id=:n"),
                {"n": nat_f.id})
            await s.execute(text(
                "UPDATE pagamentos.natureza_despesa SET codigo='3390.48' WHERE id=:n"),
                {"n": nat_b.id})
            await s.execute(text(
                """INSERT INTO pagamentos.movimentacao_conta
                       (tenant_id, id_conta, tipo, valor, origem, id_debito, data, criado_em, excluido)
                   VALUES (:t, :c, 'SAIDA', 250, 'PAGAMENTO', :d, current_date, now(), false)"""),
                {"t": t.id, "c": conta_c.id, "d": autorizado.id})
            await s.commit()

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho, esperado=200):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == esperado, (caminho, r.text)
            return r.json()

        res = await get(RESUMO)

        # ------------------------------------------------ secretarias
        secs = {s["id_unidade"]: s for s in res["secretarias"]}
        assert set(secs) == {sec_a.id, sec_c.id}
        a, c = secs[sec_a.id], secs[sec_c.id]
        assert D(a["em_tramitacao"]) == D("6400.00")  # 700 + 300 (ajuste) + 5000 + 400
        assert D(a["autorizado_nao_pago"]) == 0 and D(a["pago_no_mes"]) == 0
        assert a["qtd_processos"] == 4
        assert D(c["em_tramitacao"]) == 0
        assert D(c["autorizado_nao_pago"]) == D("900.00")
        assert D(c["pago_no_mes"]) == D("250.00")
        assert D(c["total"]) == D("1150.00") and c["qtd_processos"] == 1
        assert res["secretarias"][0]["id_unidade"] == sec_a.id  # maior primeiro
        for campo, total in (("em_tramitacao", "total_em_tramitacao"),
                             ("autorizado_nao_pago", "total_autorizado_nao_pago"),
                             ("pago_no_mes", "total_pago_no_mes")):
            assert sum(D(s[campo]) for s in res["secretarias"]) == D(res[total]), campo

        # "Autorizado e não pago" = o card 2 do topo.
        topo = await get(TOPO)
        assert D(res["total_autorizado_nao_pago"]) == D(topo["autorizado_nao_pago_total"])

        # O clique na barra: o detalhe soma a barra, parte por parte.
        for sec in (a, c):
            det = (await get(f"{DETALHE}?id_unidade={sec['id_unidade']}"))["itens"]
            assert sum(D(i["valor"]) for i in det) == D(sec["total"])
            for situacao, campo in (("tramitando", "em_tramitacao"),
                                    ("autorizado", "autorizado_nao_pago"),
                                    ("pago_mes", "pago_no_mes")):
                assert sum(D(i["valor"]) for i in det if i["situacao"] == situacao) == D(sec[campo])
        det_a = (await get(f"{DETALHE}?id_unidade={sec_a.id}"))["itens"]
        assert {i["id_debito"] for i in det_a} == {aguardando.id, em_ajuste.id, folha.id, auxilio.id}
        assert {i["situacao_tramitacao"] for i in det_a} == {"AGUARDANDO_AUTORIDADE",
                                                             "AJUSTE_AUTORIDADE"}

        # ------------------------------------------------ credores
        credores = {cr["id_fornecedor"]: cr for cr in res["credores"]}
        # Folha e auxílio ficam fora; o credor deles também.
        assert set(credores) == {forn_a.id, forn_c.id}
        assert D(res["fora_dos_credores"]) == D("5400.00")
        ca, cc = credores[forn_a.id], credores[forn_c.id]
        assert ca["cnpj_cpf"] == forn_a.cnpj_cpf and ca["qtd_pedidos"] == 2
        assert D(ca["em_aberto"]) == D("1000.00") and D(ca["pago_no_mes"]) == 0
        assert D(cc["em_aberto"]) == D("900.00") and D(cc["pago_no_mes"]) == D("250.00")
        assert D(res["total_credores"]) == D("2150.00")
        assert D(ca["participacao"]) == D("46.5")  # 1000 / 2150
        assert D(cc["participacao"]) == D("53.5")  # 1150 / 2150
        assert res["credores"][0]["id_fornecedor"] == forn_c.id
        det_c = (await get(f"{DETALHE}?id_fornecedor={forn_c.id}"))["itens"]
        assert sum(D(i["valor"]) for i in det_c) == D(cc["em_aberto"]) + D(cc["pago_no_mes"])
        assert (await get(f"{DETALHE}?id_fornecedor={forn_f.id}"))["itens"] == []

        # ------------------------------------------------ filtro de secretaria
        so_c = await get(f"{RESUMO}?unidade={sec_c.id}")
        assert [s["id_unidade"] for s in so_c["secretarias"]] == [sec_c.id]
        assert [cr["id_fornecedor"] for cr in so_c["credores"]] == [forn_c.id]
        assert D(so_c["total_em_tramitacao"]) == 0
        assert (await get(f"{DETALHE}?unidade={sec_c.id}&id_unidade={sec_a.id}"))["itens"] == []

        await get(DETALHE, esperado=422)
    finally:
        await _limpar_topo(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_secretarias_credores_exige_permissao_de_despesa(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        sem_despesa = await _usuario_com(admin_engine, t.id, ["processo"])
        for caminho in (RESUMO, f"{DETALHE}?id_unidade=1"):
            r = await _get(admin_engine, t.id, t.slug, sem_despesa, caminho)
            assert r.status_code == 403, r.text
    finally:
        await _limpar_topo(admin_engine, t.id)
