"""Minutas de documento + templates — routers (PR-B).

- `templates_router` (`/templates-documento`): biblioteca de modelos. Toda rota
  exige `processo.atualizar` — mesma população que redige documentos. SI-87: cada
  um vê os modelos da prefeitura e os seus "só para mim"; criar ou alterar modelo
  DE TODOS exige a transação de admin `minuta_template` (conferida por `_pode`,
  que decide o escopo em vez de barrar a rota). "Usar como padrão" é individual
  (`/{id}/meu-padrao`).
- `minutas_router`: CRUD de minutas por processo, gated por `processo.atualizar`
  (mesma permissão do upload de anexo). A FINALIZAÇÃO é adicionada no PR-C.
  Permissão não cobre sigilo: toda rota daqui confere o processo da minuta
  (`obter_minuta_autorizada` / `exigir_acesso_ao_processo`, SI-62) — ver
  `tests/test_guarda_minuta_sigilosa.py`.
"""
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import ler_unidade_contexto, require_tenant_id, require_tenant_slug
from ..auth.perms import Action, require_permission
from ..database import get_db
from ..models import Tenant, Usuario
from ..schemas.minuta import (
    DespachoConcluidoOut,
    MinutaAplicarModelo,
    MinutaCreate,
    MinutaHistoricoListResponse,
    MinutaListItem,
    MinutaOut,
    MinutaUpdate,
    PlaceholderInfo,
    TemplateDocumentoCreate,
    TemplateDocumentoOut,
    TemplateDocumentoUpdate,
)
from ..services import despacho as despacho_svc
from ..services import editor_imagens
from ..services import minutas as svc
from ..services.anexos import AnexoError
from ..services.assinaturas import (
    AssinaturaCredencialLegadaError,
    AssinaturaError,
    AssinaturaThrottleError,
)
from ..services.html_pdf import CSS_DOCUMENTO, CSS_PRE_VISUALIZACAO
from ..services.papel_timbrado import papel_timbrado
from ..services.permissoes import load_permissions
from ..services.placeholders import PLACEHOLDERS_DISPONIVEIS

templates_router = APIRouter(prefix="/templates-documento", tags=["minutas"])


@templates_router.get("/placeholders-disponiveis", response_model=list[PlaceholderInfo])
async def list_placeholders(
    _: Usuario = Depends(require_permission("processo", "atualizar")),
    __: int = Depends(require_tenant_id),
) -> list[PlaceholderInfo]:
    return [PlaceholderInfo(**p) for p in PLACEHOLDERS_DISPONIVEIS]


@templates_router.get("/estilo-impressao")
async def estilo_impressao(
    _: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """CSS com que o PDF final da minuta é impresso (SI-30).

    A pré-visualização do editor aplica ESTE estilo, não uma cópia dele no
    frontend: se a tipografia do PDF mudar, a pré-visualização muda junto.
    `css_tela` é a moldura da prévia (folha A4, destaque de campo pendente),
    que não entra no PDF. Declarada antes de `/{template_id}` para não cair
    na rota de id.
    """
    timbre = papel_timbrado(
        (await db.execute(select(Tenant).where(Tenant.id == tenant_id))).scalar_one()
    )
    return {
        "css": CSS_DOCUMENTO,
        "css_tela": CSS_PRE_VISUALIZACAO,
        # SI-53 — o mesmo timbre que `html_to_pdf_bytes` imprime.
        "cabecalho_html": timbre.cabecalho_html(),
        "rodape_html": timbre.rodape_html(),
    }


async def _pode(
    db: AsyncSession, request: Request, usuario: Usuario, tenant_id: int, action: Action
) -> bool:
    """SI-87 — `minuta_template.<action>` sem barrar: decide o escopo do que a
    pessoa faz (modelo de todos × só para mim), não se ela entra na rota. Mesma
    conta de `require_permission` (unidade de contexto, módulo contratado, SU)."""
    perms = await load_permissions(
        db, usuario.id, tenant_id=tenant_id,
        id_unidade_contexto=await ler_unidade_contexto(request, db),
    )
    if "minuta_template" in perms.codigos_bloqueados:
        return False
    if perms.is_super_usuario:
        return True
    item = next((p for p in perms.items if p.codigo == "minuta_template"), None)
    return bool(item and getattr(item, action))


def _saida(t, *, usuario_id: int, meu_padrao: int | None) -> TemplateDocumentoOut:
    return TemplateDocumentoOut.model_validate(t).model_copy(
        update={
            "meu_padrao": meu_padrao is not None and t.id == meu_padrao,
            "eh_meu": t.id_usuario_criacao == usuario_id,
        }
    )


async def _saida_de(
    db: AsyncSession, t, *, tenant_id: int, usuario_id: int
) -> TemplateDocumentoOut:
    meu = await svc.meu_padrao_id(db, tenant_id=tenant_id, usuario_id=usuario_id)
    return _saida(t, usuario_id=usuario_id, meu_padrao=meu)


@templates_router.get("", response_model=list[TemplateDocumentoOut])
async def list_templates(
    id_especie_documental: int | None = None,
    id_unidade_trabalho: int | None = None,
    apenas_ativos: bool = False,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[TemplateDocumentoOut]:
    """Os modelos da prefeitura e os "só para mim" de quem pede (SI-87)."""
    rows = await svc.listar_templates(
        db,
        tenant_id=tenant_id,
        usuario_id=usuario.id,
        id_especie_documental=id_especie_documental,
        id_unidade_trabalho=id_unidade_trabalho,
        apenas_ativos=apenas_ativos,
    )
    meu = await svc.meu_padrao_id(db, tenant_id=tenant_id, usuario_id=usuario.id)
    return [_saida(r, usuario_id=usuario.id, meu_padrao=meu) for r in rows]


@templates_router.delete("/meu-padrao", status_code=status.HTTP_204_NO_CONTENT)
async def limpar_meu_padrao(
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    """SI-87 — volta ao padrão da prefeitura. Antes de `/{template_id}`."""
    await svc.limpar_meu_padrao(db, tenant_id=tenant_id, usuario_id=usuario.id)


@templates_router.get("/{template_id}", response_model=TemplateDocumentoOut)
async def get_template(
    template_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> TemplateDocumentoOut:
    t = await svc.obter_template(
        db, tenant_id=tenant_id, template_id=template_id, usuario_id=usuario.id
    )
    return await _saida_de(db, t, tenant_id=tenant_id, usuario_id=usuario.id)


@templates_router.post(
    "", response_model=TemplateDocumentoOut, status_code=status.HTTP_201_CREATED
)
async def create_template(
    payload: TemplateDocumentoCreate,
    request: Request,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> TemplateDocumentoOut:
    """SI-87 — quem redige cria modelo "só para mim"; para todos exige
    `minuta_template.inserir` (403 sem ela)."""
    t = await svc.criar_template(
        db, tenant_id=tenant_id, usuario_id=usuario.id, payload=payload,
        pode_para_todos=await _pode(db, request, usuario, tenant_id, "inserir"),
    )
    return await _saida_de(db, t, tenant_id=tenant_id, usuario_id=usuario.id)


@templates_router.put("/{template_id}", response_model=TemplateDocumentoOut)
async def update_template(
    template_id: int,
    payload: TemplateDocumentoUpdate,
    request: Request,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> TemplateDocumentoOut:
    t = await svc.atualizar_template(
        db, tenant_id=tenant_id, template_id=template_id, payload=payload,
        usuario_id=usuario.id,
        pode_gerir=await _pode(db, request, usuario, tenant_id, "atualizar"),
        pode_para_todos=await _pode(db, request, usuario, tenant_id, "inserir"),
    )
    return await _saida_de(db, t, tenant_id=tenant_id, usuario_id=usuario.id)


@templates_router.put("/{template_id}/meu-padrao", response_model=TemplateDocumentoOut)
async def definir_meu_padrao(
    template_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> TemplateDocumentoOut:
    """SI-87 — "Usar como padrão" é de cada pessoa: já vem selecionado quando
    ELA redige. Não mexe no padrão da prefeitura nem no de ninguém."""
    t = await svc.definir_meu_padrao(
        db, tenant_id=tenant_id, usuario_id=usuario.id, template_id=template_id
    )
    return _saida(t, usuario_id=usuario.id, meu_padrao=t.id)


@templates_router.post(
    "/{template_id}/clonar",
    response_model=TemplateDocumentoOut,
    status_code=status.HTTP_201_CREATED,
)
async def clonar_template(
    template_id: int,
    request: Request,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> TemplateDocumentoOut:
    """F10 — clonar como botão de primeira classe. SI-87: sem
    `minuta_template.inserir`, a cópia nasce "só para mim"."""
    t = await svc.clonar_template(
        db, tenant_id=tenant_id, template_id=template_id, usuario_id=usuario.id,
        pode_para_todos=await _pode(db, request, usuario, tenant_id, "inserir"),
    )
    return await _saida_de(db, t, tenant_id=tenant_id, usuario_id=usuario.id)


@templates_router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(
    template_id: int,
    request: Request,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    await svc.excluir_template(
        db, tenant_id=tenant_id, template_id=template_id, usuario_id=usuario.id,
        pode_gerir=await _pode(db, request, usuario, tenant_id, "excluir"),
    )


# ========================= Imagens do editor rico ============================
# Mesma população de `templates_router`: quem redige documento/template pode
# embutir imagem. Sem tabela — ver docstring de `services/editor_imagens.py`.
imagens_router = APIRouter(prefix="/editor-imagens", tags=["minutas"])


@imagens_router.post("", status_code=status.HTTP_201_CREATED)
async def upload_imagem_editor(
    file: UploadFile = File(...),
    _: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_slug: str = Depends(require_tenant_slug),
) -> dict[str, str]:
    try:
        filename = await editor_imagens.salvar_imagem(file, tenant_slug=tenant_slug)
    except editor_imagens.EditorImagemError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return {"url": f"/api/v2/editor-imagens/{filename}"}


@imagens_router.get("/{filename}")
async def get_imagem_editor(
    filename: str,
    _: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_slug: str = Depends(require_tenant_slug),
):
    resolved = editor_imagens.resolve_imagem_path(tenant_slug, filename)
    if resolved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Imagem não encontrada")
    path, media_type = resolved
    return FileResponse(path=str(path), media_type=media_type)


# ================================ Minutas ===================================
minutas_router = APIRouter(tags=["minutas"])


@minutas_router.get(
    "/processos/{processo_id}/minutas", response_model=list[MinutaListItem]
)
async def list_minutas(
    processo_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[MinutaListItem]:
    await svc.exigir_acesso_ao_processo(
        db, tenant_id=tenant_id, processo_id=processo_id, usuario=usuario
    )
    rows = await svc.listar_minutas(
        db, tenant_id=tenant_id, processo_id=processo_id, usuario_id=usuario.id
    )
    return [MinutaListItem.model_validate(r) for r in rows]


@minutas_router.post(
    "/processos/{processo_id}/minutas",
    response_model=MinutaOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_minuta(
    processo_id: int,
    payload: MinutaCreate,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    await svc.exigir_acesso_ao_processo(
        db, tenant_id=tenant_id, processo_id=processo_id, usuario=usuario
    )
    m = await svc.criar_minuta(
        db,
        tenant_id=tenant_id,
        processo_id=processo_id,
        usuario=usuario,
        payload=payload,
    )
    return MinutaOut.model_validate(m)


@minutas_router.get("/minutas/{minuta_id}", response_model=MinutaOut)
async def get_minuta(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    m = await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    return MinutaOut.model_validate(m)


@minutas_router.get("/minutas/{minuta_id}/historico", response_model=MinutaHistoricoListResponse)
async def get_minuta_historico(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaHistoricoListResponse:
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    versoes = await svc.listar_historico_minuta(db, tenant_id=tenant_id, minuta_id=minuta_id)
    return MinutaHistoricoListResponse(versoes=[v for v in versoes])


@minutas_router.put("/minutas/{minuta_id}", response_model=MinutaOut)
async def update_minuta(
    minuta_id: int,
    payload: MinutaUpdate,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    m = await svc.atualizar_minuta(
        db,
        tenant_id=tenant_id,
        minuta_id=minuta_id,
        usuario=usuario,
        payload=payload,
    )
    return MinutaOut.model_validate(m)


@minutas_router.post("/minutas/{minuta_id}/aplicar-modelo", response_model=MinutaOut)
async def aplicar_modelo_na_minuta(
    minuta_id: int,
    payload: MinutaAplicarModelo,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    """SI-67 — "Modelos de documentos" no editor: troca o modelo do rascunho."""
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    m = await svc.aplicar_modelo_na_minuta(
        db,
        tenant_id=tenant_id,
        minuta_id=minuta_id,
        usuario=usuario,
        payload=payload,
    )
    return MinutaOut.model_validate(m)


@minutas_router.delete(
    "/minutas/{minuta_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def delete_minuta(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    await svc.excluir_minuta(db, tenant_id=tenant_id, minuta_id=minuta_id, usuario_id=usuario.id)


@minutas_router.post("/minutas/{minuta_id}/finalizar", response_model=MinutaOut)
async def finalizar_minuta(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    m = await svc.finalizar_minuta(
        db,
        tenant_id=tenant_id,
        tenant_slug=tenant_slug,
        minuta_id=minuta_id,
        usuario_id=usuario.id,
    )
    return MinutaOut.model_validate(m)


# ===================== Despacho sem encaminhar (SI-62) =====================


@minutas_router.post(
    "/minutas/{minuta_id}/concluir-despacho",
    response_model=DespachoConcluidoOut,
    status_code=status.HTTP_201_CREATED,
)
async def concluir_despacho(
    minuta_id: int,
    request: Request,
    senha: str = Form(..., min_length=1),
    arquivos: list[UploadFile] = File(default=[]),
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> DespachoConcluidoOut:
    """Conclui o rascunho de despacho: assina com a senha e registra no
    processo sem mudar a unidade. Ver `services/despacho.py`."""
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    try:
        d = await despacho_svc.concluir_despacho(
            db,
            tenant_id=tenant_id,
            tenant_slug=tenant_slug,
            minuta_id=minuta_id,
            usuario=usuario,
            senha=senha,
            arquivos=arquivos,
            ip=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
        )
    except AssinaturaThrottleError as e:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(e))
    except AssinaturaCredencialLegadaError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))
    except (AssinaturaError, AnexoError) as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return DespachoConcluidoOut(
        id=d.id, id_movimentacao=d.id_movimentacao, id_anexo=d.id_anexo
    )


# ======================== Google Docs (PR-F) ========================


@minutas_router.post("/minutas/{minuta_id}/criar-em-google", response_model=MinutaOut)
async def criar_minuta_em_google(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    """Create a Google Doc for this minuta.

    Prerequisites:
    - User must have connected Google Docs (GoogleCredencial record exists)
    - Minuta must be in rascunho status
    """
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    m = await svc.criar_google_doc_para_minuta(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario_id=usuario.id
    )
    return MinutaOut.model_validate(m)


@minutas_router.get("/minutas/{minuta_id}/google-editor-url")
async def get_google_editor_url(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Get URL to open Google Docs editor for this minuta.

    Returns:
        {"url": "https://docs.google.com/document/d/.../edit"}
    """
    m = await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    if not m.google_doc_url:
        raise ValueError("Minuta does not have a Google Doc URL")
    return {"url": m.google_doc_url}


@minutas_router.post("/minutas/{minuta_id}/sincronizar-google", response_model=MinutaOut)
async def sincronizar_minuta_google(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> MinutaOut:
    """Sync latest content from Google Doc.
    
    Puxa o DOCX do Google Drive, extrai o texto e atualiza o corpo_html da minuta.
    """
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    m = await svc.sincronizar_google_doc_para_minuta(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario_id=usuario.id
    )
    return MinutaOut.model_validate(m)


@minutas_router.delete("/minutas/{minuta_id}/arquivar-google", status_code=status.HTTP_204_NO_CONTENT)
async def arquivar_minuta_google(
    minuta_id: int,
    usuario: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Move Google Doc to trash (soft delete from Google Drive).

    Note: Minuta record is NOT deleted; only the linked Google Doc is archived.
    """
    await svc.obter_minuta_autorizada(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario=usuario
    )
    await svc.arquivar_google_doc_para_minuta(
        db, tenant_id=tenant_id, minuta_id=minuta_id, usuario_id=usuario.id
    )
