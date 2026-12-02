"""Encaminhar: a unidade de destino tem de ser do mesmo município — SI-80.

`id_unidade_destino` vem do pedido, e a FK do Postgres não filtra prefeitura
(regra das FKs "soft" no CLAUDE.md). Até aqui `encaminhar` não conferia: um id
de unidade de OUTRA prefeitura passava, e o processo "saía" do município.

O cenário é o de `test_processo_caixas.py`: `operador` é usuário COMUM lotado
na unidade A, e `na_mesa` está em A sem nada pendente. Os testes vão por HTTP,
porque o 404 é decisão do router (o service levanta o erro, o router traduz).

O terceiro teste é o controle: o mesmo pedido para uma unidade válida passa.
Sem ele, um 404 por qualquer outro motivo (permissão, sigilo, roteamento)
deixaria os dois primeiros verdes por engano.
"""
from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, text

from app.auth.deps import get_current_user
from app.main import app
from app.models import Encaminhamento, Processo, UnidadeTrabalho
from tests.conftest import arreio_tenant_http
from tests.test_processo_caixas import _como, _sm, cen  # noqa: F401 — fixture


async def _encaminha(admin_engine, cen, id_unidade_destino: int):
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(
            f"/api/v2/processos/{cen['procs']['na_mesa']}/encaminhamentos",
            json={"id_unidade_destino": id_unidade_destino, "id_prioridade": cen["prioridade"]},
        )


async def _envios_de_na_mesa(admin_engine, cen) -> int:
    async with _sm(admin_engine)() as s:
        return (await s.execute(
            select(func.count(Encaminhamento.id)).where(
                Encaminhamento.id_processo == cen["procs"]["na_mesa"],
                Encaminhamento.tenant_id == cen["tenant"].id,
            )
        )).scalar_one()


async def _local_de_na_mesa(admin_engine, cen) -> int | None:
    async with _sm(admin_engine)() as s:
        return (await s.execute(
            select(Processo.id_local_atual).where(Processo.id == cen["procs"]["na_mesa"])
        )).scalar_one()


@pytest.mark.asyncio
async def test_http_destino_de_outro_municipio_e_404(admin_engine, cen, two_tenants):
    outro, _ = two_tenants
    async with _sm(admin_engine)() as s:
        alheia = UnidadeTrabalho(tenant_id=outro, unidade_trabalho="Unidade de outra prefeitura",
                                 excluido=False)
        s.add(alheia)
        await s.commit()
        id_alheia = alheia.id
    try:
        r = await _encaminha(admin_engine, cen, id_alheia)
    finally:
        async with _sm(admin_engine)() as s:
            await s.execute(text("DELETE FROM utils.unidade_trabalho WHERE id=:u"), {"u": id_alheia})
            await s.commit()

    assert r.status_code == 404, r.text
    assert r.json()["detail"] == "Unidade de destino não encontrada"
    assert await _envios_de_na_mesa(admin_engine, cen) == 0
    assert await _local_de_na_mesa(admin_engine, cen) == cen["a"]


@pytest.mark.asyncio
async def test_http_destino_excluido_e_404(admin_engine, cen):
    async with _sm(admin_engine)() as s:
        excluida = UnidadeTrabalho(tenant_id=cen["tenant"].id, unidade_trabalho="Extinta",
                                   excluido=True)
        s.add(excluida)
        await s.commit()
        id_excluida = excluida.id

    r = await _encaminha(admin_engine, cen, id_excluida)

    assert r.status_code == 404, r.text
    assert await _envios_de_na_mesa(admin_engine, cen) == 0


@pytest.mark.asyncio
async def test_http_destino_do_municipio_segue_funcionando(admin_engine, cen):
    r = await _encaminha(admin_engine, cen, cen["b"])

    assert r.status_code == 200, r.text
    assert await _envios_de_na_mesa(admin_engine, cen) == 1
