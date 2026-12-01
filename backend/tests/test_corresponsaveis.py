"""Corresponsáveis pelo processo (SI-76, RF-09).

Tudo por HTTP e com usuários COMUNS (o super-usuário passa por cima de sigilo
e permissão; um teste com ele não provaria nada).

Cenário (reaproveita o do SI-64, `test_sigilo_restrito`):
- `dono`     — Ouvidoria (unidade dona), credencial interno; abre e adiciona.
- `estranho` — Saúde, credencial interno, sem vínculo: é quem vira corresponsável.
- `leitor`   — Saúde, só LEITURA em `processo` (sem atualizar).
- `fora`     — servidor de OUTRA prefeitura.

"Pronto quando" do card: usuário comum adiciona; o processo aparece no "Meus"
do corresponsável; usuário de outro município é recusado.
"""
from __future__ import annotations

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.main import app
from tests.test_anexo_versao import _limpar, _prefeitura, _sm
from tests.test_avaliacao_documento import _como
from tests.test_sigilo_restrito import _abrir, _servidor, _unidade, _ve


async def _so_leitura(s, uid: int) -> None:
    await s.execute(text("""
        UPDATE utils.grupo_transacao SET inserir=false, atualizar=false, excluir=false
         WHERE id_grupo IN (SELECT id_grupo FROM utils.usuario_grupo WHERE id_usuario=:u)
    """), {"u": uid})


async def _limpar_extra(admin_engine, t: int) -> None:
    async with _sm(admin_engine)() as s:
        for stmt in (
            "DELETE FROM aprimora_py.processo_corresponsavel WHERE tenant_id=:t",
            "DELETE FROM aprimora_py.notificacao WHERE tenant_id=:t",
            "UPDATE protocolos.processo SET id_ultima_movimentacao=NULL WHERE tenant_id=:t",
            "DELETE FROM protocolos.encaminhamento WHERE tenant_id=:t",
            "DELETE FROM protocolos.despacho WHERE tenant_id=:t",
        ):
            await s.execute(text(stmt), {"t": t})
        await s.commit()


@pytest_asyncio.fixture
async def cen(admin_engine):
    a = await _prefeitura(admin_engine, "cores-a-")
    b = await _prefeitura(admin_engine, "cores-b-")
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        a["saude"] = await _unidade(s, t, "Saúde")
        a["dono"] = await _servidor(s, t, a["unidade"])
        a["estranho"] = await _servidor(s, t, a["saude"])
        a["leitor"] = await _servidor(s, t, a["saude"])
        await _so_leitura(s, a["leitor"])
        a["fora"] = await _servidor(s, b["tenant"].id, b["unidade"])
        a["assunto"], a["tipo"] = (await s.execute(text(
            "SELECT id, id_tipo_processo FROM protocolos.assunto WHERE tenant_id=:t LIMIT 1"
        ), {"t": t})).one()
        a["manifestante"] = (await s.execute(text(
            "SELECT id FROM protocolos.manifestante WHERE tenant_id=:t LIMIT 1"
        ), {"t": t})).scalar_one()
        a["prioridade"] = (await s.execute(text(
            "SELECT id FROM protocolos.prioridade WHERE excluido = false ORDER BY id LIMIT 1"
        ))).scalar_one()
        await s.commit()
    yield a
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()
    for pref in (a, b):
        await _limpar_extra(admin_engine, pref["tenant"].id)
        await _limpar(admin_engine, pref["tenant"].id)


async def _meus(admin_engine, a, quem: str) -> set[int]:
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get("/api/v2/processos", params={"escopo": "meus", "page_size": 100})
        assert r.status_code == 200, r.text
        return {i["id"] for i in r.json()["items"]}


async def _adicionar(admin_engine, a, pid: int, alvo: int, quem: str = "dono"):
    async with _como(admin_engine, a, quem) as cli:
        return await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis", json={"id_usuario": alvo}
        )


@pytest.mark.asyncio
async def test_usuario_comum_adiciona_e_aparece_no_meus(admin_engine, cen):
    """AC do card. O corresponsável é de OUTRA unidade (não precisa ser da
    unidade), recebe aviso no sino e a auditoria registra quem fez."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    assert pid not in await _meus(admin_engine, a, "estranho")

    r = await _adicionar(admin_engine, a, pid, a["estranho"])
    assert r.status_code == 201, r.text
    [linha] = r.json()
    assert linha["id_usuario"] == a["estranho"] and linha["ativo"] is True
    assert linha["id_usuario_adicionou"] == a["dono"]

    assert pid in await _meus(admin_engine, a, "estranho")
    # O "Meus" de quem não é corresponsável não muda.
    assert pid not in await _meus(admin_engine, a, "leitor")

    async with _sm(admin_engine)() as s:
        notif = (await s.execute(text(
            "SELECT tipo, link_url FROM aprimora_py.notificacao "
            "WHERE tenant_id=:t AND id_usuario=:u"
        ), {"t": a["tenant"].id, "u": a["estranho"]})).all()
        audit = (await s.execute(text(
            "SELECT id_usuario FROM aprimora_py.audit_log WHERE tenant_id=:t "
            "AND acao='processo.corresponsavel_adicionado' AND id_entidade=:p"
        ), {"t": a["tenant"].id, "p": pid})).scalars().all()
    assert ("corresponsavel_adicionado", f"/m/protocolo/processos/{pid}") in notif
    assert audit == [a["dono"]]

    # Duplicado: 409, sem segunda linha.
    r = await _adicionar(admin_engine, a, pid, a["estranho"])
    assert r.status_code == 409, r.text


@pytest.mark.asyncio
async def test_outro_municipio_e_recusado(admin_engine, cen):
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    r = await _adicionar(admin_engine, a, pid, a["fora"])
    assert r.status_code == 422, r.text
    async with _como(admin_engine, a, "dono") as cli:
        candidatos = (await cli.get(
            f"/api/v2/processos/{pid}/corresponsaveis/candidatos"
        )).json()
        assert (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).json() == []
    ids = {c["id"] for c in candidatos}
    assert a["fora"] not in ids
    assert a["estranho"] in ids and a["leitor"] in ids


@pytest.mark.asyncio
async def test_restrito_corresponsavel_passa_a_ver_e_deixa_ao_sair(admin_engine, cen):
    """Decisão 1: o corresponsável conta como vínculo do restrito (SI-64)."""
    a = cen
    pid = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    assert not await _ve(admin_engine, a, "estranho", pid)

    assert (await _adicionar(admin_engine, a, pid, a["estranho"])).status_code == 201
    assert await _ve(admin_engine, a, "estranho", pid)
    assert pid in await _meus(admin_engine, a, "estranho")

    # Sai da lista sozinho (decisão 2): o histórico fica.
    async with _como(admin_engine, a, "estranho") as cli:
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/{a['estranho']}")
        assert r.status_code == 200, r.text
    [linha] = r.json()
    assert linha["ativo"] is False and linha["id_usuario_removeu"] == a["estranho"]
    assert not await _ve(admin_engine, a, "estranho", pid)
    assert pid not in await _meus(admin_engine, a, "estranho")

    # Readicionar cria linha nova; o histórico guarda as duas.
    assert (await _adicionar(admin_engine, a, pid, a["estranho"])).status_code == 201
    async with _como(admin_engine, a, "dono") as cli:
        hist = (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).json()
    assert [h["ativo"] for h in hist] == [True, False]


@pytest.mark.asyncio
async def test_credencial_abaixo_do_nivel_e_recusada(admin_engine, cen):
    """Fora do restrito a credencial tem de alcançar o nível; senão a pessoa
    veria o processo no "Meus" e levaria 404."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE utils.usuario SET nivel_acesso_sigilo='ostensivo' WHERE id=:u"
        ), {"u": a["estranho"]})
        await s.commit()
    r = await _adicionar(admin_engine, a, pid, a["estranho"])
    assert r.status_code == 422, r.text
    assert "credencial" in r.json()["detail"]


@pytest.mark.asyncio
async def test_corresponsavel_nao_ganha_poder_de_tramitar(admin_engine, cen):
    """Ser corresponsável só faz aparecer. Quem só lê continua sem encaminhar,
    sem arquivar, sem adicionar e sem tirar outra pessoa da lista."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    assert (await _adicionar(admin_engine, a, pid, a["leitor"])).status_code == 201
    assert (await _adicionar(admin_engine, a, pid, a["estranho"])).status_code == 201
    assert pid in await _meus(admin_engine, a, "leitor")

    async with _como(admin_engine, a, "leitor") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/encaminhamentos", json={
            "id_unidade_destino": a["saude"], "id_prioridade": a["prioridade"],
            "despacho": "Tentativa.",
        })
        assert r.status_code == 403, r.text
        r = await cli.post(f"/api/v2/processos/{pid}/arquivar", json={"motivo": "Tentativa"})
        assert r.status_code == 403, r.text
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis", json={"id_usuario": a["dono"]}
        )
        assert r.status_code == 403, r.text
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/{a['estranho']}")
        assert r.status_code == 403, r.text
        # A si mesmo pode tirar.
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/{a['leitor']}")
        assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_sigilo_nas_rotas_de_corresponsavel(admin_engine, cen):
    """Quem não vê o processo leva 404 em todas as rotas, sem confirmar que existe."""
    a = cen
    pid = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    async with _como(admin_engine, a, "estranho") as cli:
        assert (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).status_code == 404
        assert (await cli.get(
            f"/api/v2/processos/{pid}/corresponsaveis/candidatos"
        )).status_code == 404
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis", json={"id_usuario": a["estranho"]}
        )
        assert r.status_code == 404, r.text
