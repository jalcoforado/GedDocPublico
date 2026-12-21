"""Card "Aguardando autorização" da Visão geral da Despesa (SI-106).

O que importa:

- as marcas do detalhe: urgentes primeiro, e "acima do saldo não
  comprometido" quando o valor da PRÓPRIA despesa passa do não comprometido
  da fonte (sem acumular);
- o "Abrir para autorizar" leva a fila da autoridade já filtrada pela
  secretaria: a página e a contagem por situação aceitam `?unidade=` e batem
  entre si.

Pela porta HTTP e com usuário COMUM.
"""
from __future__ import annotations

from decimal import Decimal

import pytest
from sqlalchemy import text

from tests.test_pagamentos_f3_elegibilidade import _base, _debito_ate_autoridade, _provisionar, _sm
from tests.test_pagamentos_f4_retencao import _get, _usuario_com
from tests.test_pagamentos_topo_visao_geral_http import TOPO, _limpar_topo

PAGINA = "/api/v2/pagamentos/debitos/pagina"
CONTAGEM = "/api/v2/pagamentos/debitos/contagem-por-situacao"
AUTORIDADE = "AGUARDANDO_AUTORIDADE"


@pytest.mark.asyncio
async def test_http_marcas_e_fila_da_autoridade_por_secretaria(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        # Secretaria A, fonte A, conta A (R$ 10 mil livres): uma despesa de
        # R$ 700 e uma URGENTE de R$ 10.500, que sozinha passa do livre.
        forn_a, nat_a, fonte_a, conta_a, sec_a = await _base(admin_engine, t.id)
        pequena, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_a, nat_a, fonte_a, conta_a, sec_a, valor="700.00")
        grande, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_a, nat_a, fonte_a, conta_a, sec_a, valor="10500.00")
        # Secretaria C, fonte C: duas de R$ 6 mil. Juntas passam dos R$ 10 mil
        # livres (a fonte tem aviso), mas cada uma cabe: sem marca na linha.
        forn_c, nat_c, fonte_c, conta_c, sec_c = await _base(admin_engine, t.id)
        c1, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_c, nat_c, fonte_c, conta_c, sec_c, valor="6000.00")
        c2, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_c, nat_c, fonte_c, conta_c, sec_c, valor="6000.00")
        async with _sm(admin_engine)() as s:
            await s.execute(text("UPDATE pagamentos.debito SET urgente=true WHERE id=:d"),
                            {"d": grande.id})
            await s.commit()

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r.json()

        # ------------------------------------------------ marcas
        topo = await get(TOPO)
        itens = topo["aguardando_autorizacao"]
        assert itens[0]["id_debito"] == grande.id and itens[0]["urgente"] is True
        assert [i["urgente"] for i in itens] == [True, False, False, False]
        acima = {i["id_debito"]: i["acima_do_nao_comprometido"] for i in itens}
        assert acima == {grande.id: True, pequena.id: False, c1.id: False, c2.id: False}
        fontes = {f["id_fonte"]: f for f in topo["fontes"]}
        assert fontes[fonte_c.id]["excede"] is True  # a soma passa; as linhas, não
        assert Decimal(fontes[fonte_a.id]["nao_comprometido"]) == Decimal("10000.00")

        # A secretaria recorta a lista, mas a marca compara com a fonte inteira.
        so_a = await get(f"{TOPO}?unidade={sec_a.id}")
        assert {i["id_debito"]: i["acima_do_nao_comprometido"]
                for i in so_a["aguardando_autorizacao"]} == {grande.id: True, pequena.id: False}

        # ------------------------------------------------ fila da autoridade
        fila = f"{PAGINA}?situacao_tramitacao={AUTORIDADE}&page_size=100"
        tudo = await get(fila)
        assert {i["id"] for i in tudo["items"]} >= {pequena.id, grande.id, c1.id, c2.id}

        pagina_a = await get(f"{fila}&unidade={sec_a.id}")
        assert {i["id"] for i in pagina_a["items"]} == {pequena.id, grande.id}
        assert pagina_a["total"] == 2
        contagem_a = await get(f"{CONTAGEM}?unidade={sec_a.id}")
        assert contagem_a[AUTORIDADE] == pagina_a["total"]

        pagina_c = await get(f"{fila}&unidade={sec_c.id}")
        assert {i["id"] for i in pagina_c["items"]} == {c1.id, c2.id}
        assert (await get(f"{CONTAGEM}?unidade={sec_c.id}"))[AUTORIDADE] == 2

        # O card bate com a fila de destino do botão.
        assert so_a["aguardando_qtd"] == pagina_a["total"]
    finally:
        await _limpar_topo(admin_engine, t.id)
