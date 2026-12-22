"""Débitos de Pagamentos (R2) — CRUD de rascunho e transições de workflow.
Transições SÓ por aqui; cada uma grava debito_historico na MESMA transação."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Debito, DebitoHistorico, Fornecedor, Parcela, Usuario
from ..schemas.pagamentos import DebitoCreate, DebitoUpdate
from . import audit
from . import pagamentos_ajustes as ajustes
from . import pagamentos_cadastros as cad
from . import pagamentos_cronologia as cron
from . import pagamentos_estados as est
from . import pagamentos_guardas as grd
from . import pagamentos_versionamento as pv
from ..utils.relogio import hoje_brasilia


def _utcnow() -> datetime:
    return datetime.utcnow()


class PagamentoDebitoError(HTTPException):
    def __init__(self, detail: str, code: int = status.HTTP_400_BAD_REQUEST):
        super().__init__(status_code=code, detail=detail)


def _validar_parcelas(parcelas, valor_total: Decimal) -> None:
    numeros = sorted(p.numero for p in parcelas)
    if numeros != list(range(1, len(parcelas) + 1)):
        raise PagamentoDebitoError("Parcelas devem ser numeradas 1..N sem repetição.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    soma = sum((p.valor for p in parcelas), Decimal("0"))
    if soma != valor_total:
        raise PagamentoDebitoError(
            f"Soma das parcelas ({soma}) difere do valor total ({valor_total}).",
            status.HTTP_422_UNPROCESSABLE_ENTITY)


async def _validar_refs(db, *, tenant_id: int, payload) -> None:
    await cad.obter_fornecedor(db, tenant_id=tenant_id, fornecedor_id=payload.id_fornecedor)
    await cad.obter_natureza(db, tenant_id=tenant_id, natureza_id=payload.id_natureza)
    await cad.obter_fonte(db, tenant_id=tenant_id, fonte_id=payload.id_fonte_recursos)
    # Conta é apenas uma sugestão (não-vinculante); se informada, deve ser da mesma fonte.
    if payload.id_conta is not None:
        conta = await cad.obter_conta(db, tenant_id=tenant_id, conta_id=payload.id_conta)
        if conta.id_fonte_recursos != payload.id_fonte_recursos:
            raise PagamentoDebitoError(
                "Conta sugerida não pertence à fonte de recursos informada.",
                status.HTTP_422_UNPROCESSABLE_ENTITY)
    if payload.id_contrato is not None:
        await cad.obter_contrato(db, tenant_id=tenant_id, contrato_id=payload.id_contrato)
    await cad.obter_unidade(db, tenant_id=tenant_id, unidade_id=payload.id_unidade)


def _registrar_transicao(db, *, debito: Debito, acao: str, usuario_id: int | None,
                         tramitacao: str | None = None, fila: str | None = None,
                         pagamento: str | None = None,
                         justificativa: str | None = None,
                         ip: str | None = None) -> None:
    """Aplica a mudança nas dimensões informadas e grava a trilha — tudo na
    MESMA transação do caller.

    Passar `tramitacao` exige que a transição seja legal no grafo. As outras
    duas dimensões não têm grafo nesta fatia: a fila é responsabilidade da F3 e
    a execução, da F4.

    O histórico grava `status_anterior`/`status_novo` (valor legado, F5:
    calculado aqui, não lido de coluna — a coluna não existe mais).
    """
    if tramitacao is not None and tramitacao != debito.situacao_tramitacao:
        if not est.transicao_permitida(debito.situacao_tramitacao, tramitacao):
            raise PagamentoDebitoError(
                f"Transição inválida: de '{debito.situacao_tramitacao}' "
                f"não se vai para '{tramitacao}'.", status.HTTP_409_CONFLICT)
    situacao_tramitacao_anterior = debito.situacao_tramitacao
    situacao_fila_anterior = debito.situacao_fila
    situacao_pagamento_anterior = debito.situacao_pagamento
    status_anterior = est.status_legado(
        situacao_tramitacao_anterior, situacao_fila_anterior, situacao_pagamento_anterior)
    if tramitacao is not None:
        debito.situacao_tramitacao = tramitacao
    if fila is not None:
        debito.situacao_fila = fila
    if pagamento is not None:
        debito.situacao_pagamento = pagamento
    status_novo = est.status_legado(
        debito.situacao_tramitacao, debito.situacao_fila, debito.situacao_pagamento)
    debito.lock_version = (debito.lock_version or 0) + 1
    db.add(DebitoHistorico(
        tenant_id=debito.tenant_id, id_debito=debito.id,
        status_anterior=status_anterior if acao != "CRIADO" else None,
        status_novo=status_novo, acao=acao, justificativa=justificativa,
        id_usuario=usuario_id, ip_origem=ip, criado_em=_utcnow(),
        versao_debito=debito.versao,
        situacao_tramitacao_anterior=situacao_tramitacao_anterior,
        situacao_tramitacao_nova=debito.situacao_tramitacao,
        situacao_fila_anterior=situacao_fila_anterior,
        situacao_fila_nova=debito.situacao_fila,
        situacao_pagamento_anterior=situacao_pagamento_anterior,
        situacao_pagamento_nova=debito.situacao_pagamento))


async def detectar_duplicidade(db, *, tenant_id: int, id_fornecedor: int, numero_nf: str | None,
                               numero_ne: str | None, valor_total, competencia: str,
                               id_contrato: int | None = None,
                               excluir_id: int | None = None) -> list[int]:
    """IDs de débitos ativos com mesmo credor+NF+empenho+contrato+valor+competência
    (RF-SOL-09). Só considera quando há nota fiscal (numero_nf) — o documento que
    caracteriza a despesa. Ignora débitos já REJEITADO/CANCELADO."""
    if not numero_nf:
        return []
    stmt = select(Debito.id).where(
        Debito.tenant_id == tenant_id, Debito.excluido.is_(False),
        Debito.id_fornecedor == id_fornecedor, Debito.numero_nf == numero_nf,
        Debito.valor_total == valor_total, Debito.competencia == competencia,
        Debito.situacao_tramitacao.notin_((est.REJEITADA_GESTOR, est.INDEFERIDA_AUTORIDADE,
                                           est.CANCELADA)))
    if numero_ne:
        stmt = stmt.where(Debito.numero_ne == numero_ne)
    if id_contrato is not None:
        stmt = stmt.where(Debito.id_contrato == id_contrato)
    if excluir_id is not None:
        stmt = stmt.where(Debito.id != excluir_id)
    return list((await db.execute(stmt)).scalars().all())


async def criar_debito(db: AsyncSession, *, tenant_id: int, usuario_id: int,
                       payload: DebitoCreate) -> Debito:
    await _validar_refs(db, tenant_id=tenant_id, payload=payload)
    _validar_parcelas(payload.parcelas, payload.valor_total)
    dups = await detectar_duplicidade(
        db, tenant_id=tenant_id, id_fornecedor=payload.id_fornecedor, numero_nf=payload.numero_nf,
        numero_ne=payload.numero_ne, valor_total=payload.valor_total, competencia=payload.competencia,
        id_contrato=payload.id_contrato)
    if dups:
        raise PagamentoDebitoError(
            f"Possível duplicidade: já existe(m) débito(s) {dups} com mesmo credor, NF, "
            f"empenho, contrato, valor e competência.", status.HTTP_409_CONFLICT)
    d = Debito(tenant_id=tenant_id, id_fornecedor=payload.id_fornecedor,
               id_natureza=payload.id_natureza, id_fonte_recursos=payload.id_fonte_recursos,
               id_conta=payload.id_conta, id_contrato=payload.id_contrato,
               valor_total=payload.valor_total,
               competencia=payload.competencia, numero_ne=payload.numero_ne,
               numero_nf=payload.numero_nf, criticidade=payload.criticidade,
               urgente=payload.urgente, justificativa_urgencia=payload.justificativa_urgencia,
               descricao=payload.descricao, categoria=payload.categoria,
               situacao_tramitacao=est.RASCUNHO, situacao_fila=est.NAO_REGISTRADA,
               situacao_pagamento=est.NAO_INICIADA,
               id_unidade=payload.id_unidade,
               id_usuario_solicitante=usuario_id, criado_em=_utcnow())
    db.add(d); await db.flush()
    for p in payload.parcelas:
        db.add(Parcela(tenant_id=tenant_id, id_debito=d.id, numero=p.numero,
                       valor=p.valor, vencimento=p.vencimento, criado_em=_utcnow()))
    _registrar_transicao(db, debito=d, acao="CRIADO", usuario_id=usuario_id)
    await db.commit(); await db.refresh(d)
    return d


async def obter_debito(db: AsyncSession, *, tenant_id: int, debito_id: int,
                       for_update: bool = False) -> Debito:
    stmt = select(Debito).where(Debito.id == debito_id,
        Debito.tenant_id == tenant_id, Debito.excluido.is_(False))
    if for_update:
        stmt = stmt.with_for_update()
    d = (await db.execute(stmt)).scalar_one_or_none()
    if d is None:
        raise PagamentoDebitoError("Débito não encontrado", status.HTTP_404_NOT_FOUND)
    return d


def _filtro_debitos(*, tenant_id: int, tramitacao_f: str | None = None,
                    tramitacoes: list[str] | None = None, q: str | None = None,
                    solicitante_id: int | None = None, id_fonte: int | None = None,
                    id_natureza: int | None = None, id_fornecedor: int | None = None,
                    id_contrato: int | None = None, urgente: bool | None = None,
                    competencia: str | None = None, id_unidade: int | None = None):
    """O `SELECT` de débitos com os filtros do painel (RF-PNL-02), sem ordem
    nem corte. Fonte única da listagem inteira, da página e da contagem — três
    consultas com `WHERE` copiado divergiriam, e o sintoma seria total que não
    bate com a lista."""
    stmt = select(Debito).where(Debito.tenant_id == tenant_id, Debito.excluido.is_(False))
    if tramitacao_f:
        stmt = stmt.where(Debito.situacao_tramitacao == tramitacao_f)
    if tramitacoes:
        stmt = stmt.where(Debito.situacao_tramitacao.in_(tramitacoes))
    termo = (q or "").strip()
    if termo:
        # Mesmos campos que a tela buscava no navegador: descrição, fornecedor,
        # NF e NE. `%` e `_` do usuário valem como texto, não como curinga.
        like = "%" + termo.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        fornecedores = select(Fornecedor.id).where(
            Fornecedor.tenant_id == tenant_id, Fornecedor.nome.ilike(like, escape="\\"))
        stmt = stmt.where(or_(
            Debito.descricao.ilike(like, escape="\\"),
            Debito.numero_nf.ilike(like, escape="\\"),
            Debito.numero_ne.ilike(like, escape="\\"),
            Debito.id_fornecedor.in_(fornecedores)))
    if solicitante_id is not None:
        stmt = stmt.where(Debito.id_usuario_solicitante == solicitante_id)
    if id_fonte is not None:
        stmt = stmt.where(Debito.id_fonte_recursos == id_fonte)
    if id_natureza is not None:
        stmt = stmt.where(Debito.id_natureza == id_natureza)
    if id_fornecedor is not None:
        stmt = stmt.where(Debito.id_fornecedor == id_fornecedor)
    if id_contrato is not None:
        stmt = stmt.where(Debito.id_contrato == id_contrato)
    if urgente is not None:
        stmt = stmt.where(Debito.urgente.is_(urgente))
    if competencia:
        stmt = stmt.where(Debito.competencia == competencia)
    if id_unidade is not None:
        # Secretaria de origem (SI-95): a fila do painel filtrada por ela.
        stmt = stmt.where(Debito.id_unidade == id_unidade)
    return stmt


async def listar_debitos(db: AsyncSession, *, tenant_id: int, **filtros) -> list[Debito]:
    """Lista débitos com filtros do painel (RF-PNL-02): fonte, categoria (natureza),
    credor, contrato, tramitação, urgência e competência. Sem corte — é o que a
    exportação e as filas por etapa usam."""
    stmt = _filtro_debitos(tenant_id=tenant_id, **filtros)
    return list((await db.execute(stmt.order_by(Debito.id.desc()))).scalars().all())


async def pagina_de_debitos(db: AsyncSession, *, tenant_id: int, page: int, page_size: int,
                            **filtros) -> tuple[list[Debito], int]:
    """Uma página da listagem e o total do recorte. Mais novos primeiro."""
    stmt = _filtro_debitos(tenant_id=tenant_id, **filtros)
    total = (await db.execute(
        select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = (await db.execute(
        stmt.order_by(Debito.id.desc()).offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    return list(rows), int(total)


async def contar_por_tramitacao(db: AsyncSession, *, tenant_id: int, **filtros) -> dict[str, int]:
    """Quantos débitos há em cada situação de tramitação, no recorte dado. É o
    que alimenta os cartões por etapa da tela — que antes contavam o que o
    navegador tinha baixado."""
    sub = _filtro_debitos(tenant_id=tenant_id, **filtros).subquery()
    rows = (await db.execute(
        select(sub.c.situacao_tramitacao, func.count()).group_by(sub.c.situacao_tramitacao)
    )).all()
    return {situacao: int(n) for situacao, n in rows}


async def listar_parcelas(db: AsyncSession, *, tenant_id: int, debito_id: int) -> list[Parcela]:
    return list((await db.execute(select(Parcela).where(
        Parcela.tenant_id == tenant_id, Parcela.id_debito == debito_id,
        Parcela.excluido.is_(False)).order_by(Parcela.numero))).scalars().all())


async def listar_historico(db: AsyncSession, *, tenant_id: int, debito_id: int) -> list[DebitoHistorico]:
    return list((await db.execute(select(DebitoHistorico).where(
        DebitoHistorico.tenant_id == tenant_id, DebitoHistorico.id_debito == debito_id)
        .order_by(DebitoHistorico.criado_em.desc(), DebitoHistorico.id.desc()))).scalars().all())


async def listar_versoes(db: AsyncSession, *, tenant_id: int, debito_id: int):
    """Versões congeladas do débito — `GET /debitos/{id}/versoes` (F2)."""
    return await pv.listar_versoes(db, tenant_id=tenant_id, debito_id=debito_id)


async def atualizar_debito(db: AsyncSession, *, tenant_id: int, debito_id: int,
                           usuario_id: int, payload: DebitoUpdate) -> Debito:
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id)
    if d.situacao_tramitacao not in (
        est.RASCUNHO, est.AJUSTE_GESTOR, est.AJUSTE_VALIDACAO, est.AJUSTE_AUTORIDADE,
    ):
        raise PagamentoDebitoError(
            "Só é possível editar débitos em rascunho ou em ajuste.",
            status.HTTP_409_CONFLICT)
    dados = payload.model_dump(exclude_unset=True)
    parcelas_novas = dados.pop("parcelas", None)
    valor_total = dados.get("valor_total", d.valor_total)
    if parcelas_novas is not None:
        _validar_parcelas(payload.parcelas, valor_total)
    elif "valor_total" in dados:
        atuais = await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id)
        soma = sum((p.valor for p in atuais), Decimal("0"))
        if soma != valor_total:
            raise PagamentoDebitoError(
                f"Soma das parcelas ({soma}) difere do novo valor total ({valor_total}).",
                status.HTTP_422_UNPROCESSABLE_ENTITY)
    # valida refs alteradas
    class _Ref:  # payload efetivo para _validar_refs
        id_fornecedor = dados.get("id_fornecedor", d.id_fornecedor)
        id_natureza = dados.get("id_natureza", d.id_natureza)
        id_fonte_recursos = dados.get("id_fonte_recursos", d.id_fonte_recursos)
        id_conta = dados.get("id_conta", d.id_conta)
        id_contrato = dados.get("id_contrato", d.id_contrato)
        id_unidade = dados.get("id_unidade", d.id_unidade)
    await _validar_refs(db, tenant_id=tenant_id, payload=_Ref)
    alterados: set[str] = set()
    if d.situacao_tramitacao != est.RASCUNHO:
        alterados = pv.campos_materiais_alterados(d, dados)
        if alterados:
            campos = ", ".join(sorted(alterados))
            await pv.congelar_versao(
                db, debito=d, motivo=f"Alteração material: {campos}",
                usuario_id=usuario_id)
            await audit.log(
                db, tenant_id=tenant_id, id_usuario=usuario_id,
                acao="debito.versao_criada", entidade="debito", id_entidade=d.id,
                payload={"campos_alterados": sorted(alterados), "versao": d.versao})
    data_liquidacao_mudou = ("data_liquidacao" in dados
                             and dados["data_liquidacao"] != d.data_liquidacao)
    # O retorno do sistema financeiro deixa de valer quando o débito muda por
    # baixo dele (0144): mexer no valor ou no número do empenho derruba o
    # `revisado`, para a divergência com a origem aparecer na tela em vez de
    # ficar com cara de conferido. Os VALORES não são apagados — apagá-los
    # perderia o que a origem disse; o que cai é a marca de conferência.
    if d.revisado and any(
        campo in dados and dados[campo] != getattr(d, campo)
        for campo in ("valor_total", "numero_ne")
    ):
        d.revisado = False
    for k, v in dados.items():
        setattr(d, k, v)
    if parcelas_novas is not None:
        for p in await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id):
            p.excluido = True; p.atualizado_em = _utcnow()
        for p in payload.parcelas:
            db.add(Parcela(tenant_id=tenant_id, id_debito=d.id, numero=p.numero,
                           valor=p.valor, vencimento=p.vencimento, criado_em=_utcnow()))
    if data_liquidacao_mudou:
        posicao = await cron.obter_posicao(db, tenant_id=tenant_id, id_debito=d.id)
        if posicao is not None:
            await cron.regravar_marco(
                db, tenant_id=tenant_id, debito=d,
                data_liquidacao_nova=d.data_liquidacao)
            status_atual = est.status_legado(
                d.situacao_tramitacao, d.situacao_fila, d.situacao_pagamento)
            db.add(DebitoHistorico(
                tenant_id=tenant_id, id_debito=d.id, status_anterior=status_atual,
                status_novo=status_atual, acao="MARCO_REGRAVADO",
                justificativa=f"Marco regravado para {d.data_liquidacao.isoformat()}.",
                id_usuario=usuario_id, criado_em=_utcnow(), versao_debito=d.versao))
    if alterados:
        # A CHAVE da posição (categoria efetiva, unidade, fonte) não é o
        # marco — não gera MARCO_REGRAVADO nem histórico próprio, só
        # acompanha a edição material que a moveu. A posição se recoloca
        # sozinha na ordenação por ser window function sobre esses campos.
        posicao = await cron.obter_posicao(db, tenant_id=tenant_id, id_debito=d.id)
        if posicao is not None:
            contrato_novo = await cron.obter_contrato(
                db, tenant_id=tenant_id, id_contrato=d.id_contrato)
            categoria_nova = cron.categoria_do_debito(d, contrato_novo)
            if categoria_nova is None:
                raise PagamentoDebitoError(
                    "Débito sem contrato precisa de categoria para permanecer na fila "
                    "cronológica.", status.HTTP_422_UNPROCESSABLE_ENTITY)
            if (categoria_nova, d.id_unidade, d.id_fonte_recursos) != (
                    posicao.categoria, posicao.id_unidade, posicao.id_fonte_recursos):
                posicao.categoria = categoria_nova
                posicao.id_unidade = d.id_unidade
                posicao.id_fonte_recursos = d.id_fonte_recursos
                posicao.atualizado_em = _utcnow()
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def excluir_debito(db: AsyncSession, *, tenant_id: int, debito_id: int) -> None:
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id)
    if d.situacao_tramitacao not in (
        est.RASCUNHO, est.REJEITADA_GESTOR, est.INDEFERIDA_AUTORIDADE, est.CANCELADA,
    ):
        raise PagamentoDebitoError("Só é possível excluir rascunhos/rejeitados/cancelados.",
                                   status.HTTP_409_CONFLICT)
    d.excluido = True; d.atualizado_em = _utcnow(); await db.commit()


async def nomes_fornecedores(db: AsyncSession, *, tenant_id: int, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    rows = (await db.execute(select(Fornecedor.id, Fornecedor.nome).where(
        Fornecedor.tenant_id == tenant_id, Fornecedor.id.in_(ids)))).all()
    return {r[0]: r[1] for r in rows}


async def nomes_usuarios(db: AsyncSession, *, tenant_id: int, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    rows = (await db.execute(select(Usuario.id, Usuario.nome).where(
        Usuario.tenant_id == tenant_id, Usuario.id.in_(ids)))).all()
    return {r[0]: r[1] for r in rows}


async def validadores_do_debito(db: AsyncSession, *, tenant_id: int, debito_id: int) -> set[int]:
    """Usuários que VALIDARAM o débito — não podem autorizá-lo (RF-SEG-01)."""
    rows = (await db.execute(select(DebitoHistorico.id_usuario).where(
        DebitoHistorico.tenant_id == tenant_id, DebitoHistorico.id_debito == debito_id,
        DebitoHistorico.acao == "VALIDADO"))).scalars().all()
    return {r for r in rows if r is not None}


def _exigir_pre_autorizacao(d: Debito) -> None:
    """`confirmar_liquidacao` é permitida em qualquer etapa pré-autorização e
    não-terminal — equivalente aos 4 status legados que a versão anterior
    desta guarda listava (`RASCUNHO/DEVOLVIDO/EM_VALIDACAO/VALIDADO`), só que
    por tramitação em vez de status: o `not in (TERMINAIS ∪ {AUTORIZADA})`
    cobre exatamente RASCUNHO + os 3 AJUSTE_* + os 3 AGUARDANDO_* — os mesmos
    7 estados que os 4 valores legados mapeavam (§4.5)."""
    if d.situacao_tramitacao in est.TERMINAIS or d.situacao_tramitacao == est.AUTORIZADA:
        raise PagamentoDebitoError(
            f"Transição inválida: débito está em '{d.situacao_tramitacao}' "
            "(a liquidação só pode ser confirmada antes da autorização).",
            status.HTTP_409_CONFLICT)


_ETAPA_DO_AJUSTE = {
    "GESTOR": est.AJUSTE_GESTOR,
    "VALIDACAO": est.AJUSTE_VALIDACAO,
    "AUTORIDADE": est.AJUSTE_AUTORIDADE,
}
# Para onde volta depois de respondido. Nesta fatia o retorno é sempre à etapa
# que pediu — a regra de "alteração material volta ao gestor" chega na F2, junto
# com o versionamento que sabe distinguir material de não material.
_RETORNO_DO_AJUSTE = {
    est.AJUSTE_GESTOR: est.AGUARDANDO_GESTOR,
    est.AJUSTE_VALIDACAO: est.AGUARDANDO_VALIDACAO,
    est.AJUSTE_AUTORIDADE: est.AGUARDANDO_AUTORIDADE,
}


async def _carregar_para_decisao(db, *, tenant_id: int, debito_id: int,
                                 lock_version: int) -> Debito:
    """Carrega com lock de linha e confere a versão otimista.

    O `for_update` é o que impede duas decisões concorrentes de lerem o mesmo
    `lock_version` e passarem as duas pela conferência.
    """
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id, for_update=True)
    grd.assert_lock_version(d, esperado=lock_version)
    return d


async def enviar_para_gestor(db: AsyncSession, *, tenant_id: int, debito_id: int,
                             usuario_id: int, lock_version: int,
                             ip: str | None = None) -> Debito:
    """Unidade setorial envia a solicitação ao gestor da pasta.

    Sucede `enviar_validacao`, que mandava direto para a conferência documental
    — pulando o juízo de mérito, que é do gestor.
    """
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao != est.RASCUNHO:
        raise PagamentoDebitoError(
            f"Só se envia ao gestor uma solicitação em rascunho "
            f"(esta está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    parcelas = await listar_parcelas(db, tenant_id=tenant_id, debito_id=d.id)
    if not parcelas:
        raise PagamentoDebitoError("Débito sem parcelas.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    soma = sum((p.valor for p in parcelas), Decimal("0"))
    if soma != d.valor_total:
        raise PagamentoDebitoError(
            f"Soma das parcelas ({soma}) difere do valor total ({d.valor_total}).",
            status.HTTP_422_UNPROCESSABLE_ENTITY)
    _registrar_transicao(db, debito=d, acao="ENVIADO", usuario_id=usuario_id,
                         tramitacao=est.AGUARDANDO_GESTOR, ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def gestor_autorizar(db: AsyncSession, *, tenant_id: int, debito_id: int,
                           usuario_id: int, lock_version: int,
                           ip: str | None = None) -> Debito:
    """Gestor da pasta autoriza o mérito e a conveniência da despesa."""
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao != est.AGUARDANDO_GESTOR:
        raise PagamentoDebitoError(
            f"Esta solicitação não está aguardando o gestor "
            f"(está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    grd.assert_segregacao(d, usuario_id=usuario_id, ato="GERIR")
    d.id_gestor_decisor = usuario_id
    _registrar_transicao(db, debito=d, acao="AUTORIZADO_GESTOR", usuario_id=usuario_id,
                         tramitacao=est.AGUARDANDO_VALIDACAO, ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def gestor_rejeitar(db: AsyncSession, *, tenant_id: int, debito_id: int,
                          usuario_id: int, lock_version: int, justificativa: str,
                          ip: str | None = None) -> Debito:
    """Gestor rejeita a despesa. Encerra o processo; a decisão fica no histórico."""
    justificativa = (justificativa or "").strip()
    if not justificativa:
        raise PagamentoDebitoError("A rejeição exige justificativa.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao != est.AGUARDANDO_GESTOR:
        raise PagamentoDebitoError(
            f"Só o gestor rejeita, e só enquanto a solicitação o aguarda "
            f"(esta está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    grd.assert_segregacao(d, usuario_id=usuario_id, ato="GERIR")
    d.id_gestor_decisor = usuario_id
    _registrar_transicao(db, debito=d, acao="REJEITADO_GESTOR", usuario_id=usuario_id,
                         tramitacao=est.REJEITADA_GESTOR, justificativa=justificativa, ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def solicitar_ajuste(db: AsyncSession, *, tenant_id: int, debito_id: int,
                           usuario_id: int, lock_version: int, etapa: str,
                           motivo: str, descricao: str, transacao_responsavel: str,
                           tipo: str, prazo: date | None = None,
                           campos_relacionados: list[str] | None = None,
                           ip: str | None = None) -> Debito:
    """Devolve para correção, a partir de qualquer das três etapas decisórias.

    F2: além da transição de estado, abre um `PedidoAjuste` estruturado — com
    responsável (`transacao_responsavel`), materialidade (`tipo`) e prazo —
    que é o que a unidade vê e responde. `motivo` dobra também como a
    justificativa gravada no histórico da transição.
    """
    destino = _ETAPA_DO_AJUSTE.get(etapa)
    if destino is None:
        raise PagamentoDebitoError(f"Etapa desconhecida: '{etapa}'.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    origem_por_etapa = {
        "GESTOR": est.AGUARDANDO_GESTOR,
        "VALIDACAO": est.AGUARDANDO_VALIDACAO,
        "AUTORIDADE": est.AGUARDANDO_AUTORIDADE,
    }
    origem = origem_por_etapa[etapa]
    if d.situacao_tramitacao != origem:
        raise PagamentoDebitoError(
            f"A etapa '{etapa}' não é a responsável atual por esta solicitação "
            f"(ela está em '{d.situacao_tramitacao}').",
            status.HTTP_409_CONFLICT,
        )
    ato_por_etapa = {
        "GESTOR": "GERIR",
        "VALIDACAO": "VALIDAR",
        "AUTORIDADE": "AUTORIZAR",
    }
    grd.assert_segregacao(d, usuario_id=usuario_id, ato=ato_por_etapa[etapa])
    motivo_limpo = (motivo or "").strip()
    if not motivo_limpo:
        raise PagamentoDebitoError(
            "O pedido de ajuste exige que se diga o que precisa ser corrigido.",
            status.HTTP_422_UNPROCESSABLE_ENTITY)
    _registrar_transicao(db, debito=d, acao="AJUSTE_SOLICITADO", usuario_id=usuario_id,
                         tramitacao=destino, justificativa=motivo_limpo, ip=ip)
    await cron.reavaliar_debito(db, tenant_id=tenant_id, debito_id=d.id, usuario_id=usuario_id)
    pedido = await ajustes.criar_pedido(
        db, tenant_id=tenant_id, debito=d, usuario_id=usuario_id, etapa=etapa,
        motivo=motivo_limpo, descricao=descricao, transacao_responsavel=transacao_responsavel,
        tipo=tipo, prazo=prazo, campos_relacionados=campos_relacionados)
    await audit.log(
        db, tenant_id=tenant_id, id_usuario=usuario_id,
        acao="debito.ajuste_solicitado", entidade="debito", id_entidade=d.id,
        payload={"pedido_ajuste_id": pedido.id, "etapa": etapa,
                 "transacao_responsavel": transacao_responsavel, "tipo": tipo})
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def responder_ajuste(db: AsyncSession, *, tenant_id: int, debito_id: int,
                           usuario_id: int, lock_version: int,
                           ip: str | None = None) -> Debito:
    """Unidade reenvia após responder o(s) pedido(s) de ajuste pendente(s).

    Reenvio (F2, §4.3): exige que TODOS os pedidos `ABERTO` da etapa tenham
    sido respondidos ou cancelados — 409 caso contrário. O destino depende da
    materialidade (Ruling 3, revisado no review final): se, desde a abertura
    do mais antigo pedido AINDA NÃO RESOLVIDO desta rodada — RESPONDIDO ou
    CANCELADO, não só RESPONDIDO —, o débito ganhou versão nova
    (`d.versao > menor versao_debito da rodada`), as aprovações de gestor e
    validador são invalidadas e o débito volta ao GESTOR, não à etapa que
    pediu o ajuste — reabrir o mérito depois de mudar algo material é o ponto
    central da fatia. Considerar também os CANCELADOS fecha a fuga em que a
    validação cancela e reabre o pedido pós-edição: um pedido novo, nascido já
    na versão editada, não pode "esquecer" que a edição aconteceu. Sem
    alteração material, o retorno é o de sempre: à etapa que abriu o ajuste
    (`_RETORNO_DO_AJUSTE`).
    """
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    etapa = ajustes.ETAPA_POR_SITUACAO.get(d.situacao_tramitacao)
    if etapa is None:
        raise PagamentoDebitoError(
            f"Esta solicitação não tem ajuste pendente "
            f"(está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    abertos = await ajustes.pedidos_pendentes_da_etapa(
        db, tenant_id=tenant_id, debito_id=debito_id, etapa=etapa)
    if abertos:
        lista = "; ".join(f"#{p.id}: {p.motivo}" for p in abertos)
        raise PagamentoDebitoError(
            f"Há pedido(s) de ajuste ainda não respondido(s): {lista}.",
            status.HTTP_409_CONFLICT)
    todos = await ajustes.listar_pedidos(db, tenant_id=tenant_id, debito_id=debito_id)
    respondidos = [p for p in todos
                   if p.etapa_solicitante == etapa and p.situacao == "RESPONDIDO"]
    # Materialidade (Ruling do review final): comparar `d.versao` só contra os
    # RESPONDIDO deixa escapar o caso em que o pedido que testemunhou a edição
    # foi CANCELADO e substituído por outro, nascido já na versão pós-edição —
    # o `min` do pedido novo "esquece" a versão antiga e material vira False
    # incorretamente. A correção usa os pedidos da etapa desta RODADA, isto é,
    # com `situacao != 'RESOLVIDO'`: como `abertos` já foi conferido vazio
    # acima, o que sobra é exatamente RESPONDIDO + CANCELADO. `RESOLVIDO` só é
    # atribuído aqui embaixo, ao final desta própria função — nunca em nenhum
    # outro ponto do código —, então pedidos RESOLVIDOS pertencem sempre a uma
    # passagem ANTERIOR por esta etapa (já fechada por um reenvio passado) e
    # ficam de fora, não reativando materialidade antiga.
    rodada_atual = [p for p in todos
                    if p.etapa_solicitante == etapa and p.situacao != "RESOLVIDO"]
    material = bool(rodada_atual) and d.versao > min(p.versao_debito for p in rodada_atual)
    destino = est.AGUARDANDO_GESTOR if material else _RETORNO_DO_AJUSTE[d.situacao_tramitacao]
    if material:
        d.id_gestor_decisor = None
        d.id_validador = None
        # Linha de histórico própria — NÃO é uma transição do grafo (a
        # tramitação não muda aqui; a mudança de tramitação é a de
        # `_registrar_transicao` logo abaixo). INSERT direto de propósito.
        status_atual = est.status_legado(
            d.situacao_tramitacao, d.situacao_fila, d.situacao_pagamento)
        db.add(DebitoHistorico(
            tenant_id=tenant_id, id_debito=d.id,
            status_anterior=status_atual, status_novo=status_atual,
            acao="APROVACOES_INVALIDADAS",
            justificativa=f"Aprovações de gestor e validador invalidadas pela versão {d.versao}.",
            id_usuario=usuario_id, ip_origem=ip, criado_em=_utcnow(),
            versao_debito=d.versao,
            situacao_tramitacao_anterior=d.situacao_tramitacao,
            situacao_tramitacao_nova=d.situacao_tramitacao))
        await audit.log(
            db, tenant_id=tenant_id, id_usuario=usuario_id,
            acao="debito.aprovacoes_invalidadas", entidade="debito", id_entidade=d.id,
            payload={"versao": d.versao})
    _registrar_transicao(db, debito=d, acao="REENVIADO", usuario_id=usuario_id,
                         tramitacao=destino, ip=ip)
    await cron.reavaliar_debito(db, tenant_id=tenant_id, debito_id=d.id, usuario_id=usuario_id)
    agora = _utcnow()
    for p in respondidos:
        p.situacao = "RESOLVIDO"
        p.resolvido_em = agora
    d.atualizado_em = agora; await db.commit(); await db.refresh(d)
    return d


async def validar(db: AsyncSession, *, tenant_id: int, debito_id: int,
                  usuario_id: int, lock_version: int,
                  ip: str | None = None) -> Debito:
    """Validador da Secretaria de Finanças aprova a conformidade documental e financeira.

    Não rejeita — só aprova ou devolve para ajuste via `solicitar_ajuste`.
    A rejeição é prerrogativa do Gestor (antes) e da Autoridade (depois).

    AGUARDANDO_VALIDACAO → AGUARDANDO_AUTORIDADE."""
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao != est.AGUARDANDO_VALIDACAO:
        raise PagamentoDebitoError(
            f"Esta solicitação não está aguardando a validação financeira "
            f"(está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    if not d.liquidacao_confirmada:
        raise PagamentoDebitoError(
            "A liquidação deve ser confirmada antes da validação financeira.",
            status.HTTP_422_UNPROCESSABLE_ENTITY)
    from . import pagamentos_checklist as checklist
    pendentes = await checklist.checklist_pendente(
        db, tenant_id=tenant_id, debito_id=debito_id)
    if pendentes:
        raise PagamentoDebitoError(
            "Checklist obrigatório pendente: " + "; ".join(pendentes),
            status.HTTP_422_UNPROCESSABLE_ENTITY)
    grd.assert_segregacao(d, usuario_id=usuario_id, ato="VALIDAR")
    d.id_validador = usuario_id
    _registrar_transicao(db, debito=d, acao="VALIDADO", usuario_id=usuario_id,
                         tramitacao=est.AGUARDANDO_AUTORIDADE, ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def autoridade_indeferir(db: AsyncSession, *, tenant_id: int, debito_id: int,
                               usuario_id: int, lock_version: int, justificativa: str,
                               ip: str | None = None) -> Debito:
    """Autoridade rejeita a despesa. Encerra o processo.

    AGUARDANDO_AUTORIDADE → INDEFERIDA_AUTORIDADE."""
    justificativa = (justificativa or "").strip()
    if not justificativa:
        raise PagamentoDebitoError("A indeferição exige justificativa.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao != est.AGUARDANDO_AUTORIDADE:
        raise PagamentoDebitoError(
            f"Só a autoridade indeferir, e só enquanto a solicitação a aguarda "
            f"(esta está em '{d.situacao_tramitacao}').", status.HTTP_409_CONFLICT)
    grd.assert_segregacao(d, usuario_id=usuario_id, ato="AUTORIZAR")
    _registrar_transicao(db, debito=d, acao="INDEFERIDO", usuario_id=usuario_id,
                         tramitacao=est.INDEFERIDA_AUTORIDADE, justificativa=justificativa, ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def cancelar(db: AsyncSession, *, tenant_id: int, debito_id: int, usuario_id: int,
                   lock_version: int, justificativa: str,
                   ip: str | None = None) -> Debito:
    """Cancela a solicitação de qualquer etapa não-terminal. Encerra o processo.

    É um porto seguro para quando a solicitação não pode prosseguir — erro de entrada,
    despesa já paga por outro caminho, mudança de política, etc."""
    justificativa = (justificativa or "").strip()
    if not justificativa:
        raise PagamentoDebitoError("O cancelamento exige justificativa.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    d = await _carregar_para_decisao(db, tenant_id=tenant_id, debito_id=debito_id,
                                     lock_version=lock_version)
    if d.situacao_tramitacao in est.TERMINAIS or d.situacao_tramitacao == est.AUTORIZADA:
        raise PagamentoDebitoError(
            f"Solicitação já encerrada ou autorizada ('{d.situacao_tramitacao}'); "
            "não pode ser cancelada.",
            status.HTTP_409_CONFLICT)
    tem_posicao = await cron.obter_posicao(db, tenant_id=tenant_id, id_debito=d.id) is not None
    _registrar_transicao(db, debito=d, acao="CANCELADO", usuario_id=usuario_id,
                         tramitacao=est.CANCELADA,
                         fila=est.RETIRADA if tem_posicao else None,
                         justificativa=justificativa, ip=ip)
    if tem_posicao:
        await cron.retirar_da_fila(db, tenant_id=tenant_id, id_debito=d.id)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def registrar_empenho(db: AsyncSession, *, tenant_id: int, debito_id: int,
                            usuario_id: int, valor_empenhado: Decimal,
                            numero_ne: str | None = None,
                            ip: str | None = None) -> Debito:
    """Grava o retorno do sistema financeiro sobre o empenho (migration 0144).

    Não é ato de rito: não muda nenhuma das três dimensões, não valida etapa e
    não mexe em saldo. O comprometido continua sendo do solicitado e autorizado
    (`pagamentos_caixa.comprometido_conta`) — empenho aqui é informação de
    conferência, decisão do Jorge em 2026-11-24.

    Idempotente por valor: regravar o MESMO valor (e mesmo número) é no-op e não
    polui a trilha. Valor diferente sobrescreve — "se mudar na conciliação vai
    vir o novo falar e a gente atualiza" — e deixa linha de histórico dizendo de
    quanto para quanto.
    """
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id)
    if valor_empenhado is None or valor_empenhado < 0:
        raise PagamentoDebitoError("Valor empenhado deve ser maior ou igual a zero.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)
    numero_novo = numero_ne if numero_ne is not None else d.numero_ne
    if d.valor_empenhado == valor_empenhado and d.numero_ne == numero_novo and d.revisado:
        return d
    anterior = d.valor_empenhado
    d.valor_empenhado = valor_empenhado
    d.numero_ne = numero_novo
    d.revisado = True
    de = "—" if anterior is None else f"{anterior}"
    _registrar_transicao(
        db, debito=d, acao="EMPENHO_REGISTRADO", usuario_id=usuario_id,
        justificativa=f"Empenho do sistema financeiro: {de} → {valor_empenhado}", ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


async def confirmar_liquidacao(db: AsyncSession, *, tenant_id: int, debito_id: int,
                               usuario_id: int, data_liquidacao=None,
                               valor_liquidado: Decimal | None = None,
                               ip: str | None = None) -> Debito:
    """Confirma a liquidação (recebimento/atesto) — pré-requisito para validar/autorizar
    (RF-VAL-02/RN-01). Permitido nas etapas pré-validação; não muda o status.

    F3: também registra o débito na fila cronológica
    (`pagamentos_cronologia.registrar_na_fila`), exigindo categoria resolvida
    (do contrato ou do próprio débito) — 422 se nenhuma das duas existir.
    Idempotente: reliquidar (ou confirmar de novo) com a MESMA data é no-op.
    Reliquidar com data DIFERENTE do marco já registrado é 409 — o marco é
    imutável fora do fluxo de ajuste (senão `DebitoOut.data_liquidacao`
    divergiria silenciosamente da data que ordena a fila); a correção é a
    edição material de `data_liquidacao` (`atualizar_debito` em AJUSTE_*),
    que regrava o marco e deixa histórico `MARCO_REGRAVADO`."""
    d = await obter_debito(db, tenant_id=tenant_id, debito_id=debito_id)
    _exigir_pre_autorizacao(d)
    data_liquidacao = data_liquidacao or hoje_brasilia()

    contrato = await cron.obter_contrato(db, tenant_id=tenant_id, id_contrato=d.id_contrato)
    if cron.categoria_do_debito(d, contrato) is None:
        raise PagamentoDebitoError(
            "Débito sem contrato precisa de categoria para confirmar a liquidação.",
            status.HTTP_422_UNPROCESSABLE_ENTITY)

    posicao_existente = await cron.obter_posicao(db, tenant_id=tenant_id, id_debito=d.id)
    if posicao_existente is not None and posicao_existente.marco_em.date() != data_liquidacao:
        raise PagamentoDebitoError(
            "O marco da fila cronológica é imutável após o registro; para corrigir a data "
            "de liquidação, use a edição material do débito (fluxo de ajuste).",
            status.HTTP_409_CONFLICT)

    if valor_liquidado is not None and valor_liquidado < 0:
        raise PagamentoDebitoError("Valor liquidado deve ser maior ou igual a zero.",
                                   status.HTTP_422_UNPROCESSABLE_ENTITY)

    d.liquidacao_confirmada = True
    d.data_liquidacao = data_liquidacao
    # Retorno do sistema financeiro (0144): só escreve quando veio valor —
    # liquidar sem valor continua valendo e não apaga o que já estava lá.
    sufixo_valor = ""
    if valor_liquidado is not None:
        d.valor_liquidado = valor_liquidado
        d.revisado = True
        sufixo_valor = f"; valor liquidado {valor_liquidado}"
    await cron.registrar_na_fila(db, tenant_id=tenant_id, debito=d, data_liquidacao=data_liquidacao)
    _registrar_transicao(db, debito=d, acao="LIQUIDADO", usuario_id=usuario_id,
                         fila=est.REGISTRADA,
                         justificativa=(f"Liquidação em {d.data_liquidacao.isoformat()}"
                                        f"{sufixo_valor}"), ip=ip)
    d.atualizado_em = _utcnow(); await db.commit(); await db.refresh(d)
    return d


def debito_out(d: Debito, *, nome_fornecedor: str) -> dict:
    return {
        "id": d.id, "id_fornecedor": d.id_fornecedor, "nome_fornecedor": nome_fornecedor,
        "id_natureza": d.id_natureza, "id_fonte_recursos": d.id_fonte_recursos,
        "id_conta": d.id_conta, "id_conta_pagadora": d.id_conta_pagadora,
        "id_contrato": d.id_contrato,
        "valor_total": d.valor_total, "competencia": d.competencia,
        "numero_ne": d.numero_ne, "numero_nf": d.numero_nf, "criticidade": d.criticidade,
        "urgente": d.urgente, "justificativa_urgencia": d.justificativa_urgencia,
        "descricao": d.descricao,
        "situacao_tramitacao": d.situacao_tramitacao,
        "situacao_fila": d.situacao_fila,
        "situacao_pagamento": d.situacao_pagamento,
        "id_unidade": d.id_unidade, "versao": d.versao,
        "lock_version": d.lock_version,
        "id_gestor_decisor": d.id_gestor_decisor, "id_validador": d.id_validador,
        "id_usuario_solicitante": d.id_usuario_solicitante,
        "liquidacao_confirmada": d.liquidacao_confirmada, "data_liquidacao": d.data_liquidacao,
        "valor_empenhado": d.valor_empenhado, "valor_liquidado": d.valor_liquidado,
        "revisado": d.revisado,
        "categoria": d.categoria,
        "criado_em": d.criado_em, "atualizado_em": d.atualizado_em,
    }
