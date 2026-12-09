"""SI-93 — foto de perfil do usuário.

Cobre: enviar/trocar (o arquivo antigo some), ver, tirar a própria; recusa
pelo CONTEÚDO (extensão e Content-Type mentirosos não passam) e por tamanho;
só o administrador tira a foto de outra pessoa (com auditoria), e usuário de
outro município não vê a foto. A pasta de fotos vai para um diretório
temporário: no CI o `/app` não é gravável.
"""
from __future__ import annotations

import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.main import app
from app.services.foto_usuario import caminho_da_foto, tipo_da_imagem, url_da_foto
from tests.conftest import admin_id_do_tenant, as_user_dependency, provisionar_tenant_de_teste

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 64


def _sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def _usuario_comum(engine, tenant_id: int) -> int:
    """Usuário sem grupo nem nível de super-usuário: não tem `usuario/atualizar`."""
    suf = uuid.uuid4().hex[:8]
    async with _sm(engine)() as s:
        uid = int((await s.execute(text(
            "INSERT INTO utils.usuario (tenant_id, nome, email, senha, cpf, ativo, excluido) "
            "VALUES (:t, :n, :e, 'x', :cpf, true, false) RETURNING id"
        ), {"t": tenant_id, "n": f"Comum {suf}", "e": f"{suf}@foto.test", "cpf": uuid.uuid4().hex[:11]})).scalar_one())
        await s.commit()
    return uid


async def _foto_no_banco(engine, uid: int) -> str | None:
    async with _sm(engine)() as s:
        return (await s.execute(
            text("SELECT foto_arquivo FROM utils.usuario WHERE id = :u"), {"u": uid}
        )).scalar_one()


@pytest.fixture
def pasta_de_fotos(tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "tenants_storage_root", str(tmp_path))
    return tmp_path


async def _como(engine, uid, tenant):
    as_user_dependency(engine, uid, tenant.id, tenant.slug)()
    # `/auth/me` usa a variante sem o portão de senha; o teste fala pelo mesmo usuário.
    from app.auth.deps import get_current_user, get_current_user_no_password_gate

    app.dependency_overrides[get_current_user_no_password_gate] = app.dependency_overrides[get_current_user]


async def _limpar():
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()


def _cliente():
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def test_enviar_ver_trocar_e_tirar_a_propria_foto(admin_engine, pasta_de_fotos):
    tenant = await provisionar_tenant_de_teste(admin_engine, "foto-")
    uid = await _usuario_comum(admin_engine, tenant.id)
    try:
        await _como(admin_engine, uid, tenant)
        async with _cliente() as c:
            r = await c.put("/api/v2/auth/me/foto", files={"file": ("eu.png", PNG, "image/png")})
            assert r.status_code == 200, r.text
            primeira = await _foto_no_banco(admin_engine, uid)
            assert primeira and primeira.endswith(".png")
            assert r.json()["foto_url"] == url_da_foto(uid, primeira)

            r = await c.get(f"/api/v2/usuarios/{uid}/foto")
            assert r.status_code == 200
            assert r.content == PNG
            assert r.headers["content-type"] == "image/png"
            assert "private" in r.headers["cache-control"]

            me = await c.get("/api/v2/auth/me")
            assert me.json()["foto_url"] == url_da_foto(uid, primeira)

            # Trocar: a foto nova entra e o arquivo antigo sai do disco.
            r = await c.put("/api/v2/auth/me/foto", files={"file": ("x.bin", WEBP, "application/octet-stream")})
            assert r.status_code == 200, r.text
            segunda = await _foto_no_banco(admin_engine, uid)
            assert segunda.endswith(".webp") and segunda != primeira
            assert caminho_da_foto(tenant.slug, primeira) is None
            assert caminho_da_foto(tenant.slug, segunda) is not None

            r = await c.delete("/api/v2/auth/me/foto")
            assert r.status_code == 204
            assert await _foto_no_banco(admin_engine, uid) is None
            assert caminho_da_foto(tenant.slug, segunda) is None
            assert (await c.get(f"/api/v2/usuarios/{uid}/foto")).status_code == 404
            assert (await c.get("/api/v2/auth/me")).json()["foto_url"] is None
    finally:
        await _limpar()


async def test_recusa_pelo_conteudo_e_pelo_tamanho(admin_engine, pasta_de_fotos):
    tenant = await provisionar_tenant_de_teste(admin_engine, "foto-")
    uid = await _usuario_comum(admin_engine, tenant.id)
    try:
        await _como(admin_engine, uid, tenant)
        async with _cliente() as c:
            # Extensão e Content-Type de imagem, conteúdo de HTML: não passa.
            r = await c.put("/api/v2/auth/me/foto", files={"file": ("x.png", b"<script>alert(1)</script>", "image/png")})
            assert r.status_code == 400
            assert "JPG, PNG ou WebP" in r.json()["detail"]
            grande = PNG + b"\x00" * (5 * 1024 * 1024)
            r = await c.put("/api/v2/auth/me/foto", files={"file": ("g.png", grande, "image/png")})
            assert r.status_code == 400
            assert "5 MB" in r.json()["detail"]
        assert await _foto_no_banco(admin_engine, uid) is None
        # Recusa antes de gravar: a pasta nem chega a existir (ou fica vazia).
        pasta = pasta_de_fotos / tenant.slug / "fotos-usuario"
        assert not pasta.exists() or not any(pasta.iterdir())
    finally:
        await _limpar()


async def test_so_o_administrador_tira_a_foto_de_outra_pessoa(admin_engine, pasta_de_fotos):
    tenant = await provisionar_tenant_de_teste(admin_engine, "foto-")
    admin = await admin_id_do_tenant(admin_engine, tenant.id)
    comum = await _usuario_comum(admin_engine, tenant.id)
    try:
        # O administrador põe a própria foto; o usuário comum não consegue tirá-la.
        await _como(admin_engine, admin, tenant)
        async with _cliente() as c:
            assert (await c.put("/api/v2/auth/me/foto", files={"file": ("a.png", PNG, "image/png")})).status_code == 200
        await _como(admin_engine, comum, tenant)
        async with _cliente() as c:
            assert (await c.delete(f"/api/v2/usuarios/{admin}/foto")).status_code == 403
            # Ver a foto do colega, pode: é o avatar.
            assert (await c.get(f"/api/v2/usuarios/{admin}/foto")).status_code == 200
            assert (await c.put("/api/v2/auth/me/foto", files={"file": ("c.png", PNG, "image/png")})).status_code == 200
        assert await _foto_no_banco(admin_engine, admin) is not None

        # O administrador tira a foto do usuário comum, e fica na auditoria.
        await _como(admin_engine, admin, tenant)
        async with _cliente() as c:
            assert (await c.delete(f"/api/v2/usuarios/{comum}/foto")).status_code == 204
        assert await _foto_no_banco(admin_engine, comum) is None
        async with _sm(admin_engine)() as s:
            n = (await s.execute(text(
                "SELECT count(*) FROM aprimora_py.audit_log WHERE acao = 'usuario.foto_removida_por_admin' "
                "AND id_entidade = :u AND id_usuario = :a"
            ), {"u": comum, "a": admin})).scalar_one()
        assert n == 1
    finally:
        await _limpar()


async def test_outro_municipio_nao_ve_a_foto(admin_engine, pasta_de_fotos):
    a = await provisionar_tenant_de_teste(admin_engine, "foto-a-")
    b = await provisionar_tenant_de_teste(admin_engine, "foto-b-")
    ua = await _usuario_comum(admin_engine, a.id)
    ub = await _usuario_comum(admin_engine, b.id)
    try:
        await _como(admin_engine, ua, a)
        async with _cliente() as c:
            assert (await c.put("/api/v2/auth/me/foto", files={"file": ("a.png", PNG, "image/png")})).status_code == 200
        await _como(admin_engine, ub, b)
        async with _cliente() as c:
            assert (await c.get(f"/api/v2/usuarios/{ua}/foto")).status_code == 404
            assert (await c.delete(f"/api/v2/usuarios/{ua}/foto")).status_code in (403, 404)
        assert await _foto_no_banco(admin_engine, ua) is not None
    finally:
        await _limpar()


def test_tipo_pela_assinatura_e_nome_contra_path_traversal():
    assert tipo_da_imagem(PNG) == "png"
    assert tipo_da_imagem(b"\xff\xd8\xff\xe0" + b"\x00" * 8) == "jpg"
    assert tipo_da_imagem(WEBP) == "webp"
    assert tipo_da_imagem(b"GIF89a") is None
    assert tipo_da_imagem(b"") is None
    assert caminho_da_foto("qualquer", "../../etc/passwd") is None
    assert caminho_da_foto("qualquer", "a" * 32 + ".svg") is None
    assert url_da_foto(7, None) is None
    assert url_da_foto(7, "abcdef1234" + "0" * 22 + ".png") == "/api/v2/usuarios/7/foto?v=abcdef12"
