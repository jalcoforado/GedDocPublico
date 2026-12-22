"""Índices constitucionais de Saúde (15%) e Educação (25%) — SI-114/SI-115.

Pela porta HTTP e com usuários COMUNS:

- a conta segue o exemplo do PDF do Ramom (base de R$ 125 mi, Educação com
  mínimo de R$ 31,25 mi, R$ 20 mi retidos pelo Fundeb, faltam R$ 11,25 mi);
- as cotas adicionais do FPM entram só na Educação;
- o aplicado é a despesa PAGA (pagamento − estorno) com fonte marcada para o
  índice, e mudar a marcação da fonte muda o cálculo;
- lançar receita exige `pagamento_cadastro`/`atualizar`; ler, qualquer
  transação de leitura da Despesa.
"""
from __future__ import annotations

from decimal import Decimal

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text

from app.auth.deps import get_current_user
from app.main import app
from app.models import Usuario
from app.utils.relogio import hoje_brasilia
from tests.conftest import arreio_tenant_http
from tests.test_pagamentos_f3_elegibilidade import (
    _aprovar, _base, _debito_ate_autoridade, _provisionar, _sm,
)
from tests.test_pagamentos_f4_retencao import _get, _usuario_com
from tests.test_pagamentos_panorama_etapas_http import _limpar

INDICES = "/api/v2/pagamentos/indices"
D = Decimal
EXEMPLO_DO_RAMOM = {
    "fpm": "60000000", "icms": "30000000", "ipva": "10000000", "iss": "12000000",
    "iptu": "5000000", "itbi": "2000000", "irrf": "6000000",
}


async def _put(engine, tenant_id, slug, usuario_id, caminho, body):
    async def _get_user():
        async with _sm(engine)() as s:
            return (await s.execute(select(Usuario).where(Usuario.id == usuario_id))).scalar_one()

    app.dependency_overrides[get_current_user] = _get_user
    arreio_tenant_http(tenant_id, slug)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            return await c.put(caminho, json=body)
    finally:
        app.dependency_overrides.clear()
        from app.database import engine as app_engine
        await app_engine.dispose()


async def _limpar_indices(engine, tenant_id: int) -> None:
    async with _sm(engine)() as s:
        await s.execute(text("DELETE FROM pagamentos.receita_indice WHERE tenant_id=:t"),
                        {"t": tenant_id})
        await s.commit()
    await _limpar(engine, tenant_id)


def _por_chave(corpo: dict) -> dict:
    return {i["chave"]: i for i in corpo["indices"]}


@pytest.mark.asyncio
async def test_http_indices_seguem_o_exemplo_do_ramom(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        hoje = hoje_brasilia()
        mes = f"{INDICES}/receitas/{hoje.year}/{hoje.month}"
        cadastro = await _usuario_com(admin_engine, t.id, ["pagamento_cadastro"])
        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])

        # Quem só lê não lança.
        r = await _put(admin_engine, t.id, t.slug, auditor, mes, {"valores": EXEMPLO_DO_RAMOM})
        assert r.status_code == 403, r.text
        # Receita fora da lista (taxa não entra na base) é recusada.
        r = await _put(admin_engine, t.id, t.slug, cadastro, mes, {"valores": {"taxas": "1"}})
        assert r.status_code == 422, r.text

        r = await _put(admin_engine, t.id, t.slug, cadastro, mes, {"valores": EXEMPLO_DO_RAMOM})
        assert r.status_code == 204, r.text

        r = await _get(admin_engine, t.id, t.slug, auditor, INDICES)
        assert r.status_code == 200, r.text
        corpo = r.json()
        assert corpo["meses_lancados"] == [hoje.month]
        assert corpo["calculado_ate"] == hoje.isoformat()
        saude, educ = _por_chave(corpo)["saude"], _por_chave(corpo)["educacao"]
        assert D(saude["base"]) == D("125000000") and D(saude["minimo"]) == D("18750000")
        assert D(educ["base"]) == D("125000000") and D(educ["minimo"]) == D("31250000")
        # 20% de FPM + ICMS + IPVA (R$ 100 mi) já contam como aplicados.
        assert D(educ["retencao_fundeb"]) == D("20000000")
        assert D(educ["aplicado"]) == D("20000000") and D(educ["falta"]) == D("11250000")
        assert educ["atingido"] is False and D(educ["percentual"]) == D("16.00")

        # Cotas adicionais do FPM: só na Educação, sem retenção.
        r = await _put(admin_engine, t.id, t.slug, cadastro, mes,
                       {"valores": {"fpm_adicional": "1000000"}})
        assert r.status_code == 204, r.text
        corpo = (await _get(admin_engine, t.id, t.slug, auditor, INDICES)).json()
        assert D(_por_chave(corpo)["saude"]["base"]) == D("125000000")
        assert D(_por_chave(corpo)["educacao"]["base"]) == D("126000000")
        assert D(_por_chave(corpo)["educacao"]["retencao_fundeb"]) == D("20000000")

        # Nulo apaga o lançamento daquele tipo.
        r = await _put(admin_engine, t.id, t.slug, cadastro, mes,
                       {"valores": {"fpm_adicional": None}})
        assert r.status_code == 204, r.text
        receitas = (await _get(admin_engine, t.id, t.slug, auditor,
                               f"{INDICES}/receitas?exercicio={hoje.year}")).json()
        assert {la["tipo"] for la in receitas["lancamentos"]} == set(EXEMPLO_DO_RAMOM)
        assert len(receitas["tipos"]) >= 10
    finally:
        await _limpar_indices(admin_engine, t.id)


@pytest.mark.asyncio
async def test_http_despesa_paga_conta_pela_fonte_marcada(admin_engine):
    t = await _provisionar(admin_engine)
    try:
        hoje = hoje_brasilia()
        forn, nat, fonte, conta, sec = await _base(admin_engine, t.id)
        debito, autoridade = await _debito_ate_autoridade(
            admin_engine, t.id, forn, nat, fonte, conta, sec, valor="1000.00")
        await _aprovar(admin_engine, t.id, debito, autoridade, conta)
        async with _sm(admin_engine)() as s:
            # R$ 1.000 pagos e R$ 200 estornados: R$ 800 de despesa paga.
            for tipo, valor, origem in (("SAIDA", 1000, "PAGAMENTO"), ("ENTRADA", 200, "ESTORNO")):
                await s.execute(text(
                    """INSERT INTO pagamentos.movimentacao_conta
                       (tenant_id, id_conta, tipo, valor, origem, id_debito, data, criado_em, excluido)
                       VALUES (:t, :c, :tipo, :v, :o, :d, :dia, NOW(), false)"""),
                    {"t": t.id, "c": conta.id, "tipo": tipo, "v": valor, "o": origem,
                     "d": debito.id, "dia": hoje})
            await s.commit()

        cadastro = await _usuario_com(admin_engine, t.id, ["pagamento_cadastro"])
        auditor = await _usuario_com(admin_engine, t.id, ["pagamento_auditar"])
        r = await _put(admin_engine, t.id, t.slug, cadastro,
                       f"{INDICES}/receitas/{hoje.year}/{hoje.month}", {"valores": {"iss": "3000"}})
        assert r.status_code == 204, r.text

        async def indices():
            r = await _get(admin_engine, t.id, t.slug, auditor, INDICES)
            assert r.status_code == 200, r.text
            return r.json()

        # Fonte sem marcação: não conta para índice nenhum.
        corpo = await indices()
        assert D(_por_chave(corpo)["saude"]["aplicado"]) == D("0")
        assert corpo["fontes_saude"] == 0

        async def marcar(indice):
            r = await _put(admin_engine, t.id, t.slug, cadastro,
                           f"/api/v2/pagamentos/fontes/{fonte.id}", {"indice_aplicacao": indice})
            assert r.status_code == 200, r.text
            assert r.json()["indice_aplicacao"] == indice

        await marcar("SAUDE")
        corpo = await indices()
        saude = _por_chave(corpo)["saude"]
        assert corpo["fontes_saude"] == 1
        # Mínimo da Saúde: 15% de R$ 3.000 = R$ 450; R$ 800 pagos atingem.
        assert D(saude["aplicado"]) == D("800.00") and D(saude["minimo"]) == D("450.00")
        assert D(saude["falta"]) == D("0") and D(saude["percentual"]) == D("26.67")
        assert saude["atingido"] is True
        assert D(_por_chave(corpo)["educacao"]["aplicado"]) == D("0")

        await marcar("EDUCACAO")
        corpo = await indices()
        assert D(_por_chave(corpo)["saude"]["aplicado"]) == D("0")
        educ = _por_chave(corpo)["educacao"]
        assert D(educ["aplicado_proprio"]) == D("800.00")
        assert D(educ["aplicado"]) == D("800.00")  # ISS não tem retenção do Fundeb
        assert educ["atingido"] is True  # R$ 800 ≥ 25% de R$ 3.000 (R$ 750)

        r = await _put(admin_engine, t.id, t.slug, cadastro,
                       f"/api/v2/pagamentos/fontes/{fonte.id}", {"indice_aplicacao": "FUNDEB"})
        assert r.status_code == 422, r.text

        # Criar a fonte já marcada também grava a marcação (e os demais campos,
        # que a criação perdia antes do SI-114).
        from tests.test_pagamentos_f4_retencao import _post
        r = await _post(admin_engine, t.id, t.slug, cadastro, "/api/v2/pagamentos/fontes", {
            "codigo": "1500.1002", "descricao": "Recursos próprios — ASPS",
            "esfera_origem": "municipal", "indice_aplicacao": "SAUDE"})
        assert r.status_code == 201, r.text
        assert r.json()["indice_aplicacao"] == "SAUDE"
        assert r.json()["esfera_origem"] == "municipal"
    finally:
        await _limpar_indices(admin_engine, t.id)
