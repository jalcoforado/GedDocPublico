"""Secretarias e maiores credores na Visão geral da Despesa (SI-108).

Pedido do Ramom (17/12): o prefeito quer a "ordem de grandeza" por
secretaria e saber quem são os maiores credores — não só o que já foi pago
(isso os Indicadores já mostram), mas o que está a caminho.

Três medidas, cada uma com a régua que a tela já usa em outro lugar, para o
mesmo número não aparecer com dois valores:

- **Em tramitação**: despesas aguardando gestor, validação ou autoridade, e
  também as devolvidas para ajuste em qualquer dessas etapas, pelo valor
  total (decisão do usuário, 2026-12-20). Por isso é MAIS do que o gráfico
  "Há quanto tempo as despesas esperam?", que só conta as que aguardam.
- **Autorizado e não pago**: as parcelas em aberto de despesas autorizadas,
  o filtro do card 2 do topo (SI-105).
- **Pago no mês**: os pagamentos do mês corrente ligados a despesa, o filtro
  do cartão "Pago no mês" com secretaria (SI-95). Pagamento sem despesa
  (tarifa, ajuste) não tem secretaria nem credor e não entra.

Tudo sai de UMA lista de linhas (`_linhas`): o resumo soma as linhas, e o
detalhe de uma secretaria ou de um credor é a mesma lista recortada. É por
isso que a barra e a tabela batem com o modal por construção.

**Credores sem folha nem benefício a pessoa física** (como no protótipo do
Ramom): fica de fora a despesa cuja natureza é do grupo 1 (31xx, pessoal) ou
dos elementos 3390.08, 3390.18 e 3390.48 (benefícios e auxílios a pessoa
física). Pela natureza, e não pelo tipo de pessoa, para o MEI e o autônomo
que prestam serviço continuarem na tabela (decisão do usuário). As
secretarias seguem com tudo: lá a pergunta é o tamanho da despesa.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import (
    Debito, Fornecedor, MovimentacaoConta, NaturezaDespesa, Parcela, UnidadeTrabalho,
)
from ..utils.relogio import dia_brasilia
from ..schemas.pagamentos import (
    CredorVisaoGeral, ItemSecretariaCredor, ItensSecretariaCredorOut, SecretariaVisaoGeral,
    SecretariasCredoresOut,
)
from . import pagamentos_dashboard as dashboard
from . import pagamentos_estados as est
from . import pagamentos_panorama as panorama
from . import pagamentos_topo as topo

_ZERO = Decimal("0")

#: Quantos credores a tabela mostra antes da linha "Demais credores".
TOP_CREDORES = 10

TRAMITANDO = "tramitando"
AUTORIZADO = "autorizado"
PAGO_MES = "pago_mes"
SITUACOES = (TRAMITANDO, AUTORIZADO, PAGO_MES)

EM_TRAMITACAO = (
    est.AGUARDANDO_GESTOR, est.AJUSTE_GESTOR, est.AGUARDANDO_VALIDACAO,
    est.AJUSTE_VALIDACAO, est.AGUARDANDO_AUTORIDADE, est.AJUSTE_AUTORIDADE,
)

#: Prefixos (só dígitos) da natureza que NÃO entram nos credores.
_FORA_DOS_CREDORES = ("31", "339008", "339018", "339048")


def _utcnow() -> datetime:
    return datetime.utcnow()


def filtro_em_tramitacao(tenant_id: int, unidade: int | None = None):
    return and_(Debito.tenant_id == tenant_id, Debito.excluido.is_(False),
                Debito.situacao_tramitacao.in_(EM_TRAMITACAO), panorama.da_unidade(unidade))


def _folha_ou_beneficio():
    """Natureza de pessoal ou de benefício a pessoa física. O código vem com
    pontos e prefixos variados ("3.3.90.48", "3390.48", "DEMO-3390.48"): a
    comparação é só pelos dígitos."""
    digitos = func.regexp_replace(NaturezaDespesa.codigo, "[^0-9]", "", "g")
    return or_(*(digitos.like(f"{p}%") for p in _FORA_DOS_CREDORES))


@dataclass
class _Linha:
    situacao: str
    id: int
    id_debito: int
    id_unidade: int | None
    secretaria: str | None
    id_fornecedor: int
    nome_fornecedor: str
    cnpj_cpf: str
    descricao: str
    valor: Decimal
    data: date | datetime | None
    parcela_numero: int | None
    qtd_parcelas: int | None
    situacao_tramitacao: str | None
    fora_dos_credores: bool


def _colunas_debito():
    return (Debito.id_unidade, UnidadeTrabalho.unidade_trabalho, Fornecedor.id, Fornecedor.nome,
            Fornecedor.cnpj_cpf, Debito.descricao, _folha_ou_beneficio().label("fora"))


def _juntar_debito(stmt):
    return (stmt.join(Fornecedor, Fornecedor.id == Debito.id_fornecedor)
            .outerjoin(UnidadeTrabalho, UnidadeTrabalho.id == Debito.id_unidade)
            .outerjoin(NaturezaDespesa, NaturezaDespesa.id == Debito.id_natureza))


async def _linhas(db: AsyncSession, *, tenant_id: int, hoje: date, unidade: int | None,
                  so_unidade: int | None = None, so_fornecedor: int | None = None) -> list[_Linha]:
    """Todas as linhas das três medidas. `unidade` é o filtro de secretaria
    da tela; `so_unidade`/`so_fornecedor` recortam o detalhe."""
    extra = []
    if so_unidade is not None:
        extra.append(Debito.id_unidade == so_unidade)
    if so_fornecedor is not None:
        extra.append(Debito.id_fornecedor == so_fornecedor)
    linhas: list[_Linha] = []

    def _add(situacao, id_, d_id, cols, valor, data, num=None, qtd=None, sit=None):
        id_un, secretaria, id_f, nome, doc, descricao, fora = cols
        linhas.append(_Linha(situacao, id_, d_id, id_un, secretaria, id_f, nome, doc, descricao,
                             Decimal(valor), data, num, qtd, sit, bool(fora)))

    sq = panorama._sq_parado_desde(tenant_id)
    for row in (await db.execute(_juntar_debito(
            select(Debito.id, Debito.valor_total, sq.c.parado_desde, Debito.situacao_tramitacao,
                   *_colunas_debito())
            .select_from(Debito).outerjoin(sq, sq.c.id_debito == Debito.id))
            .where(filtro_em_tramitacao(tenant_id, unidade), *extra))).all():
        d_id, valor, parado, sit, *cols = row
        _add(TRAMITANDO, d_id, d_id, cols, valor, parado, sit=sit)

    qtd_parcelas = (select(func.count(Parcela.id))
                    .where(Parcela.tenant_id == tenant_id, Parcela.id_debito == Debito.id,
                           Parcela.excluido.is_(False))
                    .correlate(Debito).scalar_subquery())
    for row in (await db.execute(_juntar_debito(
            select(Parcela.id, Debito.id, Parcela.valor, Parcela.vencimento, Parcela.numero,
                   qtd_parcelas, *_colunas_debito())
            .select_from(Parcela).join(Debito, Debito.id == Parcela.id_debito))
            .where(topo.filtro_autorizado_nao_pago(tenant_id, hoje, unidade), *extra))).all():
        p_id, d_id, valor, venc, num, qtd, *cols = row
        _add(AUTORIZADO, p_id, d_id, cols, valor, venc, num=num, qtd=int(qtd))

    for row in (await db.execute(_juntar_debito(
            select(MovimentacaoConta.id, Debito.id, MovimentacaoConta.valor, MovimentacaoConta.data,
                   *_colunas_debito())
            .select_from(MovimentacaoConta)
            .join(Debito, and_(Debito.id == MovimentacaoConta.id_debito,
                               Debito.tenant_id == tenant_id)))
            .where(dashboard.filtro_pago_no_mes(tenant_id, hoje, unidade),
                   Debito.excluido.is_(False), *extra))).all():
        m_id, d_id, valor, data, *cols = row
        _add(PAGO_MES, m_id, d_id, cols, valor, data)
    return linhas


def _somas(linhas: list[_Linha]) -> dict[str, Decimal]:
    s = {k: _ZERO for k in SITUACOES}
    for li in linhas:
        s[li.situacao] += li.valor
    return s


def _secretarias(linhas: list[_Linha]) -> list[SecretariaVisaoGeral]:
    grupos: dict[int | None, list[_Linha]] = {}
    for li in linhas:
        grupos.setdefault(li.id_unidade, []).append(li)
    itens = []
    for id_unidade, ls in grupos.items():
        s = _somas(ls)
        itens.append(SecretariaVisaoGeral(
            id_unidade=id_unidade, nome=ls[0].secretaria or "Sem secretaria",
            em_tramitacao=s[TRAMITANDO], autorizado_nao_pago=s[AUTORIZADO],
            pago_no_mes=s[PAGO_MES], total=sum(s.values(), _ZERO),
            qtd_processos=len({li.id_debito for li in ls})))
    itens.sort(key=lambda i: (-i.total, i.nome))
    return itens


def _credores(linhas: list[_Linha]) -> tuple[list[CredorVisaoGeral], Decimal]:
    """Top 10 + "Demais credores". Participação = (em aberto + pago no mês)
    do credor ÷ o total da tabela (todos os credores, fora folha/benefício)."""
    grupos: dict[int, list[_Linha]] = {}
    for li in linhas:
        if not li.fora_dos_credores:
            grupos.setdefault(li.id_fornecedor, []).append(li)
    credores = []
    for id_f, ls in grupos.items():
        s = _somas(ls)
        credores.append(CredorVisaoGeral(
            id_fornecedor=id_f, nome=ls[0].nome_fornecedor, cnpj_cpf=ls[0].cnpj_cpf,
            qtd_pedidos=len({li.id_debito for li in ls}),
            em_aberto=s[TRAMITANDO] + s[AUTORIZADO], pago_no_mes=s[PAGO_MES],
            participacao=Decimal("0")))
    total = sum((c.em_aberto + c.pago_no_mes for c in credores), _ZERO)
    credores.sort(key=lambda c: (-(c.em_aberto + c.pago_no_mes), c.nome))
    topo_, resto = credores[:TOP_CREDORES], credores[TOP_CREDORES:]
    if resto:
        topo_.append(CredorVisaoGeral(
            id_fornecedor=None, nome=f"Demais credores ({len(resto)})", cnpj_cpf=None,
            qtd_pedidos=sum(c.qtd_pedidos for c in resto),
            em_aberto=sum((c.em_aberto for c in resto), _ZERO),
            pago_no_mes=sum((c.pago_no_mes for c in resto), _ZERO),
            participacao=Decimal("0")))
    for c in topo_:
        c.participacao = ((c.em_aberto + c.pago_no_mes) / total * 100).quantize(Decimal("0.1")) \
            if total else _ZERO
    return topo_, total


async def montar(db: AsyncSession, *, tenant_id: int,
                 unidade: int | None = None) -> SecretariasCredoresOut:
    agora = _utcnow()
    linhas = await _linhas(db, tenant_id=tenant_id, hoje=dia_brasilia(agora), unidade=unidade)
    credores, total_credores = _credores(linhas)
    s = _somas(linhas)
    return SecretariasCredoresOut(
        secretarias=_secretarias(linhas), credores=credores,
        total_em_tramitacao=s[TRAMITANDO], total_autorizado_nao_pago=s[AUTORIZADO],
        total_pago_no_mes=s[PAGO_MES], total_credores=total_credores,
        fora_dos_credores=sum((li.valor for li in linhas if li.fora_dos_credores), _ZERO),
        apurado_em=agora)


def _item(li: _Linha) -> ItemSecretariaCredor:
    return ItemSecretariaCredor(
        chave=f"{li.situacao}-{li.id}", situacao=li.situacao, id=li.id, id_debito=li.id_debito,
        secretaria=li.secretaria, nome_fornecedor=li.nome_fornecedor, cnpj_cpf=li.cnpj_cpf,
        descricao=li.descricao, valor=li.valor,
        data=li.data.date() if isinstance(li.data, datetime) else li.data,
        parcela_numero=li.parcela_numero, qtd_parcelas=li.qtd_parcelas,
        situacao_tramitacao=li.situacao_tramitacao)


_ORDEM = {s: i for i, s in enumerate(SITUACOES)}


async def detalhe(db: AsyncSession, *, tenant_id: int, unidade: int | None = None,
                  id_unidade: int | None = None,
                  id_fornecedor: int | None = None) -> ItensSecretariaCredorOut:
    """O detalhe de uma barra (secretaria) ou de uma linha de credor: as
    mesmas linhas do resumo, recortadas. No credor, sem folha/benefício,
    como a tabela."""
    linhas = await _linhas(db, tenant_id=tenant_id, hoje=dia_brasilia(_utcnow()), unidade=unidade,
                           so_unidade=id_unidade, so_fornecedor=id_fornecedor)
    if id_fornecedor is not None:
        linhas = [li for li in linhas if not li.fora_dos_credores]
    linhas.sort(key=lambda li: (_ORDEM[li.situacao], -li.valor, li.id))
    return ItensSecretariaCredorOut(itens=[_item(li) for li in linhas])
