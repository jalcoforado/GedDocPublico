"""Sigilo restrito e nível mínimo por tipo/assunto (SI-64).

Tudo por HTTP e com usuários COMUNS: o super-usuário passa por cima do sigilo
(CLAUDE.md §Testes), então um teste com ele não provaria nada.

Cenário: três unidades na mesma prefeitura.
- `dono`     — lotado na Ouvidoria (unidade dona), credencial interno; abre.
- `destino`  — lotado no Jurídico, para onde o processo é enviado.
- `estranho` — lotado na Saúde, credencial interno, sem vínculo nenhum.
- `alto`     — lotado na Saúde, credencial reservado: vê pelo grau.

"Pronto quando" do card: quem não está autorizado não vê o processo; o assunto
marcado já impõe o nível; o backend recusa nível abaixo do mínimo.
"""
from __future__ import annotations

import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.main import app
from tests.test_anexo_versao import APP, _anexar, _limpar, _prefeitura, _sm
from tests.test_avaliacao_documento import _como


async def _servidor(s, tenant_id: int, unidade_id: int, credencial: str = "interno") -> int:
    """Não-SU com `processo` completo (abrir, tramitar, classificar)."""
    nivel_id = (await s.execute(text(
        "SELECT id FROM utils.nivel WHERE valor <> 0 AND excluido = false LIMIT 1"
    ))).scalar_one()
    sistema_id = (await s.execute(text(
        "SELECT id FROM utils.sistema WHERE app = :app AND excluido = false LIMIT 1"
    ), {"app": APP})).scalar_one()
    uid = (await s.execute(text("""
        INSERT INTO utils.usuario (tenant_id, nome, email, senha, cpf, ativo,
                                   excluido, app, nivel_acesso_sigilo, id_unidade_trabalho)
        VALUES (:t, :n, :e, '', :c, true, false, :app, :cred, :u) RETURNING id
    """), {"t": tenant_id, "n": f"Servidor {uuid.uuid4().hex[:4]}",
           "e": f"restr-{uuid.uuid4().hex[:8]}@restrito.test", "c": uuid.uuid4().hex[:11],
           "app": APP, "cred": credencial, "u": unidade_id})).scalar_one()
    gid = (await s.execute(text(
        "INSERT INTO utils.grupo (tenant_id, id_nivel, id_sistema, grupo, excluido) "
        "VALUES (:t, :n, :s, 'Grupo Restrito', false) RETURNING id"
    ), {"t": tenant_id, "n": nivel_id, "s": sistema_id})).scalar_one()
    await s.execute(text(
        "INSERT INTO utils.usuario_grupo (tenant_id, id_usuario, id_grupo, ativo, excluido, app) "
        "VALUES (:t, :u, :g, true, false, :app)"
    ), {"t": tenant_id, "u": uid, "g": gid, "app": APP})
    await s.execute(text("""
        INSERT INTO utils.grupo_transacao
            (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido)
        SELECT :t, :g, tr.id, true, true, false, false
          FROM utils.transacao tr WHERE tr.codigo = 'processo' AND tr.excluido = false
    """), {"t": tenant_id, "g": gid})
    return uid


async def _unidade(s, tenant_id: int, nome: str) -> int:
    return (await s.execute(text(
        "INSERT INTO utils.unidade_trabalho (tenant_id, unidade_trabalho, excluido) "
        "VALUES (:t, :n, false) RETURNING id"
    ), {"t": tenant_id, "n": nome})).scalar_one()


@pytest_asyncio.fixture
async def cen(admin_engine):
    a = await _prefeitura(admin_engine, "restr-")
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        a["juridico"] = await _unidade(s, t, "Jurídico")
        a["saude"] = await _unidade(s, t, "Saúde")
        a["dono"] = await _servidor(s, t, a["unidade"])
        a["destino"] = await _servidor(s, t, a["juridico"])
        a["estranho"] = await _servidor(s, t, a["saude"])
        a["alto"] = await _servidor(s, t, a["saude"], credencial="reservado")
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
    async with _sm(admin_engine)() as s:
        for stmt in (
            "DELETE FROM aprimora_py.notificacao WHERE tenant_id=:t",
            "UPDATE protocolos.processo SET id_ultima_movimentacao=NULL WHERE tenant_id=:t",
            "DELETE FROM protocolos.encaminhamento WHERE tenant_id=:t",
            "DELETE FROM protocolos.despacho WHERE tenant_id=:t",
        ):
            await s.execute(text(stmt), {"t": t})
        await s.commit()
    await _limpar(admin_engine, t)


async def _abrir(admin_engine, a: dict, nivel: str, quem: str = "dono", **extra):
    async with _como(admin_engine, a, quem) as cli:
        return await cli.post("/api/v2/processos", json={
            "id_assunto": a["assunto"], "id_manifestante": a["manifestante"],
            "id_unidade_proprietaria": a["unidade"], "nivel_sigilo": nivel,
            "publico": nivel == "ostensivo", **extra,
        })


async def _ve(admin_engine, a: dict, quem: str, pid: int) -> bool:
    """Vê no detalhe, na lista e na busca — as três têm de concordar."""
    async with _como(admin_engine, a, quem) as cli:
        detalhe = (await cli.get(f"/api/v2/processos/{pid}")).status_code
        lista = (await cli.get("/api/v2/processos", params={"page_size": 100})).json()
        na_lista = any(i["id"] == pid for i in lista["items"])
    async with _como(admin_engine, a, "dono") as cli:
        numero = (await cli.get(f"/api/v2/processos/{pid}")).json()["numero_processo"]
    async with _como(admin_engine, a, quem) as cli:
        busca = (await cli.get("/api/v2/busca", params={"q": numero})).json()
        na_busca = any(p["id"] == pid for p in busca["processos"])
    assert detalhe in (200, 404)
    assert (detalhe == 200) == na_lista == na_busca, (quem, detalhe, na_lista, na_busca)
    return detalhe == 200


@pytest.mark.asyncio
async def test_restrito_so_quem_tem_vinculo_ve(admin_engine, cen):
    a = cen
    r = await _abrir(admin_engine, a, "restrito")
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    assert r.json()["nivel_sigilo"] == "restrito"

    assert await _ve(admin_engine, a, "dono", pid)          # abriu / unidade dona
    assert await _ve(admin_engine, a, "alto", pid)          # credencial reservado
    assert not await _ve(admin_engine, a, "estranho", pid)  # sem vínculo
    assert not await _ve(admin_engine, a, "destino", pid)   # ainda não foi enviado

    # Anexo de processo restrito também não sai para quem não vê o processo.
    async with _como(admin_engine, a, "dono") as cli:
        r = await _anexar(cli, pid, "Relato")
        assert r.status_code == 201, r.text
        anexo = r.json()["id"]
        assert (await cli.get(f"/api/v2/anexos/{anexo}/download")).status_code == 200
    async with _como(admin_engine, a, "estranho") as cli:
        assert (await cli.get(f"/api/v2/anexos/{anexo}/download")).status_code == 404


@pytest.mark.asyncio
async def test_interno_continua_visivel_a_todo_servidor(admin_engine, cen):
    """O comportamento de "interno" não muda: só o restrito recorta por vínculo."""
    a = cen
    r = await _abrir(admin_engine, a, "interno")
    assert r.status_code == 201, r.text
    assert await _ve(admin_engine, a, "estranho", r.json()["id"])


@pytest.mark.asyncio
async def test_unidade_de_destino_ve_ao_receber_o_envio(admin_engine, cen):
    a = cen
    pid = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/encaminhamentos", json={
            "id_unidade_destino": a["juridico"], "id_prioridade": a["prioridade"],
            "despacho": "Para parecer.",
        })
        assert r.status_code == 200, r.text

    # A caminho: o destino precisa ver para poder receber.
    assert await _ve(admin_engine, a, "destino", pid)
    async with _como(admin_engine, a, "destino") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/receber")
        assert r.status_code == 200, r.text
    assert await _ve(admin_engine, a, "destino", pid)
    # A unidade dona continua vendo depois que ele saiu; o estranho, não.
    assert await _ve(admin_engine, a, "dono", pid)
    assert not await _ve(admin_engine, a, "estranho", pid)


@pytest.mark.asyncio
async def test_minimo_do_assunto_recusa_nivel_abaixo(admin_engine, cen):
    a = cen
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.assunto SET nivel_sigilo_minimo='restrito' WHERE id=:i"
        ), {"i": a["assunto"]})
        await s.commit()

    for abaixo in ("ostensivo", "interno"):
        r = await _abrir(admin_engine, a, abaixo)
        assert r.status_code == 400, r.text
        assert "no mínimo o nível Restrito" in r.json()["detail"]

    r = await _abrir(admin_engine, a, "restrito")
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    # Sem hipótese escrita, vale a padrão (dado pessoal, LAI art. 31).
    assert "art. 31" in r.json()["sigilo_fundamento_legal"]

    # Depois da abertura o mínimo continua valendo.
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/classificar-sigilo", json={"nivel": "interno"})
        assert r.status_code == 400, r.text


@pytest.mark.asyncio
async def test_assunto_sem_minimo_herda_o_do_tipo(admin_engine, cen):
    a = cen
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.tipo_processo SET nivel_sigilo_minimo='interno' WHERE id=:i"
        ), {"i": a["tipo"]})
        await s.commit()
    assert (await _abrir(admin_engine, a, "ostensivo")).status_code == 400
    assert (await _abrir(admin_engine, a, "interno")).status_code == 201
    # Acima do mínimo é sempre permitido.
    assert (await _abrir(admin_engine, a, "restrito")).status_code == 201


@pytest.mark.asyncio
async def test_abertura_nao_aceita_sigilo_legal(admin_engine, cen):
    r = await _abrir(admin_engine, cen, "reservado")
    assert r.status_code == 400 and "TCI" in r.json()["detail"]


@pytest.mark.asyncio
async def test_hipotese_legal_escrita_e_gravada(admin_engine, cen):
    r = await _abrir(admin_engine, cen, "restrito", hipotese_legal="Sigilo de denúncia (Lei 13.608)")
    assert r.status_code == 201, r.text
    assert r.json()["sigilo_fundamento_legal"] == "Sigilo de denúncia (Lei 13.608)"


@pytest.mark.asyncio
async def test_acesso_a_restrito_fica_na_auditoria(admin_engine, cen):
    a = cen
    restrito = (await _abrir(admin_engine, a, "restrito")).json()["id"]
    ostensivo = (await _abrir(admin_engine, a, "ostensivo")).json()["id"]
    async with _como(admin_engine, a, "alto") as cli:
        assert (await cli.get(f"/api/v2/processos/{restrito}")).status_code == 200
        assert (await cli.get(f"/api/v2/processos/{ostensivo}")).status_code == 200
    async with _sm(admin_engine)() as s:
        linhas = (await s.execute(text(
            "SELECT id_entidade FROM aprimora_py.audit_log "
            "WHERE tenant_id=:t AND acao='processo.acessado' AND id_usuario=:u"
        ), {"t": a["tenant"].id, "u": a["alto"]})).scalars().all()
    assert linhas == [restrito]


@pytest.mark.asyncio
async def test_quem_tem_vinculo_restringe_e_quem_nao_tem_nao_mexe(admin_engine, cen):
    a = cen
    pid = (await _abrir(admin_engine, a, "interno")).json()["id"]
    async with _como(admin_engine, a, "dono") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/classificar-sigilo", json={"nivel": "restrito"})
        assert r.status_code == 200, r.text
        assert r.json()["nivel_sigilo"] == "restrito"
    async with _como(admin_engine, a, "estranho") as cli:
        r = await cli.post(f"/api/v2/processos/{pid}/classificar-sigilo", json={"nivel": "interno"})
        assert r.status_code == 404, r.text
