"""Índices constitucionais de Saúde (15%) e Educação (25%) — SI-114/SI-115.

Regras da classificação que o Ramom mandou em 21/12/2026 ("Forma de cálculo
da aplicação mínima — Saúde" e "— Educação"):

- **Base:** impostos e transferências constitucionais da lista `TIPOS`, pelo
  valor BRUTO, antes da retenção de 20% do Fundeb (LC 141/2012, arts. 7º, 9º
  e 10; Lei 14.113/2020, art. 1º). Ficam fora: taxas, contribuições, COSIP,
  Fundeb recebido, SUS, convênios, emendas, operações de crédito, alienação de
  bens, receitas patrimoniais e o IBS experimental de 2026 (orientação STN).
  As cotas adicionais de 1% do FPM entram na Educação e não na Saúde.
- **Saúde:** aplicar 15% da base em ações e serviços públicos de saúde.
- **Educação:** aplicar 25% da base. Os 20% retidos para o Fundeb já contam
  como aplicados; a prefeitura completa o restante com recurso próprio.
- **Aplicado:** a despesa PAGA (decisão do PO, 21/12) com fonte marcada para o
  índice (`FonteRecursos.indice_aplicacao`): pagamentos menos estornos.

O FUNDEB 70% (remuneração) ficou fora por decisão do PO: o Ramom não o
incluiu na classificação.
"""
from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Debito, FonteRecursos, MovimentacaoConta, ReceitaIndice
from ..schemas.pagamentos import (
    IndiceOut,
    IndicesOut,
    LancamentoReceitaIndice,
    ReceitasIndiceOut,
    TipoReceitaIndiceOut,
)
from ..utils.relogio import hoje_brasilia

_ZERO = Decimal("0")
RETENCAO_FUNDEB = Decimal("0.20")
MINIMO_SAUDE = Decimal("15")
MINIMO_EDUCACAO = Decimal("25")


@dataclass(frozen=True)
class TipoReceita:
    chave: str
    rotulo: str
    base_saude: bool
    base_educacao: bool
    retencao_fundeb: bool


# Chave gravada em `pagamentos.receita_indice.tipo`: não renomear.
TIPOS: tuple[TipoReceita, ...] = (
    TipoReceita("iptu", "IPTU", True, True, False),
    TipoReceita("iss", "ISS", True, True, False),
    TipoReceita("itbi", "ITBI", True, True, False),
    TipoReceita("irrf", "IRRF retido pelo município", True, True, False),
    TipoReceita("fpm", "FPM — cota ordinária", True, True, True),
    TipoReceita("fpm_adicional", "FPM — cotas adicionais de 1% (jul, set e dez)", False, True, False),
    TipoReceita("icms", "Cota-parte do ICMS", True, True, True),
    TipoReceita("ipva", "Cota-parte do IPVA", True, True, True),
    TipoReceita("itr", "Cota-parte do ITR", True, True, True),
    TipoReceita("ipi_exportacao", "Cota-parte do IPI-Exportação", True, True, True),
    TipoReceita("divida_ativa", "Dívida ativa dos impostos da base", True, True, False),
    TipoReceita("multas_juros", "Multas e juros dos impostos e da dívida ativa", True, True, False),
    TipoReceita(
        "compensacoes", "Compensações financeiras dos impostos e transferências", True, True, False
    ),
)
TIPO_POR_CHAVE = {t.chave: t for t in TIPOS}


def _agora() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _exercicio_valido(exercicio: int) -> None:
    if not 2000 <= exercicio <= 2100:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Exercício inválido.")


async def _lancamentos(db: AsyncSession, tenant_id: int, exercicio: int) -> list[ReceitaIndice]:
    stmt = (
        select(ReceitaIndice)
        .where(
            ReceitaIndice.tenant_id == tenant_id,
            ReceitaIndice.exercicio == exercicio,
            ReceitaIndice.excluido.is_(False),
        )
        .order_by(ReceitaIndice.mes, ReceitaIndice.tipo)
    )
    return list((await db.execute(stmt)).scalars().all())


async def listar_receitas(db: AsyncSession, *, tenant_id: int, exercicio: int) -> ReceitasIndiceOut:
    _exercicio_valido(exercicio)
    return ReceitasIndiceOut(
        exercicio=exercicio,
        tipos=[TipoReceitaIndiceOut(**t.__dict__) for t in TIPOS],
        lancamentos=[
            LancamentoReceitaIndice(mes=r.mes, tipo=r.tipo, valor=r.valor)
            for r in await _lancamentos(db, tenant_id, exercicio)
        ],
    )


async def gravar_mes(
    db: AsyncSession, *, tenant_id: int, exercicio: int, mes: int,
    valores: dict[str, Decimal | None], id_usuario: int,
) -> None:
    """Grava os valores brutos do mês. Valor nulo apaga o lançamento do tipo;
    tipo fora do catálogo, mês fora de 1–12 ou valor negativo dão 422."""
    _exercicio_valido(exercicio)
    if not 1 <= mes <= 12:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Mês inválido.")
    desconhecidos = sorted(set(valores) - set(TIPO_POR_CHAVE))
    if desconhecidos:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            f"Receita fora da lista dos índices: {', '.join(desconhecidos)}.",
        )
    if any(v is not None and v < 0 for v in valores.values()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Valor não pode ser negativo.")

    existentes = {
        r.tipo: r
        for r in (
            await db.execute(
                select(ReceitaIndice).where(
                    ReceitaIndice.tenant_id == tenant_id,
                    ReceitaIndice.exercicio == exercicio,
                    ReceitaIndice.mes == mes,
                    ReceitaIndice.excluido.is_(False),
                ).with_for_update()
            )
        ).scalars()
    }
    agora = _agora()
    for tipo, valor in valores.items():
        atual = existentes.get(tipo)
        if valor is None:
            if atual is not None:
                atual.excluido = True
                atual.atualizado_em = agora
                atual.id_usuario = id_usuario
            continue
        if atual is not None:
            atual.valor = valor
            atual.atualizado_em = agora
            atual.id_usuario = id_usuario
        else:
            db.add(ReceitaIndice(
                tenant_id=tenant_id, exercicio=exercicio, mes=mes, tipo=tipo, valor=valor,
                id_usuario=id_usuario, criado_em=agora, excluido=False,
            ))
    await db.commit()


async def _aplicado_por_indice(
    db: AsyncSession, tenant_id: int, inicio: date, fim: date
) -> dict[str, Decimal]:
    """Despesa PAGA por índice: pagamentos menos estornos, das despesas cuja
    fonte está marcada para o índice, entre `inicio` e `fim`."""
    valor = case(
        (MovimentacaoConta.origem == "PAGAMENTO", MovimentacaoConta.valor),
        else_=-MovimentacaoConta.valor,
    )
    stmt = (
        select(FonteRecursos.indice_aplicacao, func.coalesce(func.sum(valor), 0))
        .select_from(MovimentacaoConta)
        .join(Debito, and_(Debito.id == MovimentacaoConta.id_debito,
                           Debito.tenant_id == MovimentacaoConta.tenant_id))
        .join(FonteRecursos, FonteRecursos.id == Debito.id_fonte_recursos)
        .where(
            MovimentacaoConta.tenant_id == tenant_id,
            MovimentacaoConta.excluido.is_(False),
            MovimentacaoConta.origem.in_(("PAGAMENTO", "ESTORNO")),
            MovimentacaoConta.data >= inicio,
            MovimentacaoConta.data <= fim,
            FonteRecursos.indice_aplicacao.is_not(None),
        )
        .group_by(FonteRecursos.indice_aplicacao)
    )
    return {k: Decimal(v) for k, v in (await db.execute(stmt)).all()}


def _indice(chave, rotulo, minimo_pct, base, aplicado_proprio, retencao=_ZERO) -> IndiceOut:
    base = base.quantize(Decimal("0.01"))
    minimo = (base * minimo_pct / 100).quantize(Decimal("0.01"))
    aplicado = (aplicado_proprio + retencao).quantize(Decimal("0.01"))
    return IndiceOut(
        chave=chave, rotulo=rotulo, minimo_pct=minimo_pct, base=base, minimo=minimo,
        aplicado=aplicado, retencao_fundeb=retencao.quantize(Decimal("0.01")),
        aplicado_proprio=aplicado_proprio.quantize(Decimal("0.01")),
        percentual=(aplicado / base * 100).quantize(Decimal("0.01")) if base > 0 else None,
        falta=max(minimo - aplicado, _ZERO),
        atingido=base > 0 and aplicado >= minimo,
    )


async def calcular(db: AsyncSession, *, tenant_id: int, exercicio: int | None = None) -> IndicesOut:
    """Os dois índices no exercício. O corte (`calculado_ate`) é o fim do
    último mês com receita lançada (ou hoje, se for o mês corrente): a
    despesa paga é contada até ali, para não comparar gasto de dezembro com
    receita só até novembro."""
    hoje = hoje_brasilia()
    exercicio = exercicio or hoje.year
    _exercicio_valido(exercicio)
    lancs = await _lancamentos(db, tenant_id, exercicio)
    meses = sorted({r.mes for r in lancs})

    if meses:
        ultimo = meses[-1]
        fim_mes = date(exercicio, ultimo, calendar.monthrange(exercicio, ultimo)[1])
        corte: date | None = min(fim_mes, hoje)
    else:
        corte = None

    base_saude = base_educ = retencao = _ZERO
    for r in lancs:
        t = TIPO_POR_CHAVE.get(r.tipo)
        if t is None:  # chave aposentada do catálogo: não entra
            continue
        if t.base_saude:
            base_saude += r.valor
        if t.base_educacao:
            base_educ += r.valor
        if t.retencao_fundeb:
            retencao += r.valor * RETENCAO_FUNDEB

    aplicado = (
        await _aplicado_por_indice(db, tenant_id, date(exercicio, 1, 1), corte)
        if corte is not None else {}
    )
    contagem = dict(
        (
            await db.execute(
                select(FonteRecursos.indice_aplicacao, func.count())
                .where(
                    FonteRecursos.tenant_id == tenant_id,
                    FonteRecursos.excluido.is_(False),
                    FonteRecursos.indice_aplicacao.is_not(None),
                )
                .group_by(FonteRecursos.indice_aplicacao)
            )
        ).all()
    )
    return IndicesOut(
        exercicio=exercicio,
        calculado_ate=corte,
        meses_lancados=meses,
        indices=[
            _indice("saude", "Saúde", MINIMO_SAUDE, base_saude, aplicado.get("SAUDE", _ZERO)),
            _indice(
                "educacao", "Educação", MINIMO_EDUCACAO, base_educ,
                aplicado.get("EDUCACAO", _ZERO), retencao,
            ),
        ],
        fontes_saude=contagem.get("SAUDE", 0),
        fontes_educacao=contagem.get("EDUCACAO", 0),
    )
