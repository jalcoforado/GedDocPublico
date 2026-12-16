"""Queries de processo com joins explícitos.

Trazer nomes (manifestante, assunto, unidade) numa única query evita o problema
de N+1 ao listar. Para a timeline usamos selects separados que rodam após o
detalhe — é mais simples e suficientemente rápido em escala normal de UI.

Fase 13a: todas as funções recebem `tenant_id` e filtram pelo escopo.
"""
from datetime import datetime

from sqlalchemy import and_, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..database import tenant_filter
from ..models import (
    Acao,
    Anexo,
    AnexoProcesso,
    AssinaturaAnexo,
    AvaliacaoDocumento,
    Assunto,
    Despacho,
    Encaminhamento,
    Manifestante,
    Minuta,
    Movimentacao,
    Prioridade,
    Processo,
    ProcessoFavorito,
    SolicitacaoAssinatura,
    TipoAnexo,
    TipoProcesso,
    UnidadeTrabalho,
    Usuario,
    UsuarioAssinatura,
)
from ..schemas.marcador import MarcadorMini
from ..schemas.processo import (
    AnexoNoProcesso,
    CaixaProcesso,
    AguardandoRetorno,
    CaixasContagem,
    CotaAnexacaoOut,
    OrdemProcesso,
    OrdenarProcesso,
    AnexoDoDespacho,
    DespachoOut,
    EscopoProcesso,
    EncaminhamentoOut,
    MovimentacaoItem,
    PermanenciaNo,
    PainelUnidade,
    PermanenciaProcesso,
    PrazoInfo,
    PrazosDaUnidade,
    ProcessoDetail,
    ProcessoListItem,
)
from . import cota_anexacao
from .sigilo import corresponsavel_ativo_sql, em_copia_sql, filtro_visivel, ids_lotacao
from .permanencia import No as NoDaLinha
from .permanencia import calcular as calcular_permanencia
from .prazos import calcular_prazo, inicio_do_prazo, prazo_da_caixa


# "Tempo na caixa": desde a última movimentação, ou desde a abertura quando o
# processo não tem nenhuma. `Processo.id_ultima_movimentacao` é mantido por
# abertura, encaminhar, receber e arquivar — por isso basta um JOIN, sem
# subconsulta por linha. Alias próprio: `Movimentacao` crua entra nos EXISTS
# de `_predicado_caixa`, correlacionada, e reusá-la aqui misturaria as duas.
_UltimaMov = aliased(Movimentacao, name="ultima_movimentacao")
_PARADO_DESDE = func.coalesce(
    _UltimaMov.data_hora_movimentacao, Processo.data_hora_abertura
)


# Prazo do encaminhamento VIGENTE: o mais recente que não foi cancelado, esteja
# pendente (processo em trânsito) ou recebido (processo na mesa de quem o
# recebeu). Encaminhamento cancelado não obriga ninguém.
#
# SI-63: o recebido ANTES do último desarquivamento também não. Desarquivar
# reinicia o prazo (decisão do PO, SI-60); o prazo daquele envio já tinha sido
# cumprido ou estourado antes do arquivamento, e sem este corte o processo
# reaberto aparecia "atrasado" na caixa no mesmo instante. Pendente não entra
# no corte: processo em trânsito não se arquiva, então todo envio pendente é
# posterior ao desarquivamento.
_PRAZO_ENCAMINHAMENTO = (
    select(Encaminhamento.data_prazo)
    .where(
        Encaminhamento.id_processo == Processo.id,
        Encaminhamento.tenant_id == Processo.tenant_id,
        Encaminhamento.excluido.is_(False),
        Encaminhamento.cancelado.is_(False),
        or_(
            Processo.data_reinicio_prazo.is_(None),
            Encaminhamento.data_hora_recebimento.is_(None),
            Encaminhamento.data_hora_recebimento > Processo.data_reinicio_prazo,
        ),
    )
    .order_by(Encaminhamento.id.desc())
    .limit(1)
    .correlate(Processo)
    .scalar_subquery()
)


def _base_select(
    tenant_id: int, *, usuario_id: int | None = None, lotacoes: list[int] | None = None
):
    LocalAtual = aliased(UnidadeTrabalho, name="local_atual")
    # F2 — alias próprio para o responsável: `Usuario` entra noutras junções
    # deste módulo, e reusar a entidade crua faria o SQLAlchemy colapsar as duas.
    Responsavel = aliased(Usuario, name="usuario_responsavel")
    # F5 — EXISTS correlacionado, não JOIN: um favorito é no máximo 1 linha
    # por (usuário, processo) — mas um JOIN exigiria essa garantia do lado do
    # banco pra não duplicar processo na listagem, e EXISTS não depende dela.
    favorito_expr = (
        select(ProcessoFavorito.id)
        .where(
            ProcessoFavorito.tenant_id == tenant_id,
            ProcessoFavorito.id_processo == Processo.id,
            ProcessoFavorito.id_usuario == usuario_id,
        )
        .exists()
        if usuario_id is not None
        else false()
    ).label("favorito")
    # SI-96 — selo "Em cópia": cópia ativa para a pessoa ou uma lotação dela.
    em_copia_expr = (
        em_copia_sql(id_usuario=usuario_id, ids_unidade=lotacoes or [])
        if usuario_id is not None
        else false()
    ).label("em_copia")
    stmt = (
        select(
            Processo,
            Assunto.assunto.label("assunto_nome"),
            TipoProcesso.tipo_processo.label("tipo_processo_nome"),
            Assunto.id_tipo_processo.label("id_tipo_processo"),
            Manifestante.nome.label("manifestante_nome"),
            Manifestante.cpf_cnpj.label("manifestante_cpf"),
            UnidadeTrabalho.unidade_trabalho.label("unidade_propr"),
            LocalAtual.unidade_trabalho.label("local_atual_nome"),
            Responsavel.nome.label("responsavel_nome"),
            favorito_expr,
            em_copia_expr,
            _PARADO_DESDE.label("parado_desde"),
            _PRAZO_ENCAMINHAMENTO.label("prazo_encaminhamento"),
            # Arquivado = há arquivamento EM VIGOR, o mesmo critério de
            # `_predicado_caixa`. Até o SI-60 isto lia "a última movimentação é
            # um arquivamento", que discordava das caixas assim que qualquer
            # ato entrasse depois do arquivamento.
            condicao_arquivado(tenant_id).label("arquivado"),
        )
        .join(Assunto, Assunto.id == Processo.id_assunto)
        .join(TipoProcesso, TipoProcesso.id == Assunto.id_tipo_processo, isouter=True)
        .join(Manifestante, Manifestante.id == Processo.id_manifestante)
        .join(
            UnidadeTrabalho,
            UnidadeTrabalho.id == Processo.id_unidade_proprietaria,
            isouter=True,
        )
        .join(LocalAtual, LocalAtual.id == Processo.id_local_atual, isouter=True)
        .join(
            _UltimaMov,
            and_(
                _UltimaMov.id == Processo.id_ultima_movimentacao,
                _UltimaMov.tenant_id == tenant_id,
            ),
            isouter=True,
        )
        .join(
            Responsavel,
            Responsavel.id == Processo.id_usuario_responsavel,
            isouter=True,
        )
        .where(Processo.excluido.is_(False))
    )
    return tenant_filter(stmt, Processo, tenant_id)


async def _marcadores_por_processo(
    db: AsyncSession, tenant_id: int, ids_processo: list[int]
) -> dict[int, list[MarcadorMini]]:
    """Uma consulta batelada pra N processos — evita N+1 na listagem."""
    if not ids_processo:
        return {}
    from ..models import Marcador, ProcessoMarcador

    rows = (
        await db.execute(
            select(ProcessoMarcador.id_processo, Marcador.id, Marcador.nome, Marcador.cor)
            .join(Marcador, Marcador.id == ProcessoMarcador.id_marcador)
            .where(
                ProcessoMarcador.tenant_id == tenant_id,
                ProcessoMarcador.id_processo.in_(ids_processo),
                Marcador.excluido.is_(False),
            )
            .order_by(Marcador.nome)
        )
    ).all()
    por_processo: dict[int, list[MarcadorMini]] = {}
    for id_processo, id_marcador, nome, cor in rows:
        por_processo.setdefault(id_processo, []).append(
            MarcadorMini(id=id_marcador, nome=nome, cor=cor)
        )
    return por_processo


def _ids_unidade_e_subordinadas(tenant_id: int, raiz: int):
    """Subselect com a unidade `raiz` e toda a sua descendência.

    `UNION`, e não `UNION ALL`, de propósito. `routers/unidades.py` impede criar
    ciclo novo ao reparentar, mas TOLERA ciclo pré-existente por decisão
    explícita ("Estrutura já tinha ciclo — aborta walk e aceita"). Com
    `UNION ALL`, uma unidade que seja ancestral de si mesma faria esta recursiva
    girar até estourar memória — derrubando a listagem inteira, não só o filtro.
    `UNION` deduplica a cada passo e por isso termina mesmo com ciclo.
    """
    raiz_cte = (
        select(UnidadeTrabalho.id)
        .where(
            UnidadeTrabalho.id == raiz,
            UnidadeTrabalho.tenant_id == tenant_id,
            UnidadeTrabalho.excluido.is_(False),
        )
        .cte(name="unidades_do_escopo", recursive=True)
    )
    filho = aliased(UnidadeTrabalho, name="unidade_filha")
    raiz_cte = raiz_cte.union(
        select(filho.id).where(
            filho.id_unidade_pai == raiz_cte.c.id,
            filho.tenant_id == tenant_id,
            filho.excluido.is_(False),
        )
    )
    return select(raiz_cte.c.id)


def condicao_encaminhamento_pendente(tenant_id: int):
    """Encaminhamento do processo ainda não recebido nem desfeito.

    `id_local_atual` só muda no recebimento (`acoes_processo.receber`), então
    é o encaminhamento, e não o local, que diz que o processo está em trânsito.
    Para usar dentro de `select(Encaminhamento...)`; correlaciona com
    `Processo`.
    """
    return and_(
        Encaminhamento.id_processo == Processo.id,
        Encaminhamento.tenant_id == tenant_id,
        Encaminhamento.excluido.is_(False),
        Encaminhamento.recebido.is_(False),
        Encaminhamento.cancelado.is_(False),
    )


def condicao_em_transito(tenant_id: int):
    """Condição sobre `Processo`: há encaminhamento pendente."""
    return select(Encaminhamento.id).where(condicao_encaminhamento_pendente(tenant_id)).exists()


def condicao_arquivado(tenant_id: int):
    """Condição sobre `Processo`: está arquivado AGORA.

    Há uma `Movimentacao` de arquivamento ATIVA — o critério de
    `acoes_processo.arquivar` e do dashboard. `Processo.ativo` não serve:
    nenhum caminho o escreve. Caixas de trabalho, lista e relatórios leem
    daqui — duas cópias divergiriam, e o relatório contaria arquivados que a
    caixa não mostra.

    Por que `ativo`: desde o SI-60 o processo pode ser desarquivado, e o
    desarquivamento DESATIVA a movimentação do arquivamento em vez de
    excluí-la. Ela continua na linha do tempo (que não filtra `ativo`), e
    deixa de contar como encerramento em todo leitor que filtra.
    """
    return (
        select(Movimentacao.id)
        .where(
            Movimentacao.id_processo == Processo.id,
            Movimentacao.tenant_id == tenant_id,
            Movimentacao.id_arquivamento.is_not(None),
            Movimentacao.excluido.is_(False),
            Movimentacao.ativo.is_(True),
        )
        .exists()
    )


def _predicado_caixa(
    caixa: CaixaProcesso,
    *,
    tenant_id: int,
    id_usuario: int | None,
    id_unidade: int | None,
):
    """Condição SQL, sobre `Processo`, de "está na caixa X de quem consulta".

    Fonte única das definições: a listagem filtra por ela e `contar_caixas`
    conta por ela. Duas cópias divergiriam, e o sintoma seria o contador da
    lateral dizer 18 e a lista abrir com 17.

    Contexto ausente devolve NADA, pelo mesmo motivo registrado no bloco de
    escopo de `list_processos`: `coluna == None` compila para `IS NULL`, e um
    usuário sem lotação veria na "entrada" tudo o que não tem destino.

    O que cada caixa lê, e por quê:

    - Encaminhamento PENDENTE é `recebido = false AND cancelado = false`. O
      `id_local_atual` só muda no recebimento (`acoes_processo.receber`), então
      é o encaminhamento, e não o local, que diz que o processo está em
      trânsito.
    - ARQUIVADO é `condicao_arquivado`: movimentação de arquivamento ATIVA
      (o desarquivamento do SI-60 a desativa). `Processo.ativo` não serve:
      nenhum caminho o escreve.
    """
    pendente = condicao_encaminhamento_pendente(tenant_id)
    em_transito = condicao_em_transito(tenant_id)
    arquivado = condicao_arquivado(tenant_id)

    if caixa in (
        CaixaProcesso.aguardando_assinatura,
        CaixaProcesso.enviado_para_assinatura,
    ):
        if id_usuario is None:
            return false()
        # Mesmas condições de `assinaturas.listar_minhas_pendentes`: documento
        # ainda não assinado, em solicitação viva. Muda só de QUEM é a ponta —
        # quem assina (aguardando) ou quem pediu (enviado).
        de_quem = (
            UsuarioAssinatura.id_assinante == id_usuario
            if caixa is CaixaProcesso.aguardando_assinatura
            else SolicitacaoAssinatura.id_solicitante == id_usuario
        )
        return (
            select(AssinaturaAnexo.id)
            .join(
                UsuarioAssinatura,
                UsuarioAssinatura.id == AssinaturaAnexo.id_usuario_assinatura,
            )
            .join(
                SolicitacaoAssinatura,
                SolicitacaoAssinatura.id == UsuarioAssinatura.id_solicitacao_assinatura,
            )
            .where(
                SolicitacaoAssinatura.id_processo == Processo.id,
                AssinaturaAnexo.tenant_id == tenant_id,
                AssinaturaAnexo.assinado.is_not(True),
                AssinaturaAnexo.excluido.is_(False),
                SolicitacaoAssinatura.cancelada.is_(False),
                SolicitacaoAssinatura.excluido.is_(False),
                de_quem,
            )
            .exists()
        )

    if id_unidade is None:
        return false()
    if caixa is CaixaProcesso.ciencia:
        # SI-97 — ofício circular para a unidade, ainda sem ciência. Não olha
        # o local nem o arquivamento: a circular é cópia, não tramitação.
        from ..models import ProcessoCorresponsavel as PC

        return (
            select(PC.id)
            .where(
                PC.id_processo == Processo.id,
                PC.tenant_id == tenant_id,
                PC.id_unidade == id_unidade,
                PC.circular.is_(True),
                PC.removido_em.is_(None),
                PC.ciencia_em.is_(None),
            )
            .exists()
        )
    if caixa is CaixaProcesso.entrada:
        return (
            select(Encaminhamento.id)
            .where(pendente, Encaminhamento.id_unidade_destino == id_unidade)
            .exists()
        )
    if caixa is CaixaProcesso.saida:
        return (
            select(Encaminhamento.id)
            .where(pendente, Encaminhamento.id_unidade_origem == id_unidade)
            .exists()
        )
    na_unidade = Processo.id_local_atual == id_unidade
    if caixa is CaixaProcesso.arquivados:
        return and_(na_unidade, arquivado)
    na_mesa = and_(na_unidade, ~em_transito, ~arquivado)
    if caixa is CaixaProcesso.recusados:
        # O ÚLTIMO encaminhamento do processo foi recusado, e saiu desta
        # unidade. "Último" é o que faz o reencaminhamento esvaziar a caixa: o
        # encaminhamento novo passa a ser o mais recente. Sem `~em_transito`
        # seria redundante, mas `~arquivado` não — processo recusado e depois
        # arquivado já teve a sua decisão.
        ultimo = (
            select(func.max(Encaminhamento.id))
            .where(
                Encaminhamento.id_processo == Processo.id,
                Encaminhamento.tenant_id == tenant_id,
                Encaminhamento.excluido.is_(False),
            )
            .correlate(Processo)
            .scalar_subquery()
        )
        recusado_na_origem = (
            select(Encaminhamento.id)
            .where(
                Encaminhamento.id == ultimo,
                Encaminhamento.recusado.is_(True),
                Encaminhamento.id_unidade_origem == id_unidade,
            )
            .exists()
        )
        return and_(~arquivado, recusado_na_origem)
    if caixa is CaixaProcesso.externos:
        return and_(na_mesa, Processo.externo.is_(True))
    return na_mesa  # analise


async def contar_caixas(
    db: AsyncSession,
    *,
    tenant_id: int,
    niveis_permitidos: list[str] | None = None,
    id_usuario_contexto: int | None = None,
    id_unidade_contexto: int | None = None,
) -> CaixasContagem:
    """Quantidade em cada caixa, numa consulta só (`count(*) FILTER`).

    Respeita o que a listagem respeita sem filtro nenhum — tenant, sigilo e a
    exclusão de rascunho —, para que o número da lateral seja o mesmo `total`
    que a lista devolve ao abrir a caixa.
    """
    colunas = [
        func.count()
        .filter(
            _predicado_caixa(
                caixa,
                tenant_id=tenant_id,
                id_usuario=id_usuario_contexto,
                id_unidade=id_unidade_contexto,
            )
        )
        .label(caixa.value)
        for caixa in CaixaProcesso
    ]
    stmt = (
        select(*colunas)
        .select_from(Processo)
        .where(Processo.excluido.is_(False), Processo.situacao != "rascunho")
    )
    stmt = tenant_filter(stmt, Processo, tenant_id)
    if niveis_permitidos is not None:
        stmt = stmt.where(filtro_visivel(niveis_permitidos))
    linha = (await db.execute(stmt)).one()
    return CaixasContagem(**{c.value: getattr(linha, c.value) for c in CaixaProcesso})


async def painel_unidade(
    db: AsyncSession,
    *,
    tenant_id: int,
    niveis_permitidos: list[str] | None = None,
    id_usuario_contexto: int | None = None,
    id_unidade_contexto: int | None = None,
) -> PainelUnidade:
    """Os números do painel de controle (tela inicial), no mesmo recorte das
    caixas: as definições vêm de `_predicado_caixa`, e o prazo de cada
    processo, de `prazo_da_caixa` — o mesmo que pinta a linha na caixa. Duas
    regras copiadas divergiriam, e o painel diria 5 vencidos com a caixa
    mostrando 4."""
    caixas = await contar_caixas(
        db, tenant_id=tenant_id, niveis_permitidos=niveis_permitidos,
        id_usuario_contexto=id_usuario_contexto, id_unidade_contexto=id_unidade_contexto,
    )
    contexto = {
        "tenant_id": tenant_id,
        "id_usuario": id_usuario_contexto,
        "id_unidade": id_unidade_contexto,
    }

    def _base(caixa: CaixaProcesso):
        stmt = (
            select(
                Processo.id,
                Processo.data_hora_abertura,
                Processo.data_reinicio_prazo,
                Processo.prazo_servico_dias_snapshot,
                Processo.id_usuario_responsavel,
                _PRAZO_ENCAMINHAMENTO.label("prazo_encaminhamento"),
            )
            .where(
                Processo.excluido.is_(False),
                Processo.situacao != "rascunho",
                _predicado_caixa(caixa, **contexto),
            )
        )
        stmt = tenant_filter(stmt, Processo, tenant_id)
        if niveis_permitidos is not None:
            stmt = stmt.where(filtro_visivel(niveis_permitidos))
        return stmt

    agora = datetime.now()
    prazos = PrazosDaUnidade()
    atribuidos = sem_responsavel = 0
    for r in (await db.execute(_base(CaixaProcesso.analise))).all():
        if r.id_usuario_responsavel is None:
            sem_responsavel += 1
        elif r.id_usuario_responsavel == id_usuario_contexto:
            atribuidos += 1
        # Na Análise nada está arquivado: o predicado já exclui.
        status = prazo_da_caixa(
            data_abertura=inicio_do_prazo(r.data_hora_abertura, r.data_reinicio_prazo),
            prazo_snapshot_dias=r.prazo_servico_dias_snapshot,
            prazo_encaminhamento=r.prazo_encaminhamento,
            arquivado=False,
            now=agora,
        ).status
        if status == "atrasado":
            prazos.vencidos += 1
        elif status == "vencendo":
            prazos.vencendo += 1
        elif status == "dentro_do_prazo":
            prazos.no_prazo += 1
        else:
            prazos.sem_prazo += 1

    retorno = AguardandoRetorno()
    for r in (await db.execute(_base(CaixaProcesso.saida))).all():
        retorno.total += 1
        if prazo_da_caixa(
            data_abertura=inicio_do_prazo(r.data_hora_abertura, r.data_reinicio_prazo),
            prazo_snapshot_dias=r.prazo_servico_dias_snapshot,
            prazo_encaminhamento=r.prazo_encaminhamento,
            arquivado=False,
            now=agora,
        ).status == "atrasado":
            retorno.atrasados += 1

    return PainelUnidade(
        caixas=caixas,
        atribuidos_a_mim=atribuidos,
        sem_responsavel=sem_responsavel,
        prazos=prazos,
        aguardando_retorno=retorno,
    )


async def list_processos(
    db: AsyncSession,
    *,
    tenant_id: int,
    page: int,
    page_size: int,
    q: str | None = None,
    id_assunto: int | None = None,
    id_manifestante: int | None = None,
    id_unidade: int | None = None,
    apenas_ativos: bool = False,
    desde: datetime | None = None,
    ate: datetime | None = None,
    niveis_permitidos: list[str] | None = None,
    escopo: EscopoProcesso | None = None,
    id_usuario_contexto: int | None = None,
    id_unidade_contexto: int | None = None,
    favoritos: bool = False,
    id_marcador: int | None = None,
    # E3 — None (default) exclui rascunho, mesmo espírito de apenas_raiz em
    # E2: oculto até pedir. "rascunho" só rascunhos. "todos" sem filtro.
    situacao: str | None = None,
    caixa: CaixaProcesso | None = None,
    ordem: OrdemProcesso = OrdemProcesso.recentes,
    ordenar: OrdenarProcesso | None = None,
    direcao: str = "asc",
) -> tuple[list[ProcessoListItem], int]:
    base = _base_select(
        tenant_id,
        usuario_id=id_usuario_contexto,
        lotacoes=(
            await ids_lotacao(db, tenant_id=tenant_id, id_usuario=id_usuario_contexto)
            if id_usuario_contexto is not None
            else None
        ),
    )

    # Caixa de trabalho. Soma-se a escopo e sigilo, como eles se somam entre
    # si: nenhum afrouxa o outro.
    if caixa is not None:
        base = base.where(
            _predicado_caixa(
                caixa,
                tenant_id=tenant_id,
                id_usuario=id_usuario_contexto,
                id_unidade=id_unidade_contexto,
            )
        )

    # Sigilo gradual — None = sem restrição (super-usuário); senão filtra pelos
    # níveis que a credencial do servidor alcança.
    if niveis_permitidos is not None:
        base = base.where(filtro_visivel(niveis_permitidos))

    # F2 — recorte por responsabilidade. Some-se ao filtro de sigilo, nunca o
    # substitui: escopo diz "o que é meu", sigilo diz "o que posso ver", e um
    # não afrouxa o outro.
    if escopo is not None:
        # Contexto ausente devolve NADA, nunca "tudo" nem "os com campo nulo".
        #
        # Não é zelo excessivo: `coluna == None` no SQLAlchemy compila para
        # `IS NULL`. Escrito ingenuamente, um usuário sem lotação pedindo
        # "minha unidade" receberia todos os processos SEM local, e pedindo
        # "meus" receberia todos os SEM responsável — em ambos os casos uma
        # lista cheia sob um rótulo que promete o contrário. Lista vazia é
        # errada de um jeito que a pessoa percebe na hora.
        if escopo is EscopoProcesso.meus:
            # SI-76 — "meus" = sou o responsável OU um corresponsável ativo.
            base = (
                base.where(
                    or_(
                        Processo.id_usuario_responsavel == id_usuario_contexto,
                        corresponsavel_ativo_sql(id_usuario_contexto),
                    )
                )
                if id_usuario_contexto is not None
                else base.where(false())
            )
        elif escopo is EscopoProcesso.unidade:
            # INCLUI os sem responsável: são justamente os que precisam de alguém.
            base = (
                base.where(Processo.id_local_atual == id_unidade_contexto)
                if id_unidade_contexto is not None
                else base.where(false())
            )
        elif escopo is EscopoProcesso.unidade_e_subordinadas:
            base = (
                base.where(
                    Processo.id_local_atual.in_(
                        _ids_unidade_e_subordinadas(tenant_id, id_unidade_contexto)
                    )
                )
                if id_unidade_contexto is not None
                else base.where(false())
            )

    if q:
        like = f"%{q.lower()}%"
        base = base.where(
            or_(
                func.lower(Processo.numero_processo).like(like),
                func.lower(Processo.numero_origem).like(like),
                func.lower(Manifestante.nome).like(like),
                func.lower(Manifestante.cpf_cnpj).like(like),
                func.lower(Assunto.assunto).like(like),
            )
        )
    if id_assunto:
        base = base.where(Processo.id_assunto == id_assunto)
    if id_manifestante:
        base = base.where(Processo.id_manifestante == id_manifestante)
    if id_unidade:
        base = base.where(
            or_(
                Processo.id_unidade_proprietaria == id_unidade,
                Processo.id_local_atual == id_unidade,
            )
        )
    if favoritos:
        # Sem usuário de contexto, "só favoritos" não tem o que responder —
        # NADA, nunca "tudo" (mesmo critério do bloco de escopo acima).
        base = (
            base.where(
                select(ProcessoFavorito.id)
                .where(
                    ProcessoFavorito.tenant_id == tenant_id,
                    ProcessoFavorito.id_processo == Processo.id,
                    ProcessoFavorito.id_usuario == id_usuario_contexto,
                )
                .exists()
            )
            if id_usuario_contexto is not None
            else base.where(false())
        )
    if id_marcador:
        from ..models import ProcessoMarcador

        base = base.where(
            select(ProcessoMarcador.id)
            .where(
                ProcessoMarcador.tenant_id == tenant_id,
                ProcessoMarcador.id_processo == Processo.id,
                ProcessoMarcador.id_marcador == id_marcador,
            )
            .exists()
        )
    if situacao is None:
        base = base.where(Processo.situacao != "rascunho")
    else:
        if situacao != "todos":
            base = base.where(Processo.situacao == situacao)
        # Rascunho é de quem o criou (SI-16): os dos outros não aparecem nem
        # em "Rascunhos" nem em "Todos". Sem usuário de contexto, nenhum.
        base = base.where(
            or_(
                Processo.situacao != "rascunho",
                Processo.id_usuario == id_usuario_contexto
                if id_usuario_contexto is not None
                else false(),
            )
        )
    if apenas_ativos:
        base = base.where(Processo.ativo.is_(True))
    if desde:
        base = base.where(Processo.data_hora_abertura >= desde)
    if ate:
        base = base.where(Processo.data_hora_abertura <= ate)

    count_stmt = select(func.count()).select_from(base.subquery())
    total = (await db.execute(count_stmt)).scalar_one()

    rows = (
        await db.execute(
            # `Processo.id` desempata: sem ele, linhas com a mesma data
            # trocariam de página entre uma consulta e outra.
            base.order_by(*_ordenacao(base, ordem, ordenar, direcao))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()

    items = [_row_to_list(r) for r in rows]
    marcadores_por_processo = await _marcadores_por_processo(
        db, tenant_id, [i.id for i in items]
    )
    for item in items:
        item.marcadores = marcadores_por_processo.get(item.id, [])
    return items, total


def _ordenacao(base, ordem: OrdemProcesso, ordenar: OrdenarProcesso | None, direcao: str):
    """ORDER BY da listagem. `Processo.id` desempata: sem ele, linhas com o
    mesmo valor trocariam de página entre uma consulta e outra.

    SI-19 — com `ordenar`, a coluna escolhida na tela. Vazio (rascunho sem
    número, processo sem responsável) vai para o fim nos dois sentidos: quem
    ordena por responsável quer ver nomes primeiro.
    """
    if ordenar is None:
        if ordem is OrdemProcesso.parados:
            return (_PARADO_DESDE.asc(), Processo.id.asc())
        return (Processo.data_hora_abertura.desc(), Processo.id.desc())
    # Colunas que só existem como rótulo do SELECT (aliases de `_base_select`).
    rotulo = base.selected_columns
    coluna = {
        OrdenarProcesso.numero: Processo.numero_processo,
        OrdenarProcesso.abertura: Processo.data_hora_abertura,
        OrdenarProcesso.manifestante: rotulo.manifestante_nome,
        OrdenarProcesso.assunto: rotulo.assunto_nome,
        OrdenarProcesso.local_atual: rotulo.local_atual_nome,
        OrdenarProcesso.responsavel: rotulo.responsavel_nome,
        OrdenarProcesso.parado: rotulo.parado_desde,
    }[ordenar]
    if direcao == "desc":
        return (coluna.desc().nulls_last(), Processo.id.desc())
    return (coluna.asc().nulls_last(), Processo.id.asc())


def _row_to_list(r) -> ProcessoListItem:
    p: Processo = r[0]
    # `datetime.now()` ingênuo, como o resto deste arquivo (ver `calcular_prazo`).
    prazo = prazo_da_caixa(
        data_abertura=inicio_do_prazo(p.data_hora_abertura, p.data_reinicio_prazo),
        prazo_snapshot_dias=p.prazo_servico_dias_snapshot,
        prazo_encaminhamento=r.prazo_encaminhamento,
        arquivado=bool(r.arquivado),
        now=datetime.now(),
    )
    return ProcessoListItem(
        id=p.id,
        numero_processo=p.numero_processo,
        nup=p.nup,
        numero_origem=p.numero_origem,
        situacao=p.situacao,
        data_hora_abertura=p.data_hora_abertura,
        parado_desde=r.parado_desde,
        prazo_caixa_status=prazo.status,
        prazo_caixa_vence_em=prazo.vence_em,
        prazo_caixa_origem=prazo.origem,
        arquivado=bool(r.arquivado),
        ativo=p.ativo,
        publico=p.publico,
        nivel_sigilo=p.nivel_sigilo,
        externo=p.externo,
        canal_entrada=p.canal_entrada,
        assunto=r.assunto_nome,
        tipo_processo=r.tipo_processo_nome,
        manifestante=r.manifestante_nome,
        manifestante_cpf_cnpj=r.manifestante_cpf,
        unidade_proprietaria=r.unidade_propr,
        local_atual=r.local_atual_nome,
        id_usuario_responsavel=p.id_usuario_responsavel,
        responsavel=r.responsavel_nome,
        favorito=bool(r.favorito),
        # O select do portal do cidadão não tem a coluna (e nunca está em cópia).
        em_copia=bool(getattr(r, "em_copia", False)),
    )


async def _competencia_no_pendente(
    db: AsyncSession, processo_id: int, *, tenant_id: int, usuario_id: int | None,
) -> tuple[bool | None, bool | None]:
    """Quem consulta pode receber/recusar e cancelar o encaminhamento pendente?
    `(None, None)` sem pendente ou sem usuário."""
    if usuario_id is None:
        return None, None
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
            .limit(1)
        )
    ).scalar_one_or_none()
    if enc is None:
        return None, None
    from .acoes_processo import pode_decidir_encaminhamento
    from .permissoes import load_permissions

    perms = await load_permissions(db, usuario_id, tenant_id=tenant_id)
    return await pode_decidir_encaminhamento(
        db, enc, usuario_id=usuario_id, tenant_id=tenant_id,
        is_super_usuario=perms.is_super_usuario,
    )


async def get_processo_detail(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    niveis_permitidos: list[str] | None = None,
    usuario_id: int | None = None,
) -> ProcessoDetail | None:
    stmt = _base_select(
        tenant_id,
        usuario_id=usuario_id,
        lotacoes=(
            await ids_lotacao(db, tenant_id=tenant_id, id_usuario=usuario_id)
            if usuario_id is not None
            else None
        ),
    ).where(Processo.id == processo_id)
    # Sigilo gradual — fora dos níveis acessíveis retorna None (404), sem
    # vazar a existência do processo sigiloso.
    if niveis_permitidos is not None:
        stmt = stmt.where(filtro_visivel(niveis_permitidos))
    # Rascunho de outra pessoa também é 404 (SI-16), inclusive para
    # super-usuário — mesma regra de `sigilo.assert_acesso_processo`.
    stmt = stmt.where(
        or_(
            Processo.situacao != "rascunho",
            Processo.id_usuario == usuario_id if usuario_id is not None else false(),
        )
    )
    row = (await db.execute(stmt)).first()
    if row is None:
        return None
    p: Processo = row[0]
    base_item = _row_to_list(row)
    base_item.marcadores = (
        await _marcadores_por_processo(db, tenant_id, [processo_id])
    ).get(processo_id, [])
    movimentacoes, permanencia = await _load_movimentacoes(db, processo_id, tenant_id)
    anexos = await _load_anexos(db, processo_id, tenant_id)
    cota = CotaAnexacaoOut(
        usado_bytes=await cota_anexacao.usado_bytes(db, processo_id, tenant_id),
        limite_bytes=cota_anexacao.limite_bytes(p.nivel_sigilo),
        nivel_sigilo=p.nivel_sigilo,
    )

    # PR 5b — bloco prazo end-to-end. `data_conclusao` = data da última
    # Movimentacao ativa com id_arquivamento NOT NULL.
    data_conclusao = (
        await db.execute(
            select(Movimentacao.data_hora_movimentacao)
            .where(
                Movimentacao.id_processo == processo_id,
                Movimentacao.tenant_id == tenant_id,
                Movimentacao.excluido.is_(False),
                Movimentacao.ativo.is_(True),
                Movimentacao.id_arquivamento.is_not(None),
            )
            .order_by(Movimentacao.data_hora_movimentacao.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    calc = calcular_prazo(
        data_abertura=inicio_do_prazo(p.data_hora_abertura, p.data_reinicio_prazo),
        prazo_snapshot_dias=p.prazo_servico_dias_snapshot,
        data_conclusao=data_conclusao,
        now=datetime.now(),
    )
    prazo = PrazoInfo(
        status=calc.status,
        prazo_servico_dias_snapshot=calc.prazo_servico_dias_snapshot,
        prazo_previsto_em=calc.prazo_previsto_em,
        dias_restantes=calc.dias_restantes,
        dias_atraso=calc.dias_atraso,
        concluido_em=calc.concluido_em,
        origem="servico" if calc.prazo_servico_dias_snapshot is not None else None,
    )

    pode_receber, pode_cancelar = await _competencia_no_pendente(
        db, processo_id, tenant_id=tenant_id, usuario_id=usuario_id)

    # SI-61 — o último recebimento pode ser desfeito por quem consulta?
    pode_cancelar_receb: bool | None = None
    motivo_cancelar_receb: str | None = None
    if usuario_id is not None:
        from .acoes_processo import situacao_cancelar_recebimento
        from .permissoes import load_permissions

        perms = await load_permissions(db, usuario_id, tenant_id=tenant_id)
        pode_cancelar_receb, motivo_cancelar_receb = await situacao_cancelar_recebimento(
            db, processo_id, tenant_id=tenant_id, usuario_id=usuario_id,
            is_super_usuario=perms.is_super_usuario,
        )

    from .documentos_obrigatorios import pendentes_do_processo

    documentos_pendentes = await pendentes_do_processo(
        db,
        processo_id=processo_id,
        id_assunto=p.id_assunto,
        id_tipo_processo=row.id_tipo_processo,
        tenant_id=tenant_id,
    )

    return ProcessoDetail(
        **base_item.model_dump(),
        pode_receber_encaminhamento=pode_receber,
        pode_cancelar_encaminhamento=pode_cancelar,
        pode_cancelar_recebimento=pode_cancelar_receb,
        motivo_cancelar_recebimento=motivo_cancelar_receb,
        id_assunto=p.id_assunto,
        id_tipo_processo=row.id_tipo_processo,
        id_manifestante=p.id_manifestante,
        id_unidade_proprietaria=p.id_unidade_proprietaria,
        observacao=p.observacao,
        corpo=p.corpo,
        virtual=p.virtual,
        migrado=p.migrado,
        id_processo_pai=p.id_processo_pai,
        sigilo_fundamento_legal=p.sigilo_fundamento_legal,
        sigilo_autoridade=p.sigilo_autoridade,
        sigilo_prazo_anos=p.sigilo_prazo_anos,
        sigilo_data_classificacao=p.sigilo_data_classificacao,
        sigilo_data_desclassificacao=p.sigilo_data_desclassificacao,
        movimentacoes=movimentacoes,
        anexos=anexos,
        prazo=prazo,
        permanencia=permanencia,
        cota_anexacao=cota,
        documentos_obrigatorios_pendentes=documentos_pendentes,
    )


async def _load_movimentacoes(
    db: AsyncSession, processo_id: int, tenant_id: int
) -> tuple[list[MovimentacaoItem], PermanenciaProcesso]:
    """Timeline do processo e a permanência agregada.

    Devolve as duas juntas porque saem da MESMA consulta: a permanência de um
    nó é a distância até o nó seguinte, então calculá-la exige a lista inteira.
    Uma segunda função que recarregasse as movimentações para somar tempos
    pagaria a consulta duas vezes e poderia divergir da timeline exibida.
    """
    UnidadeResp = aliased(UnidadeTrabalho, name="u_resp")
    stmt = (
        select(Movimentacao, Acao, UnidadeResp, Usuario)
        .join(Acao, Acao.id == Movimentacao.id_acao)
        .join(UnidadeResp, UnidadeResp.id == Movimentacao.id_unidade_responsavel, isouter=True)
        .join(Usuario, Usuario.id == Movimentacao.id_usuario, isouter=True)
        .where(
            Movimentacao.id_processo == processo_id,
            Movimentacao.tenant_id == tenant_id,
            Movimentacao.excluido.is_(False),
        )
        .order_by(Movimentacao.data_hora_movimentacao.desc())
    )
    rows = (await db.execute(stmt)).all()
    mov_ids = [m.id for m, _, _, _ in rows]

    despachos: dict[int, Despacho] = {}
    if mov_ids:
        desp_rows = (
            await db.execute(
                select(Despacho).where(
                    Despacho.id_movimentacao.in_(mov_ids),
                    Despacho.tenant_id == tenant_id,
                    Despacho.excluido.is_(False),
                )
            )
        ).scalars().all()
        for d in desp_rows:
            despachos[d.id_movimentacao] = d

    encs: dict[int, tuple[Encaminhamento, UnidadeTrabalho | None, UnidadeTrabalho, Prioridade | None]] = {}
    if mov_ids:
        UOrig = aliased(UnidadeTrabalho, name="u_orig")
        UDest = aliased(UnidadeTrabalho, name="u_dest")
        enc_rows = (
            await db.execute(
                select(Encaminhamento, UOrig, UDest, Prioridade)
                .join(UOrig, UOrig.id == Encaminhamento.id_unidade_origem, isouter=True)
                .join(UDest, UDest.id == Encaminhamento.id_unidade_destino)
                .join(Prioridade, Prioridade.id == Encaminhamento.id_prioridade, isouter=True)
                .where(
                    Encaminhamento.id_movimentacao.in_(mov_ids),
                    Encaminhamento.tenant_id == tenant_id,
                    Encaminhamento.excluido.is_(False),
                )
            )
        ).all()
        for e, uo, ud, prio in enc_rows:
            encs[e.id_movimentacao] = (e, uo, ud, prio)

    # SI-62 — arquivos que acompanham o despacho: filhos do PDF dele
    # (`anexo_processo.id_anexo_principal`), não "anexos da movimentação" —
    # anexo enviado depois do despacho também cairia na movimentação dele.
    anexos_do_despacho: dict[int, list[AnexoDoDespacho]] = {}
    pdfs_de_despacho = {d.id_anexo for d in despachos.values() if d.id_anexo}
    if pdfs_de_despacho:
        filhos = (
            await db.execute(
                select(AnexoProcesso.id_anexo_principal, Anexo.id, Anexo.descricao)
                .join(Anexo, Anexo.id == AnexoProcesso.id_anexo)
                .where(
                    AnexoProcesso.id_processo == processo_id,
                    AnexoProcesso.tenant_id == tenant_id,
                    AnexoProcesso.id_anexo_principal.in_(pdfs_de_despacho),
                    AnexoProcesso.excluido.is_(False),
                    AnexoProcesso.desentranhado_em.is_(None),
                    Anexo.excluido.is_(False),
                    Anexo.ativo.is_(True),
                )
                .order_by(AnexoProcesso.ordem.nulls_last(), Anexo.id)
            )
        ).all()
        for principal, id_anexo, descricao in filhos:
            anexos_do_despacho.setdefault(principal, []).append(
                AnexoDoDespacho(id=id_anexo, descricao=descricao)
            )

    desp_user_ids = {d.id_usuario for d in despachos.values()}
    users_by_id: dict[int, str] = {}
    if desp_user_ids:
        urows = (
            await db.execute(
                select(Usuario.id, Usuario.nome).where(
                    Usuario.id.in_(desp_user_ids),
                    Usuario.tenant_id == tenant_id,
                )
            )
        ).all()
        users_by_id = {uid: nome for uid, nome in urows}

    # `datetime.now()` para casar com o resto deste arquivo (ver `calcular_prazo`
    # logo acima) e com `acoes_processo`, que carimba as movimentações. O
    # container roda em UTC, então hoje `now()` e `utcnow()` coincidem — o
    # comentário existe para o dia em que alguém definir `TZ`.
    permanencias, resumo = calcular_permanencia(
        [
            NoDaLinha(
                id=mov.id,
                momento=mov.data_hora_movimentacao,
                status_movimentacao=acao.status_movimentacao,
            )
            for mov, acao, _, _ in rows
        ],
        agora=datetime.now(),
    )

    items: list[MovimentacaoItem] = []
    for mov, acao, unidade, user in rows:
        desp_out: DespachoOut | None = None
        d = despachos.get(mov.id)
        if d:
            desp_out = DespachoOut(
                id=d.id,
                despacho=d.despacho,
                usuario=users_by_id.get(d.id_usuario),
                id_anexo=d.id_anexo,
                anexos=anexos_do_despacho.get(d.id_anexo, []) if d.id_anexo else [],
            )

        enc_out: EncaminhamentoOut | None = None
        e_tuple = encs.get(mov.id)
        if e_tuple:
            e, uo, ud, prio = e_tuple
            enc_out = EncaminhamentoOut(
                id=e.id,
                unidade_origem=uo.unidade_trabalho if uo else None,
                unidade_destino=ud.unidade_trabalho,
                prioridade=prio.prioridade if prio else None,
                quantidade_folhas=e.quantidade_folhas,
                data_prazo=e.data_prazo,
                recusado=e.recusado,
                data_hora_recusa=e.data_hora_recusa,
                motivo_recusa=e.motivo_recusa,
                recebido=e.recebido,
                data_hora_recebimento=e.data_hora_recebimento,
                cancelado=e.cancelado,
            )

        items.append(
            MovimentacaoItem(
                id=mov.id,
                data_hora_movimentacao=mov.data_hora_movimentacao,
                acao_flag=acao.flag,
                acao=acao.acao,
                status_acao=acao.status_acao,
                status_movimentacao=acao.status_movimentacao,
                unidade_responsavel=unidade.unidade_trabalho if unidade else None,
                usuario=user.nome if user else None,
                despacho=desp_out,
                encaminhamento=enc_out,
                permanencia=PermanenciaNo(
                    segundos=permanencias[mov.id].segundos,
                    natureza=permanencias[mov.id].natureza,
                    aberto=permanencias[mov.id].aberto,
                ),
            )
        )
    return items, PermanenciaProcesso(
        total_ativo_segundos=resumo.total_ativo_segundos,
        espera_segundos=resumo.espera_segundos,
        analise_segundos=resumo.analise_segundos,
        tramitacoes=resumo.tramitacoes,
        em_curso=resumo.em_curso,
    )


async def _load_anexos(
    db: AsyncSession, processo_id: int, tenant_id: int
) -> list[AnexoNoProcesso]:
    stmt = (
        select(Anexo, AnexoProcesso, TipoAnexo.tipo_anexo)
        .join(AnexoProcesso, AnexoProcesso.id_anexo == Anexo.id)
        .join(TipoAnexo, TipoAnexo.id == Anexo.id_tipo_anexo, isouter=True)
        .where(
            AnexoProcesso.id_processo == processo_id,
            AnexoProcesso.tenant_id == tenant_id,
            AnexoProcesso.excluido.is_(False),
            # Fase P6 — esconde anexos desentranhados da listagem do processo
            AnexoProcesso.desentranhado_em.is_(None),
            and_(Anexo.excluido.is_(False), Anexo.ativo.is_(True)),
        )
        .order_by(AnexoProcesso.ordem.nulls_last(), Anexo.id)
    )
    rows = (await db.execute(stmt)).all()

    # SI-72 — versões. A substituída fica na lista (mesmo número, mesmas
    # folhas); aqui só se descobre quem substituiu quem e quem aceita versão
    # nova. Mesmas regras de `anexos.motivo_sem_nova_versao`, em lote.
    ids = [a.id for a, _ap, _t in rows]
    substituto: dict[int, int] = {}
    de_minuta: set[int] = set()
    if ids:
        substituto = {
            anterior: novo
            for novo, anterior in (
                await db.execute(
                    select(Anexo.id, Anexo.id_anexo_anterior).where(
                        Anexo.id_anexo_anterior.in_(ids),
                        Anexo.tenant_id == tenant_id,
                        Anexo.excluido.is_(False),
                    )
                )
            ).all()
        }
        de_minuta = set(
            (
                await db.execute(
                    select(Minuta.id_anexo_final).where(
                        Minuta.id_anexo_final.in_(ids),
                        Minuta.tenant_id == tenant_id,
                        Minuta.excluido.is_(False),
                    )
                )
            ).scalars().all()
        )
    principais = {ap.id_anexo_principal for _a, ap, _t in rows if ap.id_anexo_principal}

    # SI-73 — avaliação mais recente de cada versão (o maior id vence).
    avaliacao: dict[int, str] = {}
    if ids:
        for id_anexo, resultado in (
            await db.execute(
                select(AvaliacaoDocumento.id_anexo, AvaliacaoDocumento.resultado)
                .where(
                    AvaliacaoDocumento.id_anexo.in_(ids),
                    AvaliacaoDocumento.tenant_id == tenant_id,
                )
                .order_by(AvaliacaoDocumento.id)
            )
        ).all():
            avaliacao[id_anexo] = resultado or "aguardando"

    # F8 — numeração cumulativa. `PAGINAS_CAPA` é a página fixa que
    # `pdf_capa.py` sempre gera (um `showPage()` só). Mesmo filtro de
    # "conta no PDF consolidado" que `pdf_montagem.py` usa (extensão .pdf);
    # anexo PDF sem `qtd_paginas` conhecido (upload que falhou o cálculo) não
    # avança o total — a estimativa fica pra trás do real nesse caso raro,
    # em vez de inventar um número.
    PAGINAS_CAPA = 1
    pagina_atual = PAGINAS_CAPA
    resultado: list[AnexoNoProcesso] = []
    for idx, (a, ap, tipo_anexo_nome) in enumerate(rows, start=1):
        pagina_processo = None
        eh_pdf = bool(a.e_doc) and a.e_doc.lower().endswith(".pdf")
        if eh_pdf and a.qtd_paginas:
            pagina_atual += a.qtd_paginas
            pagina_processo = pagina_atual
        resultado.append(
            AnexoNoProcesso(
                id=a.id,
                id_anexo_processo=ap.id,
                descricao=a.descricao,
                publico=a.publico,
                qtd_paginas=a.qtd_paginas,
                e_doc=a.e_doc,
                tipo_anexo=tipo_anexo_nome,
                ordem=ap.ordem,
                documento_numero=idx,
                pagina_processo=pagina_processo,
                id_anexo_principal=ap.id_anexo_principal,
                versao=a.versao or 1,
                id_anexo_anterior=a.id_anexo_anterior,
                id_anexo_substituto=substituto.get(a.id),
                motivo_versao=a.motivo_versao,
                aceita_nova_versao=(
                    a.id not in substituto
                    and not ap.anexo_herdado
                    and ap.id_anexo_principal is None
                    and a.id not in principais
                    and avaliacao.get(a.id) != "aguardando"
                ),
                redigido=a.id in de_minuta,
                avaliacao=avaliacao.get(a.id),
            )
        )
    return resultado
