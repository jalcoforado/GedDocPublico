"""Filtro por secretaria no painel de Despesa (SI-95).

O que importa:

- a lista do filtro traz só as unidades que são origem de alguma despesa;
- com `?unidade=`, o panorama (3 gráficos), os drills dele, a fila do usuário
  (`/minha-fila`) e os cartões de DESPESA dos Indicadores mostram só o que é
  daquela secretaria — e cada número continua batendo com a lista por trás;
- os números por secretaria PARTICIONAM o total: somar as secretarias dá o
  painel sem filtro (nada some, nada conta duas vezes);
- o que é da conta bancária (saldo, comprometido) segue consolidado.

Pela porta HTTP e com usuários COMUNS: o bypass de super-usuário não
exercita o gate de leitura.
"""
from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.models import Debito
from app.services import pagamentos_debitos as svc
from tests.test_pagamentos_f3_elegibilidade import (
    _base, _debito_ate_autoridade, _debito_autorizado_em_lote, _novo_usuario,
    _payload_debito, _provisionar, _sm,
)
from tests.test_pagamentos_f4_retencao import _get, _usuario_com
from tests.test_pagamentos_panorama_etapas_http import _limpar

PAINEL = "/api/v2/pagamentos/panorama"
DASH = "/api/v2/pagamentos/dashboard"


async def _no_gestor(engine, tenant_id, forn, nat, fonte, conta, unidade, valor):
    autor = await _novo_usuario(engine, tenant_id, f"sol{uuid.uuid4().hex[:6]}")
    async with _sm(engine)() as s:
        d = await svc.criar_debito(
            s, tenant_id=tenant_id, usuario_id=autor,
            payload=_payload_debito(forn, nat, fonte, conta, unidade, valor=valor))
    async with _sm(engine)() as s:
        return await svc.enviar_para_gestor(
            s, tenant_id=tenant_id, debito_id=d.id, usuario_id=autor,
            lock_version=d.lock_version)


@pytest.mark.asyncio
async def test_http_painel_filtrado_por_secretaria(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        # Secretaria A: uma despesa no gestor e uma a autorizar.
        forn, nat, fonte, conta, sec_a = await _base(admin_engine, t.id)
        gestor_a = await _no_gestor(admin_engine, t.id, forn, nat, fonte, conta, sec_a, "250.00")
        autoridade_a, _ = await _debito_ate_autoridade(
            admin_engine, t.id, forn, nat, fonte, conta, sec_a, valor="700.00")
        # Secretaria B: uma despesa no gestor.
        forn_b, nat_b, fonte_b, conta_b, sec_b = await _base(admin_engine, t.id)
        gestor_b = await _no_gestor(admin_engine, t.id, forn_b, nat_b, fonte_b, conta_b, sec_b, "100.00")
        # Secretaria C: uma despesa autorizada (parcela a liberar, já vencida).
        autorizado, _conta_c = await _debito_autorizado_em_lote(admin_engine, t.id, valor="900.00")
        async with _sm(admin_engine)() as s:
            sec_c = (await s.execute(select(Debito.id_unidade).where(
                Debito.id == autorizado.id))).scalar_one()
        # Uma unidade sem despesa nenhuma: não entra no filtro.
        *_resto, sem_despesa = await _base(admin_engine, t.id)

        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        async def get(caminho):
            r = await _get(admin_engine, t.id, t.slug, auditor, caminho)
            assert r.status_code == 200, (caminho, r.text)
            return r.json()

        # ------------------------------------------------ opções do filtro
        opcoes = {o["id"] for o in await get(f"{PAINEL}/secretarias")}
        assert {sec_a.id, sec_b.id, sec_c} <= opcoes
        assert sem_despesa.id not in opcoes

        # ------------------------------------------------ panorama
        todas = await get(PAINEL)
        por_sec = {u: await get(f"{PAINEL}?unidade={u}") for u in (sec_a.id, sec_b.id, sec_c)}

        def etapa(painel, chave):
            [e] = [e for e in painel["etapas"] if e["chave"] == chave]
            return e["qtd"], Decimal(e["valor"])

        assert etapa(por_sec[sec_a.id], "gestor") == (1, Decimal("250.00"))
        assert etapa(por_sec[sec_a.id], "autoridade") == (1, Decimal("700.00"))
        assert etapa(por_sec[sec_a.id], "liberar") == (0, Decimal("0"))
        assert etapa(por_sec[sec_b.id], "gestor") == (1, Decimal("100.00"))
        assert etapa(por_sec[sec_c], "liberar") == (1, Decimal("900.00"))
        assert etapa(por_sec[sec_c], "gestor") == (0, Decimal("0"))

        # Partição: as secretarias somam o painel sem filtro, etapa a etapa,
        # faixa a faixa e semana a semana.
        for e in todas["etapas"]:
            qtd, valor = etapa(todas, e["chave"])
            assert sum(etapa(p, e["chave"])[0] for p in por_sec.values()) == qtd, e["chave"]
            assert sum(etapa(p, e["chave"])[1] for p in por_sec.values()) == valor, e["chave"]
        for i, faixa in enumerate(todas["envelhecimento"]):
            assert sum(p["envelhecimento"][i]["qtd"] for p in por_sec.values()) == faixa["qtd"]
        for i, semana in enumerate(todas["fluxo_semanal"]):
            for serie in ("entraram", "autorizadas"):
                assert sum(p["fluxo_semanal"][i][serie] for p in por_sec.values()) == semana[serie]

        # Drills com a secretaria: cada lista bate com o número filtrado.
        for u, painel in por_sec.items():
            for e in painel["etapas"]:
                itens = (await get(f"{PAINEL}/etapas/{e['chave']}?unidade={u}"))["itens"]
                assert len(itens) == e["qtd"], (u, e["chave"])
                assert sum(Decimal(i["valor"]) for i in itens) == Decimal(e["valor"]), (u, e["chave"])
            for i, faixa in enumerate(painel["envelhecimento"]):
                itens = (await get(f"{PAINEL}/envelhecimento/{i}?unidade={u}"))["itens"]
                assert len(itens) == faixa["qtd"], (u, faixa["faixa"])
            for semana in painel["fluxo_semanal"]:
                for serie in ("entraram", "autorizadas"):
                    itens = (await get(
                        f"{PAINEL}/fluxo/{semana['semana']}/{serie}?unidade={u}"))["itens"]
                    assert len(itens) == semana[serie], (u, semana["semana"], serie)
        ids_gestor_a = [i["id_debito"] for i in
                        (await get(f"{PAINEL}/etapas/gestor?unidade={sec_a.id}"))["itens"]]
        assert ids_gestor_a == [gestor_a.id]

        # ------------------------------------------------ fila do usuário
        # Quem tem as etapas todas vê a fila filtrada pela secretaria — e o
        # tamanho de cada fila bate com a barra da etapa no panorama filtrado.
        operador = await _usuario_com(admin_engine, t.id, [
            "pagamento_gerir", "pagamento_validar", "pagamento_autorizar", "pagamento_pagar"])
        r = await _get(admin_engine, t.id, t.slug, operador, f"/api/v2/pagamentos/minha-fila?unidade={sec_a.id}")
        assert r.status_code == 200, r.text
        fila_a = r.json()
        assert [d["id"] for d in fila_a["encaminhar"]] == [gestor_a.id]
        assert [d["id"] for d in fila_a["autorizar"]] == [autoridade_a.id]
        assert fila_a["liberar"] == []
        assert len(fila_a["encaminhar"]) == etapa(por_sec[sec_a.id], "gestor")[0]

        r = await _get(admin_engine, t.id, t.slug, operador, f"/api/v2/pagamentos/minha-fila?unidade={sec_c}")
        fila_c = r.json()
        assert fila_c["encaminhar"] == [] and fila_c["autorizar"] == []
        assert [p["id_debito"] for p in fila_c["liberar"]] == [autorizado.id]
        assert sum(Decimal(p["valor"]) for p in fila_c["liberar"]) == etapa(por_sec[sec_c], "liberar")[1]

        r = await _get(admin_engine, t.id, t.slug, operador, "/api/v2/pagamentos/minha-fila")
        sem_filtro = r.json()
        assert {d["id"] for d in sem_filtro["encaminhar"]} == {gestor_a.id, gestor_b.id}

        # ------------------------------------------------ Indicadores
        dash_todas = await get(DASH)
        dash_a = await get(f"{DASH}?unidade={sec_a.id}")
        dash_c = await get(f"{DASH}?unidade={sec_c}")
        k_a, k_c = dash_a["kpis"], dash_c["kpis"]
        assert k_a["aguardando_aprovacao_qtd"] == 1 and k_a["aguardando_autorizacao_qtd"] == 1
        assert k_c["aguardando_aprovacao_qtd"] == 0 and k_c["aguardando_autorizacao_qtd"] == 0
        # A parcela de C venceu em 2026-08-01 e segue aberta.
        assert k_c["vencidas_qtd"] == 1 and Decimal(k_c["vencidas_valor"]) == Decimal("900.00")
        assert k_a["vencidas_qtd"] == 0
        # Saldo é da conta: não se recorta.
        for campo in ("saldo_total", "disponivel_total", "comprometido_total"):
            assert dash_a["kpis"][campo] == dash_todas["kpis"][campo], campo

        # Drills dos cartões com a secretaria batem com o cartão filtrado.
        itens = (await get(f"{DASH}/drill/despesas/aguardando_aprovacao?unidade={sec_a.id}"))["itens"]
        assert [i["id_debito"] for i in itens] == [gestor_a.id]
        itens = (await get(f"{DASH}/drill/parcelas/vencidas?unidade={sec_c}"))["itens"]
        assert [i["id_debito"] for i in itens] == [autorizado.id]
        assert (await get(f"{DASH}/drill/parcelas/vencidas?unidade={sec_a.id}"))["itens"] == []
        # O comprometido ignora a secretaria, como o cartão.
        comp_todas = (await get(f"{DASH}/drill/parcelas/comprometido"))["itens"]
        comp_a = (await get(f"{DASH}/drill/parcelas/comprometido?unidade={sec_a.id}"))["itens"]
        assert comp_a == comp_todas
        pago = await get(f"{DASH}/drill/pago-no-mes?unidade={sec_a.id}")
        assert sum(Decimal(i["valor"]) for i in pago["itens"]) == Decimal(k_a["pago_no_mes"])
    finally:
        await _limpar(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_secretarias_exige_permissao_de_leitura(admin_engine):
    """Mesma regra do panorama: sem permissão de Despesa, 403."""
    t = await _provisionar(admin_engine)
    try:
        sem_despesa = await _usuario_com(admin_engine, t.id, ["processo"])
        r = await _get(admin_engine, t.id, t.slug, sem_despesa, f"{PAINEL}/secretarias")
        assert r.status_code == 403, r.text
    finally:
        await _limpar(admin_engine, t.id)
