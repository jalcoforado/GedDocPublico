"""Ofício circular (SI-97, RF-07): um mesmo processo enviado de uma vez a
várias unidades, cada uma dando ciência. Regras em `docs/oficio-circular.md`.

**Não é tramitação.** O processo tem UM lugar (`id_local_atual`) e um
encaminhamento pendente por vez; mandar para N unidades ao mesmo tempo
quebraria a caixa, a permanência e os relatórios. A circular é uma CÓPIA
(SI-96, `services/corresponsaveis.py`) que exige ciência: cada destino vira
uma linha de quem acompanha com `circular = true`. Por isso o sigilo (vínculo
do restrito, credencial do reservado+), o aviso no sino e o "Sair da cópia"
valem igual, sem regra paralela.

- **Enviar**: quem pode pôr em cópia (`processo:atualizar` + acesso). Todas
  as unidades têm de ser do município, conferidas ANTES de gravar qualquer
  uma (422). Unidade que já recebeu esta circular, ou onde o processo está,
  é pulada; cópia simples vira circular (fecha e abre linha: histórico).
- **Ciência**: UMA por unidade, por qualquer servidor lotado nela (principal
  ou secundária), com quem e quando. A caixa "Ciência pendente" da unidade
  (`processos._predicado_caixa`) lista o que falta.
- **Resposta**: processo NOVO aberto pela unidade, ligado à linha dela
  (`id_processo_resposta`) na própria abertura (`abertura_processo`).
  Responder conta como ciência. Uma resposta por unidade.
- **Listas salvas** (`ListaUnidades`): grupos de unidades do próprio
  usuário, para reaproveitar no seletor. Só o dono vê.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..models import ListaUnidades, Processo, TipoUnidadeTrabalho, UnidadeTrabalho, Usuario
from ..models import ProcessoCorresponsavel as PC
from ..models.corresponsavel import PAPEL_COPIA
from ..schemas.circular import (
    CircularDestinoOut,
    CircularPainel,
    ListaUnidadesOut,
    UnidadeDestinoOpcao,
)
from . import corresponsaveis as cs
from .corresponsaveis import (
    CorresponsavelConflito,
    CorresponsavelInvalido,
    CorresponsavelNaoEncontrado,
    CorresponsavelProibido,
)
from .sigilo import ids_lotacao


async def _linhas(db: AsyncSession, processo_id: int, *, tenant_id: int):
    Enviou = aliased(Usuario)
    Ciente = aliased(Usuario)
    Removeu = aliased(Usuario)
    Resposta = aliased(Processo)
    return (
        await db.execute(
            select(
                PC,
                UnidadeTrabalho.unidade_trabalho,
                Enviou.nome,
                Ciente.nome,
                Removeu.nome,
                Resposta.numero_processo,
                Resposta.data_hora_abertura,
            )
            .outerjoin(
                UnidadeTrabalho,
                (UnidadeTrabalho.id == PC.id_unidade) & (UnidadeTrabalho.tenant_id == tenant_id),
            )
            .join(Enviou, Enviou.id == PC.id_usuario_adicionou)
            .outerjoin(Ciente, Ciente.id == PC.id_usuario_ciencia)
            .outerjoin(Removeu, Removeu.id == PC.id_usuario_removeu)
            .outerjoin(
                Resposta,
                (Resposta.id == PC.id_processo_resposta) & (Resposta.tenant_id == tenant_id),
            )
            .where(
                PC.tenant_id == tenant_id,
                PC.id_processo == processo_id,
                PC.circular.is_(True),
            )
            .order_by(
                PC.removido_em.is_not(None),
                PC.ciencia_em.is_not(None),
                UnidadeTrabalho.unidade_trabalho,
                PC.id,
            )
        )
    ).all()


async def painel(
    db: AsyncSession, processo_id: int, *, tenant_id: int, usuario_id: int
) -> CircularPainel:
    await cs._processo(db, processo_id, tenant_id)
    lotacoes = set(await ids_lotacao(db, tenant_id=tenant_id, id_usuario=usuario_id))
    destinos: list[CircularDestinoOut] = []
    pendentes: list[int] = []
    minhas: list[int] = []
    for pc, unidade, enviou, ciente, removeu, numero_resp, resp_em in await _linhas(
        db, processo_id, tenant_id=tenant_id
    ):
        ativo = pc.removido_em is None
        destinos.append(
            CircularDestinoOut(
                id=pc.id,
                id_unidade=pc.id_unidade,
                unidade=unidade,
                ativo=ativo,
                id_usuario_enviou=pc.id_usuario_adicionou,
                nome_enviou=enviou,
                enviado_em=pc.adicionado_em,
                ciencia_em=pc.ciencia_em,
                id_usuario_ciencia=pc.id_usuario_ciencia,
                nome_ciencia=ciente,
                id_processo_resposta=pc.id_processo_resposta,
                numero_resposta=numero_resp,
                respondido_em=resp_em if pc.id_processo_resposta else None,
                removido_em=pc.removido_em,
                nome_removeu=removeu,
            )
        )
        if ativo and pc.id_unidade in lotacoes:
            minhas.append(pc.id)
            if pc.ciencia_em is None:
                pendentes.append(pc.id)
    ativos = [d for d in destinos if d.ativo]
    return CircularPainel(
        destinos=destinos,
        total=len(ativos),
        com_ciencia=sum(1 for d in ativos if d.ciencia_em is not None),
        com_resposta=sum(1 for d in ativos if d.id_processo_resposta is not None),
        minhas_pendentes=pendentes,
        minhas_unidades=minhas,
    )


async def unidades_destino(
    db: AsyncSession, processo_id: int, *, tenant_id: int
) -> list[UnidadeDestinoOpcao]:
    """Todas as unidades do município, com pai e tipo (para os atalhos do
    organograma), marcando as que não podem receber agora."""
    processo = await cs._processo(db, processo_id, tenant_id)
    ja = set(
        (
            await db.execute(
                select(PC.id_unidade).where(
                    PC.tenant_id == tenant_id,
                    PC.id_processo == processo_id,
                    PC.circular.is_(True),
                    PC.removido_em.is_(None),
                )
            )
        ).scalars().all()
    )
    rows = (
        await db.execute(
            select(UnidadeTrabalho, TipoUnidadeTrabalho.tipo_unidade_trabalho)
            .outerjoin(
                TipoUnidadeTrabalho,
                (TipoUnidadeTrabalho.id == UnidadeTrabalho.id_tipo_unidade_trabalho)
                & (TipoUnidadeTrabalho.tenant_id == tenant_id)
                & TipoUnidadeTrabalho.excluido.is_(False),
            )
            .where(UnidadeTrabalho.tenant_id == tenant_id, UnidadeTrabalho.excluido.is_(False))
            .order_by(UnidadeTrabalho.unidade_trabalho, UnidadeTrabalho.id)
        )
    ).all()
    saida = []
    for u, tipo in rows:
        motivo = None
        if u.id in ja:
            motivo = "Já recebeu esta circular."
        elif u.id == processo.id_local_atual:
            motivo = "O processo está nesta unidade."
        saida.append(
            UnidadeDestinoOpcao(
                id=u.id,
                nome=u.unidade_trabalho,
                sigla=u.sigla,
                id_unidade_pai=u.id_unidade_pai,
                id_tipo=u.id_tipo_unidade_trabalho if tipo else None,
                tipo=tipo,
                indisponivel=motivo,
            )
        )
    return saida


async def enviar(
    db: AsyncSession,
    processo_id: int,
    ids_unidade: list[int],
    *,
    tenant_id: int,
    usuario_id: int,
) -> CircularPainel:
    from .audit import log as audit_log

    processo = await cs._processo(db, processo_id, tenant_id)
    if processo.situacao == "rascunho":
        raise CorresponsavelConflito(
            "Rascunho não pode ser enviado como circular. Abra o processo primeiro."
        )
    ids = list(dict.fromkeys(ids_unidade))
    if not ids:
        raise CorresponsavelInvalido("Escolha ao menos uma unidade.")
    # Tudo ou nada na validação: nenhuma unidade de fora do município (SI-80).
    unidades = {
        u: await cs._unidade_do_municipio(db, u, tenant_id=tenant_id) for u in ids
    }

    agora = datetime.now()
    novas: list[int] = []
    for id_unidade, unidade in unidades.items():
        if id_unidade == processo.id_local_atual:
            continue
        atual = await cs._ativo_unidade(
            db, tenant_id=tenant_id, processo_id=processo_id, id_unidade=id_unidade
        )
        if atual is not None:
            if atual.circular:
                continue
            # Cópia simples vira circular: fecha e abre (histórico).
            await cs._fechar(
                db, atual, tenant_id=tenant_id, usuario_id=usuario_id,
                acao="processo.copia_virou_circular",
            )
            await db.flush()
        db.add(
            PC(
                tenant_id=tenant_id,
                id_processo=processo_id,
                id_unidade=id_unidade,
                papel=PAPEL_COPIA,
                circular=True,
                id_usuario_adicionou=usuario_id,
                adicionado_em=agora,
            )
        )
        novas.append(id_unidade)

    if not novas:
        raise CorresponsavelConflito(
            "Todas as unidades escolhidas já receberam esta circular "
            "(ou são onde o processo está)."
        )
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.circular_enviada",
        entidade="processo",
        id_entidade=processo_id,
        payload={"ids_unidade": novas},
    )
    try:
        await db.commit()
    except IntegrityError:
        # Dois envios ao mesmo tempo: o índice único parcial pegou o segundo.
        await db.rollback()
        raise CorresponsavelConflito("Outra pessoa acabou de enviar para uma destas unidades.")

    await _avisar_destinos(db, processo, novas, tenant_id=tenant_id, usuario_id=usuario_id,
                           nomes={u: unidades[u].unidade_trabalho for u in novas})
    return await painel(db, processo_id, tenant_id=tenant_id, usuario_id=usuario_id)


async def _avisar_destinos(
    db: AsyncSession, processo: Processo, ids_unidade: list[int], *,
    tenant_id: int, usuario_id: int, nomes: dict[int, str],
) -> None:
    """Sino para os lotados de cada unidade que alcançam o processo. Depois
    do commit; falha de aviso não desfaz o envio (contrato de `cs._avisar`)."""
    import logging

    from . import notificacoes
    from .notificacoes import Destinatario

    numero = processo.numero_processo or f"#{processo.id}"
    for id_unidade in ids_unidade:
        destinatarios = [
            u for u in await cs._lotados_que_alcancam(
                db, processo, id_unidade=id_unidade, tenant_id=tenant_id
            )
            if u != usuario_id
        ]
        if not destinatarios:
            continue
        try:
            await notificacoes.enviar(
                db,
                tenant_id=tenant_id,
                destinatarios=[Destinatario(id_usuario=d) for d in destinatarios],
                canais=("in_app",),
                tipo="circular_recebida",
                titulo="Ofício circular para dar ciência",
                mensagem=(
                    f"O processo {numero} foi enviado como circular para "
                    f"{nomes[id_unidade]}. Abra e dê ciência em nome da unidade."
                )[:500],
                link_url=f"/m/protocolo/processos/{processo.id}",
                payload={"id_processo": processo.id, "id_unidade": id_unidade},
            )
        except Exception:  # noqa: BLE001 — notificação é cortesia
            await db.rollback()
            logging.getLogger(__name__).exception(
                "falha ao avisar a circular do processo %s", processo.id
            )


async def _linha_circular(
    db: AsyncSession, linha_id: int, *, tenant_id: int, processo_id: int | None = None
) -> PC:
    stmt = select(PC).where(
        PC.id == linha_id,
        PC.tenant_id == tenant_id,
        PC.circular.is_(True),
        PC.removido_em.is_(None),
    )
    if processo_id is not None:
        stmt = stmt.where(PC.id_processo == processo_id)
    linha = (await db.execute(stmt.with_for_update())).scalar_one_or_none()
    if linha is None:
        raise CorresponsavelNaoEncontrado("Esta unidade não está na circular deste processo.")
    return linha


async def _exigir_lotado(db: AsyncSession, linha: PC, *, tenant_id: int, usuario_id: int) -> None:
    if linha.id_unidade not in await ids_lotacao(db, tenant_id=tenant_id, id_usuario=usuario_id):
        raise CorresponsavelProibido(
            "Só quem é lotado na unidade pode dar ciência ou responder em nome dela."
        )


async def dar_ciencia(
    db: AsyncSession, processo_id: int, linha_id: int, *, tenant_id: int, usuario_id: int
) -> CircularPainel:
    from .audit import log as audit_log

    await cs._processo(db, processo_id, tenant_id)
    linha = await _linha_circular(db, linha_id, tenant_id=tenant_id, processo_id=processo_id)
    await _exigir_lotado(db, linha, tenant_id=tenant_id, usuario_id=usuario_id)
    if linha.ciencia_em is not None:
        raise CorresponsavelConflito("A unidade já deu ciência desta circular.")
    linha.ciencia_em = datetime.now()
    linha.id_usuario_ciencia = usuario_id
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.circular_ciencia",
        entidade="processo",
        id_entidade=processo_id,
        payload={"id_unidade": linha.id_unidade, "id_linha": linha.id},
    )
    await db.commit()
    return await painel(db, processo_id, tenant_id=tenant_id, usuario_id=usuario_id)


async def preparar_resposta(
    db: AsyncSession, linha_id: int, *, tenant_id: int, usuario_id: int, id_unidade: int
) -> PC:
    """Abertura de processo em resposta (`abertura_processo`), ANTES de gastar
    número: a linha tem de ser circular ativa, sem resposta, de uma unidade
    do usuário, e o processo novo nasce nessa unidade."""
    from .sigilo import SigiloAcessoError, assert_acesso_processo

    linha = await _linha_circular(db, linha_id, tenant_id=tenant_id)
    # Quem não pode ver a circular não sabe que ela existe (404).
    usuario = await db.get(Usuario, usuario_id)
    try:
        await assert_acesso_processo(
            db, tenant_id=tenant_id, processo_id=linha.id_processo, usuario=usuario
        )
    except SigiloAcessoError:
        raise CorresponsavelNaoEncontrado("Esta unidade não está na circular deste processo.")
    await _exigir_lotado(db, linha, tenant_id=tenant_id, usuario_id=usuario_id)
    if linha.id_processo_resposta is not None:
        raise CorresponsavelConflito("A unidade já respondeu a esta circular.")
    if id_unidade != linha.id_unidade:
        raise CorresponsavelInvalido(
            "A resposta nasce na unidade que recebeu a circular."
        )
    return linha


async def ligar_resposta(
    db: AsyncSession, linha: PC, processo_novo: Processo, *, tenant_id: int, usuario_id: int
) -> None:
    """Liga o processo novo à circular (sem commit: vai junto da abertura).
    Responder conta como ciência."""
    from .audit import log as audit_log

    linha.id_processo_resposta = processo_novo.id
    if linha.ciencia_em is None:
        linha.ciencia_em = datetime.now()
        linha.id_usuario_ciencia = usuario_id
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.circular_respondida",
        entidade="processo",
        id_entidade=linha.id_processo,
        payload={"id_unidade": linha.id_unidade, "id_processo_resposta": processo_novo.id},
    )


# ---------------------------------------------------------------- listas


async def _ids_vivos(db: AsyncSession, ids: list[int], *, tenant_id: int) -> set[int]:
    if not ids:
        return set()
    return set(
        (
            await db.execute(
                select(UnidadeTrabalho.id).where(
                    UnidadeTrabalho.tenant_id == tenant_id,
                    UnidadeTrabalho.excluido.is_(False),
                    UnidadeTrabalho.id.in_(ids),
                )
            )
        ).scalars().all()
    )


async def _out(db: AsyncSession, lista: ListaUnidades, *, tenant_id: int) -> ListaUnidadesOut:
    vivos = await _ids_vivos(db, lista.ids_unidade, tenant_id=tenant_id)
    return ListaUnidadesOut(
        id=lista.id,
        nome=lista.nome,
        ids_unidade=[u for u in lista.ids_unidade if u in vivos],
        atualizado_em=lista.atualizado_em,
    )


async def listar_listas(
    db: AsyncSession, *, tenant_id: int, usuario_id: int
) -> list[ListaUnidadesOut]:
    listas = (
        await db.execute(
            select(ListaUnidades)
            .where(ListaUnidades.tenant_id == tenant_id, ListaUnidades.id_usuario == usuario_id)
            .order_by(func.lower(ListaUnidades.nome))
        )
    ).scalars().all()
    return [await _out(db, li, tenant_id=tenant_id) for li in listas]


async def _validar_ids(db: AsyncSession, ids: list[int], *, tenant_id: int) -> list[int]:
    vivos = await _ids_vivos(db, ids, tenant_id=tenant_id)
    if len(vivos) != len(set(ids)):
        raise CorresponsavelInvalido("Há unidade que não é deste município.")
    return ids


async def _minha_lista(
    db: AsyncSession, lista_id: int, *, tenant_id: int, usuario_id: int
) -> ListaUnidades:
    lista = (
        await db.execute(
            select(ListaUnidades).where(
                ListaUnidades.id == lista_id,
                ListaUnidades.tenant_id == tenant_id,
                # Lista de outro usuário = não existe (404, não 403).
                ListaUnidades.id_usuario == usuario_id,
            )
        )
    ).scalar_one_or_none()
    if lista is None:
        raise CorresponsavelNaoEncontrado("Lista não encontrada.")
    return lista


async def _gravar(db: AsyncSession, nome: str) -> None:
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise CorresponsavelConflito(f"Você já tem uma lista chamada \"{nome}\".")


async def criar_lista(
    db: AsyncSession, nome: str, ids_unidade: list[int], *, tenant_id: int, usuario_id: int
) -> ListaUnidadesOut:
    ids = await _validar_ids(db, ids_unidade, tenant_id=tenant_id)
    agora = datetime.now()
    lista = ListaUnidades(
        tenant_id=tenant_id, id_usuario=usuario_id, nome=nome, ids_unidade=ids,
        criado_em=agora, atualizado_em=agora,
    )
    db.add(lista)
    await _gravar(db, nome)
    await db.refresh(lista)
    return await _out(db, lista, tenant_id=tenant_id)


async def atualizar_lista(
    db: AsyncSession, lista_id: int, nome: str, ids_unidade: list[int], *,
    tenant_id: int, usuario_id: int,
) -> ListaUnidadesOut:
    lista = await _minha_lista(db, lista_id, tenant_id=tenant_id, usuario_id=usuario_id)
    lista.ids_unidade = await _validar_ids(db, ids_unidade, tenant_id=tenant_id)
    lista.nome = nome
    lista.atualizado_em = datetime.now()
    await _gravar(db, nome)
    await db.refresh(lista)
    return await _out(db, lista, tenant_id=tenant_id)


async def excluir_lista(
    db: AsyncSession, lista_id: int, *, tenant_id: int, usuario_id: int
) -> None:
    """Preferência pessoal: apaga de verdade (como o relatório salvo)."""
    lista = await _minha_lista(db, lista_id, tenant_id=tenant_id, usuario_id=usuario_id)
    await db.delete(lista)
    await db.commit()
