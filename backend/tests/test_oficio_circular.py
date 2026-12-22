"""Ofício circular (SI-97, RF-07): um processo enviado a várias unidades, com
ciência por unidade, resposta em processo novo e listas de unidades salvas.

Tudo por HTTP e com usuários COMUNS (o super-usuário passa por cima de sigilo
e permissão; um teste com ele não provaria nada). Cenário do SI-96
(`test_copia_processo`):
- `dono`     — Ouvidoria (unidade dona), abre e envia a circular.
- `estranho` — Saúde, sem vínculo até a circular.
- `leitor`   — Saúde, só LEITURA em `processo`.
- `obreiro`  — Obras.
- `fora`     — servidor de OUTRA prefeitura.

"Pronto quando" do card: enviar a várias unidades; cada uma recebe e dá
ciência; quem enviou vê quem recebeu; usuário comum e entre municípios.
"""
from __future__ import annotations

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.main import app
from tests.test_anexo_versao import _limpar, _prefeitura, _sm
from tests.test_avaliacao_documento import _como
from tests.test_corresponsaveis import _limpar_extra, _so_leitura
from tests.test_sigilo_restrito import _abrir, _servidor, _unidade, _ve


@pytest_asyncio.fixture
async def cen(admin_engine):
    a = await _prefeitura(admin_engine, "circ-a-")
    b = await _prefeitura(admin_engine, "circ-b-")
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        a["saude"] = await _unidade(s, t, "Saúde")
        a["obras"] = await _unidade(s, t, "Obras")
        a["dono"] = await _servidor(s, t, a["unidade"])
        a["estranho"] = await _servidor(s, t, a["saude"])
        a["leitor"] = await _servidor(s, t, a["saude"])
        await _so_leitura(s, a["leitor"])
        a["obreiro"] = await _servidor(s, t, a["obras"])
        a["fora"] = await _servidor(s, b["tenant"].id, b["unidade"])
        a["unidade_fora"] = b["unidade"]
        a["assunto"], a["tipo"] = (await s.execute(text(
            "SELECT id, id_tipo_processo FROM protocolos.assunto WHERE tenant_id=:t LIMIT 1"
        ), {"t": t})).one()
        a["manifestante"] = (await s.execute(text(
            "SELECT id FROM protocolos.manifestante WHERE tenant_id=:t LIMIT 1"
        ), {"t": t})).scalar_one()
        await s.commit()
    yield a
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()
    for pref in (a, b):
        async with _sm(admin_engine)() as s:
            await s.execute(
                text("DELETE FROM aprimora_py.lista_unidades WHERE tenant_id=:t"),
                {"t": pref["tenant"].id},
            )
            await s.commit()
        await _limpar_extra(admin_engine, pref["tenant"].id)
        await _limpar(admin_engine, pref["tenant"].id)


async def _enviar(admin_engine, a, pid: int, unidades: list[int], quem="dono"):
    async with _como(admin_engine, a, quem) as cli:
        return await cli.post(f"/api/v2/processos/{pid}/circular", json={"ids_unidade": unidades})


async def _painel(admin_engine, a, pid: int, quem="dono") -> dict:
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get(f"/api/v2/processos/{pid}/circular")
        assert r.status_code == 200, r.text
    return r.json()


async def _linha(painel: dict, id_unidade: int) -> dict:
    return next(d for d in painel["destinos"] if d["id_unidade"] == id_unidade and d["ativo"])


async def _na_caixa(admin_engine, a, quem: str) -> tuple[set[int], int]:
    async with _como(admin_engine, a, quem) as cli:
        lista = (await cli.get(
            "/api/v2/processos", params={"caixa": "ciencia", "ativos": 0, "page_size": 100}
        )).json()
        contagem = (await cli.get("/api/v2/processos/caixas")).json()["ciencia"]
    return {i["id"] for i in lista["items"]}, contagem


@pytest.mark.asyncio
async def test_envio_ciencia_e_caixa(admin_engine, cen):
    """AC do card, no restrito: cada unidade recebe (vê, tem aviso e caixa),
    dá ciência UMA vez por qualquer lotado, e quem enviou acompanha."""
    a = cen
    pid = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    assert not await _ve(admin_engine, a, "estranho", pid)

    r = await _enviar(admin_engine, a, pid, [a["saude"], a["obras"]])
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["total"] == 2 and p["com_ciencia"] == 0
    assert p["minhas_pendentes"] == [] and p["minhas_unidades"] == []

    # Recebeu: vê (vínculo do restrito), está na caixa da unidade e tem aviso.
    assert await _ve(admin_engine, a, "estranho", pid)
    assert await _na_caixa(admin_engine, a, "estranho") == ({pid}, 1)
    assert await _na_caixa(admin_engine, a, "dono") == (set(), 0)
    async with _sm(admin_engine)() as s:
        avisados = set((await s.execute(text(
            "SELECT id_usuario FROM aprimora_py.notificacao "
            "WHERE tenant_id=:t AND tipo='circular_recebida'"
        ), {"t": a["tenant"].id})).scalars().all())
    assert avisados == {a["estranho"], a["leitor"], a["obreiro"]}

    saude = await _linha(p, a["saude"])
    # Quem não é lotado na Saúde não dá ciência por ela.
    async with _como(admin_engine, a, "obreiro") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/circular/{saude['id']}/ciencia")
        assert r.status_code == 403, r.text
    # Nem o próprio remetente.
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/circular/{saude['id']}/ciencia")
        assert r.status_code == 403, r.text

    # Quem só LÊ, lotado na Saúde, dá ciência pela unidade.
    vista = await _painel(admin_engine, a, pid, "leitor")
    assert vista["minhas_pendentes"] == [saude["id"]]
    async with _como(admin_engine, a, "leitor") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/circular/{saude['id']}/ciencia")
        assert r.status_code == 200, r.text
        assert r.json()["minhas_pendentes"] == []
        # A unidade não "sai" da circular sozinha.
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/linha/{saude['id']}")
        assert r.status_code == 403, r.text
    # Uma ciência por unidade: o colega já não pode dar outra.
    async with _como(admin_engine, a, "estranho") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/circular/{saude['id']}/ciencia")
        assert r.status_code == 409, r.text

    assert await _na_caixa(admin_engine, a, "estranho") == (set(), 0)
    assert await _na_caixa(admin_engine, a, "obreiro") == ({pid}, 1)
    p = await _painel(admin_engine, a, pid)
    assert p["total"] == 2 and p["com_ciencia"] == 1
    linha = await _linha(p, a["saude"])
    assert linha["id_usuario_ciencia"] == a["leitor"] and linha["ciencia_em"]
    # "Quem acompanha" marca a linha como circular.
    async with _como(admin_engine, a, "dono") as cli:
        lista = (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).json()
    assert {li["id_unidade"] for li in lista if li["circular"]} == {a["saude"], a["obras"]}


@pytest.mark.asyncio
async def test_outro_municipio_nada_grava(admin_engine, cen):
    """Uma unidade de fora derruba o envio inteiro (422), sem gravar as
    outras; o seletor não a lista; o servidor de fora não alcança nada."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    r = await _enviar(admin_engine, a, pid, [a["saude"], a["unidade_fora"]])
    assert r.status_code == 422, r.text
    assert (await _painel(admin_engine, a, pid))["total"] == 0

    async with _como(admin_engine, a, "dono") as cli:
        opcoes = (await cli.get(f"/api/v2/processos/{pid}/circular/unidades")).json()
    ids = {o["id"] for o in opcoes}
    assert a["unidade_fora"] not in ids and {a["saude"], a["obras"]} <= ids
    local = next(o for o in opcoes if o["id"] == a["unidade"])
    assert local["indisponivel"]

    async with _como(admin_engine, a, "fora") as cli:
        r = await cli.get(f"/api/v2/processos/{pid}/circular")
        assert r.status_code in (403, 404), r.text
        r = await cli.post(
            f"/api/v2/processos/{pid}/circular", json={"ids_unidade": [a["unidade_fora"]]}
        )
        assert r.status_code in (403, 404), r.text


@pytest.mark.asyncio
async def test_regras_do_envio(admin_engine, cen):
    """Rascunho não envia; o local atual e quem já recebeu são pulados; cópia
    simples vira circular guardando o histórico; quem só lê não envia."""
    a = cen
    rasc = (await _abrir(admin_engine, a, "interno", rascunho=True)).json()["id"]
    assert (await _enviar(admin_engine, a, rasc, [a["saude"]])).status_code == 409

    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis",
            json={"papel": "copia", "id_unidade": a["obras"]},
        )
        assert r.status_code == 201, r.text

    r = await _enviar(admin_engine, a, pid, [a["unidade"], a["saude"], a["obras"]])
    assert r.status_code == 201, r.text
    assert {d["id_unidade"] for d in r.json()["destinos"] if d["ativo"]} == {
        a["saude"], a["obras"]
    }
    async with _como(admin_engine, a, "dono") as cli:
        lista = (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).json()
    obras = [li for li in lista if li["id_unidade"] == a["obras"]]
    assert sorted((li["ativo"], li["circular"]) for li in obras) == [(False, False), (True, True)]

    # Tudo já recebeu: 409.
    assert (await _enviar(admin_engine, a, pid, [a["saude"], a["unidade"]])).status_code == 409
    # Só leitura não envia.
    assert (await _enviar(admin_engine, a, pid, [a["obras"]], quem="leitor")).status_code == 403


@pytest.mark.asyncio
async def test_resposta_em_processo_novo(admin_engine, cen):
    """A unidade responde num processo NOVO dela, ligado à circular; responder
    vale como ciência; uma resposta por unidade; só quem é lotado."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    p = (await _enviar(admin_engine, a, pid, [a["saude"], a["obras"]])).json()
    saude = await _linha(p, a["saude"])

    async def _responder(quem: str, linha: int, unidade: int):
        async with _como(admin_engine, a, quem) as cli:
            return await cli.post("/api/v2/processos", json={
                "id_assunto": a["assunto"], "id_manifestante": a["manifestante"],
                "id_unidade_proprietaria": unidade, "nivel_sigilo": "interno",
                "publico": False, "id_circular_resposta": linha,
            })

    # Obras não responde pela Saúde; a resposta nasce na unidade da circular.
    assert (await _responder("obreiro", saude["id"], a["obras"])).status_code == 403
    assert (await _responder("estranho", saude["id"], a["obras"])).status_code == 422

    r = await _responder("estranho", saude["id"], a["saude"])
    assert r.status_code == 201, r.text
    resposta = r.json()
    assert resposta["id_unidade_proprietaria"] == a["saude"]

    p = await _painel(admin_engine, a, pid)
    linha = await _linha(p, a["saude"])
    assert linha["id_processo_resposta"] == resposta["id"]
    assert linha["numero_resposta"] == resposta["numero_processo"]
    assert linha["respondido_em"]
    assert linha["id_usuario_ciencia"] == a["estranho"]
    assert p["com_resposta"] == 1 and p["com_ciencia"] == 1

    assert (await _responder("leitor", saude["id"], a["saude"])).status_code in (403, 409)
    assert (await _responder("estranho", saude["id"], a["saude"])).status_code == 409
    # Linha inexistente / de outro município: 404.
    assert (await _responder("estranho", 999_999_999, a["saude"])).status_code == 404


@pytest.mark.asyncio
async def test_listas_salvas_sao_do_usuario(admin_engine, cen):
    a = cen
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post("/api/v2/listas-unidades", json={
            "nome": "Secretarias", "ids_unidade": [a["saude"], a["obras"], a["saude"]],
        })
        assert r.status_code == 201, r.text
        lista = r.json()
        assert lista["ids_unidade"] == [a["saude"], a["obras"]]
        r = await cli.post("/api/v2/listas-unidades", json={
            "nome": "secretarias", "ids_unidade": [a["saude"]],
        })
        assert r.status_code == 409, r.text
        r = await cli.post("/api/v2/listas-unidades", json={
            "nome": "Fora", "ids_unidade": [a["unidade_fora"]],
        })
        assert r.status_code == 422, r.text

    # De outro usuário: não aparece e não se mexe (404).
    async with _como(admin_engine, a, "estranho") as cli:
        assert (await cli.get("/api/v2/listas-unidades")).json() == []
        r = await cli.put(f"/api/v2/listas-unidades/{lista['id']}", json={
            "nome": "Minha", "ids_unidade": [a["saude"]],
        })
        assert r.status_code == 404, r.text
        assert (await cli.delete(f"/api/v2/listas-unidades/{lista['id']}")).status_code == 404

    # Unidade excluída some da lista na leitura.
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE utils.unidade_trabalho SET excluido=true WHERE id=:u"
        ), {"u": a["obras"]})
        await s.commit()
    async with _como(admin_engine, a, "dono") as cli:
        [li] = (await cli.get("/api/v2/listas-unidades")).json()
        assert li["ids_unidade"] == [a["saude"]]
        r = await cli.put(f"/api/v2/listas-unidades/{lista['id']}", json={
            "nome": "Só a Saúde", "ids_unidade": [a["saude"]],
        })
        assert r.status_code == 200 and r.json()["nome"] == "Só a Saúde"
        assert (await cli.delete(f"/api/v2/listas-unidades/{lista['id']}")).status_code == 204
        assert (await cli.get("/api/v2/listas-unidades")).json() == []
