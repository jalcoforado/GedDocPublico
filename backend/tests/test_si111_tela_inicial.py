"""SI-111 — tela inicial por perfil, por HTTP e com usuário comum."""
from __future__ import annotations

import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.auth.password import hash_password
from app.main import app
from app.services.modulos import contratar
from tests.conftest import arreio_tenant_http
from tests.test_si94_papeis import (  # noqa: F401 — fixtures
    _como,
    _novo_grupo,
    _sm,
    _vincula,
    cenario,
    client,
)

SENHA = "senha-si111-teste"


@pytest_asyncio.fixture
async def prefeito(admin_engine, cenario):  # noqa: F811
    """`alvo` vira o prefeito: perfil com leitura da Despesa e tela definida."""
    tid = cenario["tid"]
    async with _sm(admin_engine)() as s:
        grupo = await _novo_grupo(
            s, tid, "Prefeito", nivel_id=cenario["nivel_op"], sistema_id=cenario["sistema"]
        )
        await s.execute(
            text("UPDATE utils.grupo SET tela_inicial='despesa_visao_geral' WHERE id=:g"),
            {"g": grupo},
        )
        # Só leitura (flags falsas): é o que o prefeito precisa.
        await s.execute(
            text(
                "INSERT INTO utils.grupo_transacao "
                "  (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido) "
                "SELECT :t, :g, id, false, false, false, false FROM utils.transacao "
                "WHERE codigo = 'pagamento_auditar'"
            ),
            {"t": tid, "g": grupo},
        )
        await _vincula(s, tid, cenario["alvo"], grupo)
        email = f"prefeito-{uuid.uuid4().hex[:8]}@si111.test"
        await s.execute(
            text(
                "UPDATE utils.usuario SET email=:e, senha_bcrypt=:h, email_verificado_em=NOW() "
                "WHERE id=:u"
            ),
            {"e": email, "h": hash_password(SENHA), "u": cenario["alvo"]},
        )
        await s.commit()
    return {**cenario, "grupo": grupo, "email": email}


async def _executa(admin_engine, sql: str, **params) -> None:
    async with admin_engine.begin() as conn:
        await conn.execute(text(sql), params)


async def _login(client, ctx) -> dict:  # noqa: F811
    app.dependency_overrides.clear()
    arreio_tenant_http(ctx["tid"], ctx["slug"])
    r = await client.post(
        "/api/v2/auth/login",
        json={"email": ctx["email"], "senha": SENHA},
        headers={"Host": f"{ctx['slug']}.aprimora.local"},
    )
    assert r.status_code == 200, r.text
    return r.json()


async def test_login_e_me_levam_a_tela_do_perfil(client, prefeito):  # noqa: F811
    assert (await _login(client, prefeito))["tela_inicial"] == "/m/pagamentos"
    _como(prefeito, prefeito["alvo"])
    r = await client.get("/api/v2/auth/me")
    assert r.json()["is_super_usuario"] is False
    assert r.json()["tela_inicial"] == "/m/pagamentos"


async def test_sem_definicao_fica_nulo(client, prefeito, admin_engine):  # noqa: F811
    await _executa(
        admin_engine, "UPDATE utils.grupo SET tela_inicial=NULL WHERE id=:g", g=prefeito["grupo"]
    )
    assert (await _login(client, prefeito))["tela_inicial"] is None


async def test_troca_obrigatoria_de_senha_segue_sinalizada(  # noqa: F811
    client, prefeito, admin_engine
):
    await _executa(
        admin_engine,
        "UPDATE utils.usuario SET must_change_password=true WHERE id=:u",
        u=prefeito["alvo"],
    )
    assert (await _login(client, prefeito))["must_change_password"] is True


@pytest.mark.parametrize("usuario", ["alvo", "su"])
async def test_modulo_nao_contratado_cai_no_inicio(  # noqa: F811
    client, prefeito, admin_engine, usuario
):
    await _executa(
        admin_engine,
        "UPDATE utils.grupo SET tela_inicial='despesa_visao_geral' WHERE id=:g",
        g=prefeito["grupo_adm"],
    )
    _como(prefeito, prefeito[usuario])
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial"] == "/m/pagamentos"
    async with _sm(admin_engine)() as s:
        await contratar(s, prefeito["tid"], ["protocolo", "administracao"])
        await s.commit()
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial"] is None


async def test_sem_permissao_na_tela_cai_no_inicio(client, prefeito, admin_engine):  # noqa: F811
    await _executa(
        admin_engine,
        "UPDATE utils.grupo SET tela_inicial='despesa_tesouraria' WHERE id=:g",
        g=prefeito["grupo"],
    )
    assert (await _login(client, prefeito))["tela_inicial"] is None


async def test_mais_de_um_perfil_vale_o_de_maior_nivel(  # noqa: F811
    client, prefeito, admin_engine
):
    """O SU ganha também o perfil do prefeito. Enquanto o grupo de nível 0 não
    tem tela, vale a do prefeito; quando tem, vale a dele."""
    async with _sm(admin_engine)() as s:
        await _vincula(s, prefeito["tid"], prefeito["su"], prefeito["grupo"])
        await s.commit()
    _como(prefeito, prefeito["su"])
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial"] == "/m/pagamentos"
    await _executa(
        admin_engine,
        "UPDATE utils.grupo SET tela_inicial='processos_caixas' WHERE id=:g",
        g=prefeito["grupo_adm"],
    )
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial"] == "/m/protocolo/processos"


async def test_gestor_grava_so_tela_da_lista(client, prefeito, admin_engine):  # noqa: F811
    _como(prefeito, prefeito["gestor"])
    url = f"/api/v2/grupos/{prefeito['grupo_op']}"
    r = await client.put(url, json={"tela_inicial": "processos_caixas"})
    assert r.status_code == 200, r.text
    assert r.json()["tela_inicial"] == "processos_caixas"
    assert (await client.put(url, json={"tela_inicial": "https://evil.example"})).status_code == 422
    # Editar outro campo não apaga a tela; nulo volta ao Início.
    r = await client.put(url, json={"grupo": "Protocolo geral"})
    assert r.json()["tela_inicial"] == "processos_caixas"
    assert (await client.put(url, json={"tela_inicial": None})).json()["tela_inicial"] is None


async def test_lista_so_traz_modulos_contratados(client, prefeito, admin_engine):  # noqa: F811
    _como(prefeito, prefeito["gestor"])
    url = "/api/v2/grupos/telas-iniciais"
    assert "despesa_visao_geral" in {t["chave"] for t in (await client.get(url)).json()}
    async with _sm(admin_engine)() as s:
        await contratar(s, prefeito["tid"], ["protocolo", "administracao"])
        await s.commit()
    r = await client.get(url)
    assert {t["chave"] for t in r.json()} == {"processos_caixas", "processos_painel"}


def test_codigos_da_despesa_espelham_o_router():
    from app.routers.pagamentos_debitos import PERMS_LEITURA
    from app.services.tela_inicial import TELA_POR_CHAVE

    assert TELA_POR_CHAVE["despesa_visao_geral"].codigos == set(PERMS_LEITURA)
