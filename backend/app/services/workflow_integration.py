"""Integração Processo ↔ Workflow — Fase 20b.

Hooks que conectam o ciclo de vida do `Processo` (abertura, encaminhamento,
recebimento) com a engine de workflow. Tudo opt-in:

- `auto_iniciar_workflow_se_aplicavel(processo)`: se o `tipo_processo` do
  processo tem mapeamento em `tipo_processo_workflow`, busca o workflow
  ativo com aquele slug e cria uma `WorkflowInstance` no estado_inicial.
- `disparar_evento(processo, evento)`: busca a `WorkflowInstance` ATIVA do
  processo (se existir) e tenta executar a primeira transição saindo do
  estado atual cujo campo `evento` bate e cuja `condicao` é truthy.

**Falhas são silenciadas** (logadas em `workflow.integration`): o ciclo do
Processo NUNCA deve quebrar por causa do workflow. Workflow é uma camada
extra; processos que não têm workflow seguem normais.

Eventos suportados:
- `abertura`     — disparado logo após auto_iniciar (estado_inicial → ...).
- `encaminhamento` — disparado dentro de `acoes_processo.encaminhar`.
- `recebimento`  — disparado dentro de `acoes_processo.receber`.
- `manual`       — não disparado por hook; só via API `/transicao`.
"""
from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    Assunto,
    Processo,
    TipoProcessoWorkflow,
    WorkflowDefinition,
    WorkflowInstance,
)
from .workflow_dsl import WorkflowExprError, evaluate_expr
from .workflow_engine import (
    WorkflowEngineError,
    compute_contexto,
    executar_transicao,
    iniciar,
    motivo_trava_documental,
)

logger = logging.getLogger("workflow.integration")


async def _trava_documental(
    db: AsyncSession,
    inst: WorkflowInstance,
    transicao: dict[str, Any],
    cache: dict[str, Any],
) -> str | None:
    """Motivo da trava "exige aprovação documental" (SI-75) para o caminho
    strict. O contexto só é calculado se alguma transição for marcada, e uma
    vez por chamada (`cache`), para não pesar no encaminhamento comum."""
    if not transicao.get("exige_aprovacao_documental"):
        return None
    if "contexto" not in cache:
        cache["contexto"] = await compute_contexto(db, inst)
    return motivo_trava_documental(transicao, cache["contexto"])


async def _resolve_workflow_para_processo(
    db: AsyncSession, processo: Processo
) -> WorkflowDefinition | None:
    """Dado um Processo, encontra a WorkflowDefinition ATIVA mapeada
    para seu tipo_processo (via assunto.id_tipo_processo → tipo_processo_workflow).
    """
    row = (
        await db.execute(
            select(Assunto.id_tipo_processo)
            .where(
                Assunto.id == processo.id_assunto,
                Assunto.tenant_id == processo.tenant_id,
            )
        )
    ).first()
    if row is None or row[0] is None:
        return None
    id_tipo_processo = row[0]

    mapeamento = (
        await db.execute(
            select(TipoProcessoWorkflow).where(
                TipoProcessoWorkflow.tenant_id == processo.tenant_id,
                TipoProcessoWorkflow.id_tipo_processo == id_tipo_processo,
            )
        )
    ).scalar_one_or_none()
    if mapeamento is None:
        return None

    wf = (
        await db.execute(
            select(WorkflowDefinition)
            .where(
                WorkflowDefinition.tenant_id == processo.tenant_id,
                WorkflowDefinition.slug == mapeamento.slug_workflow,
                WorkflowDefinition.ativo.is_(True),
            )
            .order_by(WorkflowDefinition.versao.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return wf


async def auto_iniciar_workflow_se_aplicavel(
    db: AsyncSession, processo: Processo, usuario_id: int | None
) -> WorkflowInstance | None:
    """Tenta auto-instanciar o workflow associado ao tipo_processo. Retorna
    a instance ou None. Falha silenciosamente.
    """
    try:
        wf = await _resolve_workflow_para_processo(db, processo)
        if wf is None:
            return None
        inst = await iniciar(
            db,
            tenant_id=processo.tenant_id,
            id_workflow_definition=wf.id,
            entidade_tipo="processo",
            entidade_id=processo.id,
            usuario_id=usuario_id,
        )
        logger.info(
            "workflow_auto_iniciado",
            extra={
                "processo_id": processo.id,
                "workflow_slug": wf.slug,
                "instance_id": inst.id,
            },
        )
        # Dispara evento "abertura" pra avançar do estado_inicial se houver transição auto
        await disparar_evento(db, processo, "abertura", usuario_id)
        # Recarrega instance (pode ter avançado de estado)
        await db.refresh(inst)
        return inst
    except WorkflowEngineError as e:
        logger.warning(
            "workflow_auto_iniciar_falhou",
            extra={"processo_id": processo.id, "erro": str(e)},
        )
        return None
    except Exception:
        logger.exception(
            "workflow_auto_iniciar_erro_inesperado",
            extra={"processo_id": processo.id},
        )
        return None


async def _instance_strict_ativa(
    db: AsyncSession, processo: Processo
) -> tuple[WorkflowInstance, dict[str, Any]] | tuple[None, None]:
    """Carrega `(instance, dsl)` só quando há workflow ATIVO e STRICT.

    `(None, None)` nos dois casos que liberam por definição — sem instance
    ativa, ou definição não-strict — que é o mesmo critério que
    `validar_acao_strict` e `destinos_permitidos` compartilham. Extraído para
    as duas funções não divergirem silenciosamente sobre o que "sem
    restrição" significa.
    """
    inst = (
        await db.execute(
            select(WorkflowInstance).where(
                WorkflowInstance.id_processo == processo.id,
                WorkflowInstance.tenant_id == processo.tenant_id,
                WorkflowInstance.ativa.is_(True),
            )
        )
    ).scalar_one_or_none()
    if inst is None:
        return None, None

    wf = (
        await db.execute(
            select(WorkflowDefinition).where(
                WorkflowDefinition.id == inst.id_workflow_definition,
                WorkflowDefinition.tenant_id == processo.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if wf is None or not wf.dsl.get("strict", False):
        return None, None
    return inst, wf.dsl


async def bloqueio_desarquivar(db: AsyncSession, processo: Processo) -> str | None:
    """SI-60 (RF-01): o fluxo do processo impede desarquivá-lo? Devolve o
    motivo, ou `None` se libera.

    Por que não é um ramo de `validar_acao_strict`: aquele só olha instância
    ATIVA, e processo arquivado sob workflow strict quase nunca tem uma — o
    strict só deixa arquivar em estado final, e chegar ao estado final
    encerra a instância (`workflow_engine`, `ativa=False`). Ali a regra nunca
    dispararia. Aqui vale a instância MAIS RECENTE, ativa ou encerrada.

    A regra: definição strict bloqueia. O RF-01 pede que "workflow sem regra
    de retomada" barre a operação, e nenhum DSL tem hoje como declarar
    retomada — reabrir por fora dele deixaria o processo andando com um fluxo
    rígido já encerrado. Fluxo não-strict é orientação, não trava: libera.
    """
    inst = (
        await db.execute(
            select(WorkflowInstance)
            .where(
                WorkflowInstance.id_processo == processo.id,
                WorkflowInstance.tenant_id == processo.tenant_id,
            )
            .order_by(WorkflowInstance.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if inst is None:
        return None
    wf = (
        await db.execute(
            select(WorkflowDefinition).where(
                WorkflowDefinition.id == inst.id_workflow_definition,
                WorkflowDefinition.tenant_id == processo.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if wf is None or not (wf.dsl or {}).get("strict", False):
        return None
    return (
        "Este processo segue um fluxo rígido, que não tem regra para retomar "
        "um processo arquivado. Ele não pode ser desarquivado."
    )


async def destinos_permitidos(
    db: AsyncSession, processo: Processo
) -> tuple[list[int] | None, str | None]:
    """Unidades que o workflow ativo permite como destino do próximo
    encaminhamento — pra UI não oferecer opção que `validar_acao_strict` vai
    recusar depois (F3, `docs/superpowers/specs/2026-08-28-reuniao-as-is-to-be-design.md` §7.2).

    Reaproveita a MESMA regra de `validar_acao_strict(acao="encaminhar")` em
    vez de duplicá-la: aqui, em vez de checar um `id_unidade_destino`
    específico, ela é percorrida pra juntar o conjunto de unidades que
    passariam.

    `(None, None)` — sem restrição (sem instance ativa, workflow não-strict,
    ou alguma transição candidata libera qualquer destino). `([], motivo)` —
    o estado atual não tem nenhuma transição de encaminhamento aplicável;
    nada é permitido. `(ids, motivo)` — só essas unidades.
    """
    inst, dsl = await _instance_strict_ativa(db, processo)
    if inst is None:
        return None, None

    estado_atual = inst.estado_atual
    estados = {e["slug"]: e for e in dsl.get("estados", [])}
    candidatas = [
        t
        for t in dsl.get("transicoes", [])
        if t.get("de") == estado_atual
        and t.get("evento", "manual") in ("manual", "encaminhamento")
    ]
    if not candidatas:
        return [], (
            f"O fluxo do processo não tem encaminhamento manual a partir do "
            f"estado '{estado_atual}'."
        )

    # Mesma regra de `validar_acao_strict`: transição travada pela aprovação
    # documental (SI-75) não oferece destino.
    cache: dict[str, Any] = {}
    motivo_trava: str | None = None
    unidades: set[int] = set()
    for t in candidatas:
        dest_estado = estados.get(t.get("para", ""))
        if dest_estado is None:
            continue
        trava = await _trava_documental(db, inst, t, cache)
        if trava is not None:
            motivo_trava = motivo_trava or trava
            continue
        unid = dest_estado.get("id_unidade_responsavel")
        if unid is None:
            # Transição sem unidade fixa — mesmo critério de
            # `validar_acao_strict`, libera qualquer destino.
            return None, None
        unidades.add(int(unid))
    if not unidades and motivo_trava is not None:
        return [], f"{motivo_trava} A etapa seguinte do fluxo exige aprovação documental."
    if not unidades:
        return [], (
            f"O fluxo do processo não tem encaminhamento manual a partir do "
            f"estado '{estado_atual}'."
        )
    return sorted(unidades), (
        f"O fluxo do processo, no estado atual, só permite encaminhar para "
        f"{len(unidades)} unidade(s) específica(s)."
    )


async def validar_acao_strict(
    db: AsyncSession,
    processo: Processo,
    *,
    acao: str,
    id_unidade_destino: int | None = None,
) -> tuple[bool, str | None]:
    """Em strict mode, valida se a ação solicitada respeita o workflow ativo.

    `acao`: "encaminhar" | "receber" | "cancelar_encaminhamento" | "arquivar"

    Regras:
    - Se processo não tem instance ativa OU o workflow não é strict → libera (ok=True).
    - Se acao=encaminhar: deve existir transição saindo do estado atual com
      `evento in (encaminhamento, manual)` cujo estado destino tem
      `id_unidade_responsavel == id_unidade_destino`. Se estado destino tem
      `id_unidade_responsavel=null` (livre), libera.
    - Se acao=receber: deve existir transição com `evento=recebimento` saindo
      do estado atual.
    - Se acao=cancelar_encaminhamento: bloqueado se o encaminhamento veio de
      transição automática do workflow (auditoria mostra).
    - Se acao=arquivar: bloqueado a menos que `estado_atual` seja final.

    Retorna `(ok, motivo_bloqueio)`. Quando ok=False, `motivo` é a mensagem
    pra incluir no HTTP 400.
    """
    inst, dsl = await _instance_strict_ativa(db, processo)
    if inst is None:
        return True, None

    estado_atual = inst.estado_atual
    estados = {e["slug"]: e for e in dsl.get("estados", [])}
    transicoes = dsl.get("transicoes", [])

    if acao == "encaminhar":
        # Procura transição manual/encaminhamento saindo do estado atual
        # cujo destino aceita o id_unidade_destino solicitado. A transição
        # travada pela aprovação documental (SI-75) não conta: senão o
        # processo chegaria à etapa travada pelo encaminhamento.
        cache: dict[str, Any] = {}
        motivo_trava: str | None = None
        for t in transicoes:
            if t.get("de") != estado_atual:
                continue
            if t.get("evento", "manual") not in ("manual", "encaminhamento"):
                continue
            dest_estado = estados.get(t.get("para", ""))
            if dest_estado is None:
                continue
            unid_esperada = dest_estado.get("id_unidade_responsavel")
            if (
                unid_esperada is None
                or id_unidade_destino is None
                or int(unid_esperada) == int(id_unidade_destino)
            ):
                trava = await _trava_documental(db, inst, t, cache)
                if trava is None:
                    return True, None
                motivo_trava = motivo_trava or trava
        if motivo_trava is not None:
            return False, (
                f"Workflow strict: {motivo_trava} A etapa seguinte do fluxo "
                f"exige aprovação documental."
            )
        return False, (
            f"Workflow strict: estado '{estado_atual}' não permite encaminhamento "
            f"para essa unidade. Use uma das transições disponíveis ou peça override "
            f"a um super-usuário."
        )

    if acao == "receber":
        for t in transicoes:
            if t.get("de") != estado_atual:
                continue
            if t.get("evento", "manual") == "recebimento":
                return True, None
        # Sem transição de recebimento configurada — libera (o recebimento físico
        # não modifica estado de workflow nesse caso, mas tampouco é ofensa).
        return True, None

    if acao == "cancelar_encaminhamento":
        # Cancelar é sempre permitido em strict (representa rollback humano).
        # Caveat: o encaminhamento gerado por auto-transição cria movimentação
        # ligada ao log — frontend pode mostrar warning.
        return True, None

    if acao == "arquivar":
        estado = estados.get(estado_atual, {})
        if estado.get("final", False):
            return True, None
        return False, (
            f"Workflow strict: processo está no estado '{estado_atual}' que não "
            f"é final. Conclua o fluxo antes de arquivar."
        )

    # Ação desconhecida — não bloqueia (defensivo)
    return True, None


async def disparar_evento(
    db: AsyncSession,
    processo: Processo,
    evento: str,
    usuario_id: int | None,
    contexto_extra: dict[str, Any] | None = None,
) -> WorkflowInstance | None:
    """Busca instance ATIVA do processo, procura transição saindo do estado
    atual cujo campo `evento` bate e cuja condição é truthy. Executa a
    primeira que casa. Retorna a instance atualizada ou None se nada
    aplicável.
    """
    inst = (
        await db.execute(
            select(WorkflowInstance).where(
                WorkflowInstance.id_processo == processo.id,
                WorkflowInstance.tenant_id == processo.tenant_id,
                WorkflowInstance.ativa.is_(True),
            )
        )
    ).scalar_one_or_none()
    if inst is None:
        return None

    wf = (
        await db.execute(
            select(WorkflowDefinition).where(
                WorkflowDefinition.id == inst.id_workflow_definition,
                WorkflowDefinition.tenant_id == processo.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if wf is None:
        logger.warning(
            "workflow_definition_ausente",
            extra={"instance_id": inst.id, "wf_def_id": inst.id_workflow_definition},
        )
        return None

    contexto = await compute_contexto(db, inst, contexto_extra)
    candidatas = [
        t for t in wf.dsl.get("transicoes", [])
        if t.get("de") == inst.estado_atual
        and t.get("evento", "manual") == evento
    ]
    # Filtra por condição truthy. A travada pela aprovação documental (SI-75)
    # não dispara — como uma condição falsa; o encaminhamento em si segue.
    selecionada = None
    for t in candidatas:
        if motivo_trava_documental(t, contexto) is not None:
            continue
        cond = t.get("condicao")
        if cond is None or not str(cond).strip():
            selecionada = t
            break
        try:
            if bool(evaluate_expr(cond, contexto)):
                selecionada = t
                break
        except WorkflowExprError:
            continue

    if selecionada is None:
        return None

    try:
        inst = await executar_transicao(
            db,
            inst,
            para=selecionada["para"],
            usuario_id=usuario_id,
            contexto_extra=contexto_extra,
        )
        logger.info(
            "workflow_transicao_automatica",
            extra={
                "instance_id": inst.id,
                "evento": evento,
                "para": selecionada["para"],
            },
        )
        return inst
    except WorkflowEngineError as e:
        logger.warning(
            "workflow_transicao_automatica_falhou",
            extra={"instance_id": inst.id, "evento": evento, "erro": str(e)},
        )
        return None
    except Exception:
        logger.exception(
            "workflow_transicao_automatica_erro_inesperado",
            extra={"instance_id": inst.id, "evento": evento},
        )
        return None
