"""SI-87 — modelos de documento "para todos" × "só para mim", e padrão individual.

A regra (decisão da squad de 01/12, no próprio card):

- cada pessoa vê os modelos da prefeitura e os seus; o "só para mim" de outra
  pessoa não existe para ela (404);
- criar modelo para todos exige `minuta_template.inserir`; sem ela, só "só
  para mim";
- "Usar como padrão" é de cada pessoa; quem não escolheu fica com o padrão da
  prefeitura (SI-53).

**Usuário comum, por HTTP.** O bypass de super-usuário em `auth/perms.py`
esconderia exatamente o que este card decide (quem pode o quê), então os
atores aqui são todos não-SU: dois servidores só com `processo` e um "gestor
de modelos" com `processo` + `minuta_template`.
"""
from __future__ import annotations

import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.main import app
from tests.conftest import as_user_dependency, provisionar_tenant_de_teste

APP = get_settings().app_name
URL = "/api/v2/templates-documento"


def _sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def _cria_usuario(engine, tenant_id: int, nome: str, transacoes: list[str]) -> int:
    """Usuário nível != 0 com as transações dadas (inserir/atualizar/excluir)
    via grupo — mesmo molde de `test_permissoes_modulo.py::_cria_usuario_comum`."""
    async with _sm(engine)() as s, s.begin():
        sistema_id = (await s.execute(text(
            "SELECT id FROM utils.sistema WHERE app = :app AND excluido = false LIMIT 1"
        ), {"app": APP})).scalar_one()
        nivel_id = (await s.execute(text(
            "SELECT id FROM utils.nivel WHERE valor <> 0 AND excluido = false LIMIT 1"
        ))).scalar_one_or_none()
        if nivel_id is None:
            nivel_id = (await s.execute(text(
                "INSERT INTO utils.nivel (nivel, valor, excluido) "
                "VALUES ('Operacional', 1, false) RETURNING id"
            ))).scalar_one()
        uid = (await s.execute(text("""
            INSERT INTO utils.usuario (tenant_id, nome, email, senha, cpf, ativo,
                                       excluido, app, nivel_acesso_sigilo)
            VALUES (:t, :nome, :email, '', :cpf, true, false, :app, 'interno')
            RETURNING id
        """), {
            "t": tenant_id, "nome": nome,
            "email": f"si87-{uuid.uuid4().hex[:8]}@e2e.test",
            "cpf": uuid.uuid4().hex[:11], "app": APP,
        })).scalar_one()
        gid = (await s.execute(text("""
            INSERT INTO utils.grupo (tenant_id, id_nivel, id_sistema, grupo, excluido)
            VALUES (:t, :n, :s, :g, false) RETURNING id
        """), {"t": tenant_id, "n": nivel_id, "s": sistema_id, "g": f"Grupo {nome}"})).scalar_one()
        await s.execute(text("""
            INSERT INTO utils.usuario_grupo (tenant_id, id_usuario, id_grupo, ativo, excluido, app)
            VALUES (:t, :u, :g, true, false, :app)
        """), {"t": tenant_id, "u": uid, "g": gid, "app": APP})
        for codigo in transacoes:
            tr = (await s.execute(text(
                "SELECT id FROM utils.transacao WHERE codigo = :c AND excluido = false LIMIT 1"
            ), {"c": codigo})).scalar_one()
            await s.execute(text("""
                INSERT INTO utils.grupo_transacao
                    (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido)
                VALUES (:t, :g, :tr, true, true, true, false)
            """), {"t": tenant_id, "g": gid, "tr": tr})
    return uid


class _Cliente:
    """Um `AsyncClient` por ator: troca o usuário dos overrides a cada pedido."""

    def __init__(self, engine, tenant, uid: int):
        self._instalar = as_user_dependency(engine, uid, tenant.id, tenant.slug)

    async def __call__(self, metodo: str, caminho: str = "", **kw):
        self._instalar()
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            return await c.request(metodo, f"{URL}{caminho}", **kw)


def _modelo(nome: str, **extra) -> dict:
    return {"nome": nome, "corpo_html": f"<p>{nome}</p>", **extra}


def _por_nome(resp) -> dict[str, dict]:
    assert resp.status_code == 200, resp.text
    return {m["nome"]: m for m in resp.json()}


@pytest.fixture
async def cenario(admin_engine):
    tenant = await provisionar_tenant_de_teste(admin_engine, "si87-")
    ana = await _cria_usuario(admin_engine, tenant.id, "Ana", ["processo"])
    bruno = await _cria_usuario(admin_engine, tenant.id, "Bruno", ["processo"])
    gestor = await _cria_usuario(
        admin_engine, tenant.id, "Gestora", ["processo", "minuta_template"]
    )
    try:
        yield {
            "ana": _Cliente(admin_engine, tenant, ana),
            "bruno": _Cliente(admin_engine, tenant, bruno),
            "gestor": _Cliente(admin_engine, tenant, gestor),
        }
    finally:
        app.dependency_overrides.clear()
        from app.database import engine as app_engine
        await app_engine.dispose()


@pytest.mark.asyncio
async def test_usuario_comum_ve_os_da_prefeitura_e_os_seus(cenario):
    ana, bruno, gestor = cenario["ana"], cenario["bruno"], cenario["gestor"]

    r = await gestor("POST", json=_modelo("Ofício da prefeitura"))
    assert r.status_code == 201, r.text
    assert r.json()["so_para_mim"] is False

    r = await ana("POST", json=_modelo("Rascunho da Ana", so_para_mim=True))
    assert r.status_code == 201, r.text
    privado_ana = r.json()
    assert privado_ana["so_para_mim"] is True and privado_ana["eh_meu"] is True

    da_ana = _por_nome(await ana("GET"))
    assert set(da_ana) >= {"Ofício da prefeitura", "Rascunho da Ana"}
    assert da_ana["Ofício da prefeitura"]["eh_meu"] is False

    do_bruno = _por_nome(await bruno("GET"))
    assert "Ofício da prefeitura" in do_bruno
    assert "Rascunho da Ana" not in do_bruno, "o 'só para mim' da Ana vazou para o Bruno"

    # Pelo id também não: 404, como modelo de outra prefeitura.
    r = await bruno("GET", f"/{privado_ana['id']}")
    assert r.status_code == 404, r.text
    for metodo, caminho in (
        ("PUT", f"/{privado_ana['id']}"),
        ("DELETE", f"/{privado_ana['id']}"),
        ("POST", f"/{privado_ana['id']}/clonar"),
        ("PUT", f"/{privado_ana['id']}/meu-padrao"),
    ):
        kw = {"json": {"nome": "invasão"}} if metodo == "PUT" and "padrao" not in caminho else {}
        r = await bruno(metodo, caminho, **kw)
        assert r.status_code == 404, f"{metodo} {caminho}: {r.status_code} {r.text}"

    # O mesmo nome, só para o Bruno, não conflita com o da Ana (nem a revela).
    r = await bruno("POST", json=_modelo("Rascunho da Ana", so_para_mim=True))
    assert r.status_code == 201, r.text


@pytest.mark.asyncio
async def test_sem_permissao_nao_cria_nem_altera_modelo_para_todos(cenario):
    ana, gestor = cenario["ana"], cenario["gestor"]

    r = await ana("POST", json=_modelo("Para todos, sem permissão"))
    assert r.status_code == 403, r.text
    assert "Só para mim" in r.json()["detail"]

    publico = (await gestor("POST", json=_modelo("Despacho padrão"))).json()
    r = await ana("PUT", f"/{publico['id']}", json={"nome": "Mexido"})
    assert r.status_code == 403, r.text
    r = await ana("DELETE", f"/{publico['id']}")
    assert r.status_code == 403, r.text

    # O seu "só para mim" ela edita e exclui — mas não o torna de todos.
    meu = (await ana("POST", json=_modelo("Meu ofício", so_para_mim=True))).json()
    r = await ana("PUT", f"/{meu['id']}", json={"nome": "Meu ofício 2"})
    assert r.status_code == 200, r.text
    r = await ana("PUT", f"/{meu['id']}", json={"so_para_mim": False})
    assert r.status_code == 403, r.text

    # Clonar um modelo da prefeitura: a cópia é dela, só para ela.
    r = await ana("POST", f"/{publico['id']}/clonar")
    assert r.status_code == 201, r.text
    assert r.json()["so_para_mim"] is True and r.json()["eh_meu"] is True

    r = await ana("DELETE", f"/{meu['id']}")
    assert r.status_code == 204, r.text

    # Quem tem a permissão cria para todos, e torna o seu de todos.
    meu_g = (await gestor("POST", json=_modelo("Da gestora", so_para_mim=True))).json()
    r = await gestor("PUT", f"/{meu_g['id']}", json={"so_para_mim": False})
    assert r.status_code == 200, r.text
    assert r.json()["so_para_mim"] is False


@pytest.mark.asyncio
async def test_padrao_e_de_cada_um_e_o_da_prefeitura_vale_para_quem_nao_escolheu(cenario):
    ana, bruno, gestor = cenario["ana"], cenario["bruno"], cenario["gestor"]

    da_prefeitura = (await gestor("POST", json=_modelo("Ofício geral", padrao=True))).json()
    assert da_prefeitura["padrao"] is True
    outro = (await gestor("POST", json=_modelo("Memorando"))).json()
    meu = (await ana("POST", json=_modelo("Ofício da Ana", so_para_mim=True))).json()

    # Modelo pessoal não vira padrão da prefeitura.
    r = await ana("POST", json=_modelo("Tentativa", so_para_mim=True, padrao=True))
    assert r.status_code == 409, r.text

    r = await ana("PUT", f"/{meu['id']}/meu-padrao")
    assert r.status_code == 200, r.text
    assert r.json()["meu_padrao"] is True

    da_ana = _por_nome(await ana("GET", params={"apenas_ativos": True}))
    assert [n for n, m in da_ana.items() if m["meu_padrao"]] == ["Ofício da Ana"]
    # O padrão da prefeitura continua lá, para os outros.
    assert da_ana["Ofício geral"]["padrao"] is True

    do_bruno = _por_nome(await bruno("GET", params={"apenas_ativos": True}))
    assert not any(m["meu_padrao"] for m in do_bruno.values())
    assert [n for n, m in do_bruno.items() if m["padrao"]] == ["Ofício geral"]

    # O Bruno escolhe outro modelo da prefeitura; não muda nada para a Ana.
    r = await bruno("PUT", f"/{outro['id']}/meu-padrao")
    assert r.status_code == 200, r.text
    da_ana = _por_nome(await ana("GET"))
    assert da_ana["Ofício da Ana"]["meu_padrao"] is True
    assert da_ana["Memorando"]["meu_padrao"] is False

    # Trocar é substituir: um padrão por pessoa.
    r = await ana("PUT", f"/{da_prefeitura['id']}/meu-padrao")
    assert r.status_code == 200, r.text
    da_ana = _por_nome(await ana("GET"))
    assert [n for n, m in da_ana.items() if m["meu_padrao"]] == ["Ofício geral"]

    # Voltar ao padrão da prefeitura.
    r = await ana("DELETE", "/meu-padrao")
    assert r.status_code == 204, r.text
    assert not any(m["meu_padrao"] for m in _por_nome(await ana("GET")).values())

    # Excluir o modelo que alguém tem como padrão devolve essa pessoa ao da
    # prefeitura (e não a deixa com um padrão que não existe).
    r = await gestor("DELETE", f"/{outro['id']}")
    assert r.status_code == 204, r.text
    assert not any(m["meu_padrao"] for m in _por_nome(await bruno("GET")).values())

    # Modelo inativo não é padrão de ninguém.
    inativo = (await ana("POST", json=_modelo("Parado", so_para_mim=True, ativo=False))).json()
    r = await ana("PUT", f"/{inativo['id']}/meu-padrao")
    assert r.status_code == 409, r.text
