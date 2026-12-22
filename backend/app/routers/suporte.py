"""Atendimento — chamados de suporte. Regras em `services/suporte.py`.

Qualquer servidor autenticado entra aqui, sem `require_permission` nem
`require_modulo`: pedir ajuda não pode depender de permissão nem de módulo
contratado. O que cada um vê é decidido no service (quem abriu × equipe), e o
que não pode ver dá 404. A isenção está registrada em
`tests/test_guarda_modularizacao.py`.

Rotas de segmento literal (`/contexto`, `/pacote.md`) vêm antes das
paramétricas irmãs (`tests/test_guarda_ordem_rotas.py`).
"""
from __future__ import annotations

import json
import urllib.parse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id, require_tenant_slug
from ..database import get_db
from ..models import Usuario
from ..schemas.common import Paginated
from ..schemas.suporte import (
    SuporteChamadoAlterar,
    SuporteChamadoDetalhe,
    SuporteChamadoLinha,
    SuporteContextoOut,
)
from ..services import suporte, suporte_pacote
from ..services.storage import obter_storage

router = APIRouter(prefix="/suporte", tags=["suporte"])

_SEM_CACHE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}


@router.get("/contexto", response_model=SuporteContextoOut)
async def contexto(
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> SuporteContextoOut:
    return await suporte.contexto(db, tenant_id, usuario)


@router.get("/chamados", response_model=Paginated[SuporteChamadoLinha])
async def listar(
    escopo: str = Query("meus", pattern="^(meus|fila|comigo|todos)$"),
    status: str | None = Query(None, max_length=20),
    q: str | None = Query(None, max_length=120),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> Paginated[SuporteChamadoLinha]:
    return await suporte.listar(
        db, tenant_id, usuario, escopo=escopo, status_filtro=status or None, q=q,
        page=page, page_size=page_size,
    )


@router.post("/chamados", response_model=SuporteChamadoDetalhe, status_code=201)
async def criar(
    request: Request,
    assunto: str = Form(...),
    descricao: str = Form(...),
    tipo: str = Form(...),
    tela_rotulo: str | None = Form(None),
    tela_rota: str | None = Form(None),
    contexto: str | None = Form(None),
    arquivos: list[UploadFile] | None = File(None),
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> SuporteChamadoDetalhe:
    try:
        ctx = json.loads(contexto) if contexto else None
    except ValueError:
        ctx = None
    return await suporte.criar(
        db, tenant_id=tenant_id, tenant_slug=tenant_slug, usuario=usuario, assunto=assunto,
        descricao=descricao, tipo=tipo, tela_rotulo=tela_rotulo, tela_rota=tela_rota,
        contexto_bruto=ctx, arquivos=arquivos or [], request=request,
    )


@router.get("/chamados/{chamado_id}/pacote.md", response_class=PlainTextResponse)
async def pacote_md(
    chamado_id: int,
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> PlainTextResponse:
    texto = await suporte_pacote.markdown(db, tenant_id, usuario, chamado_id)
    return PlainTextResponse(texto, media_type="text/markdown; charset=utf-8", headers=_SEM_CACHE)


@router.get("/chamados/{chamado_id}/pacote.zip")
async def pacote_zip(
    chamado_id: int,
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> Response:
    nome, dados = await suporte_pacote.pacote_zip(db, tenant_id, tenant_slug, usuario, chamado_id)
    return Response(
        dados, media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{nome}"', **_SEM_CACHE},
    )


@router.get("/chamados/{chamado_id}", response_model=SuporteChamadoDetalhe)
async def detalhe(
    chamado_id: int,
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> SuporteChamadoDetalhe:
    return await suporte.detalhe(db, tenant_id, usuario, chamado_id)


@router.post("/chamados/{chamado_id}/mensagens", response_model=SuporteChamadoDetalhe)
async def responder(
    chamado_id: int,
    corpo: str = Form(""),
    interna: bool = Form(False),
    arquivos: list[UploadFile] | None = File(None),
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> SuporteChamadoDetalhe:
    return await suporte.responder(
        db, tenant_id=tenant_id, tenant_slug=tenant_slug, usuario=usuario, chamado_id=chamado_id,
        corpo=corpo, interna=interna, arquivos=arquivos or [],
    )


@router.patch("/chamados/{chamado_id}", response_model=SuporteChamadoDetalhe | None)
async def alterar(
    chamado_id: int,
    body: SuporteChamadoAlterar,
    request: Request,
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> SuporteChamadoDetalhe | None:
    return await suporte.alterar(
        db, tenant_id=tenant_id, usuario=usuario, chamado_id=chamado_id,
        novo_status=body.status, assumir=body.assumir, excluir=body.excluir, request=request,
    )


@router.get("/anexos/{anexo_id}")
async def baixar_anexo(
    anexo_id: int,
    usuario: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> Response:
    a = await suporte.anexo_para_baixar(db, tenant_id, usuario, anexo_id)
    try:
        dados = await obter_storage().get_bytes(tenant_slug, a.e_doc)
    except FileNotFoundError:
        raise HTTPException(404, "Arquivo não encontrado") from None
    nome = urllib.parse.quote(a.nome_original)
    # Sempre como download + nosniff: o arquivo veio de um usuário e não pode
    # ser renderizado como página do nosso domínio.
    return Response(
        dados, media_type=a.mime,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{nome}", **_SEM_CACHE},
    )
