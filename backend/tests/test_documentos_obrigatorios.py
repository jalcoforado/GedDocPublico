"""Documento obrigatório do assunto (SI-65).

Decisão de produto: **avisar, não bloquear**. O processo abre sem o documento
(a abertura não tem campo de anexo — ele chega depois), e o detalhe passa a
dizer o que falta até que um anexo daquele tipo seja juntado.

Tudo por HTTP e com usuário COMUM (CLAUDE.md §Testes): o super-usuário passa
por cima de permissão, e o "Pronto quando" do card pede o caminho de quem não é.
"""
from __future__ import annotations

import pytest
import pytest_asyncio
from sqlalchemy import text

from app.main import app
from tests.test_anexo_versao import _limpar, _prefeitura, _sm
from tests.test_avaliacao_documento import _como


async def _tipo_anexo(s, tenant_id: int, nome: str) -> int:
    return (await s.execute(text(
        "INSERT INTO protocolos.tipo_anexo (tenant_id, tipo_anexo, excluido) "
        "VALUES (:t, :n, false) RETURNING id"
    ), {"t": tenant_id, "n": nome})).scalar_one()


async def _regra(s, tenant_id: int, assunto: int, tipo: int, *, obrigatorio: bool) -> None:
    await s.execute(text("""
        INSERT INTO protocolos.assunto_tipo_processo_tipo_anexo
            (tenant_id, id_assunto, id_tipo_anexo, obrigatorio, opcional, excluido)
        VALUES (:t, :a, :ta, :o, :op, false)
    """), {"t": tenant_id, "a": assunto, "ta": tipo, "o": obrigatorio, "op": not obrigatorio})


async def _apagar_catalogo(admin_engine, tenant_id: int) -> None:
    """`_limpar` não conhece estas duas tabelas e apaga o assunto que elas citam."""
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "DELETE FROM protocolos.assunto_tipo_processo_tipo_anexo WHERE tenant_id=:t"
        ), {"t": tenant_id})
        await s.execute(text(
            "UPDATE protocolos.anexo SET id_tipo_anexo=NULL WHERE tenant_id=:t"
        ), {"t": tenant_id})
        await s.execute(text("DELETE FROM protocolos.tipo_anexo WHERE tenant_id=:t"), {"t": tenant_id})
        await s.commit()


@pytest_asyncio.fixture
async def cen(admin_engine):
    a = await _prefeitura(admin_engine, "si65-")
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        a["assunto"] = (await s.execute(text(
            "SELECT id FROM protocolos.assunto WHERE tenant_id=:t AND assunto='Solicitação'"
        ), {"t": t})).scalar_one()
        a["manifestante"] = (await s.execute(text(
            "SELECT id FROM protocolos.manifestante WHERE tenant_id=:t AND nome='Maria'"
        ), {"t": t})).scalar_one()
        a["rg"] = await _tipo_anexo(s, t, "RG")
        a["residencia"] = await _tipo_anexo(s, t, "Comprovante de residência")
        a["foto"] = await _tipo_anexo(s, t, "Foto")
        await _regra(s, t, a["assunto"], a["rg"], obrigatorio=True)
        await _regra(s, t, a["assunto"], a["residencia"], obrigatorio=True)
        # Opcional: o cadastro o lista, mas ele não é cobrado.
        await _regra(s, t, a["assunto"], a["foto"], obrigatorio=False)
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
        ):
            await s.execute(text(stmt), {"t": t})
        await s.commit()
    await _apagar_catalogo(admin_engine, t)
    await _limpar(admin_engine, t)


def _abertura(a: dict, **extra) -> dict:
    return {
        "id_assunto": a["assunto"], "id_manifestante": a["manifestante"],
        "id_unidade_proprietaria": a["unidade"], "nivel_sigilo": "interno",
        "publico": False, **extra,
    }


async def _anexar(cli, processo_id: int, tipo: int | None, nome: str = "doc"):
    data = {"descricao": nome, "publico": "false"}
    if tipo is not None:
        data["id_tipo_anexo"] = str(tipo)
    return await cli.post(
        f"/api/v2/processos/{processo_id}/anexos",
        data=data,
        files={"file": (f"{nome}.txt", nome.encode(), "text/plain")},
    )


def _faltando(detalhe: dict) -> list[str]:
    return [d["tipo_anexo"] for d in detalhe["documentos_obrigatorios_pendentes"]]


@pytest.mark.asyncio
async def test_abre_sem_o_documento_e_o_detalhe_avisa_o_que_falta(admin_engine, cen):
    a = cen
    async with _como(admin_engine, a) as cli:
        r = await cli.post("/api/v2/processos", json=_abertura(a))
        # Avisar, não bloquear: a abertura passa e o processo ganha número.
        assert r.status_code == 201, r.text
        criado = r.json()
        assert criado["numero_processo"]
        # Ordem do nome; o opcional ("Foto") não é cobrado.
        assert _faltando(criado) == ["Comprovante de residência", "RG"]

        # Anexo sem tipo não conta — ninguém sabe se é o documento exigido.
        assert (await _anexar(cli, criado["id"], None, "sem-tipo")).status_code == 201
        # Anexo de tipo opcional também não.
        assert (await _anexar(cli, criado["id"], a["foto"], "foto")).status_code == 201
        det = (await cli.get(f"/api/v2/processos/{criado['id']}")).json()
        assert _faltando(det) == ["Comprovante de residência", "RG"]

        assert (await _anexar(cli, criado["id"], a["rg"], "rg")).status_code == 201
        det = (await cli.get(f"/api/v2/processos/{criado['id']}")).json()
        assert _faltando(det) == ["Comprovante de residência"]

        assert (await _anexar(cli, criado["id"], a["residencia"], "resid")).status_code == 201
        det = (await cli.get(f"/api/v2/processos/{criado['id']}")).json()
        assert _faltando(det) == []


@pytest.mark.asyncio
async def test_rascunho_ganha_numero_sem_o_documento_e_continua_avisando(admin_engine, cen):
    a = cen
    async with _como(admin_engine, a) as cli:
        r = await cli.post("/api/v2/processos", json=_abertura(a, rascunho=True))
        assert r.status_code == 201, r.text
        pid = r.json()["id"]
        assert _faltando(r.json()) == ["Comprovante de residência", "RG"]

        r = await cli.post(f"/api/v2/processos/{pid}/abrir")
        assert r.status_code == 200, r.text
        assert r.json()["numero_processo"]
        assert _faltando(r.json()) == ["Comprovante de residência", "RG"]


@pytest.mark.asyncio
async def test_regra_excluida_ou_tipo_excluido_nao_cobra(admin_engine, cen):
    a = cen
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.assunto_tipo_processo_tipo_anexo SET excluido=true "
            "WHERE tenant_id=:t AND id_tipo_anexo=:ta"
        ), {"t": t, "ta": a["rg"]})
        await s.execute(text(
            "UPDATE protocolos.tipo_anexo SET excluido=true WHERE id=:ta"
        ), {"ta": a["residencia"]})
        await s.commit()
    async with _como(admin_engine, a) as cli:
        r = await cli.post("/api/v2/processos", json=_abertura(a))
        assert r.status_code == 201, r.text
        assert _faltando(r.json()) == []


@pytest.mark.asyncio
async def test_regra_do_tipo_de_processo_vale_para_todo_assunto_dele(admin_engine, cen):
    """A regra legada pode ser do tipo inteiro (`id_assunto` nulo)."""
    a = cen
    t = a["tenant"].id
    async with _sm(admin_engine)() as s:
        cnh = await _tipo_anexo(s, t, "CNH")
        await s.execute(text("""
            INSERT INTO protocolos.assunto_tipo_processo_tipo_anexo
                (tenant_id, id_tipo_processo, id_tipo_anexo, obrigatorio, opcional, excluido)
            SELECT :t, id_tipo_processo, :ta, true, false, false
              FROM protocolos.assunto WHERE id = :a
        """), {"t": t, "ta": cnh, "a": a["assunto"]})
        await s.commit()
    async with _como(admin_engine, a) as cli:
        r = await cli.post("/api/v2/processos", json=_abertura(a))
        assert r.status_code == 201, r.text
        assert _faltando(r.json()) == ["CNH", "Comprovante de residência", "RG"]


@pytest.mark.asyncio
async def test_cadastro_da_regra_confere_prefeitura_e_duplicidade(admin_engine, cen):
    """A tela do assunto grava pela mesma rota; as FKs não filtram tenant."""
    a = cen
    t = a["tenant"].id
    b = await _prefeitura(admin_engine, "si65-b-")
    try:
        async with _sm(admin_engine)() as s:
            tipo_de_b = await _tipo_anexo(s, b["tenant"].id, "RG de outra prefeitura")
            novo = await _tipo_anexo(s, t, "CNH")
            # Quem cadastra regra precisa de `assunto` (atualizar).
            await s.execute(text("""
                INSERT INTO utils.grupo_transacao
                    (tenant_id, id_grupo, id_transacao, inserir, atualizar, excluir, excluido)
                SELECT :t, ug.id_grupo, tr.id, true, true, true, false
                  FROM utils.usuario_grupo ug, utils.transacao tr
                 WHERE ug.id_usuario = :u AND tr.codigo = 'assunto' AND tr.excluido = false
            """), {"t": t, "u": a["servidor"]})
            await s.commit()

        async with _como(admin_engine, a) as cli:
            corpo = {"id_assunto": a["assunto"], "obrigatorio": True}
            r = await cli.post("/api/v2/assunto-tipo-anexo",
                               json={**corpo, "id_tipo_anexo": tipo_de_b})
            assert r.status_code == 404, r.text

            r = await cli.post("/api/v2/assunto-tipo-anexo",
                               json={**corpo, "id_tipo_anexo": a["rg"]})
            assert r.status_code == 409, r.text

            # Assunto E tipo de processo juntos violariam o CHECK do banco.
            r = await cli.post("/api/v2/assunto-tipo-anexo",
                               json={**corpo, "id_tipo_anexo": novo, "id_tipo_processo": 1})
            assert r.status_code == 400, r.text

            r = await cli.post("/api/v2/assunto-tipo-anexo",
                               json={**corpo, "id_tipo_anexo": novo})
            assert r.status_code == 201, r.text
            assert r.json()["id_tipo_processo"] is None
    finally:
        await _apagar_catalogo(admin_engine, b["tenant"].id)
        await _limpar(admin_engine, b["tenant"].id)
