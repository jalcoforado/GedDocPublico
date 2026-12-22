"""Indicadores de avaliação (RF-04) e corresponsáveis (RF-09) nos relatórios
(SI-81).

Pela API e com usuários COMUNS, no cenário do SI-73
(`test_avaliacao_documento.py`): `servidor` pede, `avaliador` decide.

"Pronto quando" do card: os números batem com as caixas de avaliação (a
"Para avaliar" e os filtros dela) e com os corresponsáveis do processo; quem
não alcança o processo não os vê.
"""
from __future__ import annotations
from app.utils.relogio import hoje_brasilia

import json
from datetime import date, timedelta

import pytest
import pytest_asyncio
from sqlalchemy import text

from tests.test_anexo_versao import _sm
from tests.test_avaliacao_documento import (
    JUSTIFICATIVA,
    _como,
    _pedir,
    _tres_documentos,
    cen,  # noqa: F401 — fixture
)

URL = "/api/v2/relatorios"


@pytest_asyncio.fixture
async def ctx(admin_engine, cen):  # noqa: F811
    a = cen["a"]
    yield a
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "DELETE FROM aprimora_py.processo_corresponsavel WHERE tenant_id=:t"
        ), {"t": a["tenant"].id})
        await s.commit()


async def _avaliacao(admin_engine, a, quem: str) -> dict:
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get(f"{URL}/gerencial.json")
    assert r.status_code == 200, r.text
    return r.json()["avaliacao"]


async def _caixa(admin_engine, a, **params) -> int:
    async with _como(admin_engine, a, "avaliador") as cli:
        r = await cli.get("/api/v2/avaliacoes", params={"papel": "avaliador", **params})
    assert r.status_code == 200, r.text
    return r.json()["total"]


async def _montado(admin_engine, a, quem: str, **filtros) -> dict[int, dict]:
    d = {"colunas": ["aval_pendentes", "corresponsaveis"], "filtros": filtros}
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get(f"{URL}/montado.json", params={"d": json.dumps(d)})
    assert r.status_code == 200, r.text
    return {linha["id"]: linha["valores"] for linha in r.json()["linhas"]}


@pytest.mark.asyncio
async def test_indicadores_batem_com_a_caixa_para_avaliar(admin_engine, ctx):
    a = ctx
    projeto, memorial, art = await _tres_documentos(admin_engine, a)
    r = await _pedir(admin_engine, a, [projeto, memorial, art],
                     prazo=(hoje_brasilia() + timedelta(days=3)).isoformat())
    assert r.status_code == 201, r.text
    pedido = r.json()
    # O prazo não aceita data passada na criação: vence "por fora".
    async with _sm(admin_engine)() as s:
        await s.execute(text("UPDATE protocolos.avaliacao_pedido SET prazo=:d WHERE id=:p"),
                        {"d": hoje_brasilia() - timedelta(days=1), "p": pedido["id"]})
        await s.commit()

    av = await _avaliacao(admin_engine, a, "avaliador")
    assert av["pendentes"] == await _caixa(admin_engine, a, situacao="pendente") == 1
    assert av["prazo_vencido"] == await _caixa(admin_engine, a, prazo_vencido=True) == 1
    assert [(x["id_usuario"], x["pendentes"], x["concluidos"]) for x in av["por_avaliador"]] == [
        (a["avaliador"], 1, 0)]
    assert av["documentos_decididos"] == 0 and av["taxa_devolucao"] is None
    linhas = await _montado(admin_engine, a, "servidor")
    assert linhas[a["principal"]]["aval_pendentes"] == 3

    item = {i["id_anexo"]: i["id"] for i in pedido["itens"]}
    async with _como(admin_engine, a, "avaliador") as cli:
        r = await cli.post(f"/api/v2/avaliacoes/{pedido['id']}/decisoes", json={"decisoes": [
            {"id_item": item[projeto], "resultado": "aprovado"},
            {"id_item": item[memorial], "resultado": "aprovado"},
            {"id_item": item[art], "resultado": "devolvido", "justificativa": JUSTIFICATIVA},
        ]})
        assert r.status_code == 200, r.text

    av = await _avaliacao(admin_engine, a, "avaliador")
    assert av["pendentes"] == av["prazo_vencido"] == 0
    assert av["concluidos"] == await _caixa(admin_engine, a, situacao="concluida") == 1
    assert (av["documentos_decididos"], av["documentos_devolvidos"]) == (3, 1)
    assert av["taxa_devolucao"] == 33.3
    assert av["minutos_medio_decisao"] is not None
    # Um documento devolvido, num pedido que a caixa marca "precisa corrigir".
    assert av["devolvidos_sem_correcao"] == 1
    assert await _caixa(admin_engine, a, precisa_corrigir=True) == 1
    assert [(x["pendentes"], x["concluidos"]) for x in av["por_avaliador"]] == [(0, 1)]
    linhas = await _montado(admin_engine, a, "servidor")
    assert linhas[a["principal"]]["aval_pendentes"] == 0
    # O PDF gerencial sai com a seção e a tabela por avaliador.
    async with _como(admin_engine, a, "avaliador") as cli:
        r = await cli.get(f"{URL}/gerencial.pdf")
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


@pytest.mark.asyncio
async def test_corresponsaveis_no_montado_coluna_e_filtro(admin_engine, ctx):
    a = ctx
    async with _sm(admin_engine)() as s:
        nomes = dict((await s.execute(text(
            "SELECT id, nome FROM utils.usuario WHERE id = ANY(:ids)"
        ), {"ids": [a["avaliador"], a["colega"]]})).all())
        for uid, removido in ((a["avaliador"], False), (a["colega"], False),
                              (a["sem_permissao"], True)):
            await s.execute(text("""
                INSERT INTO aprimora_py.processo_corresponsavel
                    (tenant_id, id_processo, id_usuario, id_usuario_adicionou,
                     adicionado_em, id_usuario_removeu, removido_em)
                VALUES (:t, :p, :u, :quem, now(), :rem_por, :rem_em)
            """), {"t": a["tenant"].id, "p": a["principal"], "u": uid, "quem": a["servidor"],
                   "rem_por": a["servidor"] if removido else None,
                   "rem_em": None if not removido else hoje_brasilia()})
        await s.commit()

    todos = await _montado(admin_engine, a, "servidor")
    # Só os ativos, em ordem de nome; quem foi removido não aparece.
    assert todos[a["principal"]]["corresponsaveis"] == ", ".join(
        sorted([nomes[a["avaliador"]], nomes[a["colega"]]]))
    assert todos[a["outro"]]["corresponsaveis"] is None

    so_com = await _montado(admin_engine, a, "servidor", tem_corresponsavel=True)
    assert set(so_com) == {a["principal"]}


@pytest.mark.asyncio
async def test_quem_nao_alcanca_o_processo_nao_ve_os_numeros(admin_engine, ctx):
    a = ctx
    r = await _pedir(admin_engine, a, await _tres_documentos(admin_engine, a))
    assert r.status_code == 201, r.text
    async with _sm(admin_engine)() as s:
        await s.execute(text("""
            INSERT INTO aprimora_py.processo_corresponsavel
                (tenant_id, id_processo, id_usuario, id_usuario_adicionou, adicionado_em)
            VALUES (:t, :p, :u, :u, now())
        """), {"t": a["tenant"].id, "p": a["principal"], "u": a["colega"]})
        await s.commit()
    assert (await _avaliacao(admin_engine, a, "avaliador"))["pendentes"] == 1

    # A credencial (interno) deixa de alcançar o processo.
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.processo SET nivel_sigilo='secreto' WHERE id=:p"
        ), {"p": a["principal"]})
        await s.commit()

    av = await _avaliacao(admin_engine, a, "avaliador")
    assert av["pendentes"] == 0 and av["por_avaliador"] == []
    assert await _caixa(admin_engine, a, situacao="pendente") == 0  # a caixa concorda
    assert a["principal"] not in await _montado(admin_engine, a, "servidor")
    assert a["principal"] not in await _montado(
        admin_engine, a, "servidor", tem_corresponsavel=True)
