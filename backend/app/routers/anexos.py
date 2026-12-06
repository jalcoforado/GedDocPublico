import mimetypes
import urllib.parse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, Response, StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id, require_tenant_slug
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..database import get_db
from ..models import AnexoProcesso, Processo, Usuario
from ..schemas.processo import AnexoNoProcesso
from ..services.anexos import (
    AnexoConflito,
    AnexoError,
    AnexoNaoEncontrado,
    delete_anexo,
    enviar_nova_versao,
    get_anexo_path_autorizado,
    upload_anexo,
    versao_substituta,
)
from ..services.sigilo import SigiloAcessoError, assert_acesso_processo
from ..services.pdf_carimbo import CarimboError, carimbar_anexo_com_cache, invalidate_cache
from ..services.pdf_selo_assinatura import SeloError, aplicar_selos_pdf_bytes, selos_dos_anexos
from ..services.storage import obter_storage

router = APIRouter(tags=["anexos"])


async def _exigir_acesso(db: AsyncSession, processo_id: int, tenant_id: int, usuario) -> None:
    """Guard de sigilo das rotas que escrevem no processo (SI-72). Vem ANTES de
    qualquer leitura do recurso: 404 igual para "não existe" e "não pode ver"."""
    try:
        await assert_acesso_processo(
            db, tenant_id=tenant_id, processo_id=processo_id, usuario=usuario
        )
    except SigiloAcessoError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")


@router.post(
    "/processos/{processo_id}/anexos",
    response_model=AnexoNoProcesso,
    status_code=status.HTTP_201_CREATED,
)
async def upload_endpoint(
    processo_id: int,
    file: UploadFile = File(...),
    descricao: str | None = Form(None),
    id_tipo_anexo: int | None = Form(None),
    publico: bool = Form(True),
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> AnexoNoProcesso:
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        anexo = await upload_anexo(
            db,
            processo_id,
            file,
            tenant_id=tenant_id,
            tenant_slug=tenant_slug,
            descricao=descricao,
            id_tipo_anexo=id_tipo_anexo,
            publico=publico,
            usuario_id=current.id,
        )
    except AnexoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return AnexoNoProcesso(
        id=anexo.id,
        descricao=anexo.descricao,
        publico=anexo.publico,
        qtd_paginas=anexo.qtd_paginas,
        e_doc=anexo.e_doc,
        tipo_anexo=None,
    )


@router.get(
    "/anexos/{anexo_id}/download",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def download_endpoint(
    anexo_id: int,
    inline: bool = Query(False, description="Quando true, serve o arquivo inline (para iframe/visualizador)"),
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
):
    try:
        anexo, path = await get_anexo_path_autorizado(
            db, anexo_id, tenant_id=tenant_id, tenant_slug=tenant_slug, usuario=usuario
        )
    except (AnexoError, SigiloAcessoError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    download_name = (anexo.descricao or anexo.e_doc or f"anexo-{anexo.id}").strip()
    if anexo.e_doc and "." in anexo.e_doc and "." not in download_name:
        download_name += "." + anexo.e_doc.rsplit(".", 1)[1]
    safe_name = urllib.parse.quote(download_name)
    disposition = "inline" if inline else "attachment"

    media_type, _enc = mimetypes.guess_type(anexo.e_doc or "")
    media_type = media_type or "application/octet-stream"
    headers = {"Content-Disposition": f"{disposition}; filename*=UTF-8''{safe_name}"}

    # Daqui para baixo o acesso JÁ foi autorizado (sigilo + tenant) e o arquivo
    # JÁ foi confirmado no storage por `get_anexo_path_autorizado`. Os dois
    # ramos só diferem em como os bytes saem.
    if path is not None:
        return FileResponse(path=str(path), media_type=media_type, headers=headers)
    # Storage não-local (S3, experimental): streaming pela abstração.
    return StreamingResponse(
        obter_storage().get_stream(tenant_slug, anexo.e_doc),
        media_type=media_type,
        headers=headers,
    )


@router.delete(
    "/processos/{processo_id}/anexos/{anexo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_endpoint(
    processo_id: int,
    anexo_id: int,
    current: Usuario = Depends(require_permission("processo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> None:
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        await delete_anexo(db, processo_id, anexo_id, tenant_id=tenant_id)
    except AnexoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    invalidate_cache(anexo_id, processo_id, tenant_slug)


@router.post(
    "/processos/{processo_id}/anexos/{anexo_id}/versoes",
    response_model=AnexoNoProcesso,
    status_code=status.HTTP_201_CREATED,
)
async def nova_versao_endpoint(
    processo_id: int,
    anexo_id: int,
    file: UploadFile = File(...),
    motivo: str | None = Form(None, max_length=1000),
    descricao: str | None = Form(None, max_length=512),
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> AnexoNoProcesso:
    """SI-72 (RF-04 V1): corrige um documento sem apagar o anterior. A versão
    nova entra no fim do processo; a anterior fica no histórico."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        nova = await enviar_nova_versao(
            db,
            processo_id,
            anexo_id,
            file,
            tenant_id=tenant_id,
            tenant_slug=tenant_slug,
            usuario_id=current.id,
            motivo=motivo,
            descricao=descricao,
        )
    except AnexoNaoEncontrado as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    except AnexoConflito as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))
    except AnexoError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    return AnexoNoProcesso(
        id=nova.id,
        descricao=nova.descricao,
        publico=nova.publico,
        qtd_paginas=nova.qtd_paginas,
        e_doc=nova.e_doc,
        tipo_anexo=None,
        versao=nova.versao,
        id_anexo_anterior=nova.id_anexo_anterior,
        motivo_versao=nova.motivo_versao,
    )


@router.get(
    "/anexos/{anexo_id}/carimbado.pdf",
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("processo"))],
)
async def carimbado_endpoint(
    anexo_id: int,
    inline: bool = Query(True),
    processo_id: int | None = Query(
        None,
        description=(
            "Processo cujo número vai no carimbo (SI-70: o mesmo anexo pode "
            "estar em mais de um processo). Sem ele, usa o primeiro processo "
            "em que o anexo foi juntado."
        ),
    ),
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
):
    try:
        anexo, _path = await get_anexo_path_autorizado(
            db, anexo_id, tenant_id=tenant_id, tenant_slug=tenant_slug, usuario=usuario
        )
    except (AnexoError, SigiloAcessoError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))

    if not anexo.e_doc or not anexo.e_doc.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Carimbamento disponível apenas para anexos PDF",
        )

    stmt = (
        select(Processo.id, Processo.numero_processo)
        .join(AnexoProcesso, AnexoProcesso.id_processo == Processo.id)
        .where(
            AnexoProcesso.id_anexo == anexo_id,
            AnexoProcesso.tenant_id == tenant_id,
            AnexoProcesso.excluido.is_(False),
            Processo.tenant_id == tenant_id,
        )
        .order_by(AnexoProcesso.id)
        .limit(1)
    )
    if processo_id is not None:
        stmt = stmt.where(Processo.id == processo_id)
    row = (await db.execute(stmt)).first()
    if row is None and processo_id is not None:
        # Pediu um processo em que o anexo não está: não há número certo
        # para carimbar.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado")
    # Sem processo nenhum, carimba com "—" como antes (cache na chave 0).
    processo_do_carimbo = row[0] if row else 0
    numero_processo = (row[1] if row else None) or "—"
    # SI-72 — versão substituída sai com a faixa "substituído pela versão N".
    substituta = (await versao_substituta(db, [anexo_id], tenant_id=tenant_id)).get(anexo_id)

    try:
        carimbado_path = await carimbar_anexo_com_cache(
            anexo_id=anexo_id,
            processo_id=processo_do_carimbo,
            numero_processo=numero_processo,
            e_doc=anexo.e_doc,
            tenant_slug=tenant_slug,
            versao=anexo.versao or 1,
            substituido_pela_versao=substituta,
        )
    except CarimboError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except FileNotFoundError:
        # Arquivo sumiu entre a checagem e a leitura. O acesso já foi
        # autorizado acima, então 404 aqui não vaza existência.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Anexo não encontrado")

    download_name = (anexo.descricao or anexo.e_doc).strip()
    if "." not in download_name:
        download_name += ".pdf"
    if not download_name.lower().endswith(".pdf"):
        download_name = download_name.rsplit(".", 1)[0] + "-carimbado.pdf"
    else:
        download_name = download_name[:-4] + "-carimbado.pdf"
    safe_name = urllib.parse.quote(download_name)
    disposition = "inline" if inline else "attachment"
    headers = {"Content-Disposition": f"{disposition}; filename*=UTF-8''{safe_name}"}

    # SI-68: selos das assinaturas posicionadas, por cima do carimbo. Feito a
    # cada pedido sobre o carimbado em cache — o cache continua só com o
    # carimbo e não precisa ser invalidado quando alguém assina.
    selos = (
        await selos_dos_anexos(db, [anexo_id], tenant_id=tenant_id, tenant_slug=tenant_slug)
    ).get(anexo_id)
    if selos:
        try:
            conteudo = aplicar_selos_pdf_bytes(carimbado_path.read_bytes(), selos)
        except SeloError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
        return Response(content=conteudo, media_type="application/pdf", headers=headers)

    return FileResponse(
        path=str(carimbado_path),
        media_type="application/pdf",
        headers=headers,
    )
