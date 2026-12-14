"""SI-94 — escalada para Super Usuário pelo RBAC, lotação e trilha dos papéis.

Até o SI-94, `usuario:atualizar` bastava para virar SU: se pôr no grupo de
nível 0, criar/converter grupo em nível 0, ou trocar a senha de um SU. Cada
caminho tem aqui um teste HTTP com **usuário comum** — o bypass de SU em
`auth/perms.py` esconderia qualquer um deles numa suíte só de SU — e um
controle positivo com SU, para provar que a guarda não fechou a porta de quem
pode.

Também cobre as falhas 4 (trocar grupos apagava a lotação do vínculo) e 5
(nenhuma mudança de papel ia para o `audit_log`).
"""
from __future__ import annotations

import uuid

import pytest_asyncio
from fastapi import Depends
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.deps import _resolve_current_user
from app.config import get_settings
from app.database import get_db
from app.main import app
from app.models import Usuario
from app.services.provisioning_tenant import provisionar_tenant
from tests.conftest import arreio_tenant_http

APP = get_settings().app_name


def _sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def _novo_usuario(s, tenant_id: int, nome: str) -> int:
    return int(
        (
            await s.execute(
                text(
                    "INSERT INTO utils.usuario (tenant_id, nome, email, senha, cpf, ativo, "
                    "  excluido, app, nivel_acesso_sigilo, must_change_password) "
                    "VALUES (:t, :n, :e, '', :c, true, false, :app, 'interno', false) "
                    "RETURNING id"
                ),
                {
                    "t": tenant_id,
                    "n": nome,
                    "e": f"{nome.lower()}-{uuid.uuid4().hex[:8]}@si94.test",
                    "c": uuid.uuid4().hex[:11],
                    "app": APP,
                },
            )
        ).scalar_one()
    )


async def _novo_grupo(s, tenant_id: int, nome: str, *, nivel_id: int, sistema_id: int) -> int:
    return int(
        (
            await s.execute(
                text(
                    "INSERT INTO utils.grupo (tenant_id, id_nivel, id_sistema, grupo, excluido) "
                    "VALUES (:t, :n, :s, :g, false) RETURNING id"
                ),
                {"t": tenant_id, "n": nivel_id, "s": sistema_id, "g": nome},
            )
        ).scalar_one()
    )


async def _vincula(s, tenant_id: int, uid: int, gid: int, unidade: int | None = None) -> None:
    await s.execute(
        text(
            "INSERT INTO utils.usuario_grupo (tenant_id, id_usuario, id_grupo, ativo, "
            "  excluido, app, id_unidade_trabalho) "
            "VALUES (:t, :u, :g, true, false, :app, :ut)"
        ),
        {"t": tenant_id, "u": uid, "g": gid, "app": APP, "ut": unidade},
    )


@pytest_asyncio.fixture
async def cenario(admin_engine):
    """Tenant com: o SU do provisionamento (grupo de nível 0), um GESTOR comum
    cujo grupo concede `usuario` com inserir/atualizar/excluir, um ALVO comum
    vinculado a um grupo operacional NUMA LOTAÇÃO, e um segundo grupo
    operacional livre."""
    slug = f"si94-{uuid.uuid4().hex[:8]}"
    async with _sm(admin_engine)() as s:
        tenant, _ = await provisionar_tenant(
            s,
            slug=slug,
            nome="Pref SI-94",
            admin_email=f"{slug}@si94.test",
            admin_nome="Adm",
            admin_cpf=uuid.uuid4().hex[:11],
            plano="basico",
        )
    tid = tenant.id
    async with _sm(admin_engine)() as s:
        await s.execute(
            text("UPDATE utils.usuario SET must_change_password=false WHERE tenant_id=:t"),
            {"t": tid},
        )
        su_id = (
            await s.execute(select(Usuario.id).where(Usuario.tenant_id == tid))
        ).scalar_one()
        grupo_adm, sistema_id = (
            await s.execute(
                text(
                    "SELECT g.id, g.id_sistema FROM utils.grupo g "
                    "JOIN utils.nivel n ON n.id = g.id_nivel "
                    "WHERE g.tenant_id = :t AND n.valor = 0 AND g.excluido = false LIMIT 1"
                ),
                {"t": tid},
            )
        ).one()
        nivel_zero = (
            await s.execute(text("SELECT id FROM utils.nivel WHERE valor = 0 LIMIT 1"))
        ).scalar_one()
        # O bootstrap só garante o nível 0; em banco limpo (CI) não há outro.
        nivel_op = (
            await s.execute(
                text("SELECT id FROM utils.nivel WHERE valor <> 0 AND excluido = false LIMIT 1")
            )
        ).scalar_one_or_none()
        if nivel_op is None:
            nivel_op = (
                await s.execute(
                    text(
                        "INSERT INTO utils.nivel (nivel, valor, excluido) "
                        "VALUES ('Operacional', 1, false) RETURNING id"
                    )
                )
            ).scalar_one()
        unidade = (
            await s.execute(
                text(
                    "SELECT id FROM utils.unidade_trabalho "
                    "WHERE tenant_id = :t AND excluido = false LIMIT 1"
                ),
                {"t": tid},
            )
        ).scalar_one()

        grupo_gestor = await _novo_grupo(s, tid, "Gestores RH", nivel_id=nivel_op, sistema_id=sistema_id)
        grupo_op = await _novo_grupo(s, tid, "Protocolo", nivel_id=nivel_op, sistema_id=sistema_id)
        grupo_outro = await _novo_grupo(s, tid, "Frota", nivel_id=nivel_op, sistema_id=sistema_id)
        trans_usuario = (
            await s.execute(text("SELECT id FROM utils.transacao WHERE codigo = 'usuario'"))
        ).scalar_one()
        await s.execute(
            text(
                "INSERT INTO utils.grupo_transacao "
                "  (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido) "
                "VALUES (:t, :g, :tr, true, true, true, false)"
            ),
            {"t": tid, "g": grupo_gestor, "tr": trans_usuario},
        )
        gestor = await _novo_usuario(s, tid, "Gestor")
        await _vincula(s, tid, gestor, grupo_gestor)
        alvo = await _novo_usuario(s, tid, "Alvo")
        await _vincula(s, tid, alvo, grupo_op, unidade)
        await s.commit()
    return {
        "tid": tid,
        "slug": tenant.slug,
        "su": su_id,
        "gestor": gestor,
        "alvo": alvo,
        "grupo_adm": grupo_adm,
        "grupo_gestor": grupo_gestor,
        "grupo_op": grupo_op,
        "grupo_outro": grupo_outro,
        "nivel_zero": nivel_zero,
        "nivel_op": nivel_op,
        "sistema": sistema_id,
        "unidade": unidade,
        "trans_usuario": trans_usuario,
    }


def _como(ctx: dict, usuario_id: int) -> None:
    async def _resolver(db: AsyncSession = Depends(get_db)):
        return (await db.execute(select(Usuario).where(Usuario.id == usuario_id))).scalar_one()

    arreio_tenant_http(ctx["tid"], ctx["slug"])
    app.dependency_overrides[_resolve_current_user] = _resolver


@pytest_asyncio.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()


async def _vinculos(admin_engine, uid: int) -> list[tuple[int, int | None, bool]]:
    async with _sm(admin_engine)() as s:
        rows = (
            await s.execute(
                text(
                    "SELECT id_grupo, id_unidade_trabalho, excluido FROM utils.usuario_grupo "
                    "WHERE id_usuario = :u ORDER BY id"
                ),
                {"u": uid},
            )
        ).all()
    return [tuple(r) for r in rows]


async def _auditoria(admin_engine, tid: int, acao: str) -> list[tuple[int, int, dict]]:
    async with _sm(admin_engine)() as s:
        rows = (
            await s.execute(
                text(
                    "SELECT id_usuario, id_entidade, payload FROM aprimora_py.audit_log "
                    "WHERE tenant_id = :t AND acao = :a ORDER BY id"
                ),
                {"t": tid, "a": acao},
            )
        ).all()
    return [tuple(r) for r in rows]


# ----------------------------------------------------------------------
# Falha 1 — se colocar (ou colocar alguém) em grupo de nível 0
# ----------------------------------------------------------------------


async def test_comum_nao_poe_alguem_em_grupo_nivel_zero(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], c["grupo_adm"]]
    )
    assert r.status_code == 403, r.text
    assert await _vinculos(admin_engine, c["alvo"]) == [(c["grupo_op"], c["unidade"], False)]


async def test_comum_nao_se_poe_em_grupo_nivel_zero(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['gestor']}/grupos", json=[c["grupo_gestor"], c["grupo_adm"]]
    )
    assert r.status_code == 403, r.text
    assert await _vinculos(admin_engine, c["gestor"]) == [(c["grupo_gestor"], None, False)]


async def test_ninguem_altera_os_proprios_grupos_nem_su(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['gestor']}/grupos", json=[c["grupo_gestor"], c["grupo_outro"]]
    )
    assert r.status_code == 403, r.text

    _como(c, c["su"])
    r = await client.put(f"/api/v2/usuarios/{c['su']}/grupos", json=[c["grupo_outro"]])
    assert r.status_code == 403, r.text


async def test_salvar_os_proprios_grupos_sem_mudar_continua_liberado(cenario, client):
    """A tela chama `PUT .../grupos` em todo salvamento do formulário."""
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/usuarios/{c['gestor']}/grupos", json=[c["grupo_gestor"]])
    assert r.status_code == 200, r.text


async def test_comum_nao_cria_usuario_em_grupo_nivel_zero(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    email = f"novo-{uuid.uuid4().hex[:8]}@si94.test"
    r = await client.post(
        "/api/v2/usuarios",
        json={
            "nome": "Novo",
            "email": email,
            "cpf": uuid.uuid4().hex[:11],
            "senha": "temporaria-123",
            "grupos": [c["grupo_adm"]],
        },
    )
    assert r.status_code == 403, r.text
    async with _sm(admin_engine)() as s:
        assert (
            await s.execute(select(Usuario.id).where(Usuario.email == email))
        ).scalar_one_or_none() is None


async def test_comum_nao_tira_su_dos_grupos(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/usuarios/{c['su']}/grupos", json=[c["grupo_outro"]])
    assert r.status_code == 403, r.text


async def test_grupo_de_outro_tenant_ou_inexistente_e_422(cenario, client):
    c = cenario
    _como(c, c["su"])
    r = await client.put(f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], 999_999_999])
    assert r.status_code == 422, r.text


async def test_su_poe_outro_usuario_em_grupo_nivel_zero(admin_engine, cenario, client):
    """Controle positivo: a guarda não fecha a porta de quem pode."""
    c = cenario
    _como(c, c["su"])
    r = await client.put(
        f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], c["grupo_adm"]]
    )
    assert r.status_code == 200, r.text
    assert sorted(r.json()["grupos"]) == sorted([c["grupo_op"], c["grupo_adm"]])


# ----------------------------------------------------------------------
# Falha 2 — criar ou converter grupo em nível 0
# ----------------------------------------------------------------------


async def test_comum_nao_cria_grupo_nivel_zero(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        "/api/v2/grupos",
        json={"grupo": "Admins 2", "id_nivel": c["nivel_zero"], "id_sistema": c["sistema"]},
    )
    assert r.status_code == 403, r.text


async def test_comum_nao_converte_grupo_em_nivel_zero(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/grupos/{c['grupo_gestor']}", json={"id_nivel": c["nivel_zero"]})
    assert r.status_code == 403, r.text
    async with _sm(admin_engine)() as s:
        nivel = (
            await s.execute(
                text("SELECT id_nivel FROM utils.grupo WHERE id = :g"), {"g": c["grupo_gestor"]}
            )
        ).scalar_one()
    assert nivel == c["nivel_op"]


async def test_comum_nao_edita_grupo_nivel_zero(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/grupos/{c['grupo_adm']}", json={"grupo": "Renomeado"})
    assert r.status_code == 403, r.text


async def test_nivel_inexistente_e_422(cenario, client):
    c = cenario
    _como(c, c["su"])
    r = await client.post(
        "/api/v2/grupos",
        json={"grupo": "X", "id_nivel": 999_999_999, "id_sistema": c["sistema"]},
    )
    assert r.status_code == 422, r.text


async def test_comum_cria_e_edita_grupo_operacional(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        "/api/v2/grupos",
        json={"grupo": "Almoxarifado", "id_nivel": c["nivel_op"], "id_sistema": c["sistema"]},
    )
    assert r.status_code == 201, r.text
    r = await client.put(f"/api/v2/grupos/{r.json()['id']}", json={"grupo": "Almoxarifado Central"})
    assert r.status_code == 200, r.text


async def test_su_cria_grupo_nivel_zero(cenario, client):
    c = cenario
    _como(c, c["su"])
    r = await client.post(
        "/api/v2/grupos",
        json={"grupo": "Admins 2", "id_nivel": c["nivel_zero"], "id_sistema": c["sistema"]},
    )
    assert r.status_code == 201, r.text


# ----------------------------------------------------------------------
# Falha 3 — trocar a senha (ou o e-mail) de um SU e entrar na conta
# ----------------------------------------------------------------------


async def test_comum_nao_troca_senha_de_su(admin_engine, cenario, client):
    c = cenario
    async with _sm(admin_engine)() as s:
        antes = (
            await s.execute(select(Usuario.senha_bcrypt).where(Usuario.id == c["su"]))
        ).scalar_one()
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/usuarios/{c['su']}", json={"senha": "tomada-de-conta"})
    assert r.status_code == 403, r.text
    async with _sm(admin_engine)() as s:
        depois = (
            await s.execute(select(Usuario.senha_bcrypt).where(Usuario.id == c["su"]))
        ).scalar_one()
    assert depois == antes


async def test_comum_nao_reseta_senha_de_su(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(f"/api/v2/usuarios/{c['su']}/resetar-senha")
    assert r.status_code == 403, r.text
    assert "senha_temporaria" not in r.text


async def test_comum_nao_troca_email_nem_desativa_su(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['su']}", json={"email": f"x-{uuid.uuid4().hex[:6]}@si94.test"}
    )
    assert r.status_code == 403, r.text
    r = await client.put(f"/api/v2/usuarios/{c['su']}", json={"ativo": False})
    assert r.status_code == 403, r.text


async def test_comum_nao_exclui_su(cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.delete(f"/api/v2/usuarios/{c['su']}")
    assert r.status_code == 403, r.text


async def test_comum_ainda_edita_cargo_de_su_e_senha_de_comum(cenario, client):
    """A guarda olha mudança de senha/e-mail/ativação, não o formulário."""
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(f"/api/v2/usuarios/{c['su']}", json={"cargo": "Secretário", "ativo": True})
    assert r.status_code == 200, r.text
    r = await client.put(f"/api/v2/usuarios/{c['alvo']}", json={"senha": "nova-senha-123"})
    assert r.status_code == 200, r.text


async def test_su_troca_senha_de_outro_su(admin_engine, cenario, client):
    c = cenario
    async with _sm(admin_engine)() as s:
        outro_su = await _novo_usuario(s, c["tid"], "OutroSU")
        await _vincula(s, c["tid"], outro_su, c["grupo_adm"])
        await s.commit()
    _como(c, c["su"])
    r = await client.put(f"/api/v2/usuarios/{outro_su}", json={"senha": "nova-senha-123"})
    assert r.status_code == 200, r.text


# ----------------------------------------------------------------------
# Falha 4 — trocar os grupos preserva a lotação de cada vínculo
# ----------------------------------------------------------------------


async def test_trocar_grupos_mantem_lotacao_e_marca_excluido(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], c["grupo_outro"]]
    )
    assert r.status_code == 200, r.text
    assert await _vinculos(admin_engine, c["alvo"]) == [
        (c["grupo_op"], c["unidade"], False),  # o vínculo de setor ficou como estava
        (c["grupo_outro"], None, False),  # o novo nasce global
    ]

    r = await client.put(f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"]])
    assert r.status_code == 200, r.text
    assert await _vinculos(admin_engine, c["alvo"]) == [
        (c["grupo_op"], c["unidade"], False),
        (c["grupo_outro"], None, True),  # saiu: marcado, não apagado
    ]
    assert r.json()["grupos"] == [c["grupo_op"]]


# ----------------------------------------------------------------------
# Falha 5 — trilha de auditoria com autor, antes e depois
# ----------------------------------------------------------------------


async def test_auditoria_de_vinculo_de_usuario(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.put(
        f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], c["grupo_outro"]]
    )
    assert r.status_code == 200, r.text
    # Salvar de novo sem mudar nada não gera linha.
    r = await client.put(
        f"/api/v2/usuarios/{c['alvo']}/grupos", json=[c["grupo_op"], c["grupo_outro"]]
    )
    assert r.status_code == 200, r.text

    linhas = await _auditoria(admin_engine, c["tid"], "usuario.grupos_alterados")
    assert len(linhas) == 1
    autor, entidade, payload = linhas[0]
    assert (autor, entidade) == (c["gestor"], c["alvo"])
    assert payload["antes"] == [{"id_grupo": c["grupo_op"], "id_unidade_trabalho": c["unidade"]}]
    assert payload["depois"] == [
        {"id_grupo": c["grupo_op"], "id_unidade_trabalho": c["unidade"]},
        {"id_grupo": c["grupo_outro"], "id_unidade_trabalho": None},
    ]


async def test_auditoria_de_usuario_criado_com_grupos(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        "/api/v2/usuarios",
        json={
            "nome": "Novo",
            "email": f"novo-{uuid.uuid4().hex[:8]}@si94.test",
            "cpf": uuid.uuid4().hex[:11],
            "senha": "temporaria-123",
            "grupos": [c["grupo_op"]],
        },
    )
    assert r.status_code == 201, r.text
    linhas = await _auditoria(admin_engine, c["tid"], "usuario.grupos_alterados")
    assert [(a, e) for a, e, _ in linhas] == [(c["gestor"], r.json()["id"])]
    assert linhas[0][2]["depois"] == [{"id_grupo": c["grupo_op"], "id_unidade_trabalho": None}]


async def test_auditoria_de_grupo_criado_e_alterado(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    r = await client.post(
        "/api/v2/grupos",
        json={"grupo": "Almoxarifado", "id_nivel": c["nivel_op"], "id_sistema": c["sistema"]},
    )
    assert r.status_code == 201, r.text
    gid = r.json()["id"]
    r = await client.put(f"/api/v2/grupos/{gid}", json={"grupo": "Almoxarifado Central"})
    assert r.status_code == 200, r.text

    criado = await _auditoria(admin_engine, c["tid"], "grupo.criado")
    assert [(a, e) for a, e, _ in criado] == [(c["gestor"], gid)]
    alterado = await _auditoria(admin_engine, c["tid"], "grupo.alterado")
    assert [(a, e) for a, e, _ in alterado] == [(c["gestor"], gid)]
    assert alterado[0][2]["antes"]["grupo"] == "Almoxarifado"
    assert alterado[0][2]["depois"]["grupo"] == "Almoxarifado Central"


async def test_permissoes_de_grupo_auditadas_e_sem_delete_fisico(admin_engine, cenario, client):
    c = cenario
    _como(c, c["gestor"])
    t = c["trans_usuario"]
    r = await client.put(
        f"/api/v2/grupos/{c['grupo_op']}/transacoes",
        json={"transacoes": [{"id_transacao": t, "atualizar": True}]},
    )
    assert r.status_code == 200, r.text
    r = await client.put(f"/api/v2/grupos/{c['grupo_op']}/transacoes", json={"transacoes": []})
    assert r.status_code == 200, r.text
    assert r.json() == []
    # Volta a conceder: a mesma linha revive (a unique é grupo+transação).
    r = await client.put(
        f"/api/v2/grupos/{c['grupo_op']}/transacoes",
        json={"transacoes": [{"id_transacao": t, "inserir": True}]},
    )
    assert r.status_code == 200, r.text

    async with _sm(admin_engine)() as s:
        linhas = (
            await s.execute(
                text(
                    "SELECT inserir, atualizar, excluido FROM utils.grupo_transacao "
                    "WHERE id_grupo = :g"
                ),
                {"g": c["grupo_op"]},
            )
        ).all()
    assert [tuple(l) for l in linhas] == [(True, False, False)]

    trilha = await _auditoria(admin_engine, c["tid"], "grupo.permissoes_alteradas")
    assert [(a, e) for a, e, _ in trilha] == [(c["gestor"], c["grupo_op"])] * 3
    assert trilha[1][2]["antes"] == [
        {"id_transacao": t, "inserir": False, "atualizar": True, "excluir": False}
    ]
    assert trilha[1][2]["depois"] == []
