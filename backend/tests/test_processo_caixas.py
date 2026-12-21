"""Caixas de trabalho da tela de Processos (filtro `caixa` + contadores).

O que este arquivo existe para pegar
------------------------------------
**Contador que não bate com a lista.** As definições moram num lugar só
(`services/processos.py::_predicado_caixa`); se alguém duplicar a regra, o
número da lateral passa a divergir do `total` da lista. Há teste que compara
os dois caixa por caixa.

**Caixa que não é disjunta.** Encaminhar NÃO muda `id_local_atual` — só o
recebimento muda. Um predicado ingênuo ("local atual = minha unidade") deixaria
o processo que acabei de mandar embora ainda na minha Análise, e o mesmo
processo apareceria em duas caixas.

**Vazamento.** Um filtro errado não estoura: devolve uma lista plausível. Os
testes de tenant e de sigilo provam que a caixa não afrouxa nenhum dos dois, e
o de contexto ausente prova que usuário sem lotação recebe NADA, não "tudo o
que tem campo nulo".

**Usuário comum.** O bypass de super-usuário em `auth/perms.py` esconde
defeito de gate; os testes HTTP daqui usam operador não-SU.
"""
from __future__ import annotations

import uuid
from datetime import datetime

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.auth.deps import get_current_user
from app.main import app
from app.models import (
    Anexo,
    AssinaturaAnexo,
    Assunto,
    Encaminhamento,
    Manifestante,
    Prioridade,
    Processo,
    SolicitacaoAssinatura,
    TipoProcesso,
    UnidadeTrabalho,
    Usuario,
    UsuarioAssinatura,
)
from app.schemas.processo import ArquivarRequest, CaixaProcesso
from app.services.acoes_processo import arquivar
from app.services.processos import contar_caixas, list_processos
from app.services.provisioning_tenant import provisionar_tenant
from tests.conftest import arreio_tenant_http
from tests.test_processo_responsavel import _cria_usuario_comum

LIMPEZA = (
    "UPDATE protocolos.processo SET id_ultima_movimentacao=NULL, "
    "  id_local_atual=NULL, id_usuario_responsavel=NULL WHERE tenant_id=:t",
    "DELETE FROM protocolos.assinatura_anexo WHERE tenant_id=:t",
    "DELETE FROM protocolos.usuario_assinatura WHERE tenant_id=:t",
    "DELETE FROM protocolos.solicitacao_assinatura WHERE tenant_id=:t",
    "DELETE FROM protocolos.anexo WHERE tenant_id=:t",
    "DELETE FROM protocolos.encaminhamento WHERE tenant_id=:t",
    "DELETE FROM protocolos.despacho WHERE tenant_id=:t",
    "DELETE FROM protocolos.movimentacao WHERE tenant_id=:t",
    "DELETE FROM protocolos.arquivamento WHERE tenant_id=:t",
    "DELETE FROM protocolos.processo WHERE tenant_id=:t",
    "DELETE FROM protocolos.assunto WHERE tenant_id=:t",
    "DELETE FROM protocolos.tipo_processo WHERE tenant_id=:t",
    "DELETE FROM protocolos.manifestante WHERE tenant_id=:t",
    "DELETE FROM protocolos.tipo_manifestante WHERE tenant_id=:t",
    "DELETE FROM aprimora_py.tenant_modulo WHERE tenant_id=:t",
    "DELETE FROM utils.grupo_transacao WHERE tenant_id=:t",
    "DELETE FROM utils.usuario_grupo WHERE tenant_id=:t",
    "DELETE FROM utils.grupo WHERE tenant_id=:t",
    "DELETE FROM aprimora_py.audit_log WHERE tenant_id=:t",
    "DELETE FROM utils.usuario_unidade_trabalho WHERE tenant_id=:t",
    "DELETE FROM utils.usuario WHERE tenant_id=:t",
    "DELETE FROM utils.unidade_trabalho WHERE tenant_id=:t",
    "DELETE FROM utils.tipo_unidade_trabalho WHERE tenant_id=:t",
    "DELETE FROM aprimora_py.tenant WHERE id=:t",
)


def _sm(engine):
    return async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def _monta_tenant(s: AsyncSession, prefixo: str) -> dict:
    """Tenant com duas unidades (A = a do operador, B = a outra) e o catálogo
    mínimo para abrir processo."""
    slug = f"{prefixo}{uuid.uuid4().hex[:8]}"
    tenant, _ = await provisionar_tenant(
        s,
        slug=slug,
        nome="Pref Caixas",
        admin_email=f"{slug}@t.local",
        admin_nome="Adm",
        admin_cpf=uuid.uuid4().hex[:11],
        plano="basico",
    )
    tipo_unidade = (
        await s.execute(
            text(
                "SELECT id_tipo_unidade_trabalho FROM utils.unidade_trabalho "
                "WHERE tenant_id=:t ORDER BY id LIMIT 1"
            ),
            {"t": tenant.id},
        )
    ).scalar_one()
    id_tipo_manif = (
        await s.execute(
            text(
                "SELECT id FROM protocolos.tipo_manifestante WHERE tenant_id=:t "
                "ORDER BY id LIMIT 1"
            ),
            {"t": tenant.id},
        )
    ).scalar_one()
    a = UnidadeTrabalho(
        tenant_id=tenant.id, unidade_trabalho="A", excluido=False,
        id_tipo_unidade_trabalho=tipo_unidade,
    )
    b = UnidadeTrabalho(
        tenant_id=tenant.id, unidade_trabalho="B", excluido=False,
        id_tipo_unidade_trabalho=tipo_unidade,
    )
    tp = TipoProcesso(
        tenant_id=tenant.id, tipo_processo="Geral", exige_processo_pai=False,
        ativo=True, excluido=False,
    )
    manif = Manifestante(
        tenant_id=tenant.id, id_tipo_manifestante=id_tipo_manif, nome="Maria",
        ativo=True, excluido=False,
    )
    s.add_all([a, b, tp, manif])
    await s.flush()
    assunto = Assunto(
        tenant_id=tenant.id, assunto="Solicitação", id_tipo_processo=tp.id,
        exige_processo_pai=False, ativo=True, excluido=False,
    )
    s.add(assunto)
    await s.flush()
    return {
        "tenant": tenant, "slug": slug, "a": a.id, "b": b.id,
        "assunto": assunto.id, "manif": manif.id,
    }


def _processo(base: dict, rotulo: str, local: int | None, **kw) -> Processo:
    # Processo sem local atual existe (legado, ou aberto antes do primeiro
    # recebimento); a unidade proprietária, não: é NOT NULL.
    proprietaria = local if local is not None else base["b"]
    return Processo(
        tenant_id=base["tenant"].id,
        id_assunto=base["assunto"],
        virtual=True,
        data_hora_abertura=datetime.now(),
        # Rascunho não tem número: `ck_processo_situacao_numero` reprova.
        numero_processo=(
            None if kw.get("situacao") == "rascunho" else f"{base['slug']}-{rotulo}"
        ),
        id_unidade_proprietaria=proprietaria,
        id_manifestante=base["manif"],
        id_local_atual=local,
        nivel_sigilo=kw.pop("nivel_sigilo", "ostensivo"),
        ativo=True,
        excluido=False,
        **kw,
    )


@pytest_asyncio.fixture
async def cen(admin_engine):
    """Um processo por estado, todos vistos do ponto de vista da unidade A.

    rótulo        local  estado                                  caixa (de A)
    ------------  -----  --------------------------------------  -------------
    na_mesa       A      nada pendente                           analise
    externo       A      nada pendente, `externo=True`           analise+externos
    saindo        A      encaminhado A→B, não recebido           saida
    chegando      B      encaminhado B→A, não recebido           entrada
    recebido      A      encaminhado B→A, JÁ recebido            analise
    cancelado     A      encaminhado A→B, CANCELADO              analise
    arquivado     A      arquivado                               arquivados
    de_b          B      nada pendente                           (nenhuma)
    rascunho      A      `situacao='rascunho'`                   (nenhuma)
    sigiloso      A      `nivel_sigilo='secreto'`                analise (se a
                                                                 credencial alcança)
    sem_local     —      `id_local_atual` NULO                   (nenhuma)
    orfao         —      local NULO, encaminhado de origem NULA  (nenhuma)
                         para B, não recebido

    Os dois últimos existem para o teste de contexto ausente NÃO passar por
    vacuidade: sem linha com campo nulo no banco, `coluna IS NULL` não casa
    nada e o defeito que o teste procura fica invisível.
    """
    async with _sm(admin_engine)() as s:
        base = await _monta_tenant(s, "cx-")
        t = base["tenant"]
        operador = await _cria_usuario_comum(s, t.id, unidade_id=base["a"])
        colega_b = await _cria_usuario_comum(s, t.id, unidade_id=base["b"])
        sem_lotacao = await _cria_usuario_comum(s, t.id, unidade_id=None)

        # `Prioridade` é catálogo GLOBAL (sem tenant_id): cria a própria e a
        # apaga no fim, para não depender do que outro teste deixou.
        prio = Prioridade(prioridade="Normal", fator=1, cor="#999999", ativo=True, excluido=False)
        s.add(prio)

        procs: dict[str, Processo] = {
            "na_mesa": _processo(base, "na_mesa", base["a"]),
            "externo": _processo(base, "externo", base["a"], externo=True),
            "saindo": _processo(base, "saindo", base["a"]),
            "chegando": _processo(base, "chegando", base["b"]),
            "recebido": _processo(base, "recebido", base["a"]),
            "cancelado": _processo(base, "cancelado", base["a"]),
            "arquivado": _processo(base, "arquivado", base["a"]),
            "de_b": _processo(base, "de_b", base["b"]),
            "rascunho": _processo(base, "rascunho", base["a"], situacao="rascunho"),
            "sigiloso": _processo(base, "sigiloso", base["a"], nivel_sigilo="secreto"),
            "sem_local": _processo(base, "sem_local", None),
            "orfao": _processo(base, "orfao", None),
        }
        s.add_all(procs.values())
        await s.flush()

        def _enc(rotulo: str, origem: int | None, destino: int, **kw) -> Encaminhamento:
            return Encaminhamento(
                tenant_id=t.id, id_processo=procs[rotulo].id,
                id_unidade_origem=origem, id_unidade_destino=destino,
                id_prioridade=prio.id, quantidade_folhas=0, externo=False,
                recebido=kw.get("recebido", False),
                cancelado=kw.get("cancelado", False),
                id_usuario=operador, ativo=True, excluido=False,
            )

        s.add_all([
            _enc("saindo", base["a"], base["b"]),
            _enc("chegando", base["b"], base["a"]),
            _enc("recebido", base["b"], base["a"], recebido=True),
            _enc("cancelado", base["a"], base["b"], cancelado=True),
            _enc("orfao", None, base["b"]),
        ])

        # Assinaturas — o operador TEM de assinar um documento de `na_mesa`, e
        # PEDIU a assinatura de um documento de `de_b` (processo de outra
        # unidade: a caixa de assinatura é da pessoa, não da unidade).
        async def _solicitacao(rotulo: str, solicitante: int, assinante: int, assinado):
            anexo = Anexo(tenant_id=t.id, publico=False, ativo=True, excluido=False, descricao="doc")
            sol = SolicitacaoAssinatura(
                tenant_id=t.id, id_processo=procs[rotulo].id, id_solicitante=solicitante,
                id_usuario=solicitante, dt_inicio=datetime.now(), cancelada=False,
                realizada=False, ativo=True, excluido=False,
            )
            s.add_all([anexo, sol])
            await s.flush()
            ua = UsuarioAssinatura(
                tenant_id=t.id, id_solicitacao_assinatura=sol.id, id_assinante=assinante,
                id_unidade_trabalho=base["a"], ordem=1, id_usuario=solicitante,
                realizada=False, ativo=True, excluido=False,
            )
            s.add(ua)
            await s.flush()
            s.add(AssinaturaAnexo(
                tenant_id=t.id, id_usuario_assinatura=ua.id, id_anexo=anexo.id,
                assinado=assinado, id_usuario=solicitante, id_processo=procs[rotulo].id,
                ativo=True, excluido=False,
            ))

        await _solicitacao("na_mesa", colega_b, operador, None)
        await _solicitacao("de_b", operador, colega_b, None)
        # Já assinada: não é pendência de ninguém.
        await _solicitacao("recebido", colega_b, operador, True)
        await s.commit()

        dados = {
            **base,
            "operador": operador, "colega_b": colega_b, "sem_lotacao": sem_lotacao,
            "prioridade": prio.id,
            "procs": {k: p.id for k, p in procs.items()},
        }

    # Arquiva pelo caminho REAL: é ele que grava a `Movimentacao` com
    # `id_arquivamento`, e é por ela que a caixa reconhece o arquivado.
    async with _sm(admin_engine)() as s:
        await arquivar(
            s, dados["procs"]["arquivado"], ArquivarRequest(motivo="Demanda atendida"),
            tenant_id=dados["tenant"].id, usuario_id=operador, is_super_usuario=True,
        )
        await s.commit()

    yield dados

    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()
    async with _sm(admin_engine)() as s:
        for stmt in LIMPEZA:
            await s.execute(text(stmt), {"t": dados["tenant"].id})
        # Por último: `encaminhamento.id_prioridade` apontava para ela.
        await s.execute(
            text("DELETE FROM protocolos.prioridade WHERE id=:p"), {"p": dados["prioridade"]}
        )
        await s.commit()


async def _ids(engine, cen, caixa: CaixaProcesso, **kw) -> set[str]:
    """Rótulos (não ids) dos processos que a caixa devolve ao operador."""
    kw.setdefault("id_usuario_contexto", cen["operador"])
    kw.setdefault("id_unidade_contexto", cen["a"])
    async with _sm(engine)() as s:
        items, total = await list_processos(
            s, tenant_id=cen["tenant"].id, page=1, page_size=100, caixa=caixa, **kw
        )
    por_id = {v: k for k, v in cen["procs"].items()}
    achados = {por_id[i.id] for i in items}
    assert total == len(achados)
    return achados


# --------------------------------------------------------------------------
# Definições
# --------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_cada_caixa_devolve_o_que_promete(admin_engine, cen):
    assert await _ids(admin_engine, cen, CaixaProcesso.entrada) == {"chegando"}
    assert await _ids(admin_engine, cen, CaixaProcesso.saida) == {"saindo"}
    assert await _ids(admin_engine, cen, CaixaProcesso.analise) == {
        "na_mesa", "externo", "recebido", "cancelado", "sigiloso",
    }
    assert await _ids(admin_engine, cen, CaixaProcesso.externos) == {"externo"}
    assert await _ids(admin_engine, cen, CaixaProcesso.arquivados) == {"arquivado"}
    assert await _ids(admin_engine, cen, CaixaProcesso.aguardando_assinatura) == {"na_mesa"}
    assert await _ids(admin_engine, cen, CaixaProcesso.enviado_para_assinatura) == {"de_b"}


@pytest.mark.asyncio
async def test_encaminhado_sai_da_analise_mesmo_com_local_atual_na_origem(admin_engine, cen):
    """`id_local_atual` de `saindo` ainda é A — só o recebimento o muda. A
    caixa tem de ler o encaminhamento, não o local."""
    async with _sm(admin_engine)() as s:
        local = (
            await s.execute(
                select(Processo.id_local_atual).where(Processo.id == cen["procs"]["saindo"])
            )
        ).scalar_one()
    assert local == cen["a"]
    assert "saindo" not in await _ids(admin_engine, cen, CaixaProcesso.analise)


@pytest.mark.asyncio
async def test_entrada_saida_analise_e_arquivados_nao_se_sobrepoem(admin_engine, cen):
    caixas = [
        await _ids(admin_engine, cen, c)
        for c in (
            CaixaProcesso.entrada, CaixaProcesso.saida,
            CaixaProcesso.analise, CaixaProcesso.arquivados,
        )
    ]
    todos = [r for c in caixas for r in c]
    assert len(todos) == len(set(todos)), f"processo em duas caixas: {caixas}"


@pytest.mark.asyncio
async def test_a_mesma_tramitacao_vista_da_outra_unidade(admin_engine, cen):
    """O que é SAÍDA para A é ENTRADA para B, e vice-versa."""
    kw = {"id_usuario_contexto": cen["colega_b"], "id_unidade_contexto": cen["b"]}
    assert await _ids(admin_engine, cen, CaixaProcesso.entrada, **kw) == {"saindo", "orfao"}
    assert await _ids(admin_engine, cen, CaixaProcesso.saida, **kw) == {"chegando"}
    assert await _ids(admin_engine, cen, CaixaProcesso.analise, **kw) == {"de_b"}


@pytest.mark.asyncio
async def test_rascunho_nao_entra_em_caixa_nenhuma(admin_engine, cen):
    for caixa in CaixaProcesso:
        assert "rascunho" not in await _ids(admin_engine, cen, caixa)


# --------------------------------------------------------------------------
# Contadores
# --------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_contador_e_o_total_da_lista_caixa_por_caixa(admin_engine, cen):
    """A propriedade que a tela promete: o número da lateral é o que a lista
    mostra ao abrir a caixa."""
    async with _sm(admin_engine)() as s:
        contagem = await contar_caixas(
            s, tenant_id=cen["tenant"].id,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
    for caixa in CaixaProcesso:
        na_lista = await _ids(admin_engine, cen, caixa)
        assert getattr(contagem, caixa.value) == len(na_lista), caixa.value
    assert contagem.model_dump() == {
        "entrada": 1, "saida": 1, "analise": 5, "externos": 1,
        "aguardando_assinatura": 1, "enviado_para_assinatura": 1, "arquivados": 1,
        "recusados": 0, "ciencia": 0,
    }


@pytest.mark.asyncio
async def test_sigilo_reduz_lista_e_contador_juntos(admin_engine, cen):
    """Credencial que não alcança `secreto` não vê o processo — nem o conta.
    Contar o que não se pode ver confirmaria a existência dele."""
    niveis = ["ostensivo", "interno"]
    assert "sigiloso" not in await _ids(
        admin_engine, cen, CaixaProcesso.analise, niveis_permitidos=niveis
    )
    async with _sm(admin_engine)() as s:
        contagem = await contar_caixas(
            s, tenant_id=cen["tenant"].id, niveis_permitidos=niveis,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
    assert contagem.analise == 4


@pytest.mark.asyncio
async def test_usuario_sem_lotacao_recebe_nada_nas_caixas_de_unidade(admin_engine, cen):
    """`coluna == None` compila para `IS NULL`: escrito ingenuamente, quem não
    tem lotação veria tudo o que não tem local/destino."""
    kw = {"id_usuario_contexto": cen["sem_lotacao"], "id_unidade_contexto": None}
    for caixa in (
        CaixaProcesso.entrada, CaixaProcesso.saida, CaixaProcesso.analise,
        CaixaProcesso.externos, CaixaProcesso.arquivados,
    ):
        assert await _ids(admin_engine, cen, caixa, **kw) == set(), caixa.value
    async with _sm(admin_engine)() as s:
        contagem = await contar_caixas(s, tenant_id=cen["tenant"].id, **kw)
    assert sum(contagem.model_dump().values()) == 0


@pytest.mark.asyncio
async def test_caixa_nao_atravessa_tenant(admin_engine, cen):
    """Outro tenant, consultando com os ids de unidade e usuário DESTE: os ids
    existem, mas não são dele — e não podem render nada."""
    async with _sm(admin_engine)() as s:
        outro = await _monta_tenant(s, "cx2-")
        await s.commit()
    try:
        async with _sm(admin_engine)() as s:
            contagem = await contar_caixas(
                s, tenant_id=outro["tenant"].id,
                id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
            )
            assert sum(contagem.model_dump().values()) == 0
            for caixa in CaixaProcesso:
                items, total = await list_processos(
                    s, tenant_id=outro["tenant"].id, page=1, page_size=100, caixa=caixa,
                    id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
                )
                assert (items, total) == ([], 0), caixa.value
    finally:
        async with _sm(admin_engine)() as s:
            for stmt in LIMPEZA:
                await s.execute(text(stmt), {"t": outro["tenant"].id})
            await s.commit()


# --------------------------------------------------------------------------
# HTTP — usuário COMUM
# --------------------------------------------------------------------------


def _como(admin_engine, usuario_id: int):
    async def _get_user():
        async with _sm(admin_engine)() as s:
            return (await s.execute(select(Usuario).where(Usuario.id == usuario_id))).scalar_one()

    return _get_user


@pytest.mark.asyncio
async def test_http_usuario_comum_le_contadores_e_abre_a_caixa(admin_engine, cen):
    """Passa pelo roteamento de verdade: `/caixas` é literal e tem de casar
    ANTES de `/{processo_id}` (senão morre em 422), e o gate é o da listagem."""
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/api/v2/processos/caixas")
        assert r.status_code == 200, r.text
        assert r.json() == {
            "entrada": 1, "saida": 1, "analise": 5, "externos": 1,
            "aguardando_assinatura": 1, "enviado_para_assinatura": 1, "arquivados": 1,
            "recusados": 0, "ciencia": 0,
        }

        r2 = await client.get("/api/v2/processos", params={"caixa": "entrada"})
        assert r2.status_code == 200, r2.text
        assert [i["id"] for i in r2.json()["items"]] == [cen["procs"]["chegando"]]
        assert r2.json()["total"] == r.json()["entrada"]


@pytest.mark.asyncio
async def test_http_caixa_invalida_e_422_e_nao_lista_tudo(admin_engine, cen):
    """Caixa que não existe. Ignorar o valor devolveria a lista inteira sob um
    rótulo que promete um recorte."""
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/api/v2/processos", params={"caixa": "devolvidos"})
        assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_http_sem_a_transacao_processo_e_403(admin_engine, cen):
    """Contador também é leitura gateada: usuário sem `processo` não descobre
    quantos processos a unidade tem."""
    t = cen["tenant"]
    async with _sm(admin_engine)() as s:
        await s.execute(
            text("DELETE FROM utils.grupo_transacao WHERE tenant_id=:t"), {"t": t.id}
        )
        await s.commit()
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/api/v2/processos/caixas")
        assert r.status_code == 403, r.text


# --------------------------------------------------------------------------
# Tempo na caixa — `parado_desde` e a ordem `parados`
# --------------------------------------------------------------------------


async def _envelhece(engine, cen, **dias_por_rotulo: int) -> None:
    """Recuar a abertura de alguns processos, para a ordem ter o que ordenar."""
    async with _sm(engine)() as s:
        for rotulo, dias in dias_por_rotulo.items():
            await s.execute(
                text(
                    "UPDATE protocolos.processo "
                    "SET data_hora_abertura = now() - make_interval(days => :d) WHERE id=:p"
                ),
                {"d": dias, "p": cen["procs"][rotulo]},
            )
        await s.commit()


@pytest.mark.asyncio
async def test_parado_desde_e_a_ultima_movimentacao_nao_a_abertura(admin_engine, cen):
    """`arquivado` foi aberto "há 40 dias" e arquivado agora: está nesse
    estado desde AGORA. Usar a abertura diria que o arquivo tem 40 dias."""
    from app.schemas.processo import OrdemProcesso  # noqa: F401 — só garante o import

    await _envelhece(admin_engine, cen, arquivado=40, na_mesa=10)
    async with _sm(admin_engine)() as s:
        items, _ = await list_processos(
            s, tenant_id=cen["tenant"].id, page=1, page_size=100, situacao="todos",
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
    por_id = {i.id: i for i in items}
    agora = datetime.now()

    arquivado = por_id[cen["procs"]["arquivado"]]
    assert (agora - arquivado.data_hora_abertura).days >= 39
    assert abs((agora - arquivado.parado_desde).total_seconds()) < 600

    # Sem movimentação nenhuma, cai na abertura — nunca fica nulo.
    na_mesa = por_id[cen["procs"]["na_mesa"]]
    assert na_mesa.parado_desde == na_mesa.data_hora_abertura
    assert all(i.parado_desde is not None for i in items)


@pytest.mark.asyncio
async def test_ordem_parados_poe_no_topo_o_que_espera_ha_mais_tempo(admin_engine, cen):
    from app.schemas.processo import OrdemProcesso

    await _envelhece(admin_engine, cen, cancelado=30, externo=20, na_mesa=10)
    async with _sm(admin_engine)() as s:
        parados, _ = await list_processos(
            s, tenant_id=cen["tenant"].id, page=1, page_size=100,
            caixa=CaixaProcesso.analise, ordem=OrdemProcesso.parados,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
        recentes, _ = await list_processos(
            s, tenant_id=cen["tenant"].id, page=1, page_size=100,
            caixa=CaixaProcesso.analise,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
    por_id = {v: k for k, v in cen["procs"].items()}
    assert [por_id[i.id] for i in parados][:3] == ["cancelado", "externo", "na_mesa"]
    datas = [i.parado_desde for i in parados]
    assert datas == sorted(datas)
    # O padrão não mudou: abertura, do mais novo — os três envelhecidos no fim.
    assert [por_id[i.id] for i in recentes][-3:] == ["na_mesa", "externo", "cancelado"]


@pytest.mark.asyncio
async def test_http_ordem_parados_e_o_campo_chegam_pela_borda(admin_engine, cen):
    t = cen["tenant"]
    await _envelhece(admin_engine, cen, cancelado=30)
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get(
            "/api/v2/processos", params={"caixa": "analise", "ordem": "parados"}
        )
        assert r.status_code == 200, r.text
        itens = r.json()["items"]
        assert itens[0]["id"] == cen["procs"]["cancelado"]
        assert itens[0]["parado_desde"] is not None

        r2 = await client.get("/api/v2/processos", params={"ordem": "aleatoria"})
        assert r2.status_code == 422, r2.text


# ---------------------------------------------------------------------------
# Prazo da caixa — o destaque sai do prazo real, não de dias sem movimentação
# ---------------------------------------------------------------------------


async def _fixa_prazos(engine, cen, *, servico: dict[str, tuple[int, int]] | None = None,
                       encaminhamento: dict[str, int] | None = None) -> None:
    """`servico`: rótulo → (aberto há N dias, prazo do serviço em dias).
    `encaminhamento`: rótulo → prazo daqui a N dias (negativo = já venceu).

    "Daqui a N dias" conta do dia de BRASÍLIA, o mesmo que a regra usa
    (`prazos._hoje_em_brasilia`, SI-41). Com `current_date` (dia UTC do
    banco), entre 21h e 0h de Brasília o "ontem" do teste ainda era "hoje" na
    regra, e o CI ficava vermelho só nesse horário (corrigido no SI-107)."""
    async with _sm(engine)() as s:
        for rotulo, (aberto_ha, prazo) in (servico or {}).items():
            await s.execute(text(
                "UPDATE protocolos.processo SET prazo_servico_dias_snapshot=:z, "
                "data_hora_abertura = now() - make_interval(days => :d) WHERE id=:p"),
                {"z": prazo, "d": aberto_ha, "p": cen["procs"][rotulo]})
        for rotulo, em_dias in (encaminhamento or {}).items():
            await s.execute(text(
                "UPDATE protocolos.encaminhamento "
                "SET data_prazo = ((now() AT TIME ZONE 'America/Fortaleza')::date"
                " + make_interval(days => :d))::date "
                "WHERE id_processo=:p"), {"d": em_dias, "p": cen["procs"][rotulo]})
        await s.commit()


async def _por_rotulo(engine, cen) -> dict:
    async with _sm(engine)() as s:
        items, _ = await list_processos(
            s, tenant_id=cen["tenant"].id, page=1, page_size=100, situacao="todos",
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"],
        )
    por_id = {i.id: i for i in items}
    return {rotulo: por_id[pid] for rotulo, pid in cen["procs"].items() if pid in por_id}


@pytest.mark.asyncio
async def test_sem_prazo_nenhum_a_linha_nao_e_destacada(admin_engine, cen):
    """Processo parado há 40 dias, sem prazo de serviço nem de encaminhamento:
    não há do que estar atrasado. Era o caso que os 7/15 dias fixos pintavam
    de vermelho."""
    await _envelhece(admin_engine, cen, na_mesa=40)
    na_mesa = (await _por_rotulo(admin_engine, cen))["na_mesa"]
    assert na_mesa.prazo_caixa_status == "sem_prazo"
    assert na_mesa.prazo_caixa_vence_em is None
    assert na_mesa.prazo_caixa_origem is None


@pytest.mark.asyncio
async def test_prazo_do_servico_conta_da_abertura(admin_engine, cen):
    await _fixa_prazos(admin_engine, cen, servico={
        "na_mesa": (40, 30),   # venceu há 10 dias
        "externo": (25, 30),   # restam 5 de 30: dentro dos 20% finais
        "de_b": (2, 30),       # folga
    })
    p = await _por_rotulo(admin_engine, cen)
    assert (p["na_mesa"].prazo_caixa_status, p["na_mesa"].prazo_caixa_origem) == (
        "atrasado", "servico")
    assert p["externo"].prazo_caixa_status == "vencendo"
    assert p["de_b"].prazo_caixa_status == "dentro_do_prazo"
    vence = p["na_mesa"].prazo_caixa_vence_em
    assert 9 <= (datetime.now() - vence).days <= 10


@pytest.mark.asyncio
async def test_prazo_do_encaminhamento_vigente_prevalece_sobre_o_do_servico(admin_engine, cen):
    """`recebido` chegou por encaminhamento com prazo para depois de amanhã;
    o serviço, contado da abertura, já estaria estourado. Vale o compromisso
    de quem está com o processo."""
    await _fixa_prazos(admin_engine, cen,
                       servico={"recebido": (40, 30), "chegando": (1, 30)},
                       encaminhamento={"recebido": 10, "chegando": -1, "saindo": 1})
    p = await _por_rotulo(admin_engine, cen)
    assert (p["recebido"].prazo_caixa_status, p["recebido"].prazo_caixa_origem) == (
        "dentro_do_prazo", "encaminhamento")
    # O inverso: serviço com folga, encaminhamento vencido ontem.
    assert (p["chegando"].prazo_caixa_status, p["chegando"].prazo_caixa_origem) == (
        "atrasado", "encaminhamento")
    assert p["saindo"].prazo_caixa_status == "vencendo"


@pytest.mark.asyncio
async def test_encaminhamento_que_vence_hoje_ainda_nao_esta_atrasado(admin_engine, cen):
    await _fixa_prazos(admin_engine, cen, encaminhamento={"recebido": 0})
    recebido = (await _por_rotulo(admin_engine, cen))["recebido"]
    assert recebido.prazo_caixa_status == "vencendo"
    # O prazo é o dia de hoje em Brasília (`_fixa_prazos`), e vence no FIM
    # desse dia em Brasília — em UTC, 02:59:59 do dia seguinte (SI-41).
    from app.services.prazos import _fim_do_dia_em_utc, _hoje_em_brasilia

    assert recebido.prazo_caixa_vence_em == _fim_do_dia_em_utc(_hoje_em_brasilia(datetime.utcnow()))


@pytest.mark.asyncio
async def test_encaminhamento_cancelado_nao_obriga_e_arquivado_nao_e_cobrado(admin_engine, cen):
    await _fixa_prazos(admin_engine, cen,
                       servico={"arquivado": (40, 30)},
                       encaminhamento={"cancelado": -5})
    p = await _por_rotulo(admin_engine, cen)
    # O único encaminhamento de `cancelado` foi cancelado: não há prazo.
    assert p["cancelado"].prazo_caixa_status == "sem_prazo"
    # Arquivado com o prazo de serviço estourado: a fila não cobra.
    assert p["arquivado"].prazo_caixa_status == "sem_prazo"


@pytest.mark.asyncio
async def test_http_prazo_da_caixa_chega_pela_borda(admin_engine, cen):
    await _fixa_prazos(admin_engine, cen, encaminhamento={"chegando": -1})
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(cen["tenant"].id, cen["tenant"].slug)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        resp = await c.get("/api/v2/processos", params={"caixa": "entrada"})
    assert resp.status_code == 200, resp.text
    item = next(i for i in resp.json()["items"] if i["id"] == cen["procs"]["chegando"])
    assert item["prazo_caixa_status"] == "atrasado"
    assert item["prazo_caixa_origem"] == "encaminhamento"
    assert item["prazo_caixa_vence_em"] is not None


# ---------------------------------------------------------------------------
# Painel de controle da tela inicial
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_painel_conta_como_as_caixas_e_reparte_a_analise(admin_engine, cen):
    """Visto de A: a Análise tem 5 processos (na_mesa, externo, recebido,
    cancelado, sigiloso). Um é atribuído ao operador; os demais estão sem
    responsável. Os prazos saem da mesma regra que pinta a linha na caixa."""
    from app.services.processos import painel_unidade

    await _fixa_prazos(admin_engine, cen,
                       servico={"na_mesa": (40, 30), "externo": (25, 30)},
                       encaminhamento={"recebido": 10, "saindo": -1})
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.processo SET id_usuario_responsavel=:u WHERE id=:p"),
            {"u": cen["operador"], "p": cen["procs"]["recebido"]})
        await s.commit()

    async with _sm(admin_engine)() as s:
        painel = await painel_unidade(
            s, tenant_id=cen["tenant"].id,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"])
        caixas = await contar_caixas(
            s, tenant_id=cen["tenant"].id,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"])

    assert painel.caixas == caixas
    assert caixas.analise == 5
    assert (painel.atribuidos_a_mim, painel.sem_responsavel) == (1, 4)
    p = painel.prazos
    assert (p.vencidos, p.vencendo, p.no_prazo, p.sem_prazo) == (1, 1, 1, 2)
    assert p.vencidos + p.vencendo + p.no_prazo + p.sem_prazo == caixas.analise
    # `saindo` foi para B com prazo vencido ontem e B ainda não recebeu.
    assert (painel.aguardando_retorno.total, painel.aguardando_retorno.atrasados) == (1, 1)


@pytest.mark.asyncio
async def test_painel_respeita_o_sigilo_de_quem_consulta(admin_engine, cen):
    from app.services.processos import painel_unidade

    async with _sm(admin_engine)() as s:
        tudo = await painel_unidade(
            s, tenant_id=cen["tenant"].id,
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"])
        ostensivo = await painel_unidade(
            s, tenant_id=cen["tenant"].id, niveis_permitidos=["ostensivo"],
            id_usuario_contexto=cen["operador"], id_unidade_contexto=cen["a"])
    # O sigiloso some da Análise e do "sem responsável", junto.
    assert ostensivo.caixas.analise == tudo.caixas.analise - 1
    assert ostensivo.sem_responsavel == tudo.sem_responsavel - 1


@pytest.mark.asyncio
async def test_http_usuario_comum_le_o_painel(admin_engine, cen):
    """`/painel` é literal e tem de casar antes de `/{processo_id}`."""
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r = await client.get("/api/v2/processos/painel")
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert set(corpo) == {
        "caixas", "atribuidos_a_mim", "sem_responsavel", "prazos", "aguardando_retorno"}
    assert corpo["caixas"]["saida"] == 1


# ---------------------------------------------------------------------------
# Lotação ATIVA — as caixas e o painel seguem a unidade escolhida no cabeçalho
# ---------------------------------------------------------------------------


async def _token_com_contexto(admin_engine, cen, unidade_id: int) -> str:
    """Token no MESMO formato do login/`POST /auth/lotacao-ativa`, com a claim
    `unidade_contexto_id` já preenchida. `get_current_user` está sobrescrito
    por `_como`, então o token aqui só alimenta `ler_unidade_contexto` — que
    é exatamente o caminho que esta seção quer exercitar."""
    from app.auth.jwt import build_payload, encode_token, get_jwt_secret

    async with _sm(admin_engine)() as s:
        secret = await get_jwt_secret(s)
    return encode_token(
        build_payload(
            cen["operador"], "operador@caixas.test", tenant_id=cen["tenant"].id,
            unidade_contexto_id=unidade_id,
        ),
        secret,
    )


async def _lota_operador_tambem_em_b(admin_engine, cen) -> None:
    from app.models import UsuarioUnidadeTrabalho

    async with _sm(admin_engine)() as s:
        s.add(UsuarioUnidadeTrabalho(
            tenant_id=cen["tenant"].id, id_usuario=cen["operador"],
            id_unidade_trabalho=cen["b"], excluido=False,
        ))
        await s.commit()


async def _caixas_e_painel(client: AsyncClient) -> tuple[dict, dict, list[int]]:
    r = await client.get("/api/v2/processos/caixas")
    assert r.status_code == 200, r.text
    p = await client.get("/api/v2/processos/painel")
    assert p.status_code == 200, p.text
    lista = await client.get("/api/v2/processos", params={"caixa": "entrada"})
    assert lista.status_code == 200, lista.text
    return r.json(), p.json(), sorted(i["id"] for i in lista.json()["items"])


@pytest.mark.asyncio
async def test_http_sem_contexto_as_caixas_sao_da_lotacao_principal(admin_engine, cen):
    """Usuário comum lotado em A (principal) e B (secundária), sem token de
    contexto: o comportamento de sempre — a principal."""
    await _lota_operador_tambem_em_b(admin_engine, cen)
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        caixas, painel, entrada = await _caixas_e_painel(client)

    assert (caixas["entrada"], caixas["saida"], caixas["analise"]) == (1, 1, 5)
    assert painel["caixas"] == caixas
    assert entrada == [cen["procs"]["chegando"]]


@pytest.mark.asyncio
async def test_http_com_contexto_b_as_caixas_e_o_painel_sao_de_b(admin_engine, cen):
    """O "alterar setor" para B muda os números: o que era SAÍDA de A é
    ENTRADA de B. Lista, contador e painel mudam juntos — se um deles ficasse
    na principal, o número da lateral deixaria de bater com a caixa aberta."""
    await _lota_operador_tambem_em_b(admin_engine, cen)
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)
    token = await _token_com_contexto(admin_engine, cen, cen["b"])

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        client.cookies.set("aprimora_token", token)
        caixas, painel, entrada = await _caixas_e_painel(client)

    assert (caixas["entrada"], caixas["saida"], caixas["analise"]) == (2, 1, 1)
    assert caixas["arquivados"] == 0
    assert painel["caixas"] == caixas
    assert entrada == sorted([cen["procs"]["saindo"], cen["procs"]["orfao"]])


@pytest.mark.asyncio
async def test_http_contexto_de_lotacao_que_o_usuario_nao_tem_cai_na_principal(
    admin_engine, cen
):
    """Token antigo: o usuário trocou para B e depois perdeu a lotação B (ou o
    token traz uma unidade que nunca foi dele). O JWT segue válido até
    expirar, mas a caixa de B não pode continuar aparecendo — volta para A."""
    t = cen["tenant"]
    app.dependency_overrides[get_current_user] = _como(admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)
    token = await _token_com_contexto(admin_engine, cen, cen["b"])

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        client.cookies.set("aprimora_token", token)
        caixas, painel, entrada = await _caixas_e_painel(client)

    assert (caixas["entrada"], caixas["saida"], caixas["analise"]) == (1, 1, 5)
    assert painel["caixas"] == caixas
    assert entrada == [cen["procs"]["chegando"]]


async def _auth_me_com_contexto(admin_engine, cen, unidade_id: int) -> dict:
    from app.auth.deps import get_current_user_no_password_gate

    t = cen["tenant"]
    app.dependency_overrides[get_current_user_no_password_gate] = _como(
        admin_engine, cen["operador"])
    arreio_tenant_http(t.id, t.slug)
    token = await _token_com_contexto(admin_engine, cen, unidade_id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        client.cookies.set("aprimora_token", token)
        r = await client.get("/api/v2/auth/me")
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.asyncio
async def test_http_auth_me_devolve_a_unidade_que_as_caixas_contam(admin_engine, cen):
    """Token antigo com contexto B, depois de o usuário perder B: as caixas
    voltam para A (teste acima), e `/auth/me` tem de dizer A também. Se ele
    devolvesse a claim crua, o cabeçalho procuraria B numa lista de lotações
    sem B e sumiria com a unidade justo enquanto os números são de A."""
    corpo = await _auth_me_com_contexto(admin_engine, cen, cen["b"])
    assert corpo["unidade_contexto_id"] == cen["a"]
    assert cen["b"] not in {l["id"] for l in corpo["lotacoes"]}


@pytest.mark.asyncio
async def test_http_auth_me_com_lotacao_b_vigente_devolve_b(admin_engine, cen):
    """O caso normal não pode regredir: com B ainda vigente, `/auth/me` diz B."""
    await _lota_operador_tambem_em_b(admin_engine, cen)
    corpo = await _auth_me_com_contexto(admin_engine, cen, cen["b"])
    assert corpo["unidade_contexto_id"] == cen["b"]
