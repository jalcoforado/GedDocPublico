"""Meu perfil › "Minha tela inicial" (complemento do SI-111), por HTTP e com
usuário comum: a escolha da própria pessoa vence a do perfil, só se aceita
tela que ela alcança, e nulo volta ao padrão do perfil."""
from __future__ import annotations

from tests.test_si94_papeis import (  # noqa: F401 — fixtures
    _como,
    cenario,
    client,
)
from tests.test_si111_tela_inicial import (  # noqa: F401 — fixtures
    _executa,
    _login,
    prefeito,
)

URL = "/api/v2/auth/me/tela-inicial"


async def test_cardapio_so_tem_o_que_a_pessoa_alcanca(client, prefeito):  # noqa: F811
    _como(prefeito, prefeito["alvo"])
    me = (await client.get("/api/v2/auth/me")).json()
    chaves = {t["chave"] for t in me["telas_iniciais"]}
    # O prefeito só lê a Despesa (`pagamento_auditar`).
    assert chaves == {"despesa_visao_geral"}
    assert me["tela_inicial_escolhida"] is None
    assert me["tela_inicial_do_perfil"] == "Visão geral da Despesa"


async def test_escolha_da_pessoa_vence_a_do_perfil(client, prefeito, admin_engine):  # noqa: F811
    # Dá ao prefeito também a leitura de processos, para ter o que escolher.
    await _executa(
        admin_engine,
        "INSERT INTO utils.grupo_transacao "
        "  (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido) "
        "SELECT :t, :g, id, false, false, false, false FROM utils.transacao "
        "WHERE codigo = 'processo'",
        t=prefeito["tid"], g=prefeito["grupo"],
    )
    _como(prefeito, prefeito["alvo"])
    r = await client.put(URL, json={"tela_inicial": "processos_caixas"})
    assert r.status_code == 204, r.text

    me = (await client.get("/api/v2/auth/me")).json()
    assert me["tela_inicial"] == "/m/protocolo/processos"
    assert me["tela_inicial_escolhida"] == "processos_caixas"
    assert (await _login(client, prefeito))["tela_inicial"] == "/m/protocolo/processos"

    # Nulo volta ao padrão do perfil.
    _como(prefeito, prefeito["alvo"])
    assert (await client.put(URL, json={"tela_inicial": None})).status_code == 204
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial"] == "/m/pagamentos"


async def test_tela_que_a_pessoa_nao_alcanca_e_recusada(client, prefeito):  # noqa: F811
    _como(prefeito, prefeito["alvo"])
    for chave in ("despesa_tesouraria", "nao-existe", "/m/pagamentos"):
        r = await client.put(URL, json={"tela_inicial": chave})
        assert r.status_code == 422, (chave, r.text)
    assert (await client.get("/api/v2/auth/me")).json()["tela_inicial_escolhida"] is None


async def test_escolha_que_deixou_de_valer_cai_na_do_perfil(  # noqa: F811
    client, prefeito, admin_engine
):
    """Gravada quando valia; depois a pessoa perdeu a permissão. O login não
    pode levá-la a uma tela de erro: segue a do perfil."""
    await _executa(
        admin_engine,
        "UPDATE utils.usuario SET tela_inicial='despesa_tesouraria' WHERE id=:u",
        u=prefeito["alvo"],
    )
    assert (await _login(client, prefeito))["tela_inicial"] == "/m/pagamentos"
