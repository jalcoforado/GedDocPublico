"""Quem acompanha o processo: corresponsáveis (SI-76, RF-09) e cópias
(SI-96, RF-08).

O processo continua com UM responsável (`processo.id_usuario_responsavel`,
F2). Os demais acompanham, cada um com um PAPEL, no estilo "compartilhar" do
Google (regras em `docs/corresponsaveis.md`):

- `corresponsavel` (só PESSOA): o processo aparece no "Meus" dela;
- `copia` (PESSOA ou UNIDADE): só acompanha. O processo ganha o selo
  "Em cópia" na lista de quem está em cópia (a pessoa, ou quem é lotado na
  unidade), sem caixa própria.

Regras comuns:

- os dois papéis contam como VÍNCULO do sigilo restrito (`sigilo.vinculo_sql`)
  e nenhum dá poder de encaminhar, despachar, arquivar nem nada mais: nenhuma
  regra de ação olha esta tabela;
- alvo do mesmo município: a FK de `utils.usuario`/`utils.unidade_trabalho`
  não confere município, a consulta filtra o tenant (404/422 entre
  municípios);
- sigilo de PESSOA: no restrito qualquer servidor serve (acompanhar dá o
  vínculo); nos demais níveis a credencial dela tem de alcançar o do processo.
  Em UNIDADE, do reservado para cima vale a credencial de cada lotado: quem
  não alcança não vê o processo nem recebe aviso;
- quem adiciona/remove/troca o papel: quem pode atribuir responsável
  (router). A própria pessoa pode sair; quem é lotado na unidade em cópia
  pode tirar a unidade da cópia;
- remover (e trocar o papel) não apaga a linha: fecha a atual e, na troca,
  abre outra. Tudo vai para a auditoria; quem passa a acompanhar recebe aviso
  no sino (na unidade, todos os servidores ativos lotados nela que alcançam o
  processo). Os eventos de cópia aparecem na aba Movimentações a partir deste
  histórico (sem linha em `protocolos.movimentacao`, que alimenta a
  permanência, o dashboard e os relatórios).
"""
from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..models import Processo, ProcessoCorresponsavel, UnidadeTrabalho, Usuario
from ..models.corresponsavel import PAPEL_COPIA, PAPEL_CORRESPONSAVEL
from ..schemas.corresponsavel import CorresponsavelOpcao, CorresponsavelOut
from .sigilo import NIVEL_RESTRITO, ids_lotacao, pode_acessar

log = logging.getLogger(__name__)

PAPEIS = (PAPEL_CORRESPONSAVEL, PAPEL_COPIA)
ROTULO_PAPEL = {PAPEL_CORRESPONSAVEL: "corresponsável", PAPEL_COPIA: "em cópia"}


class CorresponsavelError(Exception):
    """400 genérico."""


class CorresponsavelNaoEncontrado(CorresponsavelError):
    """404."""


class CorresponsavelInvalido(CorresponsavelError):
    """422 — alvo que não pode acompanhar este processo neste papel."""


class CorresponsavelConflito(CorresponsavelError):
    """409 — já acompanha / processo em rascunho."""


class CorresponsavelProibido(CorresponsavelError):
    """403 — vê o processo, mas não pode mexer na lista dos outros."""


PC = ProcessoCorresponsavel


async def _processo(db: AsyncSession, processo_id: int, tenant_id: int) -> Processo:
    processo = (
        await db.execute(
            select(Processo).where(
                Processo.id == processo_id,
                Processo.tenant_id == tenant_id,
                Processo.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if processo is None:
        raise CorresponsavelNaoEncontrado("Processo não encontrado")
    return processo


async def _alcanca(db: AsyncSession, usuario: Usuario, processo: Processo, *, tenant_id: int) -> bool:
    """A credencial da pessoa alcança o processo, contando com o vínculo que
    acompanhar dá no restrito."""
    from .permissoes import load_permissions  # lazy: evita ciclo de import

    if processo.nivel_sigilo == NIVEL_RESTRITO:
        return True  # acompanhar dá o vínculo (SI-76 decisão 1 / SI-96)
    perms = await load_permissions(db, usuario.id, tenant_id=tenant_id)
    return pode_acessar(
        usuario.nivel_acesso_sigilo, processo.nivel_sigilo, is_super=perms.is_super_usuario
    )


async def _motivo_inelegivel(
    db: AsyncSession, usuario: Usuario, processo: Processo, *, tenant_id: int
) -> str | None:
    """`None` se a PESSOA pode acompanhar (qualquer papel). Regra única da
    inclusão e do seletor (como `avaliacoes._motivo_inelegivel`)."""
    if usuario.id == processo.id_usuario_responsavel:
        return f"{usuario.nome} já é o responsável pelo processo."
    if not await _alcanca(db, usuario, processo, tenant_id=tenant_id):
        return f"{usuario.nome} não tem credencial de acesso para o sigilo deste processo."
    return None


def _motivo_unidade_inelegivel(unidade: UnidadeTrabalho, processo: Processo) -> str | None:
    """`None` se a UNIDADE pode ficar em cópia."""
    if unidade.id == processo.id_local_atual:
        return f"O processo já está em {unidade.unidade_trabalho}."
    return None


async def _ativo_pessoa(
    db: AsyncSession, *, tenant_id: int, processo_id: int, id_usuario: int
) -> ProcessoCorresponsavel | None:
    return (
        await db.execute(
            select(PC).where(
                PC.tenant_id == tenant_id,
                PC.id_processo == processo_id,
                PC.id_usuario == id_usuario,
                PC.removido_em.is_(None),
            )
        )
    ).scalar_one_or_none()


async def _ativo_unidade(
    db: AsyncSession, *, tenant_id: int, processo_id: int, id_unidade: int
) -> ProcessoCorresponsavel | None:
    return (
        await db.execute(
            select(PC).where(
                PC.tenant_id == tenant_id,
                PC.id_processo == processo_id,
                PC.id_unidade == id_unidade,
                PC.removido_em.is_(None),
            )
        )
    ).scalar_one_or_none()


async def _linha_ativa(
    db: AsyncSession, *, tenant_id: int, processo_id: int, linha_id: int
) -> ProcessoCorresponsavel:
    linha = (
        await db.execute(
            select(PC).where(
                PC.id == linha_id,
                PC.tenant_id == tenant_id,
                PC.id_processo == processo_id,
                PC.removido_em.is_(None),
            )
        )
    ).scalar_one_or_none()
    if linha is None:
        raise CorresponsavelNaoEncontrado("Não encontrado entre quem acompanha este processo.")
    return linha


async def _unidade_do_municipio(
    db: AsyncSession, id_unidade: int, *, tenant_id: int
) -> UnidadeTrabalho:
    unidade = (
        await db.execute(
            select(UnidadeTrabalho).where(
                UnidadeTrabalho.id == id_unidade,
                # Same-tenant explícito: a FK não confere município (SI-80).
                UnidadeTrabalho.tenant_id == tenant_id,
                UnidadeTrabalho.excluido.is_(False),
            )
        )
    ).scalar_one_or_none()
    if unidade is None:
        raise CorresponsavelInvalido("Unidade não encontrada entre as unidades do município.")
    return unidade


async def _pessoa_do_municipio(db: AsyncSession, id_usuario: int, *, tenant_id: int) -> Usuario:
    alvo = (
        await db.execute(
            select(Usuario).where(
                Usuario.id == id_usuario,
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
                Usuario.ativo.is_(True),
            )
        )
    ).scalar_one_or_none()
    if alvo is None:
        raise CorresponsavelInvalido("Servidor não encontrado entre os servidores do município.")
    return alvo


async def listar(
    db: AsyncSession, processo_id: int, *, tenant_id: int
) -> list[CorresponsavelOut]:
    """Atuais e removidos (histórico), os ativos primeiro, do mais recente."""
    await _processo(db, processo_id, tenant_id)
    Pessoa = aliased(Usuario)
    Adicionou = aliased(Usuario)
    Removeu = aliased(Usuario)
    UnidadePessoa = aliased(UnidadeTrabalho)
    UnidadeAlvo = aliased(UnidadeTrabalho)
    rows = (
        await db.execute(
            select(
                PC,
                Pessoa.nome,
                UnidadePessoa.unidade_trabalho,
                UnidadeAlvo.unidade_trabalho,
                Adicionou.nome,
                Removeu.nome,
            )
            .outerjoin(Pessoa, Pessoa.id == PC.id_usuario)
            .outerjoin(
                UnidadePessoa,
                (UnidadePessoa.id == Pessoa.id_unidade_trabalho)
                & (UnidadePessoa.tenant_id == tenant_id),
            )
            .outerjoin(
                UnidadeAlvo,
                (UnidadeAlvo.id == PC.id_unidade) & (UnidadeAlvo.tenant_id == tenant_id),
            )
            .join(Adicionou, Adicionou.id == PC.id_usuario_adicionou)
            .outerjoin(Removeu, Removeu.id == PC.id_usuario_removeu)
            .where(PC.tenant_id == tenant_id, PC.id_processo == processo_id)
            .order_by(PC.removido_em.is_not(None), PC.adicionado_em.desc(), PC.id.desc())
        )
    ).all()
    saida: list[CorresponsavelOut] = []
    for pc, nome_pessoa, unidade_pessoa, nome_unidade, nome_add, nome_rem in rows:
        e_unidade = pc.id_unidade is not None
        saida.append(
            CorresponsavelOut(
                id=pc.id,
                papel=pc.papel,
                tipo_alvo="unidade" if e_unidade else "pessoa",
                id_usuario=pc.id_usuario,
                id_unidade=pc.id_unidade,
                nome=nome_unidade if e_unidade else nome_pessoa,
                unidade=None if e_unidade else unidade_pessoa,
                ativo=pc.removido_em is None,
                id_usuario_adicionou=pc.id_usuario_adicionou,
                nome_adicionou=nome_add,
                adicionado_em=pc.adicionado_em,
                id_usuario_removeu=pc.id_usuario_removeu,
                nome_removeu=nome_rem,
                removido_em=pc.removido_em,
                circular=pc.circular,
            )
        )
    return saida


# Mesmo teto do seletor de avaliadores (SI-74): a elegibilidade é conferida
# um a um com a regra da inclusão; quem não aparece, aparece digitando.
_EXAMINADOS = 300
_DEVOLVIDOS = 20


def _like(termo: str) -> str:
    termo = termo.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{termo}%"


async def listar_candidatos(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    busca: str | None,
    tipo: str = "pessoa",
) -> list[CorresponsavelOpcao]:
    """Quem pode passar a acompanhar ESTE processo (seletor). `tipo`:
    `pessoa` (os dois papéis) ou `unidade` (só cópia)."""
    processo = await _processo(db, processo_id, tenant_id)
    termo = (busca or "").strip()
    if tipo == "unidade":
        ja_u = select(PC.id_unidade).where(
            PC.tenant_id == tenant_id,
            PC.id_processo == processo_id,
            PC.id_unidade.is_not(None),
            PC.removido_em.is_(None),
        )
        stmt = (
            select(UnidadeTrabalho)
            .where(
                UnidadeTrabalho.tenant_id == tenant_id,
                UnidadeTrabalho.excluido.is_(False),
                UnidadeTrabalho.id.not_in(ja_u),
            )
            .order_by(UnidadeTrabalho.unidade_trabalho, UnidadeTrabalho.id)
            .limit(_EXAMINADOS)
        )
        if termo:
            stmt = stmt.where(UnidadeTrabalho.unidade_trabalho.ilike(_like(termo), escape="\\"))
        saida: list[CorresponsavelOpcao] = []
        for u in (await db.execute(stmt)).scalars().all():
            if _motivo_unidade_inelegivel(u, processo) is None:
                saida.append(CorresponsavelOpcao(id=u.id, nome=u.unidade_trabalho, tipo="unidade"))
                if len(saida) >= _DEVOLVIDOS:
                    break
        return saida

    ja = select(PC.id_usuario).where(
        PC.tenant_id == tenant_id,
        PC.id_processo == processo_id,
        PC.id_usuario.is_not(None),
        PC.removido_em.is_(None),
    )
    stmt = (
        select(Usuario, UnidadeTrabalho.unidade_trabalho)
        .outerjoin(
            UnidadeTrabalho,
            (UnidadeTrabalho.id == Usuario.id_unidade_trabalho)
            & (UnidadeTrabalho.tenant_id == tenant_id),
        )
        .where(
            Usuario.tenant_id == tenant_id,
            Usuario.excluido.is_(False),
            Usuario.ativo.is_(True),
            Usuario.id.not_in(ja),
        )
        .order_by(Usuario.nome, Usuario.id)
        .limit(_EXAMINADOS)
    )
    if termo:
        stmt = stmt.where(Usuario.nome.ilike(_like(termo), escape="\\"))
    pessoas: list[CorresponsavelOpcao] = []
    for u, unidade in (await db.execute(stmt)).all():
        if await _motivo_inelegivel(db, u, processo, tenant_id=tenant_id) is None:
            pessoas.append(
                CorresponsavelOpcao(id=u.id, nome=u.nome, unidade=unidade, cargo=u.cargo)
            )
            if len(pessoas) >= _DEVOLVIDOS:
                break
    return pessoas


async def _incluir(
    db: AsyncSession,
    processo: Processo,
    *,
    tenant_id: int,
    usuario_id: int,
    papel: str,
    id_usuario: int | None,
    id_unidade: int | None,
) -> tuple[str, list[int]]:
    """Valida e adiciona UMA linha (sem commit). Devolve o nome do alvo e
    quem avisar depois do commit."""
    from .audit import log as audit_log

    if papel not in PAPEIS:
        raise CorresponsavelInvalido("Papel inválido.")
    if (id_usuario is None) == (id_unidade is None):
        raise CorresponsavelInvalido("Informe uma pessoa ou uma unidade.")
    if processo.situacao == "rascunho":
        # Rascunho é só de quem o criou (SI-16): ninguém mais o veria.
        raise CorresponsavelConflito(
            "Rascunho não tem quem acompanhe. Abra o processo primeiro."
        )

    if id_unidade is not None:
        if papel != PAPEL_COPIA:
            raise CorresponsavelInvalido("Unidade só pode ficar em cópia.")
        unidade = await _unidade_do_municipio(db, id_unidade, tenant_id=tenant_id)
        if await _ativo_unidade(
            db, tenant_id=tenant_id, processo_id=processo.id, id_unidade=id_unidade
        ):
            raise CorresponsavelConflito(f"{unidade.unidade_trabalho} já está em cópia.")
        motivo = _motivo_unidade_inelegivel(unidade, processo)
        if motivo:
            raise CorresponsavelInvalido(motivo)
        nome = unidade.unidade_trabalho
        avisar = await _lotados_que_alcancam(
            db, processo, id_unidade=id_unidade, tenant_id=tenant_id
        )
    else:
        alvo = await _pessoa_do_municipio(db, id_usuario, tenant_id=tenant_id)
        atual = await _ativo_pessoa(
            db, tenant_id=tenant_id, processo_id=processo.id, id_usuario=id_usuario
        )
        if atual:
            raise CorresponsavelConflito(
                f"{alvo.nome} já acompanha o processo ({ROTULO_PAPEL[atual.papel]}). "
                "Troque o papel na lista."
            )
        motivo = await _motivo_inelegivel(db, alvo, processo, tenant_id=tenant_id)
        if motivo:
            raise CorresponsavelInvalido(motivo)
        nome = alvo.nome
        avisar = [id_usuario]

    db.add(
        PC(
            tenant_id=tenant_id,
            id_processo=processo.id,
            id_usuario=id_usuario,
            id_unidade=id_unidade,
            papel=papel,
            id_usuario_adicionou=usuario_id,
            adicionado_em=datetime.now(),
        )
    )
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        # O nome da ação do SI-76 continua para o corresponsável (auditoria
        # já gravada); a cópia tem a sua.
        acao=(
            "processo.corresponsavel_adicionado"
            if papel == PAPEL_CORRESPONSAVEL
            else "processo.copia_adicionada"
        ),
        entidade="processo",
        id_entidade=processo.id,
        payload={
            "papel": papel,
            "id_usuario_corresponsavel": id_usuario,
            "id_unidade": id_unidade,
        },
    )
    # Quem adiciona a si mesmo (ou à própria unidade) não se avisa.
    return nome, [u for u in avisar if u != usuario_id]


async def adicionar(
    db: AsyncSession,
    processo_id: int,
    *,
    tenant_id: int,
    usuario_id: int,
    papel: str = PAPEL_CORRESPONSAVEL,
    id_usuario: int | None = None,
    id_unidade: int | None = None,
) -> list[CorresponsavelOut]:
    processo = await _processo(db, processo_id, tenant_id)
    nome, avisar = await _incluir(
        db,
        processo,
        tenant_id=tenant_id,
        usuario_id=usuario_id,
        papel=papel,
        id_usuario=id_usuario,
        id_unidade=id_unidade,
    )
    try:
        await db.commit()
    except IntegrityError:
        # Duplo clique: o índice único parcial pegou a segunda inclusão.
        await db.rollback()
        raise CorresponsavelConflito(f"{nome} já acompanha o processo.")

    await _avisar(
        db,
        tenant_id=tenant_id,
        destinatarios=avisar,
        processo=processo,
        papel=papel,
        unidade=nome if id_unidade is not None else None,
    )
    return await listar(db, processo_id, tenant_id=tenant_id)


async def validar_copias_do_encaminhamento(
    db: AsyncSession, ids_unidade: list[int], *, tenant_id: int
) -> None:
    """Antes de encaminhar: toda unidade em cópia tem de ser do município,
    para não tramitar e depois falhar na cópia."""
    for id_unidade in dict.fromkeys(ids_unidade):
        await _unidade_do_municipio(db, id_unidade, tenant_id=tenant_id)


async def copiar_no_encaminhamento(
    db: AsyncSession,
    processo_id: int,
    ids_unidade: list[int],
    *,
    id_unidade_destino: int,
    tenant_id: int,
    usuario_id: int,
) -> None:
    """"Com cópia para" do diálogo Encaminhar: põe as unidades em cópia DEPOIS
    do envio. Pula o destino (o processo vai para lá) e quem já está em cópia
    ou é o local atual — o envio já aconteceu, então não falha por isso."""
    processo = await _processo(db, processo_id, tenant_id)
    for id_unidade in dict.fromkeys(ids_unidade):
        if id_unidade == id_unidade_destino:
            continue
        try:
            nome, avisar = await _incluir(
                db,
                processo,
                tenant_id=tenant_id,
                usuario_id=usuario_id,
                papel=PAPEL_COPIA,
                id_usuario=None,
                id_unidade=id_unidade,
            )
            await db.commit()
        except (CorresponsavelConflito, CorresponsavelInvalido, IntegrityError):
            await db.rollback()
            continue
        await _avisar(
            db,
            tenant_id=tenant_id,
            destinatarios=avisar,
            processo=processo,
            papel=PAPEL_COPIA,
            unidade=nome,
        )


async def _pode_mexer_na_linha(
    db: AsyncSession, linha: ProcessoCorresponsavel, *, tenant_id: int, usuario_id: int
) -> bool:
    """A própria pessoa, ou alguém lotado na unidade em cópia."""
    if linha.id_usuario is not None:
        return linha.id_usuario == usuario_id
    return linha.id_unidade in await ids_lotacao(db, tenant_id=tenant_id, id_usuario=usuario_id)


async def _fechar(
    db: AsyncSession, linha: ProcessoCorresponsavel, *, tenant_id: int, usuario_id: int, acao: str,
    extra: dict | None = None,
) -> None:
    from .audit import log as audit_log

    linha.removido_em = datetime.now()
    linha.id_usuario_removeu = usuario_id
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao=acao,
        entidade="processo",
        id_entidade=linha.id_processo,
        payload={
            "papel": linha.papel,
            "id_usuario_corresponsavel": linha.id_usuario,
            "id_unidade": linha.id_unidade,
            **(extra or {}),
        },
    )


def _acao_remocao(papel: str) -> str:
    return (
        "processo.corresponsavel_removido"
        if papel == PAPEL_CORRESPONSAVEL
        else "processo.copia_removida"
    )


async def remover(
    db: AsyncSession,
    processo_id: int,
    id_usuario: int,
    *,
    tenant_id: int,
    usuario_id: int,
    pode_editar: bool,
) -> list[CorresponsavelOut]:
    """Remove a PESSOA (qualquer papel) — rota do SI-76. `pode_editar` = quem
    pergunta tem `processo:atualizar` (router). Sem isso, só tira a si mesmo."""
    await _processo(db, processo_id, tenant_id)
    if id_usuario != usuario_id and not pode_editar:
        raise CorresponsavelProibido(
            "Sem permissão para remover outro corresponsável. Você pode sair da lista."
        )
    linha = await _ativo_pessoa(
        db, tenant_id=tenant_id, processo_id=processo_id, id_usuario=id_usuario
    )
    if linha is None:
        raise CorresponsavelNaoEncontrado("Corresponsável não encontrado neste processo.")
    await _fechar(db, linha, tenant_id=tenant_id, usuario_id=usuario_id,
                  acao=_acao_remocao(linha.papel))
    await db.commit()
    return await listar(db, processo_id, tenant_id=tenant_id)


async def remover_linha(
    db: AsyncSession,
    processo_id: int,
    linha_id: int,
    *,
    tenant_id: int,
    usuario_id: int,
    pode_editar: bool,
) -> list[CorresponsavelOut]:
    """Remove por linha (pessoa ou unidade). Sem `processo:atualizar`, só a
    própria pessoa sai, ou quem é lotado na unidade a tira da cópia."""
    await _processo(db, processo_id, tenant_id)
    linha = await _linha_ativa(db, tenant_id=tenant_id, processo_id=processo_id, linha_id=linha_id)
    if linha.circular and not pode_editar:
        # SI-97 — a unidade não "sai" de um ofício circular: dá ciência. Só
        # quem pode editar a lista tira a unidade da circular.
        raise CorresponsavelProibido(
            "A unidade não pode sair de um ofício circular. Dê ciência em nome dela."
        )
    if not pode_editar and not await _pode_mexer_na_linha(
        db, linha, tenant_id=tenant_id, usuario_id=usuario_id
    ):
        raise CorresponsavelProibido(
            "Sem permissão para tirar outra pessoa ou unidade. Você pode sair da lista."
        )
    await _fechar(db, linha, tenant_id=tenant_id, usuario_id=usuario_id,
                  acao=_acao_remocao(linha.papel))
    await db.commit()
    return await listar(db, processo_id, tenant_id=tenant_id)


async def trocar_papel(
    db: AsyncSession,
    processo_id: int,
    linha_id: int,
    papel: str,
    *,
    tenant_id: int,
    usuario_id: int,
) -> list[CorresponsavelOut]:
    """Troca o papel de uma PESSOA (corresponsável ⇄ em cópia). Fecha a linha
    atual e abre outra, para o histórico mostrar quem trocou e quando."""
    processo = await _processo(db, processo_id, tenant_id)
    if papel not in PAPEIS:
        raise CorresponsavelInvalido("Papel inválido.")
    linha = await _linha_ativa(db, tenant_id=tenant_id, processo_id=processo_id, linha_id=linha_id)
    if linha.papel == papel:
        return await listar(db, processo_id, tenant_id=tenant_id)
    if linha.id_unidade is not None:
        raise CorresponsavelInvalido("Unidade só pode ficar em cópia.")
    await _fechar(
        db, linha, tenant_id=tenant_id, usuario_id=usuario_id,
        acao="processo.acompanhante_papel_alterado", extra={"papel_novo": papel},
    )
    # Fecha antes de abrir: o índice único parcial só admite uma ativa.
    await db.flush()
    db.add(
        PC(
            tenant_id=tenant_id,
            id_processo=processo.id,
            id_usuario=linha.id_usuario,
            papel=papel,
            id_usuario_adicionou=usuario_id,
            adicionado_em=datetime.now(),
        )
    )
    await db.commit()
    return await listar(db, processo_id, tenant_id=tenant_id)


async def _lotados_que_alcancam(
    db: AsyncSession, processo: Processo, *, id_unidade: int, tenant_id: int
) -> list[int]:
    """Servidores ativos lotados na unidade (principal ou secundária) que
    vão conseguir abrir o processo: no reservado+ só quem tem credencial."""
    from ..models import UsuarioUnidadeTrabalho

    secundarios = select(UsuarioUnidadeTrabalho.id_usuario).where(
        UsuarioUnidadeTrabalho.tenant_id == tenant_id,
        UsuarioUnidadeTrabalho.id_unidade_trabalho == id_unidade,
        UsuarioUnidadeTrabalho.excluido.is_(False),
    )
    pessoas = (
        await db.execute(
            select(Usuario).where(
                Usuario.tenant_id == tenant_id,
                Usuario.excluido.is_(False),
                Usuario.ativo.is_(True),
                or_(Usuario.id_unidade_trabalho == id_unidade, Usuario.id.in_(secundarios)),
            )
        )
    ).scalars().all()
    return [u.id for u in pessoas if await _alcanca(db, u, processo, tenant_id=tenant_id)]


async def _avisar(
    db: AsyncSession,
    *,
    tenant_id: int,
    destinatarios: list[int],
    processo: Processo,
    papel: str,
    unidade: str | None,
) -> None:
    """Notificação in-app DEPOIS do commit; nunca desfaz a inclusão (mesmo
    contrato de `acoes_processo.avisar_recusa`)."""
    from . import notificacoes
    from .notificacoes import Destinatario

    if not destinatarios:
        return
    numero = processo.numero_processo or f"#{processo.id}"
    if papel == PAPEL_CORRESPONSAVEL:
        tipo = "corresponsavel_adicionado"
        titulo = "Você é corresponsável por um processo"
        mensagem = (
            f"Você foi incluído como corresponsável pelo processo {numero}. "
            "Ele passa a aparecer em \"Meus\"."
        )
    else:
        tipo = "copia_recebida"
        titulo = "Processo em cópia"
        quem = f"a unidade {unidade}" if unidade else "você"
        mensagem = (
            f"O processo {numero} foi enviado com cópia para {quem}. "
            "Você acompanha o processo, mas não é responsável pelo próximo passo."
        )
    try:
        await notificacoes.enviar(
            db,
            tenant_id=tenant_id,
            destinatarios=[Destinatario(id_usuario=d) for d in destinatarios],
            canais=("in_app",),
            tipo=tipo,
            titulo=titulo,
            mensagem=mensagem[:500],
            link_url=f"/m/protocolo/processos/{processo.id}",
            payload={"id_processo": processo.id},
        )
    except Exception:  # noqa: BLE001 — notificação é cortesia
        await db.rollback()
        log.exception("falha ao notificar quem acompanha o processo %s", processo.id)
