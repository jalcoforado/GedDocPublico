"""Os 4 cards grandes do topo da Visão geral da Despesa (SI-105).

Pedido do Ramom (17/12) para a tela do prefeito: o que tem nas contas, o que
já foi autorizado e ainda não saiu, o que sobra livre e o que espera a
autorização. Uma resposta só traz os quatro números E as linhas por trás de
cada um, e os números são a soma das linhas, então o card bate com o
"Ver detalhes" por construção.

As regras (decididas com o usuário em 2026-12-19):

- **Contas**: só as ativas, como os cartões de saldo dos Indicadores.
- **Autorizado e não pago**: as parcelas em aberto (A_PAGAR/LIBERADA) de
  despesas autorizadas, com o mesmo filtro do "Comprometido" (o cartão dos
  Indicadores e a coluna do Caixa). Uma linha por parcela.
- **Saldo não comprometido**: saldo − comprometido − bloqueado, ou seja, o
  "Disponível" do Caixa. O bloqueio entra para que o mesmo número não
  apareça com dois valores em telas diferentes.
- **Por fonte**: a despesa que aguarda autorização já tem fonte, mas ainda
  não tem conta pagadora. Por isso a comparação "o que aguarda passa do que
  está livre?" é feita por FONTE, somando o não comprometido das contas dela.
- **Último extrato**: o fim do período do último extrato importado (até
  onde o banco confirmou o saldo). Se o arquivo não trouxe período, vale o
  dia da importação.
- **Secretaria** (SI-95): recorta os cards de DESPESA (autorizado e não pago,
  aguardando autorização). Saldo e não comprometido são da conta bancária e
  seguem consolidados, assim como a comparação por fonte, que compara com o
  saldo.
"""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, and_, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    ContaBancaria, Debito, DebitoHistorico, Extrato, FonteRecursos, Fornecedor, Parcela,
    UnidadeTrabalho,
)
from ..utils.relogio import dia_brasilia
from ..schemas.pagamentos import (
    ContaTopoItem, FonteTopoItem, ItemAguardandoTopo, ItemAutorizadoTopo, TopoVisaoGeralOut,
)
from . import pagamentos_caixa as caixa
from . import pagamentos_dashboard as dashboard
from . import pagamentos_panorama as panorama
from .relatorios_comum import hora_local

_ZERO = Decimal("0")


def _utcnow() -> datetime:
    return datetime.utcnow()


def _mascara(conta: str, digito: str | None) -> str:
    """Os 4 últimos dígitos bastam para reconhecer a conta (como na ficha da
    fonte); a tela é lida por perfis que não cadastram conta."""
    base = caixa._mascara(conta)
    return f"{base}-{digito}" if digito else base


def filtro_autorizado_nao_pago(tenant_id: int, hoje: date, unidade: int | None = None):
    """O que o card "Autorizado e não pago" soma: o comprometido das contas
    ativas (mesmo filtro do cartão dos Indicadores), recortado pela
    secretaria da despesa quando ela vem."""
    return and_(dashboard.filtro_parcelas(tenant_id, "comprometido", hoje),
                panorama.da_unidade(unidade))


def _sq_ultimo_extrato(tenant_id: int):
    """Por conta, o último extrato: o dia (fim do período, ou o dia de
    Brasília da importação) e o instante em que ele foi importado (UTC sem
    fuso, como toda hora da API; a tela mostra em hora de Brasília). Dois
    extratos no mesmo dia: vale o importado por último."""
    dia_local_importacao = cast(
        func.timezone("America/Fortaleza", func.timezone("UTC", Extrato.importado_em)), Date)
    dia = func.coalesce(Extrato.periodo_fim, dia_local_importacao)
    ordem = func.row_number().over(
        partition_by=Extrato.id_conta,
        order_by=(dia.desc(), Extrato.importado_em.desc(), Extrato.id.desc()))
    base = (select(Extrato.id_conta, dia.label("ultimo"),
                   Extrato.importado_em.label("importado_em"), ordem.label("ordem"))
            .where(Extrato.tenant_id == tenant_id, Extrato.excluido.is_(False))
            .subquery())
    return (select(base.c.id_conta, base.c.ultimo, base.c.importado_em)
            .where(base.c.ordem == 1).subquery())


def _sq_autorizado_em(tenant_id: int):
    """Quando a despesa foi autorizada: o último ato AUTORIZADO do histórico
    (uma despesa devolvida e autorizada de novo conta da última vez)."""
    return (select(DebitoHistorico.id_debito, func.max(DebitoHistorico.criado_em).label("em"))
            .where(DebitoHistorico.tenant_id == tenant_id, DebitoHistorico.acao == "AUTORIZADO")
            .group_by(DebitoHistorico.id_debito).subquery())


async def _contas(db: AsyncSession, *, tenant_id: int, hoje_local: date) -> list[ContaTopoItem]:
    ext = _sq_ultimo_extrato(tenant_id)
    linhas = (await db.execute(
        select(ContaBancaria, FonteRecursos.codigo, FonteRecursos.descricao, ext.c.ultimo,
               ext.c.importado_em)
        .outerjoin(FonteRecursos, and_(FonteRecursos.id == ContaBancaria.id_fonte_recursos,
                                       FonteRecursos.tenant_id == tenant_id))
        .outerjoin(ext, ext.c.id_conta == ContaBancaria.id)
        .where(ContaBancaria.tenant_id == tenant_id, ContaBancaria.excluido.is_(False),
               ContaBancaria.ativa.is_(True))
        .order_by(FonteRecursos.codigo, ContaBancaria.nome, ContaBancaria.id))).all()
    itens: list[ContaTopoItem] = []
    for c, codigo, descricao, ultimo, importado_em in linhas:
        s = await caixa.saldo_conta(db, tenant_id=tenant_id, conta_id=c.id)
        itens.append(ContaTopoItem(
            id_conta=c.id, nome=c.nome, banco=c.banco, agencia=c.agencia,
            conta=_mascara(c.conta, c.digito), id_fonte=c.id_fonte_recursos,
            fonte_codigo=codigo, fonte_descricao=descricao, ultimo_extrato=ultimo,
            ultimo_extrato_importado_em=importado_em,
            dias_sem_extrato=(hoje_local - ultimo).days if ultimo else None,
            saldo_atual=s.saldo_atual, comprometido=s.comprometido, bloqueado=s.bloqueado,
            nao_comprometido=s.disponivel))
    return itens


async def _autorizado_nao_pago(db: AsyncSession, *, tenant_id: int, hoje: date,
                               hoje_local: date, unidade: int | None) -> list[ItemAutorizadoTopo]:
    aut = _sq_autorizado_em(tenant_id)
    qtd_parcelas = (select(func.count(Parcela.id))
                    .where(Parcela.tenant_id == tenant_id, Parcela.id_debito == Debito.id,
                           Parcela.excluido.is_(False))
                    .correlate(Debito).scalar_subquery())
    linhas = (await db.execute(
        select(Parcela, Debito, Fornecedor.nome, UnidadeTrabalho.unidade_trabalho,
               FonteRecursos.codigo, FonteRecursos.descricao, aut.c.em, qtd_parcelas)
        .join(Debito, Debito.id == Parcela.id_debito)
        .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
        .outerjoin(UnidadeTrabalho, UnidadeTrabalho.id == Debito.id_unidade)
        .outerjoin(FonteRecursos, FonteRecursos.id == Debito.id_fonte_recursos)
        .outerjoin(aut, aut.c.id_debito == Debito.id)
        .where(filtro_autorizado_nao_pago(tenant_id, hoje, unidade))
        # O que foi autorizado há mais tempo primeiro: é o que pede prioridade.
        .order_by(aut.c.em.asc().nulls_first(), Parcela.vencimento, Parcela.id))).all()
    itens: list[ItemAutorizadoTopo] = []
    for p, d, credor, secretaria, f_cod, f_desc, em, qtd in linhas:
        local = hora_local(em)
        itens.append(ItemAutorizadoTopo(
            id=p.id, id_debito=d.id, nome_fornecedor=credor, descricao=d.descricao,
            secretaria=secretaria, fonte_codigo=f_cod, fonte_descricao=f_desc, valor=p.valor,
            parcela_numero=p.numero, qtd_parcelas=int(qtd), vencimento=p.vencimento,
            urgente=d.urgente, autorizado_em=em,
            dias_autorizado=(hoje_local - local.date()).days if local else None))
    return itens


def _livre_por_fonte(contas: list[ContaTopoItem]) -> dict[int, Decimal]:
    """O não comprometido somado por fonte. Conta sem fonte não entra: ela não
    paga despesa de fonte nenhuma."""
    livre: dict[int, Decimal] = {}
    for c in contas:
        if c.id_fonte is not None:
            livre[c.id_fonte] = livre.get(c.id_fonte, _ZERO) + c.nao_comprometido
    return livre


def _acima_do_livre(valor: Decimal, livre: Decimal) -> bool:
    """A mesma régua do aviso da fonte (card 3): livre negativo conta como zero."""
    return valor > max(livre, _ZERO)


async def _aguardando(db: AsyncSession, *, tenant_id: int, unidade: int | None,
                      livre: dict[int, Decimal]) -> list[ItemAguardandoTopo]:
    """`livre` é o não comprometido por fonte, consolidado (SI-106): a marca
    "acima do saldo não comprometido" compara o valor da PRÓPRIA despesa com
    ele, sem acumular (decisão do usuário, 2026-12-20). Despesa sem fonte, ou
    de fonte sem conta ativa, tem livre zero e por isso marca, como o card 3."""
    sq = panorama._sq_parado_desde(tenant_id)
    linhas = (await db.execute(
        select(Debito, Fornecedor.nome, UnidadeTrabalho.unidade_trabalho,
               FonteRecursos.codigo, FonteRecursos.descricao, sq.c.parado_desde)
        .join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
        .outerjoin(UnidadeTrabalho, UnidadeTrabalho.id == Debito.id_unidade)
        .outerjoin(FonteRecursos, FonteRecursos.id == Debito.id_fonte_recursos)
        .outerjoin(sq, sq.c.id_debito == Debito.id)
        .where(dashboard.filtro_despesas(tenant_id, "aguardando_autorizacao", unidade))
        .order_by(Debito.urgente.desc(), Debito.criado_em, Debito.id))).all()
    return [ItemAguardandoTopo(
        id=d.id, id_debito=d.id, nome_fornecedor=credor, descricao=d.descricao,
        secretaria=secretaria, fonte_codigo=f_cod, fonte_descricao=f_desc,
        valor=d.valor_total, urgente=d.urgente, parado_desde=parado,
        acima_do_nao_comprometido=_acima_do_livre(
            d.valor_total, livre.get(d.id_fonte_recursos, _ZERO)))
        for d, credor, secretaria, f_cod, f_desc, parado in linhas]


async def _fontes(db: AsyncSession, *, tenant_id: int,
                  livre: dict[int, Decimal]) -> list[FonteTopoItem]:
    """O não comprometido de cada fonte contra o que aguarda autorização nela.
    Sempre consolidado: compara com o saldo, que não se recorta por
    secretaria. Fonte sem conta ativa mas com despesa esperando aparece com
    não comprometido zero, e é justamente a que mais precisa do aviso."""
    esperando = {
        id_fonte: (Decimal(total), int(qtd))
        for id_fonte, total, qtd in (await db.execute(
            select(Debito.id_fonte_recursos, func.coalesce(func.sum(Debito.valor_total), 0),
                   func.count(Debito.id))
            .where(dashboard.filtro_despesas(tenant_id, "aguardando_autorizacao"))
            .group_by(Debito.id_fonte_recursos))).all()}
    ids = set(livre) | set(esperando)
    if not ids:
        return []
    fontes = {f.id: f for f in (await db.execute(select(FonteRecursos).where(
        FonteRecursos.tenant_id == tenant_id, FonteRecursos.id.in_(ids)))).scalars().all()}
    itens: list[FonteTopoItem] = []
    for id_fonte in ids:
        f = fontes.get(id_fonte)
        nao_comp = livre.get(id_fonte, _ZERO)
        total, qtd = esperando.get(id_fonte, (_ZERO, 0))
        itens.append(FonteTopoItem(
            id_fonte=id_fonte, codigo=f.codigo if f else "—",
            descricao=f.descricao if f else "Fonte não encontrada",
            nao_comprometido=nao_comp, aguardando_autorizacao=total, qtd_aguardando=qtd,
            excede=_acima_do_livre(total, nao_comp)))
    # As fontes com aviso primeiro; depois pelo código.
    itens.sort(key=lambda i: (not i.excede, i.codigo))
    return itens


async def montar_topo(db: AsyncSession, *, tenant_id: int,
                      unidade: int | None = None) -> TopoVisaoGeralOut:
    agora = _utcnow()
    hoje = dia_brasilia(agora)  # SI-101: o dia de Brasília, não o do container
    hoje_local = hora_local(agora).date()
    contas = await _contas(db, tenant_id=tenant_id, hoje_local=hoje_local)
    autorizados = await _autorizado_nao_pago(db, tenant_id=tenant_id, hoje=hoje,
                                             hoje_local=hoje_local, unidade=unidade)
    livre = _livre_por_fonte(contas)
    aguardando = await _aguardando(db, tenant_id=tenant_id, unidade=unidade, livre=livre)
    fontes = await _fontes(db, tenant_id=tenant_id, livre=livre)
    return TopoVisaoGeralOut(
        saldo_total=sum((c.saldo_atual for c in contas), _ZERO),
        autorizado_nao_pago_total=sum((i.valor for i in autorizados), _ZERO),
        autorizado_nao_pago_qtd=len(autorizados),
        nao_comprometido_total=sum((c.nao_comprometido for c in contas), _ZERO),
        aguardando_total=sum((i.valor for i in aguardando), _ZERO),
        aguardando_qtd=len(aguardando),
        fontes_excedidas=sum(1 for f in fontes if f.excede),
        contas=contas, fontes=fontes, autorizado_nao_pago=autorizados,
        aguardando_autorizacao=aguardando, apurado_em=agora)
