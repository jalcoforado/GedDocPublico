"""SI-112 — tutorial inicial: `/auth/me` diz se a pessoa já viu, e marcar vale
só para a própria conta e guarda a primeira vez."""
from __future__ import annotations

from sqlalchemy import text

from tests.conftest import provisionar_tenant_de_teste
from tests.test_foto_usuario import _cliente, _como, _limpar, _sm, _usuario_comum


async def _visto_em(engine, uid: int):
    async with _sm(engine)() as s:
        return (await s.execute(
            text("SELECT tutorial_visto_em FROM utils.usuario WHERE id = :u"), {"u": uid}
        )).scalar_one()


async def test_tutorial_aparece_uma_vez_e_so_marca_a_propria_conta(admin_engine):
    tenant = await provisionar_tenant_de_teste(admin_engine, "tutorial-")
    uid = await _usuario_comum(admin_engine, tenant.id)
    colega = await _usuario_comum(admin_engine, tenant.id)
    try:
        await _como(admin_engine, uid, tenant)
        async with _cliente() as c:
            assert (await c.get("/api/v2/auth/me")).json()["tutorial_visto"] is False

            assert (await c.put("/api/v2/auth/me/tutorial-visto")).status_code == 204
            primeira = await _visto_em(admin_engine, uid)
            assert primeira is not None
            # Outra requisição carrega o usuário de novo, como uma nova entrada.
            await _como(admin_engine, uid, tenant)
            assert (await c.get("/api/v2/auth/me")).json()["tutorial_visto"] is True

            # Rever e fechar de novo não mexe na data.
            assert (await c.put("/api/v2/auth/me/tutorial-visto")).status_code == 204
            assert await _visto_em(admin_engine, uid) == primeira
        assert await _visto_em(admin_engine, colega) is None
    finally:
        await _limpar()
