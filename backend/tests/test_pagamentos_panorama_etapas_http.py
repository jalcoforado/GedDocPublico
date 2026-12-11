"""`GET /pagamentos/panorama/etapas/{chave}` — o drill-down do "Despesas por
etapa" (SI-85).

O que importa: os itens de cada etapa são EXATAMENTE os que a barra do
gráfico conta (mesma quantidade, mesma soma). Nas etapas de parcela cada linha
é uma parcela, com o valor dela, e leva à despesa dona.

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

BASE = "/api/v2/pagamentos/panorama"


async def _limpar(engine, tenant_id: int) -> None:
    """A autorização cria alçada, que o `_cleanup` do f4 não conhece."""
    async with _sm(engine)() as s:
        await s.execute(text("DELETE FROM pagamentos.alcada WHERE tenant_id=:t"), {"t": tenant_id})
        await s.commit()
    await _cleanup(engine, tenant_id)


@pytest.mark.asyncio
async def test_http_itens_de_cada_etapa_batem_com_a_barra(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        forn, nat, fonte, conta, unidade = await _base(admin_engine, t.id)
        autor = await _novo_usuario(admin_engine, t.id, f"sol{uuid.uuid4().hex[:6]}")
        # Um rascunho: não está em etapa nenhuma do gráfico e não pode aparecer.
        async with _sm(admin_engine)() as s:
            rascunho = await svc.criar_debito(
                s, tenant_id=t.id, usuario_id=autor,
                payload=_payload_debito(forn, nat, fonte, conta, unidade, valor="10.00"))
        async with _sm(admin_engine)() as s:
            no_gestor = await svc.criar_debito(
                s, tenant_id=t.id, usuario_id=autor,
                payload=_payload_debito(forn, nat, fonte, conta, unidade, valor="250.00"))
        async with _sm(admin_engine)() as s:
            no_gestor = await svc.enviar_para_gestor(
                s, tenant_id=t.id, debito_id=no_gestor.id, usuario_id=autor,
                lock_version=no_gestor.lock_version)
        a_autorizar, _aut = await _debito_ate_autoridade(
            admin_engine, t.id, forn, nat, fonte, conta, unidade, valor="700.00")
        autorizado, _conta = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        resp = await _get(admin_engine, t.id, t.slug, auditor, BASE)
        assert resp.status_code == 200, resp.text
        barras = {e["chave"]: e for e in resp.json()["etapas"]}

        ids_por_etapa: dict[str, list[int]] = {}
        for chave, barra in barras.items():
            r = await _get(admin_engine, t.id, t.slug, auditor, f"{BASE}/etapas/{chave}")
            assert r.status_code == 200, r.text
            corpo = r.json()
            assert corpo["chave"] == chave and corpo["rotulo"] == barra["rotulo"]
            itens = corpo["itens"]
            # O total do modal é o número da barra — quantidade E valor.
            assert len(itens) == barra["qtd"], chave
            assert sum(Decimal(i["valor"]) for i in itens) == Decimal(barra["valor"]), chave
            ids_por_etapa[chave] = [i["id_debito"] for i in itens]

        assert ids_por_etapa["gestor"] == [no_gestor.id]
        assert ids_por_etapa["autoridade"] == [a_autorizar.id]
        assert ids_por_etapa["validacao"] == []
        assert rascunho.id not in sum(ids_por_etapa.values(), [])

        # Etapa de parcela: a linha é a parcela, com número, vencimento e valor dela.
        r = await _get(admin_engine, t.id, t.slug, auditor, f"{BASE}/etapas/liberar")
        corpo = r.json()
        assert corpo["tipo"] == "parcela"
        [parcela] = [i for i in corpo["itens"] if i["id_debito"] == autorizado.id]
        assert parcela["parcela_numero"] == 1 and parcela["qtd_parcelas"] == 1
        assert Decimal(parcela["valor"]) == Decimal("900.00")
        assert parcela["vencimento"] == "2026-08-01"

        r = await _get(admin_engine, t.id, t.slug, auditor, f"{BASE}/etapas/nao-existe")
        assert r.status_code == 404
    finally:
        await _limpar(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_itens_da_etapa_exige_permissao_de_leitura(admin_engine):
    """Mesma regra do panorama: quem não tem nenhuma permissão de Despesa leva 403."""
    t = await _provisionar(admin_engine)
    try:
        sem_despesa = await _usuario_com(admin_engine, t.id, ["processo"])
        for caminho in ("etapas/gestor", "envelhecimento/0", "fluxo/2026-12-07/entraram"):
            r = await _get(admin_engine, t.id, t.slug, sem_despesa, f"{BASE}/{caminho}")
            assert r.status_code == 403, (caminho, r.text)
    finally:
        await _limpar(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_faixas_e_semanas_batem_com_o_grafico(admin_engine):
    """Os outros dois gráficos da Visão geral: cada faixa do envelhecimento e
    cada coluna do fluxo semanal devolvem exatamente o que o gráfico conta."""
    t = await _provisionar(admin_engine)
    try:
        forn, nat, fonte, conta, unidade = await _base(admin_engine, t.id)
        autor = await _novo_usuario(admin_engine, t.id, f"sol{uuid.uuid4().hex[:6]}")
        async with _sm(admin_engine)() as s:
            recente = await svc.criar_debito(
                s, tenant_id=t.id, usuario_id=autor,
                payload=_payload_debito(forn, nat, fonte, conta, unidade, valor="250.00"))
            recente = await svc.enviar_para_gestor(
                s, tenant_id=t.id, debito_id=recente.id, usuario_id=autor,
                lock_version=recente.lock_version)
        async with _sm(admin_engine)() as s:
            parado = await svc.criar_debito(
                s, tenant_id=t.id, usuario_id=autor,
                payload=_payload_debito(forn, nat, fonte, conta, unidade, valor="400.00"))
            parado = await svc.enviar_para_gestor(
                s, tenant_id=t.id, debito_id=parado.id, usuario_id=autor,
                lock_version=parado.lock_version)
            # Última transição há 10 dias: cai em "8 a 15 dias".
            await s.execute(text(
                "UPDATE pagamentos.debito_historico SET criado_em = now() - interval '10 days' "
                "WHERE tenant_id=:t AND id_debito=:d"), {"t": t.id, "d": parado.id})
            await s.commit()
        autorizado, _conta = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])
        painel = (await _get(admin_engine, t.id, t.slug, auditor, BASE)).json()

        ids_faixa: dict[int, list[int]] = {}
        for i, faixa in enumerate(painel["envelhecimento"]):
            r = await _get(admin_engine, t.id, t.slug, auditor, f"{BASE}/envelhecimento/{i}")
            assert r.status_code == 200, r.text
            itens = r.json()["itens"]
            assert r.json()["rotulo"] == faixa["faixa"]
            assert len(itens) == faixa["qtd"], faixa["faixa"]
            assert sum(Decimal(x["valor"]) for x in itens) == Decimal(faixa["valor"]), faixa["faixa"]
            ids_faixa[i] = [x["id_debito"] for x in itens]
        assert recente.id in ids_faixa[0]
        assert ids_faixa[2] == [parado.id]

        achou_autorizacao = False
        for semana in painel["fluxo_semanal"]:
            for serie in ("entraram", "autorizadas"):
                r = await _get(admin_engine, t.id, t.slug, auditor,
                               f"{BASE}/fluxo/{semana['semana']}/{serie}")
                assert r.status_code == 200, r.text
                itens = r.json()["itens"]
                assert len(itens) == semana[serie], (semana["semana"], serie)
                if serie == "autorizadas":
                    for x in itens:
                        assert x["autorizado_em"] is not None
                        achou_autorizacao |= x["id_debito"] == autorizado.id
        assert achou_autorizacao

        assert (await _get(admin_engine, t.id, t.slug, auditor,
                           f"{BASE}/envelhecimento/9")).status_code == 404
        assert (await _get(admin_engine, t.id, t.slug, auditor,
                           f"{BASE}/fluxo/2026-12-07/outra")).status_code == 404
        assert (await _get(admin_engine, t.id, t.slug, auditor,
                           f"{BASE}/fluxo/nao-e-data/entraram")).status_code == 422
    finally:
        await _limpar(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_parcelas_do_comprometido_batem_com_o_painel_de_caixa(admin_engine):
    """Caixa da Visão geral: as parcelas por trás do "Comprometido" de uma
    conta somam o número do painel. Mesma permissão do painel."""
    t = await _provisionar(admin_engine)
    try:
        autorizado, conta = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")
        # Outra conta pagadora: não pode aparecer no comprometido da primeira.
        _outra, outra_conta = await _debito_autorizado_em_lote(admin_engine, t.id, valor="300.00")
        assert outra_conta.id != conta.id
        tesoureiro = await _usuario_com(admin_engine, t.id, ["pagamento_cadastro"])

        painel = (await _get(admin_engine, t.id, t.slug, tesoureiro,
                             "/api/v2/pagamentos/caixa/painel")).json()
        [linha] = [c for c in painel if c["id_conta"] == conta.id]
        assert Decimal(linha["comprometido"]) == Decimal("900.00")

        r = await _get(admin_engine, t.id, t.slug, tesoureiro,
                       f"/api/v2/pagamentos/contas/{conta.id}/comprometido")
        assert r.status_code == 200, r.text
        corpo = r.json()
        assert corpo["tipo"] == "parcela"
        assert sum(Decimal(i["valor"]) for i in corpo["itens"]) == Decimal(linha["comprometido"])
        assert [i["id_debito"] for i in corpo["itens"]] == [autorizado.id]

        r = await _get(admin_engine, t.id, t.slug, tesoureiro,
                       "/api/v2/pagamentos/contas/999999999/comprometido")
        assert r.status_code == 404
        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])
        r = await _get(admin_engine, t.id, t.slug, auditor,
                       f"/api/v2/pagamentos/contas/{conta.id}/comprometido")
        assert r.status_code == 403
    finally:
        await _limpar(admin_engine, t.id)
