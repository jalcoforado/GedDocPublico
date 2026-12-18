"""Tela "Usuários e acessos" — `/api/v2/acessos` (PR 1, backend).

O catálogo traduz transação ↔ área e flags ↔ nível; as guardas de papel são
as do SI-94, reaproveitadas. Os testes HTTP rodam com **usuário comum** (o
GESTOR do cenário do SI-94, com `usuario` inserir/atualizar/excluir): o
bypass de SU em `auth/perms.py` esconderia qualquer defeito de gate numa
suíte só de SU. Os controles positivos de Administrador usam o SU do
provisionamento.
"""
from __future__ import annotations

from datetime import timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

from app.auth.password import hash_password
from app.cli.seed_bootstrap import MODULO_TRANSACOES
from app.main import app
from app.services.acessos_catalogo import (
    AREAS,
    TRANSACOES_FORA_DA_TELA,
    aplicar_dependencias,
    nivel_da_area,
    nivel_das_flags,
)
from app.utils.relogio import agora_utc

# Reaproveita o cenário do SI-94 (tenant, SU, gestor comum, alvo numa lotação,
# grupos operacionais) e os ajudantes dele. Só fixtures e ajudantes: nenhum
# `test_*` é importado, então nada é coletado duas vezes.
from tests.test_si94_papeis import (  # noqa: F401
    _auditoria,
    _como,
    _novo_usuario,
    _sm,
    _vincula,
    _vinculos,
    cenario,
    client,
)

BASE = "/api/v2/acessos"


async def _flags(admin_engine, gid: int) -> dict[str, tuple[bool, bool, bool]]:
    async with _sm(admin_engine)() as s:
        rows = (
            await s.execute(
                text(
                    "SELECT t.codigo, gt.inserir, gt.atualizar, gt.excluir "
                    "FROM utils.grupo_transacao gt JOIN utils.transacao t ON t.id = gt.id_transacao "
                    "WHERE gt.id_grupo = :g AND gt.excluido = false"
                ),
                {"g": gid},
            )
        ).all()
    return {c: (i, a, e) for c, i, a, e in rows}


async def _grant(admin_engine, tid: int, gid: int, codigo: str, flags: tuple[bool, bool, bool]):
    async with _sm(admin_engine)() as s:
        await s.execute(
            text(
                "INSERT INTO utils.grupo_transacao "
                "  (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido) "
                "SELECT :t, :g, id, :i, :a, :e, false FROM utils.transacao WHERE codigo = :c"
            ),
            {"t": tid, "g": gid, "c": codigo, "i": flags[0], "a": flags[1], "e": flags[2]},
        )
        await s.commit()


# ----------------------------------------------------------------------
# Catálogo (sem banco)
# ----------------------------------------------------------------------


def test_catalogo_cobre_toda_transacao_de_modulo():
    """Transação nova em MODULO_TRANSACOES precisa de nome para o admin."""
    declaradas = [t for ts in MODULO_TRANSACOES.values() for t in ts]
    cobertas = [t for a in AREAS for t in a.transacoes]
    assert sorted(cobertas) == sorted(set(cobertas)), "transação em duas áreas"
    assert set(declaradas) == set(cobertas), (
        f"sem área: {sorted(set(declaradas) - set(cobertas))}; "
        f"área sem transação de módulo: {sorted(set(cobertas) - set(declaradas))}"
    )
    assert not TRANSACOES_FORA_DA_TELA & set(declaradas)
    modulo_da = {t: m for m, ts in MODULO_TRANSACOES.items() for t in ts}
    for a in AREAS:
        assert {modulo_da[t] for t in a.transacoes} == {a.modulo}, a.chave


@pytest.mark.parametrize(
    "flags,nivel",
    [
        ((False, False, False), "consultar"),
        ((True, True, False), "operar"),
        ((True, True, True), "total"),
        ((True, False, True), "personalizado"),
        ((False, False, True), "personalizado"),
    ],
)
def test_nivel_das_flags(flags, nivel):
    assert nivel_das_flags(*flags) == nivel


def test_area_de_varias_transacoes_e_poder():
    endereco = next(a for a in AREAS if a.chave == "endereco")
    assert nivel_da_area(endereco, {}) == "sem_acesso"
    assert nivel_da_area(endereco, {"cidade": (True, True, False), "endereco": (True, True, False)}) == "operar"
    assert nivel_da_area(endereco, {"cidade": (True, True, False)}) == "personalizado"
    poder = next(a for a in AREAS if a.chave == "processo_desarquivar")
    assert nivel_da_area(poder, {"processo_desarquivar": (False, False, False)}) == "total"


def test_dependencias_so_elevam():
    efetivos, implicitas = aplicar_dependencias({"processo": "operar", "usuario": "total"})
    assert efetivos["unidadeTrabalho"] == "consultar"
    assert efetivos["usuario"] == "total"  # nunca rebaixa
    assert implicitas == {"unidadeTrabalho": "processo", "assunto": "processo", "manifestante": "processo"}


# ----------------------------------------------------------------------
# Perfis
# ----------------------------------------------------------------------


async def test_comum_cria_perfil_com_niveis_e_dependencias(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        f"{BASE}/perfis",
        json={
            "nome": "Protocolo — balcão",
            "descricao": "Abre e tramita processos",
            "cor": "#2563eb",
            "acessos": {"processo": "operar", "frota": "total", "auditoria": "operar",
                        "processo_desarquivar": "consultar"},
        },
    )
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["administrador"] is False and p["cor"] == "#2563eb"
    assert p["acessos"]["processo"] == "operar"
    assert p["acessos"]["unidadeTrabalho"] == "consultar"  # dependência gravada
    assert p["acessos"]["auditoria"] == "consultar"  # área só de consulta
    assert p["acessos"]["processo_desarquivar"] == "total"  # poder ligado
    assert p["resumo"].startswith("Tudo em Frota pública; opera Processos")

    f = await _flags(admin_engine, p["id"])
    assert f["processo"] == (True, True, False)
    assert f["frota"] == (True, True, True)
    assert f["auditoria"] == (False, False, False)
    for dep in ("unidadeTrabalho", "usuario", "assunto", "manifestante"):
        assert f[dep] == (False, False, False), dep
    assert await _auditoria(admin_engine, c["tid"], "grupo.criado")


async def test_consultar_libera_leitura_e_nao_escrita(admin_engine, cenario, client):
    """O defeito da tela antiga: linha sem flag (= ler) não era gravável."""
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(f"{BASE}/perfis", json={"nome": "Leitor", "acessos": {"usuario": "consultar"}})
    assert r.status_code == 201, r.text
    leitor_perfil = r.json()["id"]
    assert (await _flags(admin_engine, leitor_perfil))["usuario"] == (False, False, False)

    async with _sm(admin_engine)() as s:
        leitor = await _novo_usuario(s, c["tid"], "Leitor")
        await _vincula(s, c["tid"], leitor, leitor_perfil)
        await s.commit()
    _como(c, leitor)
    assert (await client.get(f"{BASE}/pessoas")).status_code == 200
    r = await client.put(f"{BASE}/pessoas/{c['alvo']}/perfis", json={"perfis": [c["grupo_outro"]]})
    assert r.status_code == 403


async def test_sem_usuario_nao_le_a_tela(admin_engine, cenario, client):
    c = cenario
    async with _sm(admin_engine)() as s:
        ninguem = await _novo_usuario(s, c["tid"], "Ninguem")
        await s.commit()
    _como(c, ninguem)
    for rota in ("/catalogo", "/perfis", "/pessoas"):
        assert (await client.get(BASE + rota)).status_code == 403, rota


async def test_comum_nao_cria_nem_liga_administrador(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(f"{BASE}/perfis", json={"nome": "Chefes", "administrador": True})
    assert r.status_code == 403
    r = await client.put(f"{BASE}/perfis/{c['grupo_op']}", json={"administrador": True})
    assert r.status_code == 403
    r = await client.put(f"{BASE}/perfis/{c['grupo_adm']}", json={"nome": "Outro nome"})
    assert r.status_code == 403


async def test_su_cria_perfil_administrador(cenario, client):
    c = cenario
    _como(c, c["su"])
    r = await client.post(f"{BASE}/perfis", json={"nome": "Chefes", "administrador": True})
    assert r.status_code == 201, r.text
    assert r.json()["administrador"] is True
    assert r.json()["resumo"].startswith("Administrador")


async def test_nome_repetido_e_cor_invalida(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(f"{BASE}/perfis", json={"nome": " protocolo "})
    assert r.status_code == 409
    r = await client.post(f"{BASE}/perfis", json={"nome": "Novo", "cor": "azul"})
    assert r.status_code == 422


async def test_personalizado_e_preservado(admin_engine, cenario, client):
    c = cenario
    await _grant(admin_engine, c["tid"], c["grupo_op"], "processo", (True, False, True))
    _como(c, c["gestor"])
    r = await client.get(f"{BASE}/perfis")
    perfil = next(p for p in r.json() if p["id"] == c["grupo_op"])
    assert perfil["acessos"]["processo"] == "personalizado"

    r = await client.put(
        f"{BASE}/perfis/{c['grupo_op']}",
        json={"acessos": {"processo": "personalizado", "frota": "operar"}},
    )
    assert r.status_code == 200, r.text
    f = await _flags(admin_engine, c["grupo_op"])
    assert f["processo"] == (True, False, True)
    assert f["frota"] == (True, True, False)

    # Escolher um nível de propósito substitui a combinação antiga.
    r = await client.put(f"{BASE}/perfis/{c['grupo_op']}", json={"acessos": {"processo": "consultar"}})
    assert r.json()["acessos"]["processo"] == "consultar"
    assert "frota" not in await _flags(admin_engine, c["grupo_op"])


async def test_modulo_nao_contratado_some_e_fica_intocado(admin_engine, cenario, client):
    c = cenario
    await _grant(admin_engine, c["tid"], c["grupo_op"], "frota", (True, True, True))
    async with _sm(admin_engine)() as s:
        await s.execute(
            text(
                "UPDATE aprimora_py.tenant_modulo SET ativo = false WHERE tenant_id = :t "
                "AND id_modulo = (SELECT id FROM aprimora_py.modulo WHERE slug = 'frota')"
            ),
            {"t": c["tid"]},
        )
        await s.commit()
    _como(c, c["gestor"])
    areas = {a["chave"] for a in (await client.get(f"{BASE}/catalogo")).json()["areas"]}
    assert "frota" not in areas and "processo" in areas
    r = await client.put(f"{BASE}/perfis/{c['grupo_op']}", json={"acessos": {"processo": "operar"}})
    assert r.status_code == 200, r.text
    assert (await _flags(admin_engine, c["grupo_op"]))["frota"] == (True, True, True)
    assert "Frota" not in r.json()["resumo"]


async def test_previa_diz_o_que_muda_sem_gravar(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        f"{BASE}/perfis/{c['grupo_op']}/previa", json={"acessos": {"frota": "operar"}}
    )
    assert r.status_code == 200, r.text
    assert r.json()["ganha"] == ["Frota pública: Sem acesso → Operar"]
    assert r.json()["perde"] == []
    assert r.json()["pessoas"] == 1
    assert await _flags(admin_engine, c["grupo_op"]) == {}


# ----------------------------------------------------------------------
# Último Administrador
# ----------------------------------------------------------------------


async def test_nao_deixa_a_prefeitura_sem_administrador(admin_engine, cenario, client):
    c = cenario
    _como(c, c["su"])
    r = await client.put(f"{BASE}/perfis/{c['grupo_adm']}", json={"administrador": False})
    assert r.status_code == 409
    r = await client.delete(f"{BASE}/perfis/{c['grupo_adm']}", params={"mover_para": c["grupo_op"]})
    assert r.status_code == 409

    # Com outro Administrador ativo em outro perfil, pode.
    r = await client.post(f"{BASE}/perfis", json={"nome": "Chefes", "administrador": True})
    chefes = r.json()["id"]
    r = await client.put(f"{BASE}/pessoas/{c['alvo']}/perfis", json={"perfis": [c["grupo_op"], chefes]})
    assert r.status_code == 200, r.text
    assert r.json()["administrador"] is True
    r = await client.put(f"{BASE}/perfis/{c['grupo_adm']}", json={"administrador": False})
    assert r.status_code == 200, r.text


# ----------------------------------------------------------------------
# Excluir perfil
# ----------------------------------------------------------------------


async def test_excluir_perfil_exige_destino_e_mantem_lotacao(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.delete(f"{BASE}/perfis/{c['grupo_op']}")
    assert r.status_code == 422
    r = await client.delete(f"{BASE}/perfis/{c['grupo_op']}", params={"mover_para": c["grupo_adm"]})
    assert r.status_code == 403  # mandar gente para o Administrador é ato de SU
    r = await client.delete(f"{BASE}/perfis/{c['grupo_op']}", params={"mover_para": c["grupo_outro"]})
    assert r.status_code == 204, r.text

    vivos = [v for v in await _vinculos(admin_engine, c["alvo"]) if not v[2]]
    assert vivos == [(c["grupo_outro"], c["unidade"], False)]
    perfis = {p["id"] for p in (await client.get(f"{BASE}/perfis")).json()}
    assert c["grupo_op"] not in perfis
    (ator, ent, payload), = await _auditoria(admin_engine, c["tid"], "grupo.excluido")
    assert (ator, ent) == (c["gestor"], c["grupo_op"])
    assert payload["pessoas"] == [c["alvo"]]


async def test_quem_esta_no_perfil_nao_o_exclui(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.delete(f"{BASE}/perfis/{c['grupo_gestor']}", params={"mover_para": c["grupo_outro"]})
    assert r.status_code == 403


# ----------------------------------------------------------------------
# Pessoas
# ----------------------------------------------------------------------


async def test_perfis_da_pessoa_passam_pelas_guardas_do_si94(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"{BASE}/pessoas/{c['gestor']}/perfis", json={"perfis": [c["grupo_outro"]]})
    assert r.status_code == 403  # ninguém altera os próprios perfis
    r = await client.put(f"{BASE}/pessoas/{c['alvo']}/perfis", json={"perfis": [c["grupo_adm"]]})
    assert r.status_code == 403  # só SU dá Administrador
    r = await client.put(
        f"{BASE}/pessoas/{c['alvo']}/perfis", json={"perfis": [c["grupo_op"], c["grupo_outro"]]}
    )
    assert r.status_code == 200, r.text
    assert r.json()["perfis"] == sorted([c["grupo_op"], c["grupo_outro"]])
    # O vínculo que ficou mantém a lotação (SI-94); o novo nasce global.
    vivos = sorted(v for v in await _vinculos(admin_engine, c["alvo"]) if not v[2])
    assert (c["grupo_op"], c["unidade"], False) in vivos
    (_, _, payload), = await _auditoria(admin_engine, c["tid"], "usuario.grupos_alterados")
    assert payload["via"] == "acessos"


async def test_pessoas_situacao(admin_engine, cenario, client):
    c = cenario
    async with _sm(admin_engine)() as s:
        pendente = await _novo_usuario(s, c["tid"], "Pendente")
        expirado = await _novo_usuario(s, c["tid"], "Expirado")
        inativo = await _novo_usuario(s, c["tid"], "Inativo")
        await s.execute(
            text("UPDATE utils.usuario SET email_verificado_em = NULL WHERE id IN (:a, :b)"),
            {"a": pendente, "b": expirado},
        )
        await s.execute(text("UPDATE utils.usuario SET ativo = false WHERE id = :i"), {"i": inativo})
        for uid, expira in ((pendente, agora_utc() + timedelta(days=3)), (expirado, agora_utc() - timedelta(days=1))):
            await s.execute(
                text(
                    "INSERT INTO aprimora_py.token_conta "
                    "  (tenant_id, id_usuario, finalidade, segredo_hash, expira_em) "
                    "VALUES (:t, :u, 'convite', md5(random()::text) || md5(random()::text), :e)"
                ),
                {"t": c["tid"], "u": uid, "e": expira},
            )
        await s.commit()
    _como(c, c["gestor"])
    r = await client.get(f"{BASE}/pessoas")
    assert r.status_code == 200, r.text
    por_id = {p["id"]: p for p in r.json()}
    assert por_id[pendente]["situacao"] == "convite_pendente"
    assert por_id[expirado]["situacao"] == "convite_expirado"
    assert por_id[inativo]["situacao"] == "inativo"
    assert por_id[c["su"]]["situacao"] == "ativo"
    assert por_id[c["su"]]["administrador"] is True
    assert por_id[c["alvo"]]["perfis"] == [c["grupo_op"]]
    assert por_id[c["alvo"]]["ultimo_acesso_em"] is None


async def test_login_grava_ultimo_acesso(admin_engine, cenario):
    c = cenario
    async with _sm(admin_engine)() as s:
        await s.execute(
            text("UPDATE utils.usuario SET senha_bcrypt = :h WHERE id = :u"),
            {"h": hash_password("senha-de-teste-123"), "u": c["alvo"]},
        )
        email = (
            await s.execute(text("SELECT email FROM utils.usuario WHERE id = :u"), {"u": c["alvo"]})
        ).scalar_one()
        await s.commit()
    from app.database import engine as app_engine

    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as cli:
            r = await cli.post(
                "/api/v2/auth/login",
                json={"email": email, "senha": "senha-de-teste-123"},
                headers={"Host": f"{c['slug']}.aprimora.local"},
            )
    finally:
        # O login passa pelo TenantMiddleware e pelo `get_db` reais: sem isto o
        # pool do app sobrevive ao event loop deste teste e o próximo teste
        # HTTP morre com "Event loop is closed" (ver conftest, §1.0.9).
        await app_engine.dispose()
    assert r.status_code == 200, r.text
    async with _sm(admin_engine)() as s:
        quando = (
            await s.execute(
                text("SELECT ultimo_acesso_em FROM utils.usuario WHERE id = :u"), {"u": c["alvo"]}
            )
        ).scalar_one()
    assert quando is not None
    assert abs((agora_utc() - quando).total_seconds()) < 120
