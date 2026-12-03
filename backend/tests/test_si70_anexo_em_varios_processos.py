"""SI-70 (RF-11, parte 1) — o mesmo anexo em mais de um processo.

Trava duas coisas:

1. **Excluir o anexo de um processo tira só o vínculo com aquele processo.**
   Antes, `delete_anexo` marcava o próprio anexo como excluído, e ele sumia de
   todos os processos que o usavam. Agora o anexo só é marcado excluído quando
   sai do último processo.
2. **O carimbo sai com o número do processo certo.** Antes, o cache do
   carimbado era por anexo: o primeiro processo a carimbar ficava gravado e
   aparecia no carimbo de todos os outros. Agora a chave é anexo + processo, e
   o endpoint recebe `processo_id`.
"""
from __future__ import annotations

import io

import pytest_asyncio
from pypdf import PdfReader
from sqlalchemy import text

from app.services.anexos import delete_anexo
from app.services.pdf_carimbo import cache_path, invalidate_cache
from tests.conftest import provisionar_tenant_de_teste
from tests.test_guarda_anexo_sigiloso import _catalogos, _processo
from tests.test_storage_backend import (  # noqa: F401 — fixture
    _anexo,
    _get,
    _pdf_valido,
    _sm,
    _usuario_comum,
    storage_temporario,
)


async def _vincular(s, tenant_id: int, processo_id: int, unidade_id: int, anexo_id: int) -> None:
    """Junta um anexo que já existe a outro processo (o reaproveitamento do RF-11)."""
    movimentacao = int((await s.execute(text(
        "INSERT INTO protocolos.movimentacao "
        "(tenant_id, id_processo, id_unidade_responsavel, id_acao, "
        " data_hora_movimentacao, ativo, excluido) "
        "SELECT :t, :p, :u, id, NOW(), true, false "
        "FROM protocolos.acao WHERE flag = 'ABERTURA' LIMIT 1 RETURNING id"
    ), {"t": tenant_id, "p": processo_id, "u": unidade_id})).scalar_one())
    await s.execute(text(
        "INSERT INTO protocolos.anexo_processo "
        "(tenant_id, id_processo, id_anexo, id_movimentacao, ordem, ativo, "
        " excluido, anexo_herdado) VALUES (:t, :p, :a, :m, 1, true, false, false)"
    ), {"t": tenant_id, "p": processo_id, "a": anexo_id, "m": movimentacao})


async def _numero(s, processo_id: int) -> str:
    return (await s.execute(text(
        "SELECT numero_processo FROM protocolos.processo WHERE id = :p"
    ), {"p": processo_id})).scalar_one()


async def _estado(engine, anexo_id: int) -> tuple[bool, dict[int, bool]]:
    """(anexo.excluido, {id_processo: vínculo.excluido})."""
    async with _sm(engine)() as s:
        excluido = (await s.execute(text(
            "SELECT excluido FROM protocolos.anexo WHERE id = :a"
        ), {"a": anexo_id})).scalar_one()
        vinculos = dict((await s.execute(text(
            "SELECT id_processo, excluido FROM protocolos.anexo_processo WHERE id_anexo = :a"
        ), {"a": anexo_id})).all())
    return excluido, vinculos


@pytest_asyncio.fixture
async def ambiente(admin_engine, storage_temporario):
    tenant = await provisionar_tenant_de_teste(admin_engine, "si70-")
    async with _sm(admin_engine)() as s:
        cat = await _catalogos(s, tenant.id)
        proc_a = await _processo(s, tenant.id, cat, "ostensivo")
        proc_b = await _processo(s, tenant.id, cat, "ostensivo")
        proc_sem = await _processo(s, tenant.id, cat, "ostensivo")
        compartilhado = await _anexo(s, tenant.id, tenant.slug, proc_a, cat["unidade"],
                                     "pdf", _pdf_valido())
        await _vincular(s, tenant.id, proc_b, cat["unidade"], compartilhado)
        so_em_a = await _anexo(s, tenant.id, tenant.slug, proc_a, cat["unidade"],
                               "pdf", _pdf_valido())
        usuario = await _usuario_comum(s, tenant.id, "interno")
        numeros = {proc_a: await _numero(s, proc_a), proc_b: await _numero(s, proc_b)}
        await s.commit()
    yield {
        "tenant": tenant, "a": proc_a, "b": proc_b, "sem": proc_sem,
        "compartilhado": compartilhado, "so_em_a": so_em_a,
        "usuario": usuario, "numeros": numeros,
    }
    async with _sm(admin_engine)() as s:
        await s.execute(text("DELETE FROM protocolos.categoria WHERE id = :i"),
                        {"i": cat["categoria"]})
        await s.commit()


# ------------------------------------------------------------------ exclusão


async def test_excluir_de_um_processo_nao_tira_do_outro(admin_engine, ambiente):
    amb = ambiente
    anexo = amb["compartilhado"]

    async with _sm(admin_engine)() as s:
        apagou_o_anexo = await delete_anexo(s, amb["a"], anexo, tenant_id=amb["tenant"].id)
    assert apagou_o_anexo is False

    excluido, vinculos = await _estado(admin_engine, anexo)
    assert excluido is False, "o anexo sumiu do processo B, que ainda o usa"
    assert vinculos == {amb["a"]: True, amb["b"]: False}

    # Saindo do último processo, aí sim o anexo é excluído.
    async with _sm(admin_engine)() as s:
        apagou_o_anexo = await delete_anexo(s, amb["b"], anexo, tenant_id=amb["tenant"].id)
    assert apagou_o_anexo is True

    excluido, vinculos = await _estado(admin_engine, anexo)
    assert excluido is True
    assert vinculos == {amb["a"]: True, amb["b"]: True}


async def test_anexo_de_um_processo_so_continua_sendo_excluido(admin_engine, ambiente):
    """O caso de sempre (anexo em um processo só) não muda."""
    amb = ambiente
    async with _sm(admin_engine)() as s:
        apagou_o_anexo = await delete_anexo(s, amb["a"], amb["so_em_a"],
                                            tenant_id=amb["tenant"].id)
    assert apagou_o_anexo is True
    excluido, vinculos = await _estado(admin_engine, amb["so_em_a"])
    assert excluido is True
    assert vinculos == {amb["a"]: True}


# ------------------------------------------------------------------ carimbo


def _texto(pdf: bytes) -> str:
    return PdfReader(io.BytesIO(pdf)).pages[0].extract_text()


async def test_carimbo_sai_com_o_numero_do_processo_pedido(admin_engine, ambiente):
    amb = ambiente
    anexo = amb["compartilhado"]
    num_a, num_b = amb["numeros"][amb["a"]], amb["numeros"][amb["b"]]

    # A primeiro: com o cache antigo (só por anexo), B herdaria o número de A.
    r_a = await _get(admin_engine, amb, amb["usuario"],
                     f"/api/v2/anexos/{anexo}/carimbado.pdf?processo_id={amb['a']}")
    r_b = await _get(admin_engine, amb, amb["usuario"],
                     f"/api/v2/anexos/{anexo}/carimbado.pdf?processo_id={amb['b']}")
    assert r_a.status_code == 200, r_a.text
    assert r_b.status_code == 200, r_b.text
    assert num_a in _texto(r_a.content) and num_b not in _texto(r_a.content)
    assert num_b in _texto(r_b.content) and num_a not in _texto(r_b.content)

    slug = amb["tenant"].slug
    assert cache_path(anexo, amb["a"], slug).exists()
    assert cache_path(anexo, amb["b"], slug).exists()


async def test_carimbo_de_processo_que_nao_tem_o_anexo_e_404(admin_engine, ambiente):
    amb = ambiente
    r = await _get(admin_engine, amb, amb["usuario"],
                   f"/api/v2/anexos/{amb['compartilhado']}/carimbado.pdf"
                   f"?processo_id={amb['sem']}")
    assert r.status_code == 404


async def test_carimbo_sem_processo_usa_o_primeiro_em_que_foi_juntado(admin_engine, ambiente):
    """Chamada antiga (sem `processo_id`): número determinístico — o processo
    em que o anexo entrou primeiro, não um qualquer."""
    amb = ambiente
    r = await _get(admin_engine, amb, amb["usuario"],
                   f"/api/v2/anexos/{amb['compartilhado']}/carimbado.pdf")
    assert r.status_code == 200, r.text
    assert amb["numeros"][amb["a"]] in _texto(r.content)


async def test_invalidar_cache_de_um_processo_mantem_o_do_outro(storage_temporario):
    cache_a = cache_path(10, 1, "t-si70")
    cache_b = cache_path(10, 2, "t-si70")
    antigo = cache_a.parent / "10.pdf"
    for p in (cache_a, cache_b, antigo):
        p.write_bytes(b"%PDF")

    invalidate_cache(10, 1, "t-si70")

    assert not cache_a.exists()
    assert cache_b.exists()
    assert not antigo.exists(), "cache do formato antigo (sem processo) ficou para trás"


def test_nome_do_cache_junta_processo_e_estado_de_substituicao():
    """SI-70 + SI-72: o nome do carimbado leva o processo (o número no
    carimbo) e o estado de substituição (a faixa "substituído"). Sem um dos
    dois, um cache servia o carimbo de outro processo ou de outro estado."""
    from app.services.pdf_carimbo import nome_cache

    assert nome_cache(10, 1) == "10-p1.pdf"
    assert nome_cache(10, 1, 2) == "10-p1-subst-v2.pdf"
    assert len({nome_cache(10, 1), nome_cache(10, 2), nome_cache(10, 1, 2)}) == 3


async def test_invalidar_apaga_todos_os_estados_so_daquele_processo(storage_temporario):
    """Quando o anexo sai do processo 1, saem os carimbados dele no processo
    1 em qualquer estado (vigente e substituído) e os dos formatos antigos,
    sem processo. Os do processo 2 — e os do processo 11, cujo nome começa
    igual — ficam."""
    fica = [
        cache_path(10, 2, "t-si70"),
        cache_path(10, 2, "t-si70", 3),
        cache_path(10, 11, "t-si70"),
        cache_path(10, 11, "t-si70", 3),
    ]
    sai = [
        cache_path(10, 1, "t-si70"),
        cache_path(10, 1, "t-si70", 2),
        cache_path(10, 1, "t-si70", 3),
    ]
    pasta = sai[0].parent
    antigos = [pasta / "10.pdf", pasta / "10-subst-v2.pdf"]
    for p in (*fica, *sai, *antigos):
        p.write_bytes(b"%PDF")

    invalidate_cache(10, 1, "t-si70")

    assert [p.name for p in sai + antigos if p.exists()] == []
    assert all(p.exists() for p in fica)
