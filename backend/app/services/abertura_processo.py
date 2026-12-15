"""Lógica de abertura de processo.

Espelha o fluxo do PHP Processo::abrir (em aprimora/app/services/Processo.php):
1. Cria o processo (numero_processo via função PG `gerar_numero_processo_string()`).
2. Cria movimentação inicial com ação ABERTURA, vinculada ao processo + usuário + unidade proprietária.
3. Atualiza id_ultima_movimentacao e id_local_atual do processo.
4. Tudo em uma única transação.

Fase 13a: recebe `tenant_id` e propaga em Processo + Movimentacao.

E3 (benchmark SUiTE): `payload.rascunho=True` pula os passos 1 (número) e
o NUP/workflow abaixo — o processo nasce com `situacao='rascunho'`,
`numero_processo=None`, mas com a MESMA movimentação de ABERTURA de sempre
(o processo "existe" plenamente, só falta o número). A emissão acontece no
primeiro `encaminhar()` (services/acoes_processo.py), via
`numeracao_processo.emitir_numero`. Ver
docs/superpowers/specs/2026-09-19-e3-rascunho-sem-numero-design.md.
"""
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Acao, Assunto, Manifestante, Movimentacao, Processo, Tenant, UnidadeTrabalho
from ..schemas.processo import ProcessoCreate
from .numeracao_processo import gerar_numero_processo


class AberturaError(Exception):
    pass


async def conferir_referencias_do_tenant(
    db: AsyncSession,
    *,
    tenant_id: int,
    id_assunto: int,
    id_manifestante: int,
    id_unidade_proprietaria: int,
    erro: type[Exception] = AberturaError,
) -> None:
    """Assunto, manifestante e unidade têm de ser da prefeitura de quem grava.

    São FKs "soft" quanto ao tenant: a FK do Postgres aceita o id de outra
    prefeitura, e a RLS — que seria a rede de segurança — não filtra nada
    enquanto o runtime conectar como `ged_user` (achado F-12). A tela só
    oferece itens da própria prefeitura, mas a API chamada direto não passava
    por filtro nenhum (SI-27).

    Responde como valor inválido de formulário (400, com o nome do campo), e
    não 404: o item não existe *para esta prefeitura*, e a mensagem é a mesma
    para "de outra prefeitura" e "não existe", então não confirma nada.

    Usada pela criação (aqui) e pela edição de rascunho
    (`rascunho_processo.editar_rascunho`, com `erro=RascunhoError`).
    """
    for modelo, id_, nome in (
        (Assunto, id_assunto, "Assunto"),
        (Manifestante, id_manifestante, "Manifestante"),
        (UnidadeTrabalho, id_unidade_proprietaria, "Unidade proprietária"),
    ):
        existe = (
            await db.execute(
                select(modelo.id).where(
                    modelo.id == id_,
                    modelo.tenant_id == tenant_id,
                    modelo.excluido.is_(False),
                )
            )
        ).scalar_one_or_none()
        if existe is None:
            raise erro(f"{nome} não encontrado(a).")


async def abrir_processo(
    db: AsyncSession,
    payload: ProcessoCreate,
    *,
    tenant_id: int,
    usuario_id: int,
) -> Processo:
    # 0. Referências da mesma prefeitura (SI-27). ANTES de gerar o número:
    # pedido recusado não pode gastar um número da sequência.
    await conferir_referencias_do_tenant(
        db,
        tenant_id=tenant_id,
        id_assunto=payload.id_assunto,
        id_manifestante=payload.id_manifestante,
        id_unidade_proprietaria=payload.id_unidade_proprietaria,
    )

    # SI-97 — resposta a um ofício circular: confere a linha ANTES de gastar
    # número (erros saem como `CorresponsavelError`, mapeados no router).
    linha_circular = None
    if payload.id_circular_resposta is not None:
        from .circular import preparar_resposta

        linha_circular = await preparar_resposta(
            db,
            payload.id_circular_resposta,
            tenant_id=tenant_id,
            usuario_id=usuario_id,
            id_unidade=payload.id_unidade_proprietaria,
        )

    # 1. Gera número de processo via função PG (mesma lógica do PHP) — só
    # para processo não-rascunho. O CHECK ck_processo_situacao_numero exige
    # que já esteja resolvido antes do INSERT (avaliado por statement, não
    # é deferrable).
    numero_processo = None if payload.rascunho else await gerar_numero_processo(db)

    # 2. Localiza ação de abertura (flag = 'ABERTURA'). Acao é catálogo global.
    acao_abertura = (
        await db.execute(
            select(Acao).where(
                Acao.flag == "ABERTURA",
                Acao.excluido.is_(False),
                Acao.ativo.is_(True),
            )
        )
    ).scalar_one_or_none()
    if acao_abertura is None:
        raise AberturaError(
            "Ação 'ABERTURA' não cadastrada em protocolos.acao — execute o seed."
        )

    now = datetime.now()

    # Sigilo gradual — resolve ostensivo/interno/restrito (publico é coluna
    # gerada) e confere o mínimo do assunto (SI-64): abaixo dele, recusa.
    from .sigilo import SigiloError, aplicar_minimo, hipotese_legal_para, resolver_nivel_criacao

    try:
        nivel_sigilo = await aplicar_minimo(
            db,
            tenant_id=tenant_id,
            id_assunto=payload.id_assunto,
            nivel=resolver_nivel_criacao(payload.nivel_sigilo, payload.publico),
        )
    except SigiloError as e:
        raise AberturaError(str(e)) from e

    # 3. Cria processo.
    processo = Processo(
        tenant_id=tenant_id,
        id_assunto=payload.id_assunto,
        id_manifestante=payload.id_manifestante,
        id_unidade_proprietaria=payload.id_unidade_proprietaria,
        observacao=payload.observacao,
        corpo=payload.corpo,
        numero_origem=payload.numero_origem,
        numero_processo=numero_processo,
        situacao="rascunho" if payload.rascunho else "protocolado",
        nivel_sigilo=nivel_sigilo,
        sigilo_fundamento_legal=hipotese_legal_para(nivel_sigilo, payload.hipotese_legal),
        externo=payload.externo,
        virtual=payload.virtual,
        canal_entrada=payload.canal_entrada,
        data_hora_abertura=now,
        id_local_atual=payload.id_unidade_proprietaria,
        id_usuario=usuario_id,
        ativo=True,
        excluido=False,
        migrado=False,
    )
    db.add(processo)
    await db.flush()  # popula processo.id

    # 4. Cria movimentação de abertura.
    movimentacao = Movimentacao(
        tenant_id=tenant_id,
        id_processo=processo.id,
        id_unidade_responsavel=payload.id_unidade_proprietaria,
        id_acao=acao_abertura.id,
        id_usuario=usuario_id,
        data_hora_movimentacao=now,
        ativo=True,
        excluido=False,
    )
    db.add(movimentacao)
    await db.flush()

    # 5. Aponta id_ultima_movimentacao no processo.
    processo.id_ultima_movimentacao = movimentacao.id

    # Audit (Fase 24)
    from .audit import log as audit_log

    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=usuario_id,
        acao="processo.aberto",
        entidade="processo",
        id_entidade=processo.id,
        payload={
            "numero_processo": processo.numero_processo,
            "id_assunto": processo.id_assunto,
            "id_manifestante": processo.id_manifestante,
            "id_unidade_proprietaria": processo.id_unidade_proprietaria,
            "externo": processo.externo,
            "nivel_sigilo": nivel_sigilo,
        },
    )

    # Fase P2 — NUP federal (opt-in por tenant). Gera ANTES do commit pra
    # que sequencial e nup fiquem na mesma transação do processo. Rascunho
    # não tem NUP ainda — emitido junto com numero_processo no primeiro
    # encaminhar() (numeracao_processo.emitir_numero).
    if not payload.rascunho:
        tenant = (
            await db.execute(select(Tenant).where(Tenant.id == tenant_id))
        ).scalar_one_or_none()
        if tenant and tenant.usar_nup_federal and tenant.codigo_orgao_nup:
            from .nup import NupError, gerar_nup

            try:
                nup_str, sequencial = await gerar_nup(db, tenant=tenant, ano=now.year)
                processo.nup = nup_str
                processo.numero_sequencial_orgao = sequencial
            except NupError as e:
                # Falha de geração de NUP NÃO bloqueia abertura — registra audit
                # como warning. Operador pode reemitir manualmente depois.
                from .audit import log as audit_log_warn

                await audit_log_warn(
                    db,
                    tenant_id=tenant_id,
                    id_usuario=usuario_id,
                    acao="processo.nup_falhou",
                    entidade="processo",
                    id_entidade=processo.id,
                    payload={"erro": str(e)},
                )

    if linha_circular is not None:
        from .circular import ligar_resposta

        await ligar_resposta(
            db, linha_circular, processo, tenant_id=tenant_id, usuario_id=usuario_id
        )

    await db.commit()
    await db.refresh(processo)

    # 6. (Fase 20b) Auto-instancia workflow se tipo_processo tem mapeamento.
    # Falha silenciosamente — workflow é opt-in. Rascunho não instancia:
    # workflow rastreia processo numerado, dispara junto com a emissão no
    # primeiro encaminhar() (E3).
    if not payload.rascunho:
        from .workflow_integration import auto_iniciar_workflow_se_aplicavel

        await auto_iniciar_workflow_se_aplicavel(db, processo, usuario_id)

    return processo
