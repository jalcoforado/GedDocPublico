"""Trava "exige aprovação documental" no fluxo + sigilo nas rotas de workflow
(SI-75, RF-04 V4).

Cenário do SI-73 (`test_avaliacao_documento.py`): usuários COMUNS — o
super-usuário passaria por cima do sigilo (CLAUDE.md §Testes). O fluxo de
teste sai da triagem por duas transições:

- "Enviar ao jurídico" (MARCADA `exige_aprovacao_documental`, evento
  `encaminhamento`) — a etapa dependente;
- "Devolver ao requerente" (sem marca) — o resto da tramitação, que segue.

"Pronto quando" do card: AC-05 (a etapa dependente fica bloqueada enquanto
houver pendência) e sigilo na transição.
"""
from __future__ import annotations

import uuid
from datetime import datetime


from sqlalchemy import select, text

from app.models import Processo, WorkflowDefinition, WorkflowInstance
from app.services.workflow_integration import (
    destinos_permitidos,
    disparar_evento,
    validar_acao_strict,
)
from tests.test_anexo_versao import _nova_versao, _sm
from tests.test_avaliacao_documento import (
    JUSTIFICATIVA,
    _como,
    _limpar_tudo,
    _pedir,
    _tres_documentos,
    _usuario,
    _com_avaliadores,
)
from tests.test_anexo_versao import _prefeitura

import pytest_asyncio

from app.main import app

JURIDICO = "analise_juridica"
DEVOLVIDO = "devolvido"

DSL = {
    "version": "1.0",
    "estado_inicial": "triagem",
    "strict": True,
    "estados": [
        {"slug": "triagem", "nome": "Triagem"},
        {"slug": JURIDICO, "nome": "Análise jurídica"},
        {"slug": DEVOLVIDO, "nome": "Devolvido ao requerente", "final": True},
        {"slug": "concluido", "nome": "Concluído", "final": True},
    ],
    "transicoes": [
        {"de": "triagem", "para": JURIDICO, "label": "Enviar ao jurídico",
         "evento": "encaminhamento", "exige_aprovacao_documental": True},
        # `recebimento` para o strict ter só a travada como caminho de
        # encaminhamento — o teste do strict depende disso.
        {"de": "triagem", "para": DEVOLVIDO, "label": "Devolver ao requerente",
         "evento": "recebimento"},
        {"de": JURIDICO, "para": "concluido", "label": "Concluir"},
    ],
}


async def _com_fluxo(admin_engine, pref: dict) -> dict:
    """Definição strict do fluxo acima + instância ativa em `principal` e em
    `reservado`; mais um leitor de workflow (`workflow` só leitura) e o SU."""
    async with _sm(admin_engine)() as s:
        t = pref["tenant"].id
        wf = WorkflowDefinition(
            tenant_id=t, slug=f"trava-{uuid.uuid4().hex[:6]}", nome="Fluxo com trava",
            versao=1, ativo=True, dsl=DSL, criado_em=datetime.utcnow(),
        )
        s.add(wf)
        await s.flush()
        for chave in ("principal", "reservado"):
            inst = WorkflowInstance(
                tenant_id=t, id_workflow_definition=wf.id, id_processo=pref[chave],
                entidade_tipo="processo", entidade_id=pref[chave], estado_atual="triagem",
                ativa=True, iniciada_em=datetime.utcnow(), id_usuario_inicio=pref["servidor"],
            )
            s.add(inst)
            await s.flush()
            pref[f"inst_{chave}"] = inst.id
        pref["leitor_wf"] = await _usuario(s, t, pref["unidade"], ("processo", "workflow"))
        pref["su"] = (await s.execute(text(
            "SELECT id FROM utils.usuario WHERE tenant_id=:t AND email=:e"
        ), {"t": t, "e": f"{pref['tenant'].slug}@t.local"})).scalar_one()
        await s.commit()
    return pref


async def _limpar_fluxo(admin_engine, tenant_id: int) -> None:
    async with _sm(admin_engine)() as s:
        for tabela in ("workflow_sla_alerta", "workflow_transicao_log",
                       "workflow_instance", "workflow_definition"):
            await s.execute(text(f"DELETE FROM aprimora_py.{tabela} WHERE tenant_id=:t"),
                            {"t": tenant_id})
        await s.commit()
    await _limpar_tudo(admin_engine, tenant_id)


@pytest_asyncio.fixture
async def cen(admin_engine):
    a = await _com_fluxo(
        admin_engine,
        await _com_avaliadores(admin_engine, await _prefeitura(admin_engine, "trava-a-")),
    )
    yield a
    app.dependency_overrides.clear()
    from app.database import engine as app_engine

    await app_engine.dispose()
    await _limpar_fluxo(admin_engine, a["tenant"].id)


async def _fluxo(admin_engine, a: dict, quem: str = "servidor") -> dict:
    async with _como(admin_engine, a, quem) as cli:
        r = await cli.get(f"/api/v2/processos/{a['principal']}/workflow")
        assert r.status_code == 200, r.text
        return {t["para"]: t for t in r.json()["transicoes_disponiveis"]}


async def _transitar(admin_engine, a: dict, para: str, quem: str = "servidor",
                     inst: str = "inst_principal"):
    async with _como(admin_engine, a, quem) as cli:
        return await cli.post(f"/api/v2/workflow-instances/{a[inst]}/transicao",
                              json={"para": para})


# --------------------------------------------------------------------------
# AC-05 — a etapa dependente fica bloqueada enquanto houver pendência
# --------------------------------------------------------------------------


async def test_ac05_etapa_marcada_trava_ate_aprovar_tudo(admin_engine, cen):
    a = cen
    livre = await _fluxo(admin_engine, a)
    assert livre[JURIDICO]["bloqueada"] is False
    assert livre[JURIDICO]["exige_aprovacao_documental"] is True

    projeto, memorial, _art = await _tres_documentos(admin_engine, a)
    r = await _pedir(admin_engine, a, [projeto, memorial])
    assert r.status_code == 201, r.text
    pedido = r.json()
    item = {i["id_anexo"]: i["id"] for i in pedido["itens"]}

    # Pendente: o botão continua na tela, desabilitado e com o motivo.
    trav = await _fluxo(admin_engine, a)
    assert trav[JURIDICO]["bloqueada"] is True
    assert trav[JURIDICO]["motivo_bloqueio"] == (
        "Aguardando aprovação documental: 2 documentos em avaliação.")
    r = await _transitar(admin_engine, a, JURIDICO)
    assert r.status_code == 400 and "2 documentos em avaliação" in r.json()["detail"]
    # Vale para todos: o super-usuário também não passa.
    r = await _transitar(admin_engine, a, JURIDICO, quem="su")
    assert r.status_code == 400, r.text

    # Devolvido sem reenvio também trava.
    async with _como(admin_engine, a, "avaliador") as cli:
        r = await cli.post(f"/api/v2/avaliacoes/{pedido['id']}/decisoes", json={"decisoes": [
            {"id_item": item[projeto], "resultado": "aprovado"},
            {"id_item": item[memorial], "resultado": "devolvido",
             "justificativa": JUSTIFICATIVA},
        ]})
        assert r.status_code == 200, r.text
    trav = await _fluxo(admin_engine, a)
    assert trav[JURIDICO]["motivo_bloqueio"] == (
        "Aguardando aprovação documental: 1 documento devolvido sem reenvio.")
    assert (await _transitar(admin_engine, a, JURIDICO)).status_code == 400

    # Corrigido e reenviado: volta a aguardar.
    async with _como(admin_engine, a) as cli:
        assert (await _nova_versao(cli, a["principal"], memorial)).status_code == 201
        r = await cli.post(f"/api/v2/avaliacoes/{pedido['id']}/itens/{item[memorial]}/reenviar")
        assert r.status_code == 200, r.text
        novo = next(i for i in r.json()["itens"] if i["id_avaliacao_anterior"] == item[memorial])
    trav = await _fluxo(admin_engine, a)
    assert trav[JURIDICO]["motivo_bloqueio"] == (
        "Aguardando aprovação documental: 1 documento em avaliação.")

    # Tudo aprovado: libera.
    async with _como(admin_engine, a, "avaliador") as cli:
        r = await cli.post(f"/api/v2/avaliacoes/{pedido['id']}/decisoes", json={"decisoes": [
            {"id_item": novo["id"], "resultado": "aprovado"}]})
        assert r.status_code == 200, r.text
    assert (await _fluxo(admin_engine, a))[JURIDICO]["bloqueada"] is False
    r = await _transitar(admin_engine, a, JURIDICO)
    assert r.status_code == 200, r.text
    assert r.json()["estado_atual"] == JURIDICO


async def test_so_a_transicao_marcada_trava_o_resto_segue(admin_engine, cen):
    a = cen
    projeto, *_ = await _tres_documentos(admin_engine, a)
    assert (await _pedir(admin_engine, a, [projeto])).status_code == 201
    fluxo = await _fluxo(admin_engine, a)
    assert fluxo[DEVOLVIDO]["bloqueada"] is False
    # As variáveis ficam à mão para quem escreve condição.
    async with _como(admin_engine, a) as cli:
        ctx = (await cli.get(f"/api/v2/processos/{a['principal']}/workflow")).json()
    assert ctx["contexto_atual"]["avaliacoes_pendentes"] == 1
    assert ctx["contexto_atual"]["documentos_devolvidos"] == 0
    r = await _transitar(admin_engine, a, DEVOLVIDO)
    assert r.status_code == 200, r.text
    assert r.json()["estado_atual"] == DEVOLVIDO


async def test_evento_nao_dispara_e_strict_bloqueia_encaminhamento(admin_engine, cen):
    """O processo não escapa da trava pelo encaminhamento: a transição
    automática não dispara e o modo strict recusa o destino."""
    a = cen
    projeto, *_ = await _tres_documentos(admin_engine, a)
    assert (await _pedir(admin_engine, a, [projeto])).status_code == 201

    async with _sm(admin_engine)() as s:
        proc = (await s.execute(select(Processo).where(Processo.id == a["principal"]))).scalar_one()
        ok, motivo = await validar_acao_strict(
            s, proc, acao="encaminhar", id_unidade_destino=a["unidade"])
        assert ok is False and "1 documento em avaliação" in motivo
        ids, motivo = await destinos_permitidos(s, proc)
        assert ids == [] and "exige aprovação documental" in motivo
        assert await disparar_evento(s, proc, "encaminhamento", a["servidor"]) is None
        estado = (await s.execute(select(WorkflowInstance.estado_atual).where(
            WorkflowInstance.id == a["inst_principal"]))).scalar_one()
        assert estado == "triagem"

    # Sem pendência, o mesmo encaminhamento passa e a transição dispara.
    async with _sm(admin_engine)() as s:
        await s.execute(text(
            "UPDATE protocolos.avaliacao_documento SET resultado='aprovado', "
            "decidido_em=now(), id_usuario_decisao=:u WHERE tenant_id=:t"),
            {"u": a["avaliador"], "t": a["tenant"].id})
        await s.commit()
    async with _sm(admin_engine)() as s:
        proc = (await s.execute(select(Processo).where(Processo.id == a["principal"]))).scalar_one()
        ok, _ = await validar_acao_strict(
            s, proc, acao="encaminhar", id_unidade_destino=a["unidade"])
        assert ok is True
        inst = await disparar_evento(s, proc, "encaminhamento", a["servidor"])
        assert inst is not None and inst.estado_atual == JURIDICO


# --------------------------------------------------------------------------
# Sigilo nas rotas de workflow (o card pede a transição; os GETs iam junto)
# --------------------------------------------------------------------------


async def test_sigilo_na_transicao_e_nas_leituras(admin_engine, cen):
    a = cen
    # `servidor` tem credencial interno; `reservado` está acima dela.
    r = await _transitar(admin_engine, a, DEVOLVIDO, inst="inst_reservado")
    assert r.status_code == 404, r.text
    async with _sm(admin_engine)() as s:
        estado = (await s.execute(select(WorkflowInstance.estado_atual).where(
            WorkflowInstance.id == a["inst_reservado"]))).scalar_one()
    assert estado == "triagem"  # nada andou

    async with _como(admin_engine, a) as cli:
        r = await cli.get(f"/api/v2/processos/{a['reservado']}/workflow")
        assert r.status_code == 404, r.text
    async with _como(admin_engine, a, "leitor_wf") as cli:
        assert (await cli.get(
            f"/api/v2/workflow-instances/{a['inst_reservado']}")).status_code == 404
        assert (await cli.get(
            f"/api/v2/workflow-instances/{a['inst_principal']}")).status_code == 200
        ids = [i["id"] for i in (await cli.get("/api/v2/workflow-instances")).json()]
        assert a["inst_principal"] in ids and a["inst_reservado"] not in ids

    # O super-usuário alcança o sigiloso (e a regra não depende de pendência).
    r = await _transitar(admin_engine, a, DEVOLVIDO, quem="su", inst="inst_reservado")
    assert r.status_code == 200, r.text
