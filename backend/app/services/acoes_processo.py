"""Ações de tramitação: encaminhar, receber, cancelar encaminhamento,
arquivar e desarquivar.

Espelha o fluxo de aprimora/app/models/Processo.php:
- Encaminhar (flag ENCAMINHAMENTO): cria movimentação + encaminhamento + despacho opcional.
  id_local_atual NÃO muda no encaminhamento — o processo continua "fisicamente"
  na unidade de origem até o destinatário confirmar o recebimento.
- Receber (flag RECEBIMENTO): marca o encaminhamento pendente como recebido,
  cria nova movimentação, e SÓ ENTÃO atualiza id_local_atual.
- Cancelar (sem flag dedicada — usa registro lógico): só permite cancelar
  encaminhamento ainda não recebido. Mantém histórico (não deleta).
- Cancelar recebimento (flag CANCELAMENTO_RECEBIMENTO, SI-61): desfaz o
  último ato do processo quando ele foi um recebimento por engano.
- Arquivar (flag ARQUIVAMENTO) / desarquivar (flag DESARQUIVAMENTO, SI-60):
  "está arquivado" é ter movimentação de arquivamento ATIVA
  (`processos.condicao_arquivado`); desarquivar a desativa, sem apagá-la.

Fase 13a: recebe `tenant_id` e propaga em todas as escritas e filtra leituras.
"""
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    Acao,
    Arquivamento,
    Despacho,
    Encaminhamento,
    Movimentacao,
    Processo,
    StatusArquivamento,
    Tenant,
    UnidadeTrabalho,
    Usuario,
    UsuarioUnidadeTrabalho,
)
from ..schemas.processo import (
    ArquivarRequest,
    CancelarEncaminhamentoRequest,
    CancelarRecebimentoRequest,
    DesarquivarRequest,
    RecusarEncaminhamentoRequest,
    EncaminharRequest,
)


class AcaoError(Exception):
    pass


class ProcessoNaoEncontradoError(AcaoError):
    """Processo inexistente, excluído ou de outro tenant. Subclasse de
    `AcaoError` para não mudar as rotas antigas, que devolvem 400 para tudo;
    as novas (SI-60) devolvem 404, que é a regra do projeto para recurso de
    outro tenant e não confirma que ele existe."""


class UnidadeDestinoNaoEncontradaError(AcaoError):
    """SI-80 — unidade de destino inexistente, excluída ou de outro município.
    O router devolve 404: a FK do Postgres não filtra prefeitura (regra das FKs
    "soft" no CLAUDE.md), e sem esta conferência um id de unidade de outra
    prefeitura passava e o processo "saía" do município."""


class ForaDaUnidadeError(AcaoError):
    """Quem tenta o ato não é da unidade a que ele cabe. O router devolve 403:
    é falta de competência para o ato, não estado inválido do processo."""


class NaoLotadoNoDestinoError(ForaDaUnidadeError):
    """Receber ou recusar sem ser da unidade de destino."""


class NaoLotadoNaOrigemError(ForaDaUnidadeError):
    """Cancelar encaminhamento sem ser da unidade de origem."""


async def pode_decidir_encaminhamento(
    db: AsyncSession, enc: Encaminhamento, *, usuario_id: int, tenant_id: int,
    is_super_usuario: bool,
) -> tuple[bool, bool]:
    """(receber/recusar, cancelar) para este usuário e este encaminhamento
    pendente. Mesma regra que os atos aplicam — é o que a tela usa para não
    oferecer botão que vai dar 403."""
    if is_super_usuario:
        return True, True
    destino = await _lotado_em(
        db, id_usuario=usuario_id, id_unidade=enc.id_unidade_destino, tenant_id=tenant_id)
    origem = enc.id_unidade_origem is None or await _lotado_em(
        db, id_usuario=usuario_id, id_unidade=enc.id_unidade_origem, tenant_id=tenant_id)
    return destino, origem


async def _assert_do_destino(
    db: AsyncSession,
    enc: Encaminhamento,
    *,
    usuario_id: int,
    tenant_id: int,
    is_super_usuario: bool,
    ato: str,
) -> None:
    """Receber e recusar são decisões da unidade de DESTINO.

    Até 2026-10-14 bastava a permissão `processo`: qualquer operador do tenant
    recebia ou recusava processo endereçado a outra unidade, e o recebimento
    movia o processo para uma mesa que não era a de quem o assumiu.
    Super-usuário continua passando, como em todo gate do sistema.
    """
    if is_super_usuario:
        return
    if await _lotado_em(
        db, id_usuario=usuario_id, id_unidade=enc.id_unidade_destino, tenant_id=tenant_id
    ):
        return
    nome = (
        await db.execute(
            select(UnidadeTrabalho.unidade_trabalho).where(
                UnidadeTrabalho.id == enc.id_unidade_destino
            )
        )
    ).scalar_one_or_none()
    raise NaoLotadoNoDestinoError(
        f"Só quem é lotado na unidade de destino ({nome or 'destino'}) pode {ato} este processo."
    )


class WorkflowStrictBlock(AcaoError):
    """Ação bloqueada pelo workflow strict. 400 com instrução de override."""

    pass


async def _get_acao(db: AsyncSession, flag: str) -> Acao:
    """Acao é catálogo global — sem tenant_id."""
    acao = (
        await db.execute(
            select(Acao).where(
                Acao.flag == flag,
                Acao.excluido.is_(False),
                Acao.ativo.is_(True),
            )
        )
    ).scalar_one_or_none()
    if acao is None:
        raise AcaoError(f"Ação '{flag}' não cadastrada em protocolos.acao")
    return acao


async def _get_processo(
    db: AsyncSession, processo_id: int, tenant_id: int
) -> Processo:
    p = (
        await db.execute(
            select(Processo).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
                Processo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if p is None:
        raise ProcessoNaoEncontradoError(f"Processo {processo_id} não encontrado")
    if not p.ativo:
        raise AcaoError("Processo inativo — não permite movimentação")
    return p


def _arquivamento_em_vigor(processo_id: int, tenant_id: int):
    """A movimentação do arquivamento que está valendo, se houver.

    Mesmo critério de `processos.condicao_arquivado` (ativa, não excluída), lido
    por processo. Ordenada e limitada porque lixo legado pode ter duas; a
    regra de `arquivar` garante uma só daqui para a frente.
    """
    return (
        select(Movimentacao)
        .where(
            Movimentacao.id_processo == processo_id,
            Movimentacao.tenant_id == tenant_id,
            Movimentacao.id_arquivamento.is_not(None),
            Movimentacao.excluido.is_(False),
            Movimentacao.ativo.is_(True),
        )
        .order_by(Movimentacao.id.desc())
        .limit(1)
    )


async def _esta_arquivado(db: AsyncSession, processo_id: int, tenant_id: int) -> bool:
    return (
        await db.execute(_arquivamento_em_vigor(processo_id, tenant_id))
    ).scalar_one_or_none() is not None


async def _encaminhamento_pendente(
    db: AsyncSession, processo_id: int, tenant_id: int
) -> Encaminhamento | None:
    return (
        await db.execute(
            select(Encaminhamento)
            .where(
                Encaminhamento.id_processo == processo_id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
                Encaminhamento.recebido.is_(False),
                Encaminhamento.cancelado.is_(False),
            )
            .order_by(Encaminhamento.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def _exigir_unidade_do_municipio(
    db: AsyncSession, id_unidade: int, tenant_id: int
) -> None:
    """Unidade existente, não excluída e da mesma prefeitura; senão
    `UnidadeDestinoNaoEncontradaError` (404 — não confirma que o id existe
    em outro município)."""
    existe = (
        await db.execute(
            select(UnidadeTrabalho.id).where(
                UnidadeTrabalho.id == id_unidade,
                UnidadeTrabalho.tenant_id == tenant_id,
                UnidadeTrabalho.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if existe is None:
        raise UnidadeDestinoNaoEncontradaError("Unidade de destino não encontrada")


async def encaminhar(
    db: AsyncSession,
    processo_id: int,
    payload: EncaminharRequest,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
) -> Encaminhamento:
    processo = await _get_processo(db, processo_id, tenant_id)

    # SI-60 — processo arquivado não tramita. Até aqui `encaminhar` só
    # conferia `ativo` e pendência, e quem barrava era a tela: pela API (ou
    # pela ação em lote) dava para mandar adiante um processo encerrado, com o
    # arquivamento continuando a contar nas métricas como se nada tivesse
    # acontecido. O caminho é desarquivar antes.
    if await _esta_arquivado(db, processo_id, tenant_id):
        raise AcaoError(
            "Processo arquivado não pode ser encaminhado. Desarquive-o antes."
        )

    # SI-80 — o destino vem do pedido: tem de ser unidade viva DESTE município.
    # Antes de numerar o rascunho, para não emitir número de um envio recusado.
    await _exigir_unidade_do_municipio(db, payload.id_unidade_destino, tenant_id)

    # E3 (benchmark SUiTE) — primeira tramitação de um rascunho emite o
    # número (+ NUP, se opt-in) e marca situacao='protocolado'. Workflow só
    # é instanciado aqui, não na criação (ver abertura_processo.py) — pra
    # fins de BPM o processo "nasce" agora, não quando era rascunho.
    era_rascunho = processo.situacao == "rascunho"
    if era_rascunho:
        from .audit import log as audit_log
        from .numeracao_processo import emitir_numero

        tenant = (
            await db.execute(select(Tenant).where(Tenant.id == tenant_id))
        ).scalar_one_or_none()
        if tenant is None:
            raise AcaoError("Tenant não encontrado")

        await emitir_numero(
            db, processo, tenant=tenant, usuario_id=usuario_id, now=datetime.now()
        )
        processo.situacao = "protocolado"

        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=usuario_id,
            acao="processo.numerado_na_tramitacao",
            entidade="processo",
            id_entidade=processo.id,
            payload={"numero_processo": processo.numero_processo},
        )

    # Workflow strict: valida se o encaminhamento respeita o fluxo.
    from .workflow_integration import validar_acao_strict

    ok, motivo = await validar_acao_strict(
        db,
        processo,
        acao="encaminhar",
        id_unidade_destino=payload.id_unidade_destino,
    )
    if not ok:
        if not (is_super_usuario and payload.override_motivo):
            raise WorkflowStrictBlock(
                motivo
                or "Workflow strict bloqueou a ação. Super-usuário pode usar 'override_motivo'."
            )
        # Override registrado — audit do override
        from .audit import log as audit_log

        await audit_log(
            db,
            tenant_id=tenant_id,
            id_usuario=usuario_id,
            acao="processo.encaminhar.override_strict",
            entidade="processo",
            id_entidade=processo_id,
            payload={
                "id_unidade_destino": payload.id_unidade_destino,
                "motivo": payload.override_motivo,
                "bloqueio_original": motivo,
            },
        )

    # Bloqueia se há encaminhamento pendente (não recebido e não cancelado).
    pendente = (
        await db.execute(
            select(Encaminhamento).where(
                Encaminhamento.id_processo == processo_id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
                Encaminhamento.recebido.is_(False),
                Encaminhamento.cancelado.is_(False),
            )
        )
    ).scalar_one_or_none()
    if pendente:
        raise AcaoError(
            "Já existe encaminhamento pendente. Cancele-o ou aguarde o recebimento."
        )

    acao = await _get_acao(db, "ENCAMINHAMENTO")
    now = datetime.now()
    unidade_origem = processo.id_local_atual or processo.id_unidade_proprietaria

    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_responsavel=unidade_origem,
        id_acao=acao.id,
        id_usuario=usuario_id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    encaminhamento = Encaminhamento(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_origem=unidade_origem,
        id_unidade_destino=payload.id_unidade_destino,
        id_prioridade=payload.id_prioridade,
        quantidade_folhas=payload.quantidade_folhas,
        data_prazo=payload.data_prazo,
        externo=False,
        recebido=False,
        cancelado=False,
        id_usuario=usuario_id,
        id_movimentacao=movimentacao.id,
        ativo=True,
        excluido=False,
    )
    db.add(encaminhamento)

    if payload.despacho:
        db.add(
            Despacho(
                tenant_id=tenant_id,
                id_processo=processo_id,
                despacho=payload.despacho,
                id_usuario=usuario_id,
                id_movimentacao=movimentacao.id,
                ativo=True,
                excluido=False,
            )
        )

    movimentacao.id_encaminhamento = None  # ligação inversa é via encaminhamento.id_movimentacao
    processo.id_ultima_movimentacao = movimentacao.id

    await db.commit()
    await db.refresh(encaminhamento)

    if era_rascunho:
        # Processo acabou de ganhar número — instancia workflow agora
        # (mesma chamada que abertura_processo.py faz pra processo
        # não-rascunho), não dispara "encaminhamento" contra instance que
        # acabou de nascer no estado inicial.
        from .workflow_integration import auto_iniciar_workflow_se_aplicavel

        await auto_iniciar_workflow_se_aplicavel(db, processo, usuario_id)
    else:
        # (Fase 20b) Dispara evento de workflow, se houver instance ativa
        from .workflow_integration import disparar_evento

        await disparar_evento(db, processo, "encaminhamento", usuario_id)

    return encaminhamento


async def receber(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
    override_motivo: str | None = None,
) -> Encaminhamento:
    processo = await _get_processo(db, processo_id, tenant_id)

    # Workflow strict (receber é menos restritivo — só audita se há override)
    from .workflow_integration import validar_acao_strict

    ok, motivo = await validar_acao_strict(db, processo, acao="receber")
    if not ok and not (is_super_usuario and override_motivo):
        raise WorkflowStrictBlock(
            motivo or "Workflow strict bloqueou o recebimento."
        )

    enc = (
        await db.execute(
            select(Encaminhamento)
            .where(
                Encaminhamento.id_processo == processo_id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
                Encaminhamento.recebido.is_(False),
                Encaminhamento.cancelado.is_(False),
            )
            .order_by(Encaminhamento.id.desc())
        )
    ).scalar_one_or_none()
    if enc is None:
        raise AcaoError("Nenhum encaminhamento pendente para este processo")
    await _assert_do_destino(
        db, enc, usuario_id=usuario_id, tenant_id=tenant_id,
        is_super_usuario=is_super_usuario, ato="receber",
    )

    acao = await _get_acao(db, "RECEBIMENTO")
    now = datetime.now()

    enc.recebido = True
    enc.data_hora_recebimento = now

    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_responsavel=enc.id_unidade_destino,
        id_acao=acao.id,
        id_usuario=usuario_id,
        id_encaminhamento=enc.id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    # Só aqui o processo "muda de lugar".
    processo.id_local_atual = enc.id_unidade_destino
    processo.id_ultima_movimentacao = movimentacao.id

    # Audit (Fase 24)
    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.recebido",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_encaminhamento": enc.id,
            "id_unidade_destino": enc.id_unidade_destino,
        },
    )

    await db.commit()
    await db.refresh(enc)

    # (Fase 20b) Dispara evento de workflow
    from .workflow_integration import disparar_evento

    await disparar_evento(db, processo, "recebimento", usuario_id)

    return enc


async def recusar_encaminhamento(
    db: AsyncSession,
    processo_id: int,
    payload: RecusarEncaminhamentoRequest,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
) -> Encaminhamento:
    """O destino recusa o encaminhamento pendente, com motivo.

    É a terceira saída de um encaminhamento, ao lado de `receber` (destino
    aceita) e `cancelar_encaminhamento` (origem desiste). Sem ela, quem
    recebia um processo que não era seu tinha de recebê-lo e encaminhá-lo de
    volta — e a linha do tempo registrava uma passagem que nunca houve.

    O que a recusa faz e o que deixa como está:

    - marca `recusado` E `cancelado`. `cancelado` é o que todo predicado de
      "pendente" do sistema já lê; `recusado` diz quem desfez;
    - NÃO mexe em `id_local_atual`: o processo nunca saiu da origem (só o
      recebimento o move), então ele volta a aparecer na mesa de quem enviou;
    - grava o motivo como `Despacho` na movimentação do encaminhamento, que é
      o que a linha do tempo já renderiza — mesmo mecanismo do cancelamento;
    - não cria movimentação nova, pelo mesmo motivo do cancelamento: o processo
      não mudou de lugar nem de estado de tramitação.
    """
    await _get_processo(db, processo_id, tenant_id)
    enc = (
        await db.execute(
            select(Encaminhamento)
            .where(
                Encaminhamento.id_processo == processo_id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
                Encaminhamento.recebido.is_(False),
                Encaminhamento.cancelado.is_(False),
            )
            .order_by(Encaminhamento.id.desc())
        )
    ).scalar_one_or_none()
    if enc is None:
        raise AcaoError("Nenhum encaminhamento pendente para este processo")
    await _assert_do_destino(
        db, enc, usuario_id=usuario_id, tenant_id=tenant_id,
        is_super_usuario=is_super_usuario, ato="recusar",
    )

    enc.recusado = True
    enc.cancelado = True
    enc.data_hora_recusa = datetime.now()
    enc.id_usuario_recusa = usuario_id
    enc.motivo_recusa = payload.motivo

    db.add(
        Despacho(
            tenant_id=tenant_id,
            id_processo=processo_id,
            despacho=f"[Recusa de encaminhamento] {payload.motivo}",
            id_usuario=usuario_id,
            id_movimentacao=enc.id_movimentacao,
            ativo=True,
            excluido=False,
        )
    )

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.encaminhamento_recusado",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_encaminhamento": enc.id,
            "id_unidade_origem": enc.id_unidade_origem,
            "id_unidade_destino": enc.id_unidade_destino,
            "motivo": payload.motivo,
        },
    )

    await db.commit()
    await db.refresh(enc)
    return enc


async def avisar_recusa(
    db: AsyncSession, *, tenant_id: int, enc: Encaminhamento, numero_processo: str | None
) -> None:
    """Avisa quem enviou que o encaminhamento foi recusado. Roda DEPOIS do
    commit da recusa (`notificacoes.enviar` comita sozinho) e nunca a desfaz:
    falha aqui vira log, a recusa já está gravada."""
    import logging

    from . import notificacoes
    from .notificacoes import Destinatario

    if enc.id_usuario == enc.id_usuario_recusa:
        return  # quem recusou é quem enviou: não há o que avisar
    try:
        await notificacoes.enviar(
            db,
            tenant_id=tenant_id,
            destinatarios=[Destinatario(id_usuario=enc.id_usuario)],
            canais=("in_app",),
            tipo="encaminhamento_recusado",
            titulo="Encaminhamento recusado",
            mensagem=(
                f"O processo {numero_processo or f'#{enc.id_processo}'} foi recusado pela "
                f"unidade de destino: {enc.motivo_recusa}"
            )[:500],
            link_url=f"/m/protocolo/processos/{enc.id_processo}",
            payload={"id_processo": enc.id_processo, "id_encaminhamento": enc.id},
        )
    except Exception:  # noqa: BLE001 — notificação é cortesia
        await db.rollback()
        logging.getLogger(__name__).exception(
            "falha ao notificar recusa do encaminhamento %s", enc.id
        )


async def cancelar_encaminhamento(
    db: AsyncSession,
    encaminhamento_id: int,
    payload: CancelarEncaminhamentoRequest,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
) -> Encaminhamento:
    enc = (
        await db.execute(
            select(Encaminhamento).where(
                Encaminhamento.id == encaminhamento_id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if enc is None:
        raise AcaoError(f"Encaminhamento {encaminhamento_id} não encontrado")
    if enc.recebido:
        raise AcaoError("Não pode cancelar encaminhamento já recebido")
    if enc.cancelado:
        raise AcaoError("Encaminhamento já estava cancelado")
    # Cancelar é desistir de mandar: decisão da unidade de ORIGEM, como
    # receber e recusar são da de destino. Encaminhamento sem origem (legado)
    # não tem de quem exigir lotação.
    if (
        not is_super_usuario
        and enc.id_unidade_origem is not None
        and not await _lotado_em(
            db, id_usuario=usuario_id, id_unidade=enc.id_unidade_origem, tenant_id=tenant_id)
    ):
        nome = (
            await db.execute(
                select(UnidadeTrabalho.unidade_trabalho).where(
                    UnidadeTrabalho.id == enc.id_unidade_origem
                )
            )
        ).scalar_one_or_none()
        raise NaoLotadoNaOrigemError(
            f"Só quem é lotado na unidade de origem ({nome or 'origem'}) pode cancelar "
            "este encaminhamento."
        )

    enc.cancelado = True
    # Mantém id_local_atual onde estava (origem) — encaminhamento não chegou a mudar.

    if payload.despacho:
        db.add(
            Despacho(
                tenant_id=tenant_id,
                id_processo=enc.id_processo,
                despacho=f"[Cancelamento de encaminhamento] {payload.despacho}",
                id_usuario=usuario_id,
                id_movimentacao=enc.id_movimentacao,
                ativo=True,
                excluido=False,
            )
        )

    await db.commit()
    await db.refresh(enc)
    return enc


async def _lotado_em(
    db: AsyncSession,
    *,
    id_usuario: int,
    id_unidade: int,
    tenant_id: int,
) -> bool:
    """O usuário está lotado nesta unidade, por qualquer das DUAS formas?

    Lotação neste sistema tem duas representações simultâneas e ambas valem:

    - `utils.usuario.id_unidade_trabalho` — a principal, uma só;
    - `utils.usuario_unidade_trabalho` — as demais, N:N, editáveis pela tela de
      usuário (`PUT /usuarios/{id}/unidades`).

    Conferir só a principal foi a primeira versão desta função, e estava errada:
    rejeitaria designar alguém que está legitimamente no setor pela lotação
    secundária — o caso do servidor que atua em dois lugares, que é justamente
    por que a tabela N:N existe.
    """
    alvo = (
        await db.execute(
            select(Usuario.id_unidade_trabalho).where(
                Usuario.id == id_usuario, Usuario.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if alvo == id_unidade:
        return True
    extra = (
        await db.execute(
            select(UsuarioUnidadeTrabalho.id).where(
                UsuarioUnidadeTrabalho.id_usuario == id_usuario,
                UsuarioUnidadeTrabalho.id_unidade_trabalho == id_unidade,
                UsuarioUnidadeTrabalho.tenant_id == tenant_id,
                UsuarioUnidadeTrabalho.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    return extra is not None


async def atribuir_responsavel(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    id_usuario: int | None,
    usuario_id: int,
) -> Processo:
    """Designa (ou desdesigna) quem responde pelo processo. Fatia F2.

    `id_usuario=None` devolve o processo ao estado **pendente de designação**,
    que é um estado legítimo e não a ausência de um: é o que faz um processo
    aparecer como "sem dono" na fila da unidade, em vez de sumir do radar por
    estar atribuído a alguém que ninguém lembra.

    A regra do mesmo setor
    ----------------------
    O designado tem de estar lotado na unidade onde o processo ESTÁ
    (`id_local_atual`). Sem isso, "atribuir" viraria um jeito de empurrar
    trabalho para fora da própria unidade sem tramitar — o processo continuaria
    na minha mesa, com o nome de outro na coluna, e a permanência (F1) contaria
    o tempo para a unidade errada.

    A regra vale para todos, inclusive super-usuário: quem precisa designar
    alguém de outro setor tem o caminho normal, que é encaminhar o processo
    para lá. Abrir exceção por papel criaria política de acesso paralela.

    Processo sem `id_local_atual` (legado, ou aberto antes do primeiro
    encaminhamento) não tem setor contra o que conferir, e aí a regra não se
    aplica — barrar seria impedir designação em processo recém-aberto, que é
    exatamente quando ela é mais útil.

    Não cria movimentação. Designar não é tramitar: o processo não muda de
    lugar e a linha do tempo de tramitação continuaria dizendo a verdade sem
    isto. O registro vai para `audit_log`, que é onde moram os atos que não são
    movimentação.
    """
    processo = await _get_processo(db, processo_id, tenant_id)

    anterior = processo.id_usuario_responsavel
    if anterior == id_usuario:
        # Idempotente: reatribuir a mesma pessoa não gera entrada de auditoria
        # nem toca a linha. Sem isto, um duplo clique vira duas entradas.
        return processo

    if id_usuario is not None:
        alvo = (
            await db.execute(
                select(Usuario).where(
                    Usuario.id == id_usuario,
                    Usuario.tenant_id == tenant_id,
                    Usuario.excluido.is_(False),
                )
            )
        ).scalar_one_or_none()
        # Same-tenant explícito: a FK do Postgres aponta para `utils.usuario` e
        # NÃO filtra por tenant. Sem esta checagem daria para atribuir um
        # processo a um usuário de outra prefeitura informando o id dele.
        if alvo is None:
            raise AcaoError("Usuário não encontrado neste tenant")
        if processo.id_local_atual is not None and not await _lotado_em(
            db,
            id_usuario=alvo.id,
            id_unidade=processo.id_local_atual,
            tenant_id=tenant_id,
        ):
            raise AcaoError(
                "O responsável precisa estar lotado na unidade onde o processo "
                "está. Para designar alguém de outro setor, encaminhe o "
                "processo para lá."
            )

    processo.id_usuario_responsavel = id_usuario

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.responsavel_atribuido"
        if id_usuario is not None
        else "processo.responsavel_removido",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_usuario_responsavel_anterior": anterior,
            "id_usuario_responsavel": id_usuario,
        },
    )

    await db.commit()
    await db.refresh(processo)
    return processo


async def arquivar(
    db: AsyncSession,
    processo_id: int,
    payload: ArquivarRequest,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
) -> Arquivamento:
    """Encerra o processo por arquivamento. Fatia F4.

    Por que isto faltava, e o que destrava
    --------------------------------------
    O lado da LEITURA já estava inteiro e em produção; o da escrita nunca
    existiu. Seis lugares de `services/dashboard.py` contam arquivados,
    `services/cidadao_processos.py` diz "concluído" ao cidadão e
    `services/processos.py` deriva `data_conclusao` — todos por
    `Movimentacao.id_arquivamento IS NOT NULL`, que nenhum caminho preenchia.

    Consequência medida em 2026-09-16: 0 linhas em `protocolos.arquivamento`, o
    KPI "arquivados" zerado **por construção**, o "tempo médio de conclusão"
    sempre nulo, e os status `concluido_no_prazo`/`concluido_atrasado` de
    `PrazoInfo` inalcançáveis. A F1 (permanência) só consegue fechar um
    processo — `em_curso=false` — depois disto existir.

    O formato gravado aqui é exatamente o que aqueles seis leitores esperam:
    uma `Movimentacao` com `id_acao=ARQUIVAMENTO` e `id_arquivamento` apontando
    para a linha nova. Nada nos leitores muda.

    O que NÃO faz
    -------------
    **Não mexe em `processo.ativo`.** Nada no app escreve esse campo (as 3
    linhas `false` no banco vêm de seed/legado), e o filtro `apenas_ativos` da
    lista o consulta. Acoplá-lo ao arquivamento mudaria em silêncio o que as
    listas existentes mostram, apoiado numa suposição sobre o que `ativo`
    significa. É pergunta de negócio, não detalhe de implementação.

    **Não desarquiva** — isso é `desarquivar` (SI-60), que desativa a
    movimentação gravada aqui em vez de excluí-la.
    """
    processo = await _get_processo(db, processo_id, tenant_id)

    # SI-16: rascunho não se arquiva — ainda não é processo valendo. O destino
    # dele é ser aberto ou excluído (`services/rascunho_processo.py`).
    # Arquivá-lo criava um "concluído" sem número nas métricas do painel.
    if processo.situacao == "rascunho":
        raise AcaoError(
            "Rascunho não pode ser arquivado. Abra o processo ou exclua o rascunho."
        )

    if await _esta_arquivado(db, processo_id, tenant_id):
        # Não é idempotente de propósito: arquivar duas vezes criaria dois
        # eventos de conclusão, e o "tempo médio de conclusão" do dashboard
        # passaria a contar o mesmo processo duas vezes com datas diferentes.
        # Só o arquivamento EM VIGOR conta: processo desarquivado (SI-60)
        # pode ser arquivado de novo.
        raise AcaoError("Processo já está arquivado")

    # SI-60 — processo em trânsito não se arquiva. Só a tela barrava; pela API
    # o processo ficava "arquivado" e com um encaminhamento esperando
    # recebimento em outra unidade, que ainda poderia recebê-lo.
    if await _encaminhamento_pendente(db, processo_id, tenant_id) is not None:
        raise AcaoError(
            "Processo em trânsito não pode ser arquivado. Cancele o "
            "encaminhamento ou aguarde o recebimento."
        )

    from .workflow_integration import validar_acao_strict

    ok, bloqueio = await validar_acao_strict(db, processo, acao="arquivar")
    if not ok and not (is_super_usuario and payload.override_motivo):
        raise WorkflowStrictBlock(
            bloqueio or "Workflow strict bloqueou o arquivamento."
        )

    acao = await _get_acao(db, "ARQUIVAMENTO")
    status_id = (
        await db.execute(
            select(StatusArquivamento.id).where(
                StatusArquivamento.ativo.is_(True),
                StatusArquivamento.excluido.is_(False),
            ).order_by(StatusArquivamento.id).limit(1)
        )
    ).scalar_one_or_none()
    if status_id is None:
        # Catálogo global garantido pelo `seed_bootstrap`. Mensagem explícita
        # porque a alternativa é um `IntegrityError` cru de FK, que não diz o
        # que fazer.
        raise AcaoError(
            "Catálogo `protocolos.status_arquivamento` vazio — rode "
            "`python -m app.cli.seed_bootstrap`"
        )

    now = datetime.now()

    arquivamento = Arquivamento(
        tenant_id=tenant_id,
        id_status_arquivamento=status_id,
        motivo=payload.motivo,
        local=payload.local,
        estante=payload.estante,
        prateleira=payload.prateleira,
        caixa=payload.caixa,
        pasta=payload.pasta,
        permanente=payload.permanente,
        id_usuario=usuario_id,
        ativo=True,
        excluido=False,
    )
    db.add(arquivamento)
    await db.flush()

    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_responsavel=processo.id_local_atual
        or processo.id_unidade_proprietaria,
        id_acao=acao.id,
        id_usuario=usuario_id,
        id_arquivamento=arquivamento.id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    arquivamento.movimentacao_id = movimentacao.id
    processo.id_ultima_movimentacao = movimentacao.id

    if payload.observacao:
        db.add(
            Despacho(
                tenant_id=tenant_id,
                id_processo=processo_id,
                despacho=payload.observacao,
                id_usuario=usuario_id,
                id_movimentacao=movimentacao.id,
                ativo=True,
                excluido=False,
            )
        )

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.arquivado",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_arquivamento": arquivamento.id,
            "motivo": payload.motivo,
            "permanente": payload.permanente,
            "override_motivo": payload.override_motivo,
        },
    )

    await db.commit()
    await db.refresh(arquivamento)
    return arquivamento


async def desarquivar(
    db: AsyncSession,
    processo_id: int,
    payload: DesarquivarRequest,
    *,
    tenant_id: int,
    usuario_id: int,
) -> Movimentacao:
    """Reabre um processo arquivado. SI-60, RF-01 do documento "GEDPub –
    Requisitos de evolução v1.0".

    O que fica no histórico
    -----------------------
    Nada é apagado. A movimentação do arquivamento e a linha de
    `protocolos.arquivamento` passam a `ativo=false` — "arquivamento
    desfeito" —, e entra uma movimentação nova, `DESARQUIVAMENTO`, com a
    justificativa como despacho. A linha do tempo não filtra `ativo`, então
    mostra as duas. Os leitores que decidem "está arquivado / foi concluído"
    (caixas, lista, detalhe, dashboard, relatórios, portal do cidadão) filtram
    `ativo`, e por isso deixam de ver o processo como encerrado.

    Desativar, e não excluir: aqueles leitores nunca olharam `excluido`, e
    vários já olhavam `ativo`.

    Para onde o processo volta
    --------------------------
    Para a unidade onde foi arquivado. `arquivar` não muda `id_local_atual`,
    então ele já está lá: é só a movimentação nova que precisa dizer onde. O
    status `recebido` da ação faz `services/permanencia.py` voltar a contar o
    tempo como análise naquela unidade.

    O prazo reinicia
    ----------------
    Decisão do PO em 22/11/2026: o prazo do serviço volta a contar do zero a
    partir do desarquivamento (`processo.data_reinicio_prazo`, 0139). A data
    de abertura fica intacta.

    Duplo clique
    ------------
    O arquivamento em vigor é lido com `FOR UPDATE`: a segunda requisição
    espera a primeira, relê a linha já com `ativo=false` e cai em "não está
    arquivado". Sem a trava, as duas passariam pela checagem e o histórico
    ganharia dois desarquivamentos.

    Quem pode
    ---------
    A transação `processo_desarquivar` (no router). Não há exigência de
    lotação: processo arquivado não está na mesa de ninguém, e é o arquivo
    quem costuma reabri-lo.
    """
    processo = await _get_processo(db, processo_id, tenant_id)

    mov_arq = (
        await db.execute(
            _arquivamento_em_vigor(processo_id, tenant_id).with_for_update()
        )
    ).scalar_one_or_none()
    if mov_arq is None:
        raise AcaoError("Processo não está arquivado")

    from .workflow_integration import bloqueio_desarquivar

    motivo_bloqueio = await bloqueio_desarquivar(db, processo)
    if motivo_bloqueio:
        raise WorkflowStrictBlock(motivo_bloqueio)

    acao = await _get_acao(db, "DESARQUIVAMENTO")
    now = datetime.now()

    mov_arq.ativo = False
    arquivamento = (
        await db.execute(
            select(Arquivamento).where(
                Arquivamento.id == mov_arq.id_arquivamento,
                Arquivamento.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if arquivamento is not None:
        arquivamento.ativo = False

    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_responsavel=mov_arq.id_unidade_responsavel
        or processo.id_local_atual
        or processo.id_unidade_proprietaria,
        id_acao=acao.id,
        id_usuario=usuario_id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    db.add(
        Despacho(
            tenant_id=tenant_id,
            id_processo=processo_id,
            despacho=payload.justificativa,
            id_usuario=usuario_id,
            id_movimentacao=movimentacao.id,
            ativo=True,
            excluido=False,
        )
    )

    processo.id_ultima_movimentacao = movimentacao.id
    processo.data_reinicio_prazo = now

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.desarquivado",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_arquivamento": mov_arq.id_arquivamento,
            "id_movimentacao_arquivamento": mov_arq.id,
            "id_movimentacao": movimentacao.id,
            "justificativa": payload.justificativa,
        },
    )

    await db.commit()
    await db.refresh(movimentacao)
    return movimentacao


# ---------------------------------------------------------------------------
# SI-61 — cancelar recebimento feito por engano (RF-02)
# ---------------------------------------------------------------------------

# Registros de auditoria que NÃO são ato sobre o processo: tentativa que
# falhou e conferência pública de assinatura (leitura). Sem esta lista,
# alguém validar um documento no portal travaria o cancelamento.
_AUDITORIA_QUE_NAO_E_ATO = frozenset({
    "assinatura.tentativa_falha",
    "assinatura.validada",
    "assinatura.validada_publica",
    "assinatura.validacao_publica_negada",
})


def _descreve_ato(acao: str) -> str:
    if acao.startswith("minuta."):
        return "documento redigido"
    if acao.startswith("assinatura."):
        return "assinatura"
    if acao.startswith("processo.responsavel_"):
        return "designação de responsável"
    if acao in ("processo.apensado", "processo.desapensado"):
        return "apensamento"
    if acao == "processo.classificado_sigilo":
        return "mudança de sigilo"
    if acao == "processo.anexo_desentranhado":
        return "desentranhamento de documento"
    if acao == "processo.anexo_nova_versao":
        return "versão nova de documento"
    if acao.startswith("processo.volume_"):
        return "mudança de volume"
    return f"outro ato ({acao})"


async def _ultimo_recebimento(
    db: AsyncSession, processo_id: int, tenant_id: int, *, travar: bool = False
) -> tuple[Encaminhamento, Movimentacao] | None:
    """O encaminhamento recebido mais recente e a movimentação do recebimento
    dele, ainda ativa. `None` se o processo nunca foi recebido, ou se o último
    recebimento já foi cancelado e não houve outro.

    `travar` põe `FOR UPDATE` no encaminhamento: dois cliques em "cancelar
    recebimento" ficam em fila, e o segundo já encontra `recebido=false`.
    """
    stmt = (
        select(Encaminhamento)
        .where(
            Encaminhamento.id_processo == processo_id,
            Encaminhamento.tenant_id == tenant_id,
            Encaminhamento.excluido.is_(False),
            Encaminhamento.recebido.is_(True),
            Encaminhamento.cancelado.is_(False),
        )
        .order_by(Encaminhamento.id.desc())
        .limit(1)
    )
    if travar:
        stmt = stmt.with_for_update()
    enc = (await db.execute(stmt)).scalar_one_or_none()
    if enc is None:
        return None
    mov = (
        await db.execute(
            select(Movimentacao)
            .join(Acao, Acao.id == Movimentacao.id_acao)
            .where(
                Movimentacao.id_processo == processo_id,
                Movimentacao.tenant_id == tenant_id,
                Movimentacao.id_encaminhamento == enc.id,
                Movimentacao.excluido.is_(False),
                Movimentacao.ativo.is_(True),
                Acao.flag == "RECEBIMENTO",
            )
            .order_by(Movimentacao.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if mov is None:
        return None
    return enc, mov


async def motivo_bloqueio_cancelar_recebimento(
    db: AsyncSession,
    processo_id: int,
    tenant_id: int,
    receb: Movimentacao,
    enc: Encaminhamento,
) -> str | None:
    """Por que este recebimento NÃO pode mais ser cancelado — ou `None`.

    A regra do RF-02: só se nada aconteceu depois do recebimento. "Nada" é
    conferido em quatro lugares, porque nenhum sozinho enxerga tudo:

    1. **Movimentação posterior** — encaminhamento, arquivamento, despacho
       avulso (RF-03) e qualquer ato futuro que vire movimentação.
    2. **Despacho e documento anexado** — não têm data nem auditoria, mas se
       ligam à movimentação corrente do processo (`anexos.py` usa
       `id_ultima_movimentacao`). Ligado ao recebimento ou depois dele é
       posterior. Comparar por `id`, e não por relógio, é o que deixa isto
       imune a fuso.
    3. **Trilha de auditoria** — documento redigido, assinatura, responsável,
       apensamento, sigilo, volume. Também por `id`, contra o registro do
       próprio recebimento.
    4. **Workflow** — o recebimento pode ter disparado uma transição, e
       desfazê-lo deixaria o fluxo num estado que o processo não alcançou.

    O motivo vira a mensagem do 400 e o aviso ao lado do botão.
    """
    from ..models import AnexoProcesso, AuditLog, WorkflowInstance, WorkflowTransicaoLog

    depois = (
        await db.execute(
            select(Acao.acao)
            .join(Movimentacao, Movimentacao.id_acao == Acao.id)
            .where(
                Movimentacao.id_processo == processo_id,
                Movimentacao.tenant_id == tenant_id,
                Movimentacao.id > receb.id,
                Movimentacao.excluido.is_(False),
                Movimentacao.ativo.is_(True),
            )
            .order_by(Movimentacao.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if depois is not None:
        return (
            f"Depois do recebimento o processo já teve outra movimentação "
            f"({depois.lower()}). O recebimento não pode mais ser cancelado."
        )

    despacho = (
        await db.execute(
            select(Despacho.id).where(
                Despacho.id_processo == processo_id,
                Despacho.tenant_id == tenant_id,
                Despacho.excluido.is_(False),
                Despacho.id_movimentacao >= receb.id,
            ).limit(1)
        )
    ).scalar_one_or_none()
    if despacho is not None:
        return "Depois do recebimento o processo já recebeu despacho. O recebimento não pode mais ser cancelado."

    anexo = (
        await db.execute(
            select(AnexoProcesso.id).where(
                AnexoProcesso.id_processo == processo_id,
                AnexoProcesso.tenant_id == tenant_id,
                AnexoProcesso.excluido.is_(False),
                AnexoProcesso.id_movimentacao >= receb.id,
            ).limit(1)
        )
    ).scalar_one_or_none()
    if anexo is not None:
        return "Depois do recebimento o processo já recebeu documento. O recebimento não pode mais ser cancelado."

    do_processo = (
        (AuditLog.entidade == "processo") & (AuditLog.id_entidade == processo_id)
    ) | (AuditLog.payload["id_processo"].astext == str(processo_id))
    base = (
        await db.execute(
            select(AuditLog.id)
            .where(
                AuditLog.tenant_id == tenant_id,
                AuditLog.acao == "processo.recebido",
                AuditLog.entidade == "processo",
                AuditLog.id_entidade == processo_id,
                AuditLog.payload["id_encaminhamento"].astext == str(enc.id),
            )
            .order_by(AuditLog.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    posterior = (
        AuditLog.id > base
        if base is not None
        # Recebimento sem registro na trilha (anterior a ela): cai no relógio.
        else AuditLog.criado_em >= receb.data_hora_movimentacao
    )
    ato = (
        await db.execute(
            select(AuditLog.acao)
            .where(
                AuditLog.tenant_id == tenant_id,
                do_processo,
                posterior,
                AuditLog.acao.not_in(_AUDITORIA_QUE_NAO_E_ATO),
            )
            .order_by(AuditLog.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    if ato is not None:
        return (
            f"Depois do recebimento o processo já teve {_descreve_ato(ato)}. "
            "O recebimento não pode mais ser cancelado."
        )

    transicao = (
        await db.execute(
            select(WorkflowTransicaoLog.id)
            .join(
                WorkflowInstance,
                WorkflowInstance.id == WorkflowTransicaoLog.id_workflow_instance,
            )
            .where(
                WorkflowInstance.id_processo == processo_id,
                WorkflowInstance.tenant_id == tenant_id,
                WorkflowTransicaoLog.executada_em >= receb.data_hora_movimentacao,
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if transicao is not None:
        return (
            "O fluxo do processo já avançou com este recebimento. O recebimento "
            "não pode mais ser cancelado."
        )
    return None


async def situacao_cancelar_recebimento(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool,
) -> tuple[bool | None, str | None]:
    """O que o detalhe mostra a quem consulta: `(None, None)` se não há
    recebimento a desfazer; `(False, motivo)` se há e está bloqueado; `(True,
    None)` se pode. A permissão específica fica de fora — a tela usa `can`."""
    achado = await _ultimo_recebimento(db, processo_id, tenant_id)
    if achado is None:
        return None, None
    enc, receb = achado
    if await _esta_arquivado(db, processo_id, tenant_id):
        return None, None
    if not is_super_usuario and not await _lotado_em(
        db, id_usuario=usuario_id, id_unidade=enc.id_unidade_destino, tenant_id=tenant_id
    ):
        return None, None
    motivo = await motivo_bloqueio_cancelar_recebimento(
        db, processo_id, tenant_id, receb, enc)
    return (motivo is None), motivo


async def cancelar_recebimento(
    db: AsyncSession,
    processo_id: int,
    payload: CancelarRecebimentoRequest,
    *,
    tenant_id: int,
    usuario_id: int,
    is_super_usuario: bool = False,
) -> Encaminhamento:
    """Desfaz um "Receber" clicado por engano. SI-61, RF-02 do documento
    "GEDPub – Requisitos de evolução v1.0".

    Diferente de recusar: recusar é dizer "não é meu" ANTES de receber.
    Cancelar o recebimento devolve o processo a esse ponto — em trânsito,
    aguardando a unidade de destino —, e dali ela pode recusar, e o processo
    volta para quem enviou.

    O que muda e o que fica
    -----------------------
    - o encaminhamento volta a pendente (`recebido=false`,
      `data_hora_recebimento=None`). É o que todo predicado de "em trânsito"
      lê: caixas de entrada e saída, painel, relatórios;
    - a movimentação do recebimento passa a `ativo=false`, sem ser apagada:
      fica na linha do tempo, com quem recebeu e quando. A trilha de
      auditoria guarda também a data original;
    - entra uma movimentação nova, `CANCELAMENTO_RECEBIMENTO`, com a
      justificativa como despacho;
    - `id_local_atual` volta para a origem, que é onde o processo estava
      antes do recebimento (só o recebimento o move).

    Quem pode
    ---------
    A transação `processo_cancelar_recebimento` (no router) E ser lotado na
    unidade que recebeu: o engano é dela. Super-usuário passa, como em todo
    gate.

    Bloqueios: qualquer ato depois do recebimento
    (`motivo_bloqueio_cancelar_recebimento`) e processo arquivado.
    """
    processo = await _get_processo(db, processo_id, tenant_id)

    achado = await _ultimo_recebimento(db, processo_id, tenant_id, travar=True)
    if achado is None:
        raise AcaoError("Este processo não tem recebimento para cancelar")
    enc, receb = achado

    if await _esta_arquivado(db, processo_id, tenant_id):
        raise AcaoError(
            "Processo arquivado não pode ter o recebimento cancelado. Desarquive-o antes."
        )

    if not is_super_usuario and not await _lotado_em(
        db, id_usuario=usuario_id, id_unidade=enc.id_unidade_destino, tenant_id=tenant_id
    ):
        nome = (
            await db.execute(
                select(UnidadeTrabalho.unidade_trabalho).where(
                    UnidadeTrabalho.id == enc.id_unidade_destino
                )
            )
        ).scalar_one_or_none()
        raise NaoLotadoNoDestinoError(
            f"Só quem é lotado na unidade que recebeu ({nome or 'destino'}) pode "
            "cancelar este recebimento."
        )

    motivo = await motivo_bloqueio_cancelar_recebimento(
        db, processo_id, tenant_id, receb, enc)
    if motivo:
        raise AcaoError(motivo)

    acao = await _get_acao(db, "CANCELAMENTO_RECEBIMENTO")
    now = datetime.now()
    recebido_em = enc.data_hora_recebimento

    enc.recebido = False
    enc.data_hora_recebimento = None
    receb.ativo = False

    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo_id,
        id_unidade_responsavel=enc.id_unidade_destino,
        id_acao=acao.id,
        id_usuario=usuario_id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    db.add(
        Despacho(
            tenant_id=tenant_id,
            id_processo=processo_id,
            despacho=payload.justificativa,
            id_usuario=usuario_id,
            id_movimentacao=movimentacao.id,
            ativo=True,
            excluido=False,
        )
    )

    if enc.id_unidade_origem is not None:
        processo.id_local_atual = enc.id_unidade_origem
    processo.id_ultima_movimentacao = movimentacao.id

    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.recebimento_cancelado",
        entidade="processo",
        id_entidade=processo_id,
        payload={
            "id_encaminhamento": enc.id,
            "id_movimentacao_recebimento": receb.id,
            "id_movimentacao": movimentacao.id,
            "recebido_em": recebido_em.isoformat() if recebido_em else None,
            "id_unidade_origem": enc.id_unidade_origem,
            "id_unidade_destino": enc.id_unidade_destino,
            "justificativa": payload.justificativa,
        },
    )

    await db.commit()
    await db.refresh(enc)
    return enc


async def avisar_cancelamento_recebimento(
    db: AsyncSession,
    *,
    tenant_id: int,
    enc: Encaminhamento,
    numero_processo: str | None,
    usuario_id: int,
    justificativa: str,
) -> None:
    """Avisa quem enviou que o recebimento foi desfeito e o processo voltou a
    aguardar a unidade de destino. Mesmo contrato de `avisar_recusa`: roda
    DEPOIS do commit e nunca desfaz o cancelamento."""
    import logging

    from . import notificacoes
    from .notificacoes import Destinatario

    if enc.id_usuario == usuario_id:
        return  # quem cancelou é quem enviou: não há o que avisar
    try:
        await notificacoes.enviar(
            db,
            tenant_id=tenant_id,
            destinatarios=[Destinatario(id_usuario=enc.id_usuario)],
            canais=("in_app",),
            tipo="recebimento_cancelado",
            titulo="Recebimento cancelado",
            mensagem=(
                f"O recebimento do processo {numero_processo or f'#{enc.id_processo}'} "
                f"foi cancelado pela unidade de destino, e ele voltou a aguardar "
                f"recebimento: {justificativa}"
            )[:500],
            link_url=f"/m/protocolo/processos/{enc.id_processo}",
            payload={"id_processo": enc.id_processo, "id_encaminhamento": enc.id},
        )
    except Exception:  # noqa: BLE001 — notificação é cortesia
        await db.rollback()
        logging.getLogger(__name__).exception(
            "falha ao notificar cancelamento de recebimento do encaminhamento %s", enc.id
        )
