from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from sqlalchemy import select as _select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import (
    get_current_user,
    ler_unidade_contexto,
    require_tenant_id,
    require_tenant_slug,
)
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..database import get_db
from ..utils.relogio import utc_ingenuo
from ..models import Encaminhamento as _Encaminhamento
from ..models import Prioridade as _Prio
from ..models import UnidadeTrabalho as _UT
from ..models import Usuario
from ..schemas.common import Paginated
from ..schemas.checklist_documentos import ChecklistDocumentosResponse
from ..schemas.complementacao_documental import (
    CancelarComplementacaoRequest,
    ComplementacaoOut,
    SolicitarComplementacaoRequest,
)
from ..schemas.processo import (
    ArquivarRequest,
    CancelarRecebimentoRequest,
    DesarquivarRequest,
    AtribuirResponsavelRequest,
    CaixaProcesso,
    CaixasContagem,
    LoteRequest,
    LoteResultado,
    PainelUnidade,
    CancelarEncaminhamentoRequest,
    RecusarEncaminhamentoRequest,
    ClassificarSigiloRequest,
    DestinosPermitidosOut,
    EncaminharRequest,
    EscopoProcesso,
    EncaminhamentoOut as _EncaminhamentoOut,
    OrdemProcesso,
    OrdenarProcesso,
    ProcessoCreate,
    ProcessoDetail,
    ProcessoListItem,
    RascunhoUpdate,
)
from ..schemas.marcador import DefinirMarcadoresRequest
from ..services.marcadores import MarcadorError, definir_marcadores, desfavoritar, favoritar
from ..services.abertura_processo import AberturaError, abrir_processo
from ..services.corresponsaveis import CorresponsavelError
from ..services.acoes_processo import (
    AcaoError,
    _get_processo,
    arquivar,
    atribuir_responsavel,
    ForaDaUnidadeError,
    ProcessoNaoEncontradoError,
    UnidadeDestinoNaoEncontradaError,
    avisar_cancelamento_recebimento,
    avisar_recusa,
    cancelar_encaminhamento,
    cancelar_recebimento,
    desarquivar,
    recusar_encaminhamento,
    encaminhar,
    receber,
)
from ..services.workflow_integration import destinos_permitidos as _destinos_permitidos
from ..services.pdf_capa import gerar_capa_pdf
from ..services.pdf_comprovante import gerar_comprovante_pdf
from ..services.pdf_etiqueta import gerar_etiqueta_pdf
from ..services.pdf_folha_ocorrencias import gerar_folha_ocorrencias_pdf
from ..services.pdf_montagem import gerar_processo_completo_pdf
from ..services.pdf_selo_assinatura import selos_dos_anexos
from ..services.checklist_documentos import calcular_checklist
from ..services import complementacao_documental as _comp_svc
from ..services.complementacao_documental import ComplementacaoError
from ..services.processos import (
    contar_caixas,
    get_processo_detail,
    list_processos,
    painel_unidade,
)
from ..schemas.ccd import TemporalidadeOut
from ..services.temporalidade import calcular_temporalidade

# Fase P6 — Apensamento, Desentranhamento, Volumes
from ..models import (
    Anexo as _AnexoP6,
    AnexoProcesso as _AnexoProcessoP6,
    Manifestante as _ManifestanteP6,
    Processo as _ProcessoP6,
    ProcessoApensamento as _ApensP6,
    ProcessoVolume as _VolP6,
)
from ..schemas.apensamento import (
    ApensamentoOut,
    ApensarRequest,
    DesapensarRequest,
    DesentranhamentoOut,
    DesentranhamentoRequest,
    ProcessoApensadoItem,
    VolumeCreate,
    VolumeOut,
    VolumeUpdate,
)
from ..services.apensamento import (
    ApensamentoError,
    apensar as _apensar_svc,
    desapensar as _desapensar_svc,
)
from ..services.desentranhamento import (
    DesentranhamentoError,
    desentranhar_anexo as _desentranhar_svc,
)
from ..services.pdf_termos import (
    gerar_termo_apensamento,
    gerar_termo_desapensamento,
    gerar_termo_desentranhamento,
)
from ..services.volumes import (
    VolumeError,
    atualizar_volume as _vol_update,
    criar_volume as _vol_create,
    deletar_volume as _vol_delete,
)

router = APIRouter(prefix="/processos", tags=["processos"])


async def _is_super(db: AsyncSession, user: Usuario, tenant_id: int) -> bool:
    from ..services.permissoes import load_permissions

    perms = await load_permissions(db, user.id, tenant_id=tenant_id)
    return perms.is_super_usuario


async def _niveis_acesso(
    db: AsyncSession, user: Usuario, tenant_id: int
) -> list[str] | None:
    """Níveis de sigilo que o usuário alcança. None = super-usuário (tudo).

    Delega a `services.sigilo.niveis_acesso_usuario`, que o assistente global
    (IA-2) também usa — a listagem e o bot têm de decidir sigilo igual.
    """
    from ..services.sigilo import niveis_acesso_usuario

    return await niveis_acesso_usuario(db, user, tenant_id=tenant_id)


async def acesso_niveis_dep(
    user: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[str] | None:
    return await _niveis_acesso(db, user, tenant_id)


async def unidade_ativa_dep(
    request: Request,
    user: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> int | None:
    """A "minha unidade" das caixas, do painel e do `escopo`: a lotação ATIVA
    da sessão (o "alterar setor" do cabeçalho), caindo na principal.

    Até a troca de lotação ser visível na tela, estes recortes usavam só a
    principal, de propósito: com o seletor escondido no menu do avatar, contar
    pela ativa faria os números mudarem sem que o usuário soubesse por quê.
    Agora a unidade ativa aparece no cabeçalho, ao lado do nome, e é ela que
    o usuário escolheu para trabalhar — contar pela principal mostraria a
    caixa de um setor enquanto a tela diz que ele está em outro.

    O recorte só REDUZ a lista (não concede acesso a nada que o gate e o
    sigilo já não concedam), e `resolver_unidade_ativa` ainda reconfere a
    claim contra as lotações vigentes.
    """
    from ..services.permissoes import resolver_unidade_ativa

    return await resolver_unidade_ativa(
        db, tenant_id=tenant_id, usuario=user,
        id_unidade_contexto=await ler_unidade_contexto(request, db),
    )


async def require_acesso_processo(
    processo_id: int,
    user: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Bloqueia (404) acesso a processo acima da credencial do servidor.

    404 em vez de 403 pra não vazar a existência de processo sigiloso.

    Efeito colateral aceito (achado na revisão da Task 2, 2026-07-30): nas 8
    rotas deste arquivo que combinam `dependencies=[Depends(require_acesso_processo),
    Depends(require_modulo("protocolo"))]`, este check roda PRIMEIRO — então
    tenant sem `protocolo` contratado recebe 404 aqui (não o 403 das outras
    50 rotas gateadas). A ordem da lista não muda o resultado por acaso: é a
    ordem de resolução do FastAPI. Aceito por ora; não reordenar sem entender
    que isso troca 404 por 403 nessas 8 rotas.
    """
    # Delega ao helper reaproveitável de sigilo (mesma lógica de acesso a
    # processo usada também pelos endpoints de assinatura).
    from ..services.sigilo import SigiloAcessoError, assert_acesso_processo

    try:
        await assert_acesso_processo(
            db, tenant_id=tenant_id, processo_id=processo_id, usuario=user
        )
    except SigiloAcessoError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado"
        )


@router.get(
    "",
    response_model=Paginated[ProcessoListItem],
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def list_endpoint(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    # F2 — o escopo precisa de QUEM está perguntando, então esta rota passa a
    # depender do usuário. Continua sem gate novo: `require_permission` acima é
    # o mesmo de antes, e o recorte não concede acesso a nada — só reduz.
    usuario: Usuario = Depends(get_current_user),
    unidade_ativa: int | None = Depends(unidade_ativa_dep),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    q: str | None = Query(None, description="Busca em número, manifestante, assunto"),
    id_assunto: int | None = None,
    id_manifestante: int | None = None,
    id_unidade: int | None = Query(None, description="Filtra unidade proprietária ou local atual"),
    apenas_ativos: bool = False,
    desde: datetime | None = None,
    ate: datetime | None = None,
    escopo: EscopoProcesso | None = Query(
        None,
        description=(
            "Recorte por responsabilidade: meus | unidade | "
            "unidade_e_subordinadas. Ausente = sem recorte."
        ),
    ),
    # F5 — favoritos e marcadores.
    favoritos: bool = Query(False, description="Só os favoritados por mim"),
    id_marcador: int | None = Query(None, description="Filtra por marcador"),
    situacao: str | None = Query(
        None,
        description="rascunho | protocolado | todos. Ausente = exclui rascunho (E3).",
    ),
    caixa: CaixaProcesso | None = Query(
        None,
        description=(
            "Caixa de trabalho de quem consulta: entrada | saida | analise | "
            "externos | aguardando_assinatura | enviado_para_assinatura | "
            "arquivados. Ausente = sem recorte."
        ),
    ),
    ordem: OrdemProcesso = Query(
        OrdemProcesso.recentes,
        description=(
            "recentes (abertura, do mais novo — padrão) | parados (há mais "
            "tempo sem movimentação primeiro)."
        ),
    ),
    # SI-19 — ordenação pelo título da coluna. Com `ordenar`, `ordem` é ignorada.
    ordenar: OrdenarProcesso | None = Query(
        None,
        description=(
            "numero | abertura | manifestante | assunto | local_atual | "
            "responsavel | parado. Ausente = segue `ordem`."
        ),
    ),
    direcao: Literal["asc", "desc"] = Query("asc", description="asc | desc"),
) -> Paginated[ProcessoListItem]:
    items, total = await list_processos(
        db,
        tenant_id=tenant_id,
        page=page,
        page_size=page_size,
        q=q,
        id_assunto=id_assunto,
        id_manifestante=id_manifestante,
        id_unidade=id_unidade,
        apenas_ativos=apenas_ativos,
        # SI-41: com fuso (`-03:00`) vira UTC; sem fuso segue como veio.
        desde=utc_ingenuo(desde),
        ate=utc_ingenuo(ate),
        niveis_permitidos=niveis,
        escopo=escopo,
        favoritos=favoritos,
        id_marcador=id_marcador,
        situacao=situacao,
        caixa=caixa,
        ordem=ordem,
        ordenar=ordenar,
        direcao=direcao,
        id_usuario_contexto=usuario.id,
        # A lotação ATIVA da sessão, caindo na principal. Lotação neste sistema
        # tem duas representações simultâneas — a principal e a N:N
        # `utils.usuario_unidade_trabalho` —, então "minha unidade" é ambíguo
        # para quem atua em dois setores. Somar todas mudaria o que o filtro
        # quer dizer; a resposta é a que o usuário escolheu no seletor do
        # cabeçalho (o "alterar setor" do SUiTE). Ver `unidade_ativa_dep`.
        id_unidade_contexto=unidade_ativa,
    )
    return Paginated(items=items, total=total, page=page, page_size=page_size)


# Literal ANTES da paramétrica `/{processo_id}`: o FastAPI casa na ordem de
# declaração, e a paramétrica engoliria "caixas" e morreria em 422
# (`tests/test_guarda_ordem_rotas.py`).
@router.get(
    "/caixas",
    response_model=CaixasContagem,
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def caixas_endpoint(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    usuario: Usuario = Depends(get_current_user),
    unidade_ativa: int | None = Depends(unidade_ativa_dep),
) -> CaixasContagem:
    """Contadores das caixas de trabalho de quem consulta.

    Mesmo gate, mesmo recorte de sigilo e mesma unidade da listagem, de
    propósito: o número de cada caixa é o `total` que
    `GET /processos?caixa=...` devolve. A unidade é a lotação ATIVA
    (`unidade_ativa_dep`) — se a lista e o contador lessem unidades
    diferentes, o número da lateral deixaria de bater com a caixa aberta.
    """
    return await contar_caixas(
        db,
        tenant_id=tenant_id,
        niveis_permitidos=niveis,
        id_usuario_contexto=usuario.id,
        id_unidade_contexto=unidade_ativa,
    )


@router.post("/lote", response_model=LoteResultado)
async def lote_endpoint(
    payload: LoteRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> LoteResultado:
    """A mesma ação sobre vários processos selecionados na lista.

    Mesmo gate das rotas individuais (`processo` com `atualizar`); o sigilo é
    conferido processo a processo dentro do serviço, como o
    `require_acesso_processo` faz em cada rota individual. Responde 200 mesmo
    com falhas parciais: o corpo diz, um a um, o que foi feito.
    """
    from ..services.processos_lote import executar_lote

    return await executar_lote(
        db, payload, tenant_id=tenant_id, usuario=current,
        is_super_usuario=await _is_super(db, current, tenant_id),
    )


@router.get(
    "/painel",
    response_model=PainelUnidade,
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def painel_endpoint(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    usuario: Usuario = Depends(get_current_user),
    unidade_ativa: int | None = Depends(unidade_ativa_dep),
) -> PainelUnidade:
    """Painel de controle do protocolo (`/m/protocolo/painel`): as caixas, quem está com o quê e
    os prazos da unidade ATIVA de quem consulta. Mesmo gate, recorte e
    unidade de `/caixas`."""
    return await painel_unidade(
        db,
        tenant_id=tenant_id,
        niveis_permitidos=niveis,
        id_usuario_contexto=usuario.id,
        id_unidade_contexto=unidade_ativa,
    )


@router.get(
    "/{processo_id}",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def detail_endpoint(
    processo_id: int,
    user: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
) -> ProcessoDetail:
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis, usuario_id=user.id
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    # SI-64 — abrir processo restrito ou acima fica registrado na auditoria.
    from ..services.sigilo import registrar_acesso

    await registrar_acesso(
        db,
        tenant_id=tenant_id,
        id_usuario=user.id,
        processo_id=processo_id,
        acao="processo.acessado",
        nivel_sigilo=detail.nivel_sigilo,
    )
    return detail


@router.get(
    "/{processo_id}/checklist-documentos",
    response_model=ChecklistDocumentosResponse,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def checklist_documentos_servidor(
    processo_id: int,
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ChecklistDocumentosResponse:
    """PR 4c — checklist documental read-only do processo (servidor)."""
    return await calcular_checklist(db, processo_id=processo_id, tenant_id=tenant_id)


# PR 4d — Complementação documental formal ===================================

@router.post(
    "/{processo_id}/complementacoes",
    response_model=ComplementacaoOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_acesso_processo)],
)
async def solicitar_complementacao(
    processo_id: int,
    payload: SolicitarComplementacaoRequest,
    tenant_id: int = Depends(require_tenant_id),
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    db: AsyncSession = Depends(get_db),
) -> ComplementacaoOut:
    """PR 4d — servidor abre solicitação formal de complementação documental."""
    try:
        comp = await _comp_svc.solicitar(
            db,
            tenant_id=tenant_id,
            processo_id=processo_id,
            id_usuario_solicitante=current.id,
            mensagem=payload.mensagem,
            documentos_solicitados_keys=payload.documentos_solicitados,
        )
    except ComplementacaoError as e:
        raise HTTPException(status_code=e.status_code, detail=e.detail)
    out = await _comp_svc.montar_out(db, comp)
    await db.commit()
    return out


@router.get(
    "/{processo_id}/complementacoes",
    response_model=list[ComplementacaoOut],
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def listar_complementacoes_servidor(
    processo_id: int,
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[ComplementacaoOut]:
    """PR 4d — histórico de complementações do processo (desc por criado_em)."""
    try:
        return await _comp_svc.listar_out(
            db, tenant_id=tenant_id, processo_id=processo_id
        )
    except ComplementacaoError as e:
        raise HTTPException(status_code=e.status_code, detail=e.detail)


@router.post(
    "/{processo_id}/complementacoes/{complementacao_id}/cancelar",
    response_model=ComplementacaoOut,
    dependencies=[Depends(require_acesso_processo)],
)
async def cancelar_complementacao(
    processo_id: int,
    complementacao_id: int,
    payload: CancelarComplementacaoRequest,
    tenant_id: int = Depends(require_tenant_id),
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    db: AsyncSession = Depends(get_db),
) -> ComplementacaoOut:
    """PR 4d — servidor cancela complementação aberta."""
    try:
        comp = await _comp_svc.cancelar(
            db,
            tenant_id=tenant_id,
            processo_id=processo_id,
            complementacao_id=complementacao_id,
            id_usuario_responsavel=current.id,
            motivo=payload.motivo,
        )
    except ComplementacaoError as e:
        raise HTTPException(status_code=e.status_code, detail=e.detail)
    out = await _comp_svc.montar_out(db, comp)
    await db.commit()
    return out


@router.post(
    "/{processo_id}/classificar-sigilo",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def classificar_sigilo_endpoint(
    processo_id: int,
    payload: ClassificarSigiloRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    from ..services.sigilo import SigiloError, classificar_processo

    is_super = await _is_super(db, current, tenant_id)
    try:
        await classificar_processo(
            db,
            tenant_id=tenant_id,
            processo_id=processo_id,
            nivel=payload.nivel,
            usuario_id=current.id,
            credencial_usuario=current.nivel_acesso_sigilo,
            is_super=is_super,
            fundamento_legal=payload.fundamento_legal,
            autoridade=payload.autoridade,
            prazo_anos=payload.prazo_anos,
        )
    except SigiloError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.post("", response_model=ProcessoDetail, status_code=status.HTTP_201_CREATED)
async def create_endpoint(
    payload: ProcessoCreate,
    current: Usuario = Depends(require_permission("processo", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    try:
        processo = await abrir_processo(db, payload, tenant_id=tenant_id, usuario_id=current.id)
    except AberturaError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except CorresponsavelError as e:
        # SI-97 — resposta a circular: 404/403/409/422 como no resto da circular.
        from .corresponsaveis import _http as _http_circular

        raise _http_circular(e)
    detail = await get_processo_detail(db, processo.id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Processo criado mas não recuperado")
    return detail


# ===== Rascunho: editar, abrir, excluir (SI-16) =====
# Só o autor: `require_acesso_processo` já devolve 404 para rascunho alheio, e
# o service confere de novo porque escreve. Ver `services/rascunho_processo.py`.


def _erro_de_rascunho(e: Exception) -> HTTPException:
    from ..services.rascunho_processo import RascunhoJaAbertoError, RascunhoNaoEncontradoError

    if isinstance(e, RascunhoNaoEncontradoError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    if isinstance(e, RascunhoJaAbertoError):
        return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


async def _detalhe_ou_404(db: AsyncSession, processo_id: int, *, tenant_id: int, usuario_id: int):
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=usuario_id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.put(
    "/{processo_id}/rascunho",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def editar_rascunho_endpoint(
    processo_id: int,
    payload: RascunhoUpdate,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    from ..services.rascunho_processo import RascunhoError, editar_rascunho

    try:
        await editar_rascunho(db, processo_id, payload, tenant_id=tenant_id, usuario_id=current.id)
    except RascunhoError as e:
        raise _erro_de_rascunho(e)
    return await _detalhe_ou_404(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)


@router.post(
    "/{processo_id}/abrir",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def abrir_rascunho_endpoint(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """Abre o processo a partir do rascunho: é aqui que ele ganha número.
    `inserir`, e não `atualizar`, porque é o mesmo ato da abertura direta."""
    from ..services.rascunho_processo import RascunhoError, abrir_rascunho

    try:
        await abrir_rascunho(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    except RascunhoError as e:
        raise _erro_de_rascunho(e)
    return await _detalhe_ou_404(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)


@router.delete(
    "/{processo_id}/rascunho",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def excluir_rascunho_endpoint(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    from ..services.rascunho_processo import RascunhoError, excluir_rascunho

    try:
        await excluir_rascunho(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    except RascunhoError as e:
        raise _erro_de_rascunho(e)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{processo_id}/trail",
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def get_trail(
    processo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    """Sequência de unidades visitadas pelo processo (caminho percorrido).

    Útil pra mini-organograma com highlight das visitadas + setas entre.
    """
    from ..services.processo_trail import trail as build_trail

    return await build_trail(db, processo_id=processo_id, tenant_id=tenant_id)


@router.get(
    "/{processo_id}/temporalidade",
    response_model=TemporalidadeOut,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def temporalidade_endpoint(
    processo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    """P4 — calcula temporalidade documental do processo via regra TTD."""
    try:
        return await calcular_temporalidade(db, processo_id, tenant_id=tenant_id)
    except ValueError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e


@router.get(
    "/{processo_id}/destinos-permitidos",
    response_model=DestinosPermitidosOut,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def destinos_permitidos_endpoint(
    processo_id: int,
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> DestinosPermitidosOut:
    """F3 — unidades que o workflow ativo permite como destino do próximo
    encaminhamento, pra UI não oferecer opção que `encaminhar` vai recusar
    depois (`docs/superpowers/specs/2026-08-28-reuniao-as-is-to-be-design.md` §7.2).

    Sem workflow ativo/strict — a maioria dos processos — devolve
    `restrito=False`, e o combo continua mostrando todas as unidades, exatamente
    como hoje.
    """
    try:
        processo = await _get_processo(db, processo_id, tenant_id)
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    ids, motivo = await _destinos_permitidos(db, processo)
    return DestinosPermitidosOut(restrito=ids is not None, ids_unidade=ids, motivo=motivo)


@router.post(
    "/{processo_id}/arquivar",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def arquivar_endpoint(
    processo_id: int,
    payload: ArquivarRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """F4 — encerra o processo por arquivamento.

    `POST` e não `PUT`: não é idempotente por desenho. Arquivar duas vezes
    criaria dois eventos de conclusão, e o "tempo médio de conclusão" do
    dashboard contaria o mesmo processo duas vezes — o service recusa a
    segunda com 400.
    """
    is_super = await _is_super(db, current, tenant_id)
    try:
        await arquivar(
            db,
            processo_id,
            payload,
            tenant_id=tenant_id,
            usuario_id=current.id,
            is_super_usuario=is_super,
        )
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado"
        )
    return detail


@router.post(
    "/{processo_id}/desarquivar",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def desarquivar_endpoint(
    processo_id: int,
    payload: DesarquivarRequest,
    current: Usuario = Depends(require_permission("processo_desarquivar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """SI-60 (RF-01) — reabre um processo arquivado, com justificativa.

    Transação própria, `processo_desarquivar`, e não `processo`/`atualizar`:
    o RF-01 pede permissão específica, e quem tramita não ganha com isso o
    poder de reabrir o que foi encerrado. Sem `action`, como
    `pagamento_autorizar`: ter a transação é o que autoriza o ato.

    Processo não arquivado, segundo clique e fluxo rígido sem regra de
    retomada caem em 400 com o motivo (`AcaoError`). Processo de outro
    tenant é 404: o guard de sigilo deixa passar o que não acha, e a resposta
    é desta rota.
    """
    try:
        await desarquivar(
            db,
            processo_id,
            payload,
            tenant_id=tenant_id,
            usuario_id=current.id,
        )
    except ProcessoNaoEncontradoError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado"
        )
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado"
        )
    return detail


@router.put(
    "/{processo_id}/responsavel",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def atribuir_responsavel_endpoint(
    processo_id: int,
    payload: AtribuirResponsavelRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """F2 — designa quem responde pelo processo. `id_usuario=null` desdesigna.

    `PUT` e não `PATCH`: o corpo carrega o estado completo do recurso (há um só
    campo), e a operação é idempotente — mandar o mesmo responsável duas vezes
    deixa o sistema no mesmo lugar, sem segunda entrada de auditoria.

    `require_acesso_processo` vem junto porque designar é ler o processo antes
    de escrever nele: sem o guard de sigilo, quem não pode ver o processo
    descobriria a existência dele pela resposta.
    """
    try:
        await atribuir_responsavel(
            db,
            processo_id,
            tenant_id=tenant_id,
            id_usuario=payload.id_usuario,
            usuario_id=current.id,
        )
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado"
        )
    return detail


@router.put(
    "/{processo_id}/favorito",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def favoritar_endpoint(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """F5 — acompanhamento pessoal, sobrevive à tramitação para outro setor.

    `require_permission("processo")` sem `action`: favoritar é preferência de
    quem está lendo, não uma escrita no processo — qualquer um com acesso de
    LEITURA (não precisa de "atualizar") pode. Mas precisa de algum acesso —
    guarda de gate obrigatório (`test_nenhum_endpoint_novo_sem_permissao`) não
    aceita módulo sozinho em rota de escrita.
    """
    await favoritar(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.delete(
    "/{processo_id}/favorito",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def desfavoritar_endpoint(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    await desfavoritar(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.put(
    "/{processo_id}/marcadores",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo"))],
)
async def definir_marcadores_endpoint(
    processo_id: int,
    payload: DefinirMarcadoresRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """F5 — substitui o conjunto inteiro de marcadores do processo."""
    try:
        await definir_marcadores(
            db,
            processo_id,
            tenant_id=tenant_id,
            ids_marcador=payload.ids_marcador,
            usuario_id=current.id,
        )
    except MarcadorError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.post(
    "/{processo_id}/encaminhamentos",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def encaminhar_endpoint(
    processo_id: int,
    payload: EncaminharRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    from ..services import corresponsaveis as copias

    is_super = await _is_super(db, current, tenant_id)
    # SI-96 — unidades em cópia conferidas ANTES de tramitar (mesmo município).
    try:
        await copias.validar_copias_do_encaminhamento(
            db, payload.ids_unidades_copia, tenant_id=tenant_id
        )
    except copias.CorresponsavelError as e:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e))
    try:
        await encaminhar(
            db,
            processo_id,
            payload,
            tenant_id=tenant_id,
            usuario_id=current.id,
            is_super_usuario=is_super,
        )
    except UnidadeDestinoNaoEncontradaError as e:
        # SI-80 — destino de outro município (ou inexistente): 404, não 400.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if payload.ids_unidades_copia:
        await copias.copiar_no_encaminhamento(
            db,
            processo_id,
            payload.ids_unidades_copia,
            id_unidade_destino=payload.id_unidade_destino,
            tenant_id=tenant_id,
            usuario_id=current.id,
        )
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.post(
    "/{processo_id}/receber",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def receber_endpoint(
    processo_id: int,
    override_motivo: str | None = None,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    is_super = await _is_super(db, current, tenant_id)
    try:
        await receber(
            db,
            processo_id,
            tenant_id=tenant_id,
            usuario_id=current.id,
            is_super_usuario=is_super,
            override_motivo=override_motivo,
        )
    except ForaDaUnidadeError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


@router.post(
    "/{processo_id}/recusar-encaminhamento",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def recusar_encaminhamento_endpoint(
    processo_id: int,
    payload: RecusarEncaminhamentoRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """O destino recusa o encaminhamento pendente. Mesmo gate de `receber`: é
    a outra decisão de quem está com o processo chegando."""
    try:
        enc = await recusar_encaminhamento(
            db, processo_id, payload, tenant_id=tenant_id, usuario_id=current.id,
            is_super_usuario=await _is_super(db, current, tenant_id),
        )
    except ForaDaUnidadeError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    await avisar_recusa(db, tenant_id=tenant_id, enc=enc, numero_processo=detail.numero_processo)
    return detail


@router.post(
    "/{processo_id}/cancelar-recebimento",
    response_model=ProcessoDetail,
    dependencies=[Depends(require_acesso_processo)],
)
async def cancelar_recebimento_endpoint(
    processo_id: int,
    payload: CancelarRecebimentoRequest,
    current: Usuario = Depends(require_permission("processo_cancelar_recebimento")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    """SI-61 (RF-02) — desfaz um recebimento feito por engano.

    Transação própria, `processo_cancelar_recebimento`, sem `action` (como
    `pagamento_autorizar`), mais a lotação na unidade que recebeu (403 sem
    ela). Algo feito depois do recebimento bloqueia com 400 e o motivo.
    Processo de outro tenant é 404.
    """
    try:
        enc = await cancelar_recebimento(
            db, processo_id, payload, tenant_id=tenant_id, usuario_id=current.id,
            is_super_usuario=await _is_super(db, current, tenant_id),
        )
    except ProcessoNaoEncontradoError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    except ForaDaUnidadeError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    await avisar_cancelamento_recebimento(
        db, tenant_id=tenant_id, enc=enc, numero_processo=detail.numero_processo,
        usuario_id=current.id, justificativa=payload.justificativa,
    )
    return detail


def _pdf_response(pdf_bytes: bytes, *, inline: bool, fname: str) -> Response:
    disposition = "inline" if inline else "attachment"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{fname}"'},
    )


def _recusar_pdf_se_rascunho(detail) -> None:
    """E3 — rascunho não tem numero_processo; documento oficial numerado
    não existe ainda. Tramite (encaminhe) para gerar o número."""
    if detail.situacao == "rascunho":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Processo ainda é rascunho — tramite para gerar o número antes de emitir este documento.",
        )


@router.get(
    "/{processo_id}/capa.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def capa_pdf_endpoint(
    processo_id: int,
    inline: bool = Query(True),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    _recusar_pdf_se_rascunho(detail)
    pdf_bytes = gerar_capa_pdf(detail)
    fname = f"capa-{detail.numero_processo.replace('/', '_')}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.get(
    "/{processo_id}/folha-ocorrencias.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def folha_ocorrencias_pdf_endpoint(
    processo_id: int,
    inline: bool = Query(True),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    """F7 — PDF legível da trilha do processo, pra anexar a um procedimento."""
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    _recusar_pdf_se_rascunho(detail)
    pdf_bytes = gerar_folha_ocorrencias_pdf(detail)
    fname = f"folha-ocorrencias-{detail.numero_processo.replace('/', '_')}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.get(
    "/{processo_id}/etiqueta-unica.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def etiqueta_unica_pdf(
    processo_id: int,
    inline: bool = Query(True),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    _recusar_pdf_se_rascunho(detail)
    pdf_bytes = gerar_etiqueta_pdf(detail, dupla=False)
    fname = f"etiqueta-{detail.numero_processo.replace('/', '_')}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.get(
    "/{processo_id}/completo.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def completo_pdf_endpoint(
    processo_id: int,
    inline: bool = Query(True),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    _recusar_pdf_se_rascunho(detail)
    selos = await selos_dos_anexos(
        db, [a.id for a in detail.anexos], tenant_id=tenant_id, tenant_slug=tenant_slug
    )
    pdf_bytes = await gerar_processo_completo_pdf(detail, tenant_slug=tenant_slug, selos=selos)
    fname = f"processo-completo-{detail.numero_processo.replace('/', '_')}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.get(
    "/{processo_id}/etiqueta-dupla.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def etiqueta_dupla_pdf(
    processo_id: int,
    inline: bool = Query(True),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    detail = await get_processo_detail(
        db, processo_id, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    _recusar_pdf_se_rascunho(detail)
    pdf_bytes = gerar_etiqueta_pdf(detail, dupla=True)
    fname = f"etiquetas-{detail.numero_processo.replace('/', '_')}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.get(
    "/encaminhamentos/{encaminhamento_id}/comprovante.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def comprovante_pdf_endpoint(
    encaminhamento_id: int,
    tipo: str = Query("envio", pattern="^(envio|recebimento)$"),
    inline: bool = Query(True),
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    niveis: list[str] | None = Depends(acesso_niveis_dep),
    user: Usuario = Depends(get_current_user),
):
    # Carrega encaminhamento + nomes via JOIN explícito.
    from sqlalchemy.orm import aliased
    UOrig = aliased(_UT, name="u_orig")
    UDest = aliased(_UT, name="u_dest")
    row = (
        await db.execute(
            _select(_Encaminhamento, UOrig, UDest, _Prio)
            .join(UOrig, UOrig.id == _Encaminhamento.id_unidade_origem, isouter=True)
            .join(UDest, UDest.id == _Encaminhamento.id_unidade_destino)
            .join(_Prio, _Prio.id == _Encaminhamento.id_prioridade, isouter=True)
            .where(
                _Encaminhamento.id == encaminhamento_id,
                _Encaminhamento.tenant_id == tenant_id,
                _Encaminhamento.excluido.is_(False),
            )
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encaminhamento não encontrado")

    enc, uo, ud, prio = row
    detail = await get_processo_detail(
        db, enc.id_processo, tenant_id=tenant_id, niveis_permitidos=niveis,
        usuario_id=user.id,
    )
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")

    if tipo == "recebimento" and not enc.recebido:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Encaminhamento ainda não foi recebido")

    enc_out = _EncaminhamentoOut(
        id=enc.id,
        unidade_origem=uo.unidade_trabalho if uo else None,
        unidade_destino=ud.unidade_trabalho,
        prioridade=prio.prioridade if prio else None,
        quantidade_folhas=enc.quantidade_folhas,
        data_prazo=enc.data_prazo,
        recebido=enc.recebido,
        data_hora_recebimento=enc.data_hora_recebimento,
        cancelado=enc.cancelado,
    )

    pdf_bytes = gerar_comprovante_pdf(
        detail, enc_out, tipo=tipo, operador_nome=current.nome,  # type: ignore[arg-type]
    )
    fname = f"comprovante-{tipo}-enc{enc.id}.pdf"
    return _pdf_response(pdf_bytes, inline=inline, fname=fname)


@router.post("/encaminhamentos/{encaminhamento_id}/cancelar", response_model=ProcessoDetail)
async def cancelar_encaminhamento_endpoint(
    encaminhamento_id: int,
    payload: CancelarEncaminhamentoRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ProcessoDetail:
    try:
        enc = await cancelar_encaminhamento(
            db, encaminhamento_id, payload, tenant_id=tenant_id, usuario_id=current.id,
            is_super_usuario=await _is_super(db, current, tenant_id),
        )
    except ForaDaUnidadeError as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))
    except AcaoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    detail = await get_processo_detail(db, enc.id_processo, tenant_id=tenant_id, usuario_id=current.id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")
    return detail


# =============================================================================
#  P6 — APENSAMENTO
# =============================================================================

async def _hydrate_apensamento(
    db: AsyncSession, apens: _ApensP6
) -> ApensamentoOut:
    """Resolve nomes para o ApensamentoOut."""
    nums = (
        await db.execute(
            _select(_ProcessoP6.id, _ProcessoP6.numero_processo).where(
                _ProcessoP6.id.in_(
                    [apens.id_processo_apensado, apens.id_processo_principal]
                )
            )
        )
    ).all()
    num_por_id = {r.id: r.numero_processo for r in nums}

    user_ids = [uid for uid in [apens.id_usuario, apens.id_usuario_desapensamento] if uid]
    user_rows = (
        await db.execute(
            _select(Usuario.id, Usuario.nome).where(Usuario.id.in_(user_ids))
        )
    ).all() if user_ids else []
    user_por_id = {r.id: r.nome for r in user_rows}

    return ApensamentoOut(
        id=apens.id,
        id_processo_apensado=apens.id_processo_apensado,
        id_processo_principal=apens.id_processo_principal,
        id_usuario=apens.id_usuario,
        motivo=apens.motivo,
        criado_em=apens.criado_em,
        desapensado_em=apens.desapensado_em,
        id_usuario_desapensamento=apens.id_usuario_desapensamento,
        motivo_desapensamento=apens.motivo_desapensamento,
        numero_processo_apensado=num_por_id.get(apens.id_processo_apensado),
        numero_processo_principal=num_por_id.get(apens.id_processo_principal),
        usuario_nome=user_por_id.get(apens.id_usuario),
        usuario_desapensamento_nome=user_por_id.get(apens.id_usuario_desapensamento)
        if apens.id_usuario_desapensamento
        else None,
        ativo=apens.desapensado_em is None,
    )


@router.post(
    "/{processo_id}/apensar",
    response_model=ApensamentoOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_acesso_processo)],
)
async def apensar_endpoint(
    processo_id: int,
    payload: ApensarRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        apens = await _apensar_svc(
            db,
            tenant_id=tenant_id,
            usuario_id=current.id,
            id_processo_apensado=processo_id,
            id_processo_principal=payload.id_processo_principal,
            motivo=payload.motivo,
        )
    except ApensamentoError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return await _hydrate_apensamento(db, apens)


@router.post(
    "/{processo_id}/desapensar",
    response_model=ApensamentoOut,
    dependencies=[Depends(require_acesso_processo)],
)
async def desapensar_endpoint(
    processo_id: int,
    payload: DesapensarRequest,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        apens = await _desapensar_svc(
            db,
            tenant_id=tenant_id,
            usuario_id=current.id,
            id_processo_apensado=processo_id,
            motivo=payload.motivo,
        )
    except ApensamentoError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return await _hydrate_apensamento(db, apens)


@router.get(
    "/{processo_id}/apensamentos",
    response_model=list[ApensamentoOut],
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def list_apensamentos_endpoint(
    processo_id: int,
    apenas_ativos: bool = False,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    """Histórico (ou apenas vínculos ativos) onde o processo é filho OU pai."""
    stmt = _select(_ApensP6).where(
        _ApensP6.tenant_id == tenant_id,
        (_ApensP6.id_processo_apensado == processo_id)
        | (_ApensP6.id_processo_principal == processo_id),
    )
    if apenas_ativos:
        stmt = stmt.where(_ApensP6.desapensado_em.is_(None))
    stmt = stmt.order_by(_ApensP6.criado_em.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [await _hydrate_apensamento(db, a) for a in rows]


@router.get(
    "/{processo_id}/apensados",
    response_model=list[ProcessoApensadoItem],
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def list_processos_apensados_endpoint(
    processo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    """Lista os processos atualmente apensados a este (este é o pai).

    Retorna filhos ativos (desapensado_em IS NULL) com dados enriquecidos.
    """
    stmt = (
        _select(_ApensP6, _ProcessoP6, _ManifestanteP6.nome)
        .join(_ProcessoP6, _ProcessoP6.id == _ApensP6.id_processo_apensado)
        .join(_ManifestanteP6, _ManifestanteP6.id == _ProcessoP6.id_manifestante, isouter=True)
        .where(
            _ApensP6.tenant_id == tenant_id,
            _ApensP6.id_processo_principal == processo_id,
            _ApensP6.desapensado_em.is_(None),
        )
        .order_by(_ApensP6.criado_em.desc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        ProcessoApensadoItem(
            id_apensamento=a.id,
            id_processo=p.id,
            numero_processo=p.numero_processo,
            nup=p.nup,
            manifestante=manif,
            apensado_em=a.criado_em,
            motivo=a.motivo,
        )
        for a, p, manif in rows
    ]


@router.get(
    "/apensamentos/{apensamento_id}/termo.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def termo_apensamento_pdf(
    apensamento_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    """Termo de apensamento (ou desapensamento, conforme estado do registro).

    Se ``desapensado_em`` está preenchido → termo de desapensamento.
    Caso contrário → termo de apensamento ativo.
    """
    apens = (
        await db.execute(
            _select(_ApensP6).where(
                _ApensP6.id == apensamento_id, _ApensP6.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if apens is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Apensamento não encontrado")

    # Carrega ambos processos + nome do operador
    rows = (
        await db.execute(
            _select(_ProcessoP6).where(
                _ProcessoP6.id.in_(
                    [apens.id_processo_apensado, apens.id_processo_principal]
                )
            )
        )
    ).scalars().all()
    p_por_id = {p.id: p for p in rows}
    pa = p_por_id.get(apens.id_processo_apensado)
    pp = p_por_id.get(apens.id_processo_principal)
    if pa is None or pp is None:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Inconsistência ao carregar processos")

    manif_rows = (
        await db.execute(
            _select(_ManifestanteP6.id, _ManifestanteP6.nome).where(
                _ManifestanteP6.id.in_([pa.id_manifestante, pp.id_manifestante])
            )
        )
    ).all()
    manif_por_id = {r.id: r.nome for r in manif_rows}

    operador = (
        await db.execute(_select(Usuario.nome).where(Usuario.id == apens.id_usuario))
    ).scalar_one_or_none()

    if apens.desapensado_em is not None:
        op_desap = (
            await db.execute(
                _select(Usuario.nome).where(
                    Usuario.id == apens.id_usuario_desapensamento
                )
            )
        ).scalar_one_or_none() if apens.id_usuario_desapensamento else None
        pdf = gerar_termo_desapensamento(
            numero_processo_apensado=pa.numero_processo,
            numero_processo_principal=pp.numero_processo,
            nup_apensado=pa.nup,
            nup_principal=pp.nup,
            motivo_apensamento=apens.motivo,
            motivo_desapensamento=apens.motivo_desapensamento or "—",
            data_apensamento=apens.criado_em,
            data_desapensamento=apens.desapensado_em,
            operador_nome=op_desap or operador,
            processo_id=pa.id,
        )
        tipo_arq = "desapensamento"
    else:
        pdf = gerar_termo_apensamento(
            numero_processo_apensado=pa.numero_processo,
            numero_processo_principal=pp.numero_processo,
            nup_apensado=pa.nup,
            nup_principal=pp.nup,
            manifestante_apensado=manif_por_id.get(pa.id_manifestante),
            manifestante_principal=manif_por_id.get(pp.id_manifestante),
            motivo=apens.motivo,
            data_apensamento=apens.criado_em,
            operador_nome=operador,
            processo_id=pa.id,
        )
        tipo_arq = "apensamento"

    fname = f"termo-{tipo_arq}-{pa.numero_processo.replace('/', '_')}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{fname}"'},
    )


# =============================================================================
#  P6 — DESENTRANHAMENTO
# =============================================================================


@router.post(
    "/{processo_id}/anexos/{anexo_processo_id}/desentranhar",
    response_model=DesentranhamentoOut,
    dependencies=[Depends(require_acesso_processo)],
)
async def desentranhar_anexo_endpoint(
    processo_id: int,
    anexo_processo_id: int,
    payload: DesentranhamentoRequest,
    current: Usuario = Depends(require_permission("processo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        ap = await _desentranhar_svc(
            db,
            tenant_id=tenant_id,
            usuario_id=current.id,
            processo_id=processo_id,
            anexo_processo_id=anexo_processo_id,
            motivo=payload.motivo,
            autoridade=payload.autoridade,
        )
    except DesentranhamentoError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    anexo = (
        await db.execute(_select(_AnexoP6).where(_AnexoP6.id == ap.id_anexo))
    ).scalar_one_or_none()
    return DesentranhamentoOut(
        id_anexo_processo=ap.id,
        id_anexo=ap.id_anexo,
        descricao_anexo=anexo.descricao if anexo else None,
        desentranhado_em=ap.desentranhado_em,  # type: ignore[arg-type]
        motivo=ap.motivo_desentranhamento or "",
        autoridade=ap.autoridade_desentranhamento or "",
        usuario_nome=current.nome,
    )


@router.get(
    "/{processo_id}/anexos/{anexo_processo_id}/termo-desentranhamento.pdf",
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def termo_desentranhamento_pdf(
    processo_id: int,
    anexo_processo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    ap = (
        await db.execute(
            _select(_AnexoProcessoP6).where(
                _AnexoProcessoP6.id == anexo_processo_id,
                _AnexoProcessoP6.id_processo == processo_id,
                _AnexoProcessoP6.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if ap is None or ap.desentranhado_em is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Anexo desentranhado não encontrado")

    p = (
        await db.execute(_select(_ProcessoP6).where(_ProcessoP6.id == processo_id))
    ).scalar_one()
    anexo = (
        await db.execute(_select(_AnexoP6).where(_AnexoP6.id == ap.id_anexo))
    ).scalar_one_or_none()
    operador = (
        await db.execute(
            _select(Usuario.nome).where(Usuario.id == ap.id_usuario_desentranhamento)
        )
    ).scalar_one_or_none() if ap.id_usuario_desentranhamento else None

    pdf = gerar_termo_desentranhamento(
        numero_processo=p.numero_processo,
        nup=p.nup,
        descricao_anexo=anexo.descricao if anexo else None,
        motivo=ap.motivo_desentranhamento or "—",
        autoridade=ap.autoridade_desentranhamento or "—",
        data_desentranhamento=ap.desentranhado_em,
        operador_nome=operador,
        processo_id=p.id,
        anexo_processo_id=ap.id,
    )
    fname = f"termo-desentranhamento-{p.numero_processo.replace('/', '_')}-anexo{ap.id}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{fname}"'},
    )


# =============================================================================
#  P6 — VOLUMES
# =============================================================================


async def _vol_hydrate(db: AsyncSession, vol: _VolP6) -> VolumeOut:
    nome = (
        await db.execute(_select(Usuario.nome).where(Usuario.id == vol.id_usuario))
    ).scalar_one_or_none()
    return VolumeOut(
        id=vol.id,
        id_processo=vol.id_processo,
        numero=vol.numero,
        pagina_inicial=vol.pagina_inicial,
        pagina_final=vol.pagina_final,
        observacao=vol.observacao,
        id_usuario=vol.id_usuario,
        criado_em=vol.criado_em,
        usuario_nome=nome,
    )


@router.get(
    "/{processo_id}/volumes",
    response_model=list[VolumeOut],
    dependencies=[Depends(require_acesso_processo), Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def list_volumes_endpoint(
    processo_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            _select(_VolP6)
            .where(
                _VolP6.tenant_id == tenant_id, _VolP6.id_processo == processo_id
            )
            .order_by(_VolP6.numero)
        )
    ).scalars().all()
    return [await _vol_hydrate(db, v) for v in rows]


@router.post(
    "/{processo_id}/volumes",
    response_model=VolumeOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_acesso_processo)],
)
async def create_volume_endpoint(
    processo_id: int,
    payload: VolumeCreate,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        vol = await _vol_create(
            db,
            tenant_id=tenant_id,
            usuario_id=current.id,
            processo_id=processo_id,
            payload=payload,
        )
    except VolumeError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return await _vol_hydrate(db, vol)


@router.put("/volumes/{volume_id}", response_model=VolumeOut)
async def update_volume_endpoint(
    volume_id: int,
    payload: VolumeUpdate,
    _: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        vol = await _vol_update(
            db, tenant_id=tenant_id, volume_id=volume_id, payload=payload
        )
    except VolumeError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return await _vol_hydrate(db, vol)


@router.delete("/volumes/{volume_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_volume_endpoint(
    volume_id: int,
    current: Usuario = Depends(require_permission("processo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    try:
        await _vol_delete(
            db, tenant_id=tenant_id, usuario_id=current.id, volume_id=volume_id
        )
    except VolumeError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
