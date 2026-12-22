"""Panorama da Visão geral — o que está parado, há quanto tempo, e o ritmo.

Esta tela já mostrava **quantidades** por etapa. As três séries daqui
respondem o que a contagem não responde:

1. **Valor parado por etapa.** Cinco despesas de R$ 2 mil e cinco de R$ 2
   milhões dão a mesma contagem e pedem urgências opostas.
2. **Envelhecimento.** Uma fila com 10 itens parados há 2 dias é saudável; a
   mesma fila com 10 itens parados há 40 dias é um problema — e as duas
   aparecem como "10" num cartão.
3. **Ritmo semanal.** Entradas contra autorizações: a fila cresce, encolhe ou
   está estável? Sem isso, o gestor não sabe se o acúmulo é pontual ou
   tendência.

"Parado desde" é a data da ÚLTIMA transição do débito
(`debito_historico.criado_em`), não `atualizado_em`: esta última muda com
qualquer edição de campo, e um ajuste de descrição faria uma despesa parada há
40 dias parecer recém-chegada.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import and_, func, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Debito, DebitoHistorico, Fornecedor, Parcela, UnidadeTrabalho
from ..schemas.pagamentos import (
    EnvelhecimentoItem, EtapaValorItem, FluxoSemanalItem, ItemEtapaPanorama,
    ItensEtapaPanoramaOut, PanoramaVisaoGeralOut, SecretariaFiltroItem,
)
from . import pagamentos_estados as est
from ..utils.relogio import FUSO_BRASILIA, hoje_brasilia, inicio_do_dia_utc

_ABERTAS = ("A_PAGAR", "LIBERADA")
_TEM_RESERVA = and_(Debito.situacao_tramitacao == est.AUTORIZADA,
                    Debito.situacao_pagamento.notin_((est.PAGA, est.CONCILIADA)))

# Etapas do rito, na ordem em que a despesa caminha.
_ETAPAS_DEBITO = [
    ("gestor", "Com o gestor", est.AGUARDANDO_GESTOR),
    ("validacao", "Em validação", est.AGUARDANDO_VALIDACAO),
    ("autoridade", "A autorizar", est.AGUARDANDO_AUTORIDADE),
]
# As duas últimas etapas são de PARCELA, não de débito: depois de autorizada,
# o que anda é a parcela.
_ETAPAS_PARCELA = [
    ("liberar", "A liberar", "A_PAGAR"),
    ("pagar", "Na tesouraria", "LIBERADA"),
]

# Faixas de envelhecimento, em dias. A última é aberta.
_FAIXAS = [(0, 3, "Até 3 dias"), (4, 7, "4 a 7 dias"), (8, 15, "8 a 15 dias"),
           (16, 30, "16 a 30 dias"), (31, None, "Mais de 30 dias")]

_SEMANAS = 8


def _utcnow() -> datetime:
    return datetime.utcnow()


def da_unidade(unidade: int | None):
    """Filtro por secretaria (SI-95): a unidade setorial de origem da despesa
    (`Debito.id_unidade`), a mesma régua do gráfico "por secretaria" dos
    Indicadores. `None` = todas. Pede `Debito` na consulta."""
    return true() if unidade is None else Debito.id_unidade == unidade


def _filtro_etapa_debito(tenant_id: int, situacao: str, unidade: int | None = None):
    """O que a barra de uma etapa de débito conta. Um lugar só: a contagem do
    gráfico e a lista do drill-down (SI-85) leem daqui, e por isso o total do
    modal bate com a barra por construção."""
    return and_(Debito.tenant_id == tenant_id, Debito.excluido.is_(False),
                Debito.situacao_tramitacao == situacao, da_unidade(unidade))


def _filtro_etapa_parcela(tenant_id: int, status: str, unidade: int | None = None):
    """Idem para as etapas de parcela. Pede o join com `Debito`."""
    return and_(Parcela.tenant_id == tenant_id, Parcela.excluido.is_(False),
                Parcela.status == status, Debito.excluido.is_(False), _TEM_RESERVA,
                da_unidade(unidade))


def _sq_parado_desde(tenant_id: int):
    """Subconsulta: a data da última transição de cada débito."""
    return (select(DebitoHistorico.id_debito,
                   func.max(DebitoHistorico.criado_em).label("parado_desde"))
            .where(DebitoHistorico.tenant_id == tenant_id)
            .group_by(DebitoHistorico.id_debito)).subquery()


def _stmt_em_curso(tenant_id: int, unidade: int | None = None):
    """As despesas que o "Há quanto tempo as despesas esperam?" conta, com a
    data da última transição. Um lugar só para o gráfico e para o drill-down
    de uma faixa (SI-85). O join com o histórico é INNER de propósito: é o
    que o gráfico sempre contou."""
    sq = _sq_parado_desde(tenant_id)
    em_curso = Debito.situacao_tramitacao.in_(
        (est.AGUARDANDO_GESTOR, est.AGUARDANDO_VALIDACAO, est.AGUARDANDO_AUTORIDADE))
    return (select(Debito, Fornecedor.nome, sq.c.parado_desde)
            .join(sq, sq.c.id_debito == Debito.id)
            .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
            .where(Debito.tenant_id == tenant_id, Debito.excluido.is_(False), em_curso,
                   da_unidade(unidade)))


def _dias_parado(agora: datetime, parado_desde: datetime) -> int:
    return max((agora - parado_desde).days, 0)


def _faixa(dias: int) -> int:
    """Índice da faixa de envelhecimento (a última é aberta)."""
    for i, (minimo, maximo, _r) in enumerate(_FAIXAS):
        if dias >= minimo and (maximo is None or dias <= maximo):
            return i
    return len(_FAIXAS) - 1


def _semana_de(coluna):
    """Segunda-feira da semana da data, como texto 'AAAA-MM-DD'.

    `coluna` guarda o instante em UTC sem fuso: converte para Brasília antes
    de truncar, senão o que entra domingo depois das 21h cai na semana
    seguinte (SI-101)."""
    local = func.timezone(FUSO_BRASILIA.key, func.timezone("UTC", coluna))
    return func.to_char(func.date_trunc("week", local), "YYYY-MM-DD")


def _filtro_entraram(tenant_id: int, unidade: int | None = None):
    """O que a coluna "Entraram" conta: despesas criadas (por semana)."""
    return and_(Debito.tenant_id == tenant_id, Debito.excluido.is_(False), da_unidade(unidade))


def _filtro_autorizadas(tenant_id: int, unidade: int | None = None):
    """O que a coluna "Autorizadas" conta: ATOS de autorização (histórico), na
    semana em que foram realizados — não despesas. Com secretaria, só os atos
    sobre despesas dela (subconsulta: a contagem não junta `Debito`)."""
    cond = [DebitoHistorico.tenant_id == tenant_id, DebitoHistorico.acao == "AUTORIZADO"]
    if unidade is not None:
        cond.append(DebitoHistorico.id_debito.in_(
            select(Debito.id).where(Debito.tenant_id == tenant_id, Debito.id_unidade == unidade)))
    return and_(*cond)


async def secretarias_com_despesa(db: AsyncSession, *,
                                  tenant_id: int) -> list[SecretariaFiltroItem]:
    """As opções do filtro por secretaria (SI-95): as unidades que são origem
    de pelo menos uma despesa não excluída, por nome. Unidade sem despesa
    nenhuma só zeraria o painel."""
    tem_despesa = select(Debito.id).where(
        Debito.tenant_id == tenant_id, Debito.excluido.is_(False),
        Debito.id_unidade == UnidadeTrabalho.id).exists()
    linhas = (await db.execute(
        select(UnidadeTrabalho.id, UnidadeTrabalho.sigla, UnidadeTrabalho.unidade_trabalho)
        .where(UnidadeTrabalho.tenant_id == tenant_id, tem_despesa)
        .order_by(UnidadeTrabalho.unidade_trabalho, UnidadeTrabalho.id))).all()
    return [SecretariaFiltroItem(id=i, sigla=s, nome=n) for i, s, n in linhas]


async def montar_panorama(db: AsyncSession, *, tenant_id: int,
                          unidade: int | None = None) -> PanoramaVisaoGeralOut:
    agora = _utcnow()
    hoje = hoje_brasilia()

    # ---------------------------------------------------- valor por etapa
    etapas: list[EtapaValorItem] = []
    for chave, rotulo, situacao in _ETAPAS_DEBITO:
        valor, qtd = (await db.execute(
            select(func.coalesce(func.sum(Debito.valor_total), 0), func.count(Debito.id))
            .where(_filtro_etapa_debito(tenant_id, situacao, unidade)))).one()
        etapas.append(EtapaValorItem(chave=chave, rotulo=rotulo,
                                     qtd=int(qtd), valor=Decimal(valor)))

    for chave, rotulo, status in _ETAPAS_PARCELA:
        valor, qtd = (await db.execute(
            select(func.coalesce(func.sum(Parcela.valor), 0), func.count(Parcela.id))
            .join(Debito, Debito.id == Parcela.id_debito)
            .where(_filtro_etapa_parcela(tenant_id, status, unidade)))).one()
        etapas.append(EtapaValorItem(chave=chave, rotulo=rotulo,
                                     qtd=int(qtd), valor=Decimal(valor)))

    # ------------------------------------------------------ envelhecimento
    linhas = (await db.execute(_stmt_em_curso(tenant_id, unidade))).all()
    baldes = [(0, Decimal("0")) for _ in _FAIXAS]
    mais_antigo_dias = 0
    for d, _nome, parado_desde in linhas:
        dias = _dias_parado(agora, parado_desde)
        mais_antigo_dias = max(mais_antigo_dias, dias)
        i = _faixa(dias)
        q, v = baldes[i]
        baldes[i] = (q + 1, v + (d.valor_total or Decimal("0")))
    envelhecimento = [EnvelhecimentoItem(faixa=r, qtd=baldes[i][0], valor=baldes[i][1])
                      for i, (_a, _b, r) in enumerate(_FAIXAS)]

    # -------------------------------------------------------- ritmo semanal
    inicio = hoje - timedelta(weeks=_SEMANAS - 1)
    inicio = inicio - timedelta(days=inicio.weekday())  # segunda-feira
    semana = _semana_de(Debito.criado_em)
    criados = dict((await db.execute(
        select(semana, func.count(Debito.id))
        .where(_filtro_entraram(tenant_id, unidade), Debito.criado_em >= inicio_do_dia_utc(inicio))
        .group_by(semana))).all())

    semana_h = _semana_de(DebitoHistorico.criado_em)
    autorizados = dict((await db.execute(
        select(semana_h, func.count(DebitoHistorico.id))
        .where(_filtro_autorizadas(tenant_id, unidade), DebitoHistorico.criado_em >= inicio_do_dia_utc(inicio))
        .group_by(semana_h))).all())

    fluxo: list[FluxoSemanalItem] = []
    for i in range(_SEMANAS):
        dia = inicio + timedelta(weeks=i)
        chave = dia.isoformat()
        fluxo.append(FluxoSemanalItem(
            semana=chave, rotulo=dia.strftime("%d/%m"),
            entraram=int(criados.get(chave, 0)),
            autorizadas=int(autorizados.get(chave, 0))))

    em_curso_qtd = sum(i.qtd for i in envelhecimento)
    return PanoramaVisaoGeralOut(
        etapas=etapas, envelhecimento=envelhecimento, fluxo_semanal=fluxo,
        em_curso_qtd=em_curso_qtd,
        em_curso_valor=sum((i.valor for i in envelhecimento), Decimal("0")),
        mais_antigo_dias=mais_antigo_dias, apurado_em=agora)


async def itens_da_etapa(db: AsyncSession, *, tenant_id: int, chave: str,
                         unidade: int | None = None) -> ItensEtapaPanoramaOut | None:
    """Os itens por trás de uma barra do "Despesas por etapa" (SI-85).

    Mesmo filtro da contagem (`_filtro_etapa_*`), então a soma dos itens é o
    número da barra. Nas etapas de parcela cada linha é uma PARCELA — é ela que
    a barra soma — e leva à despesa dona. `None` = chave desconhecida.
    """
    for c, rotulo, situacao in _ETAPAS_DEBITO:
        if c != chave:
            continue
        return ItensEtapaPanoramaOut(
            chave=c, rotulo=rotulo, tipo="debito",
            itens=await itens_de_debito(db, tenant_id=tenant_id,
                                        filtro=_filtro_etapa_debito(tenant_id, situacao, unidade)))

    for c, rotulo, status in _ETAPAS_PARCELA:
        if c != chave:
            continue
        return ItensEtapaPanoramaOut(
            chave=c, rotulo=rotulo, tipo="parcela",
            itens=await itens_de_parcela(db, tenant_id=tenant_id,
                                         filtro=_filtro_etapa_parcela(tenant_id, status, unidade)))
    return None


async def itens_de_debito(db: AsyncSession, *, tenant_id: int, filtro) -> list[ItemEtapaPanorama]:
    """Linhas de drill-down de DESPESA para um filtro sobre `Debito`, com a
    última movimentação. Urgentes primeiro, depois a mais antiga. Quem chama
    passa o MESMO filtro do número que o drill explica (SI-85)."""
    sq = _sq_parado_desde(tenant_id)
    linhas = (await db.execute(
        select(Debito, Fornecedor.nome, sq.c.parado_desde)
        .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
        .outerjoin(sq, sq.c.id_debito == Debito.id)
        .where(filtro)
        .order_by(Debito.urgente.desc(), Debito.criado_em, Debito.id))).all()
    return [
        ItemEtapaPanorama(
            id=d.id, id_debito=d.id, nome_fornecedor=nome, descricao=d.descricao,
            valor=d.valor_total, urgente=d.urgente, criado_em=d.criado_em,
            parado_desde=parado)
        for d, nome, parado in linhas]


async def itens_de_parcela(db: AsyncSession, *, tenant_id: int, filtro) -> list[ItemEtapaPanorama]:
    """Linhas de drill-down de PARCELA para um filtro sobre `Parcela` + `Debito`
    (o join já vem feito). Quem chama passa o MESMO filtro do número que o
    drill explica — etapa do panorama, comprometido da conta (SI-85)."""
    hoje = hoje_brasilia()
    qtd_parcelas = (select(func.count(Parcela.id))
                    .where(Parcela.tenant_id == tenant_id,
                           Parcela.id_debito == Debito.id,
                           Parcela.excluido.is_(False))
                    .correlate(Debito).scalar_subquery())
    linhas = (await db.execute(
        select(Parcela, Debito, Fornecedor.nome, qtd_parcelas)
        .join(Debito, Debito.id == Parcela.id_debito)
        .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
        .where(filtro)
        .order_by(Parcela.vencimento, Parcela.id))).all()
    return [
        ItemEtapaPanorama(
            id=p.id, id_debito=d.id, nome_fornecedor=nome, descricao=d.descricao,
            valor=p.valor, urgente=d.urgente, criado_em=d.criado_em,
            parcela_numero=p.numero, qtd_parcelas=int(qtd), vencimento=p.vencimento,
            vencida=p.vencimento < hoje)
        for p, d, nome, qtd in linhas]


async def itens_da_faixa(db: AsyncSession, *, tenant_id: int, indice: int,
                         unidade: int | None = None) -> ItensEtapaPanoramaOut | None:
    """As despesas de uma faixa do "Há quanto tempo as despesas esperam?"
    (SI-85): mesma consulta e mesma régua de faixa do gráfico (`_stmt_em_curso`,
    `_faixa`). A mais parada primeiro. `None` = faixa inexistente."""
    if not 0 <= indice < len(_FAIXAS):
        return None
    agora = _utcnow()
    linhas = [(d, nome, parado) for d, nome, parado
              in (await db.execute(_stmt_em_curso(tenant_id, unidade))).all()
              if _faixa(_dias_parado(agora, parado)) == indice]
    linhas.sort(key=lambda r: (r[2], r[0].id))
    return ItensEtapaPanoramaOut(
        chave=str(indice), rotulo=_FAIXAS[indice][2], tipo="debito", itens=[
            ItemEtapaPanorama(
                id=d.id, id_debito=d.id, nome_fornecedor=nome, descricao=d.descricao,
                valor=d.valor_total, urgente=d.urgente, criado_em=d.criado_em,
                parado_desde=parado)
            for d, nome, parado in linhas])


SERIES_FLUXO = ("entraram", "autorizadas")


async def itens_da_semana(db: AsyncSession, *, tenant_id: int, semana: date,
                          serie: str, unidade: int | None = None) -> ItensEtapaPanoramaOut | None:
    """Uma coluna do "A fila está crescendo ou encolhendo?" (SI-85).

    - `entraram`: as despesas criadas na semana;
    - `autorizadas`: os ATOS de autorização da semana (uma linha por ato, que
      é o que a coluna conta), com a data do ato.
    Mesmo filtro da contagem (`_filtro_entraram`, `_filtro_autorizadas`,
    `_semana_de`). `None` = série desconhecida.
    """
    chave = semana.isoformat()
    rotulo = semana.strftime("%d/%m")
    if serie == "entraram":
        linhas = (await db.execute(
            select(Debito, Fornecedor.nome)
            .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
            .where(_filtro_entraram(tenant_id, unidade), _semana_de(Debito.criado_em) == chave)
            .order_by(Debito.criado_em, Debito.id))).all()
        return ItensEtapaPanoramaOut(chave=f"{chave}:{serie}", rotulo=rotulo, tipo="debito", itens=[
            ItemEtapaPanorama(
                id=d.id, id_debito=d.id, nome_fornecedor=nome, descricao=d.descricao,
                valor=d.valor_total, urgente=d.urgente, criado_em=d.criado_em)
            for d, nome in linhas])
    if serie == "autorizadas":
        linhas = (await db.execute(
            select(DebitoHistorico, Debito, Fornecedor.nome)
            .join(Debito, Debito.id == DebitoHistorico.id_debito)
            .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
            .where(_filtro_autorizadas(tenant_id, unidade),
                   _semana_de(DebitoHistorico.criado_em) == chave)
            .order_by(DebitoHistorico.criado_em, DebitoHistorico.id))).all()
        return ItensEtapaPanoramaOut(chave=f"{chave}:{serie}", rotulo=rotulo, tipo="debito", itens=[
            ItemEtapaPanorama(
                id=h.id, id_debito=d.id, nome_fornecedor=nome, descricao=d.descricao,
                valor=d.valor_total, urgente=d.urgente, criado_em=d.criado_em,
                autorizado_em=h.criado_em)
            for h, d, nome in linhas])
    return None
