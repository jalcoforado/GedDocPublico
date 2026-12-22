"""Os 4 cards grandes do topo da Visão geral da Despesa (SI-105).

O que importa:

- cada card é a soma do seu detalhe (o "Ver detalhes" bate com o card);
- os números batem com os que já existem em outras telas: saldo,
  comprometido e disponível dos Indicadores, e o card 3 = card 1 − card 2 −
  bloqueado;
- o detalhe traz o que o card pede: fonte, agência e conta mascarada, data
  do último extrato; credor, secretaria, fonte e "autorizado há X dias";
  a comparação por fonte com o aviso quando o que aguarda autorização passa
  do não comprometido;
- a secretaria recorta os cards de despesa e não os de saldo.

Pela porta HTTP e com usuário COMUM (o bypass de super-usuário não exercita
o gate de leitura).
"""
from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from tests.test_pagamentos_f3_elegibilidade import (
    _aprovar, _base, _debito_ate_autoridade, _provisionar, _sm,
)
from tests.test_pagamentos_f4_retencao import _get, _usuario_com
from tests.test_pagamentos_panorama_etapas_http import _limpar

TOPO = "/api/v2/pagamentos/panorama/topo"
DASH = "/api/v2/pagamentos/dashboard"


async def _limpar_topo(engine, tenant_id: int) -> None:
    async with _sm(engine)() as s:
        for tabela in ("extrato", "bloqueio_saldo"):
            await s.execute(text(f"DELETE FROM pagamentos.{tabela} WHERE tenant_id=:t"),
                            {"t": tenant_id})
        await s.commit()
    await _limpar(engine, tenant_id)


@pytest.mark.asyncio
async def test_http_cards_do_topo_batem_com_o_detalhe(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        hoje = datetime.utcnow().date()
        # Secretaria A, fonte A, conta A (R$ 10 mil): uma despesa de R$ 700
        # aguardando autorização, R$ 300 bloqueados e um extrato até 10 dias atrás.
        forn_a, nat_a, fonte_a, conta_a, sec_a = await _base(admin_engine, t.id)
        aguardando_a, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_a, nat_a, fonte_a, conta_a, sec_a, valor="700.00")
        # Secretaria C, fonte C, conta C (R$ 10 mil): R$ 900 autorizados e
        # não pagos, e R$ 9.500 aguardando autorização na mesma fonte — mais
        # que os R$ 9.100 livres, então a fonte C tem de vir com aviso.
        forn_c, nat_c, fonte_c, conta_c, sec_c = await _base(admin_engine, t.id)
        d_aut, autoridade = await _debito_ate_autoridade(
            admin_engine, t.id, forn_c, nat_c, fonte_c, conta_c, sec_c, valor="900.00")
        autorizado = await _aprovar(admin_engine, t.id, d_aut, autoridade, conta_c)
        aguardando_c, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn_c, nat_c, fonte_c, conta_c, sec_c, valor="9500.00")

        async with _sm(admin_engine)() as s:
            await s.execute(text(
                """INSERT INTO pagamentos.bloqueio_saldo
                   (tenant_id, id_conta, valor, motivo, periodo_inicio, ativo, criado_em, excluido)
                   VALUES (:t, :c, 300, 'Bloqueio judicial', :ini, true, NOW(), false)"""),
                {"t": t.id, "c": conta_a.id, "ini": hoje - timedelta(days=1)})
            # Dois extratos: vale o de período mais recente, com a hora em que
            # ELE foi importado (o de período antigo entrou depois, de propósito).
            imp_recente = datetime.combine(hoje - timedelta(days=9), datetime.min.time()).replace(
                hour=14, minute=30)
            imp_antigo = imp_recente + timedelta(days=5)
            for fim, importado in ((hoje - timedelta(days=40), imp_antigo),
                                   (hoje - timedelta(days=10), imp_recente)):
                await s.execute(text(
                    """INSERT INTO pagamentos.extrato
                       (tenant_id, id_conta, periodo_inicio, periodo_fim, nome_arquivo, hash,
                        formato, status_processamento, qtd_lancamentos, importado_em, excluido)
                       VALUES (:t, :c, :ini, :fim, 'extrato.ofx', md5(random()::text), 'OFX',
                               'IMPORTADO', 0, :imp, false)"""),
                    {"t": t.id, "c": conta_a.id, "ini": fim - timedelta(days=30), "fim": fim,
                     "imp": importado})
            # A autorização aconteceu há 12 dias.
            await s.execute(text(
                """UPDATE pagamentos.debito_historico SET criado_em = criado_em - interval '12 days'
                   WHERE tenant_id=:t AND id_debito=:d AND acao='AUTORIZADO'"""),
                {"t": t.id, "d": autorizado.id})
            await s.commit()
            nome_sec_c = sec_c.unidade_trabalho

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r.json()

        topo = await get(TOPO)
        kpis = (await get(DASH))["kpis"]
        D = Decimal

        # ------------------------------------------------ card 1: saldo
        contas = {c["id_conta"]: c for c in topo["contas"]}
        assert set(contas) == {conta_a.id, conta_c.id}
        assert D(topo["saldo_total"]) == sum(D(c["saldo_atual"]) for c in topo["contas"])
        assert D(topo["saldo_total"]) == D(kpis["saldo_total"]) == D("20000.00")
        ca, cc = contas[conta_a.id], contas[conta_c.id]
        assert ca["fonte_codigo"] == fonte_a.codigo and ca["agencia"] == conta_a.agencia
        assert ca["conta"].startswith("****") and conta_a.conta not in ca["conta"]
        assert ca["ultimo_extrato"] == (hoje - timedelta(days=10)).isoformat()
        # Instante da API em UTC sem fuso; a tela converte para Brasília.
        assert ca["ultimo_extrato_importado_em"] == imp_recente.isoformat()
        assert cc["ultimo_extrato"] is None and cc["dias_sem_extrato"] is None
        assert cc["ultimo_extrato_importado_em"] is None

        # ------------------------------------------------ card 2: autorizado
        [item] = topo["autorizado_nao_pago"]
        assert item["id_debito"] == autorizado.id and D(item["valor"]) == D("900.00")
        assert item["secretaria"] == nome_sec_c and item["fonte_codigo"] == fonte_c.codigo
        assert item["dias_autorizado"] == 12
        assert D(topo["autorizado_nao_pago_total"]) == D("900.00")
        assert topo["autorizado_nao_pago_qtd"] == 1
        # = o "Comprometido" dos Indicadores.
        assert D(topo["autorizado_nao_pago_total"]) == D(kpis["comprometido_total"])

        # ------------------------------------------------ card 3: não comprometido
        assert D(ca["nao_comprometido"]) == D("9700.00") and D(ca["bloqueado"]) == D("300.00")
        assert D(cc["nao_comprometido"]) == D("9100.00")
        assert D(topo["nao_comprometido_total"]) == sum(
            D(c["nao_comprometido"]) for c in topo["contas"])
        assert D(topo["nao_comprometido_total"]) == (
            D(topo["saldo_total"]) - D(topo["autorizado_nao_pago_total"]) - D("300.00"))
        assert D(topo["nao_comprometido_total"]) == D(kpis["disponivel_total"])
        fontes = {f["id_fonte"]: f for f in topo["fontes"]}
        assert fontes[fonte_c.id]["excede"] is True
        assert D(fontes[fonte_c.id]["aguardando_autorizacao"]) == D("9500.00")
        assert D(fontes[fonte_c.id]["nao_comprometido"]) == D("9100.00")
        assert fontes[fonte_a.id]["excede"] is False
        assert topo["fontes_excedidas"] == 1
        assert topo["fontes"][0]["id_fonte"] == fonte_c.id  # com aviso primeiro

        # ------------------------------------------------ card 4: aguardando
        ids = [i["id_debito"] for i in topo["aguardando_autorizacao"]]
        assert set(ids) == {aguardando_a.id, aguardando_c.id}
        assert D(topo["aguardando_total"]) == D("10200.00") == sum(
            D(i["valor"]) for i in topo["aguardando_autorizacao"])
        assert topo["aguardando_qtd"] == kpis["aguardando_autorizacao_qtd"] == 2

        # ------------------------------------------------ secretaria
        so_a = await get(f"{TOPO}?unidade={sec_a.id}")
        assert so_a["autorizado_nao_pago"] == [] and D(so_a["autorizado_nao_pago_total"]) == 0
        assert [i["id_debito"] for i in so_a["aguardando_autorizacao"]] == [aguardando_a.id]
        # Saldo, não comprometido e a comparação por fonte são da conta.
        for campo in ("saldo_total", "nao_comprometido_total", "contas", "fontes",
                      "fontes_excedidas"):
            assert so_a[campo] == topo[campo], campo
        so_c = await get(f"{TOPO}?unidade={sec_c.id}")
        assert [i["id_debito"] for i in so_c["autorizado_nao_pago"]] == [autorizado.id]

        # Conta inativa sai dos cards (como dos Indicadores).
        async with _sm(admin_engine)() as s:
            await s.execute(text("UPDATE pagamentos.conta_bancaria SET ativa=false WHERE id=:c"),
                            {"c": conta_a.id})
            await s.commit()
        sem_a = await get(TOPO)
        assert [c["id_conta"] for c in sem_a["contas"]] == [conta_c.id]
        assert D(sem_a["saldo_total"]) == D("10000.00")
    finally:
        await _limpar_topo(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_topo_exige_permissao_de_despesa(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        sem_despesa = await _usuario_com(admin_engine, t.id, ["processo"])
        r = await _get(admin_engine, t.id, t.slug, sem_despesa, TOPO)
        assert r.status_code == 403, r.text
    finally:
        await _limpar_topo(admin_engine, t.id)
