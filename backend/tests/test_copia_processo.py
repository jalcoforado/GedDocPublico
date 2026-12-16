"""Cópia do processo para unidades e pessoas que só acompanham (SI-96, RF-08).

Tudo por HTTP e com usuários COMUNS (o super-usuário passa por cima de sigilo
e permissão; um teste com ele não provaria nada).

Cenário (o mesmo do SI-76, `test_corresponsaveis`):
- `dono`     — Ouvidoria (unidade dona), credencial interno; abre e põe em cópia.
- `estranho` — Saúde, credencial interno, sem vínculo até a cópia.
- `leitor`   — Saúde, só LEITURA em `processo` (sem atualizar).
- `obreiro`  — Obras, credencial interno (unidade em cópia no encaminhamento).
- `fora`     — servidor de OUTRA prefeitura.

"Pronto quando" do card: dá para pôr e tirar uma unidade em cópia; ela vê o
processo e recebe aviso; teste com usuário comum e entre municípios;
histórico preservado.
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
    a = await _prefeitura(admin_engine, "copia-a-")
    b = await _prefeitura(admin_engine, "copia-b-")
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


async def _copiar(admin_engine, a, pid: int, *, unidade=None, pessoa=None, quem="dono"):
    corpo = {"papel": "copia"}
    if unidade is not None:
        corpo["id_unidade"] = unidade
    if pessoa is not None:
        corpo["id_usuario"] = pessoa
    async with _como(admin_engine, a, quem) as cli:
        return await cli.post(f"/api/v2/processos/{pid}/corresponsaveis", json=corpo)


async def _item(admin_engine, a, quem: str, pid: int, **params) -> dict | None:
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get("/api/v2/processos", params={"page_size": 100, **params})
        assert r.status_code == 200, r.text
    return next((i for i in r.json()["items"] if i["id"] == pid), None)


async def _avisados(admin_engine, a, pid: int) -> set[int]:
    async with _sm(admin_engine)() as s:
        return set((await s.execute(text(
            "SELECT id_usuario FROM aprimora_py.notificacao "
            "WHERE tenant_id=:t AND tipo='copia_recebida' AND link_url=:l"
        ), {"t": a["tenant"].id, "l": f"/m/protocolo/processos/{pid}"})).scalars().all())


@pytest.mark.asyncio
async def test_unidade_em_copia_ve_recebe_aviso_e_sai(admin_engine, cen):
    """AC do card, no restrito: a cópia é vínculo (SI-64). Quem é lotado na
    unidade vê o processo com o selo, sem ele entrar no "Meus"; recebe aviso;
    quem só lê tira a própria unidade da cópia; o histórico fica."""
    a = cen
    pid = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    assert not await _ve(admin_engine, a, "estranho", pid)

    r = await _copiar(admin_engine, a, pid, unidade=a["saude"])
    assert r.status_code == 201, r.text
    [linha] = r.json()
    assert linha["papel"] == "copia" and linha["tipo_alvo"] == "unidade"
    assert linha["nome"] == "Saúde" and linha["id_usuario"] is None

    assert await _ve(admin_engine, a, "estranho", pid)
    item = await _item(admin_engine, a, "estranho", pid)
    assert item["em_copia"] is True
    assert await _item(admin_engine, a, "estranho", pid, escopo="meus") is None
    # Para quem não está em cópia, sem selo.
    assert (await _item(admin_engine, a, "dono", pid))["em_copia"] is False
    async with _como(admin_engine, a, "estranho") as cli:
        assert (await cli.get(f"/api/v2/processos/{pid}")).json()["em_copia"] is True

    assert await _avisados(admin_engine, a, pid) == {a["estranho"], a["leitor"]}
    async with _sm(admin_engine)() as s:
        audit = (await s.execute(text(
            "SELECT id_usuario FROM aprimora_py.audit_log WHERE tenant_id=:t "
            "AND acao='processo.copia_adicionada' AND id_entidade=:p"
        ), {"t": a["tenant"].id, "p": pid})).scalars().all()
    assert audit == [a["dono"]]

    # Duplicada: 409.
    assert (await _copiar(admin_engine, a, pid, unidade=a["saude"])).status_code == 409

    # Quem só lê, lotado na unidade, tira a unidade da cópia.
    async with _como(admin_engine, a, "leitor") as cli:
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/linha/{linha['id']}")
        assert r.status_code == 200, r.text
    [hist] = r.json()
    assert hist["ativo"] is False and hist["id_usuario_removeu"] == a["leitor"]
    assert not await _ve(admin_engine, a, "estranho", pid)


@pytest.mark.asyncio
async def test_quem_nao_e_da_unidade_nem_pode_editar_nao_tira_a_copia(admin_engine, cen):
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    [linha] = (await _copiar(admin_engine, a, pid, unidade=a["obras"])).json()
    # `leitor` é da Saúde e só lê: não mexe na cópia de Obras nem põe cópia.
    async with _como(admin_engine, a, "leitor") as cli:
        r = await cli.delete(f"/api/v2/processos/{pid}/corresponsaveis/linha/{linha['id']}")
        assert r.status_code == 403, r.text
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis",
            json={"papel": "copia", "id_unidade": a["saude"]},
        )
        assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_outro_municipio(admin_engine, cen):
    """Unidade de outra prefeitura é recusada e não aparece no seletor; o
    servidor de fora leva 404 nas rotas."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    r = await _copiar(admin_engine, a, pid, unidade=a["unidade_fora"])
    assert r.status_code == 422, r.text
    async with _como(admin_engine, a, "dono") as cli:
        opcoes = (await cli.get(
            f"/api/v2/processos/{pid}/corresponsaveis/candidatos", params={"tipo": "unidade"}
        )).json()
    ids = {o["id"] for o in opcoes}
    assert a["unidade_fora"] not in ids
    assert {a["saude"], a["obras"]} <= ids
    # O local atual não é candidato (o processo já está lá).
    assert a["unidade"] not in ids
    assert all(o["tipo"] == "unidade" for o in opcoes)

    # O token de outro município é barrado já na autenticação deste (403),
    # antes do guard de sigilo (404): nos dois casos nada vaza.
    async with _como(admin_engine, a, "fora") as cli:
        r = await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")
        assert r.status_code in (403, 404), r.text
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis",
            json={"papel": "copia", "id_unidade": a["unidade_fora"]},
        )
        assert r.status_code in (403, 404), r.text


@pytest.mark.asyncio
async def test_pessoa_em_copia_e_troca_de_papel(admin_engine, cen):
    """Pessoa em cópia tem selo e não entra no "Meus"; trocar para
    corresponsável a leva para o "Meus" e guarda as duas linhas. Unidade não
    vira corresponsável."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    [linha] = (await _copiar(admin_engine, a, pid, pessoa=a["estranho"])).json()
    assert linha["tipo_alvo"] == "pessoa" and linha["papel"] == "copia"
    assert (await _item(admin_engine, a, "estranho", pid))["em_copia"] is True
    assert await _item(admin_engine, a, "estranho", pid, escopo="meus") is None
    assert a["estranho"] in await _avisados(admin_engine, a, pid)

    # Já acompanha: adicionar de novo (outro papel) é 409 com a dica.
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis", json={"id_usuario": a["estranho"]}
        )
        assert r.status_code == 409 and "Troque o papel" in r.json()["detail"]
        r = await cli.patch(
            f"/api/v2/processos/{pid}/corresponsaveis/linha/{linha['id']}",
            json={"papel": "corresponsavel"},
        )
        assert r.status_code == 200, r.text
    hist = r.json()
    assert [(h["papel"], h["ativo"]) for h in hist] == [
        ("corresponsavel", True), ("copia", False)
    ]
    assert await _item(admin_engine, a, "estranho", pid, escopo="meus") is not None
    assert (await _item(admin_engine, a, "estranho", pid))["em_copia"] is False

    # Unidade como corresponsável: o schema recusa.
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(
            f"/api/v2/processos/{pid}/corresponsaveis",
            json={"papel": "corresponsavel", "id_unidade": a["obras"]},
        )
        assert r.status_code == 422, r.text
        [u] = [x for x in (await _copiar(admin_engine, a, pid, unidade=a["obras"])).json()
               if x["tipo_alvo"] == "unidade"]
        r = await cli.patch(
            f"/api/v2/processos/{pid}/corresponsaveis/linha/{u['id']}",
            json={"papel": "corresponsavel"},
        )
        assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_encaminhar_com_copia(admin_engine, cen):
    """"Com cópia para" no Encaminhar: Obras entra em cópia, o destino é
    pulado. Unidade de outro município barra o envio inteiro antes de tramitar."""
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/encaminhamentos", json={
            "id_unidade_destino": a["saude"], "id_prioridade": a["prioridade"],
            "despacho": "Segue.", "ids_unidades_copia": [a["unidade_fora"]],
        })
        assert r.status_code == 422, r.text
        # Nada tramitou: o processo continua sem envio a decidir.
        assert (await cli.get(f"/api/v2/processos/{pid}")).json()[
            "pode_receber_encaminhamento"
        ] is None

        r = await cli.post(f"/api/v2/processos/{pid}/encaminhamentos", json={
            "id_unidade_destino": a["saude"], "id_prioridade": a["prioridade"],
            "despacho": "Segue.", "ids_unidades_copia": [a["obras"], a["saude"]],
        })
        assert r.status_code == 200, r.text
        lista = (await cli.get(f"/api/v2/processos/{pid}/corresponsaveis")).json()
    assert [(x["id_unidade"], x["papel"], x["ativo"]) for x in lista] == [
        (a["obras"], "copia", True)
    ]
    assert a["obreiro"] in await _avisados(admin_engine, a, pid)
    assert (await _item(admin_engine, a, "obreiro", pid))["em_copia"] is True
