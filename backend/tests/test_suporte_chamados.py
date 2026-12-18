"""Atendimento — chamados de suporte (migration 0167, `services/suporte.py`).

Trava as regras que o service promete:

- quem abriu vê o seu; a equipe (`suporte_equipe`) vê todos; os demais levam
  404 — inclusive o super-usuário do município que não está na equipe;
- nota interna (texto e anexo) nunca sai para o servidor;
- os três estados e a reabertura pela resposta do servidor;
- o pacote do Claude é só da equipe e leva a conversa inteira;
- exclusão é soft-delete.

Os usuários aqui NÃO têm grupo nem transação: as rotas não exigem permissão
(pedir ajuda não depende disso), então o teste prova que o acesso vem só do
vínculo com o chamado.
"""
from __future__ import annotations

import io
import uuid
import zipfile

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.main import app
from app.services import suporte, suporte_pacote
from tests.conftest import (
    admin_id_do_tenant,
    as_user_dependency,
    provisionar_tenant_de_teste,
)

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


def _sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def _usuario(engine, tenant_id: int, nome: str) -> int:
    async with _sm(engine)() as s:
        uid = (
            await s.execute(
                text(
                    "INSERT INTO utils.usuario (tenant_id, nome, email, senha, cpf, ativo, excluido) "
                    "VALUES (:t, :n, :e, '', :c, true, false) RETURNING id"
                ),
                {"t": tenant_id, "n": nome, "e": f"{uuid.uuid4().hex[:8]}@suporte.test",
                 "c": uuid.uuid4().hex[:11]},
            )
        ).scalar_one()
        await s.commit()
    return uid


@pytest_asyncio.fixture
async def cen(admin_engine):
    t = await provisionar_tenant_de_teste(admin_engine, "sup-")
    servidor = await _usuario(admin_engine, t.id, "Servidora Ana")
    outro = await _usuario(admin_engine, t.id, "Servidor Beto")
    atendente = await _usuario(admin_engine, t.id, "Atendente Caio")
    su = await admin_id_do_tenant(admin_engine, t.id)
    async with _sm(admin_engine)() as s:
        await s.execute(
            text(
                "INSERT INTO aprimora_py.suporte_equipe (tenant_id, id_usuario, adicionado_em) "
                "VALUES (:t, :u, now())"
            ),
            {"t": t.id, "u": atendente},
        )
        await s.commit()
    return {"tid": t.id, "slug": t.slug, "servidor": servidor, "outro": outro,
            "atendente": atendente, "su": su}


@pytest_asyncio.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()


def _como(admin_engine, cen, quem: str) -> None:
    app.dependency_overrides.clear()
    as_user_dependency(admin_engine, cen[quem], cen["tid"], cen["slug"])()


async def _abrir(client, *, assunto="Tela de processos não abre", arquivos=None):
    files = arquivos if arquivos is not None else [("arquivos", ("print tela.png", PNG, "image/png"))]
    return await client.post(
        "/api/v2/suporte/chamados",
        data={"assunto": assunto, "descricao": "Clico em Processos e fica carregando.",
              "tipo": "erro", "tela_rotulo": "Protocolo › Processos",
              "tela_rota": "/m/protocolo/processos",
              "contexto": '{"url": "http://x/m/protocolo/processos", "build": "abc", "senha": "x"}'},
        files=files,
    )


async def _notificacoes(engine, tenant_id: int, uid: int, tipo: str) -> int:
    async with _sm(engine)() as s:
        return int(
            (
                await s.execute(
                    text(
                        "SELECT count(*) FROM aprimora_py.notificacao "
                        "WHERE tenant_id = :t AND id_usuario = :u AND tipo = :tp"
                    ),
                    {"t": tenant_id, "u": uid, "tp": tipo},
                )
            ).scalar_one()
        )


# ── regras puras ────────────────────────────────────────────────────────────


def test_proximo_status():
    assert suporte.proximo_status(atual="aberto", lado="equipe", interna=False) == "em_atendimento"
    assert suporte.proximo_status(atual="aberto", lado="equipe", interna=True) == "aberto"
    assert suporte.proximo_status(atual="resolvido", lado="usuario", interna=False) == "em_atendimento"
    assert suporte.proximo_status(atual="aberto", lado="usuario", interna=False) == "aberto"


def test_rota_da_tela_so_caminho_interno():
    assert suporte.rota_interna(" /m/frota/veiculos ") == "/m/frota/veiculos"
    for ruim in ("javascript:alert(1)", "//evil.test/x", "https://x.test", "/\\evil", "", None):
        assert suporte.rota_interna(ruim) is None


def test_contexto_so_guarda_chaves_conhecidas():
    assert suporte.limpar_contexto({"url": "u", "senha": "s", "build": ""}) == {"url": "u"}
    assert suporte.limpar_contexto("nada") is None


def test_pacote_markdown_leva_nota_interna_e_instrucoes_do_aprimora():
    md = suporte_pacote.montar_markdown(
        {"id": 7, "assunto": "Erro X", "tipo": "erro", "status": "aberto", "solicitante": "Ana",
         "tela_rotulo": "Protocolo", "tela_rota": "/m/protocolo", "criado_em": None,
         "contexto": {"build": "abc"}},
        mensagens=[
            {"id": 1, "lado": "usuario", "tipo": "mensagem", "interna": False, "autor": "Ana",
             "corpo": "não abre", "criado_em": None},
            {"id": 2, "lado": "equipe", "tipo": "evento", "interna": False, "autor": "Caio",
             "corpo": "Status: Aberto → Em atendimento", "criado_em": None},
            {"id": 3, "lado": "equipe", "tipo": "mensagem", "interna": True, "autor": "Caio",
             "corpo": "olhar o router", "criado_em": None},
        ],
        anexos=[{"id": 9, "id_mensagem": 1, "nome": "Print Tela.PNG"}],
    )
    assert "# Chamado #7 — Erro X" in md
    assert "NOTA INTERNA" in md and "olhar o router" in md
    assert "Status: Aberto" not in md, "linha de evento não entra no pacote"
    assert "`anexos/9-print-tela.png`" in md
    assert "nunca contra `main`" in md and "fora de card" in md
    assert "**Versão em uso:** abc" in md


# ── HTTP ────────────────────────────────────────────────────────────────────


async def test_servidor_abre_e_equipe_e_avisada(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    r = await _abrir(client)
    assert r.status_code == 201, r.text
    c = r.json()
    assert c["status"] == "aberto" and c["equipe"] is False
    assert c["acoes"]["pacote_claude"] is False and c["acoes"]["mudar_status"] is False
    assert c["contexto"] is None, "contexto técnico é só da equipe"
    [m] = c["mensagens"]
    assert m["minha"] and m["anexos"][0]["nome"] == "print tela.png"
    assert m["anexos"][0]["mime"] == "image/png"
    assert await _notificacoes(admin_engine, cen["tid"], cen["atendente"], "suporte_fila") == 1

    _como(admin_engine, cen, "atendente")
    r = await client.get(f"/api/v2/suporte/chamados/{c['id']}")
    assert r.status_code == 200
    assert r.json()["contexto"] == {"url": "http://x/m/protocolo/processos", "build": "abc"}
    r = await client.get("/api/v2/suporte/contexto")
    assert r.json() == {"equipe": True, "badge": 1}


async def test_quem_nao_abriu_nem_e_equipe_leva_404(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    c = (await _abrir(client)).json()
    anexo = c["mensagens"][0]["anexos"][0]["id"]

    # O super-usuário do município também: equipe é a tabela, não o nível.
    for quem in ("outro", "su"):
        _como(admin_engine, cen, quem)
        assert (await client.get(f"/api/v2/suporte/chamados/{c['id']}")).status_code == 404
        assert (await client.get(f"/api/v2/suporte/anexos/{anexo}")).status_code == 404
        assert (await client.get(f"/api/v2/suporte/chamados/{c['id']}/pacote.md")).status_code == 404
        r = await client.post(f"/api/v2/suporte/chamados/{c['id']}/mensagens", data={"corpo": "oi"})
        assert r.status_code == 404
        # Sem ser equipe, qualquer escopo vira "meus".
        r = await client.get("/api/v2/suporte/chamados", params={"escopo": "todos"})
        assert r.status_code == 200 and r.json()["total"] == 0
        assert (await client.get("/api/v2/suporte/contexto")).json()["equipe"] is False


async def test_equipe_responde_assume_e_avisa(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client)).json()["id"]

    _como(admin_engine, cen, "atendente")
    r = await client.post(f"/api/v2/suporte/chamados/{cid}/mensagens", data={"corpo": "Já vejo."})
    assert r.status_code == 200, r.text
    c = r.json()
    assert c["status"] == "em_atendimento"
    assert c["responsavel_nome"] == "Atendente Caio"
    assert c["acoes"]["assumir"] is False, "quem já é o responsável não tem o que assumir"
    assert [m["tipo"] for m in c["mensagens"]] == ["mensagem", "evento", "mensagem"]  # abre, muda, responde
    assert await _notificacoes(admin_engine, cen["tid"], cen["servidor"], "suporte_resposta") == 1
    r = await client.get("/api/v2/suporte/chamados", params={"escopo": "comigo"})
    assert [x["id"] for x in r.json()["items"]] == [cid]

    _como(admin_engine, cen, "servidor")
    r = await client.get("/api/v2/suporte/chamados")
    [linha] = r.json()["items"]
    assert linha["sua_vez"] is True
    assert (await client.get("/api/v2/suporte/contexto")).json()["badge"] == 1


async def test_nota_interna_nao_sai_para_o_servidor(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client)).json()["id"]
    r = await client.post(
        f"/api/v2/suporte/chamados/{cid}/mensagens", data={"corpo": "x", "interna": "true"}
    )
    assert r.status_code == 403

    _como(admin_engine, cen, "atendente")
    r = await client.post(
        f"/api/v2/suporte/chamados/{cid}/mensagens",
        data={"corpo": "suspeita: filtro de sigilo", "interna": "true"},
        files=[("arquivos", ("log.txt", b"stack", "text/plain"))],
    )
    assert r.status_code == 200
    nota = r.json()["mensagens"][-1]
    assert nota["interna"] is True
    assert r.json()["status"] == "aberto", "nota interna não mexe no status"
    anexo_interno = nota["anexos"][0]["id"]
    assert await _notificacoes(admin_engine, cen["tid"], cen["servidor"], "suporte_resposta") == 0

    _como(admin_engine, cen, "servidor")
    c = (await client.get(f"/api/v2/suporte/chamados/{cid}")).json()
    assert all(not m["interna"] for m in c["mensagens"])
    assert "suspeita" not in str(c)
    assert (await client.get(f"/api/v2/suporte/anexos/{anexo_interno}")).status_code == 404


async def test_resolver_e_reabrir(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client)).json()["id"]
    r = await client.patch(f"/api/v2/suporte/chamados/{cid}", json={"status": "resolvido"})
    assert r.status_code == 403, "só a equipe muda status"

    _como(admin_engine, cen, "atendente")
    r = await client.patch(f"/api/v2/suporte/chamados/{cid}", json={"status": "resolvido"})
    assert r.status_code == 200 and r.json()["status"] == "resolvido"
    assert r.json()["resolvido_em"] is not None
    r = await client.patch(f"/api/v2/suporte/chamados/{cid}", json={"status": "resolvido"})
    assert r.status_code == 409

    _como(admin_engine, cen, "servidor")
    r = await client.post(
        f"/api/v2/suporte/chamados/{cid}/mensagens", data={"corpo": "Voltou a acontecer."}
    )
    c = r.json()
    assert c["status"] == "em_atendimento" and c["resolvido_em"] is None
    assert c["mensagens"][-2]["corpo"] == "Chamado reaberto pelo servidor"


async def test_pacote_do_claude_so_para_a_equipe(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client, assunto="Botão Salvar some")).json()["id"]
    assert (await client.get(f"/api/v2/suporte/chamados/{cid}/pacote.zip")).status_code == 404

    _como(admin_engine, cen, "atendente")
    r = await client.get(f"/api/v2/suporte/chamados/{cid}/pacote.md")
    assert r.status_code == 200 and r.headers["cache-control"] == "private, no-store"
    assert f"# Chamado #{cid} — Botão Salvar some" in r.text
    r = await client.get(f"/api/v2/suporte/chamados/{cid}/pacote.zip")
    assert r.status_code == 200
    nomes = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    pasta = f"chamado-{cid}-botao-salvar-some"
    assert f"{pasta}/chamado.md" in nomes
    assert any(n.startswith(f"{pasta}/anexos/") and n.endswith("print-tela.png") for n in nomes)


async def test_excluir_e_soft_delete_da_equipe(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client)).json()["id"]
    _como(admin_engine, cen, "atendente")
    r = await client.patch(f"/api/v2/suporte/chamados/{cid}", json={"excluir": True})
    assert r.status_code == 200
    assert (await client.get(f"/api/v2/suporte/chamados/{cid}")).status_code == 404
    async with _sm(admin_engine)() as s:
        assert (
            await s.execute(
                text("SELECT excluido FROM aprimora_py.suporte_chamado WHERE id = :i"), {"i": cid}
            )
        ).scalar_one() is True


@pytest.mark.parametrize(
    "arquivos,trecho",
    [
        ([("arquivos", ("virus.exe", b"MZ", "image/png"))], "não aceito"),
        ([("arquivos", (f"p{i}.png", PNG, "image/png")) for i in range(6)], "No máximo"),
    ],
)
async def test_anexo_recusado_nao_cria_chamado(admin_engine, cen, client, arquivos, trecho):
    _como(admin_engine, cen, "servidor")
    r = await _abrir(client, arquivos=arquivos)
    assert r.status_code == 422 and trecho in r.json()["detail"]
    assert (await client.get("/api/v2/suporte/chamados")).json()["total"] == 0


async def test_outro_municipio_nao_ve(admin_engine, cen, client):
    _como(admin_engine, cen, "servidor")
    cid = (await _abrir(client)).json()["id"]
    t2 = await provisionar_tenant_de_teste(admin_engine, "sup2-")
    estranho = await _usuario(admin_engine, t2.id, "De fora")
    async with _sm(admin_engine)() as s:
        await s.execute(
            text(
                "INSERT INTO aprimora_py.suporte_equipe (tenant_id, id_usuario, adicionado_em) "
                "VALUES (:t, :u, now())"
            ),
            {"t": t2.id, "u": estranho},
        )
        await s.commit()
    app.dependency_overrides.clear()
    as_user_dependency(admin_engine, estranho, t2.id, t2.slug)()
    assert (await client.get(f"/api/v2/suporte/chamados/{cid}")).status_code == 404
