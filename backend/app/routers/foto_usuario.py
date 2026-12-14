"""Foto de perfil do usuário (SI-93).

- `PUT    /auth/me/foto`              — a própria pessoa envia (ou troca) a foto;
- `DELETE /auth/me/foto`              — a própria pessoa tira a foto;
- `GET    /usuarios/{id}/foto`        — qualquer usuário autenticado DO MESMO
                                        município vê a foto (é o avatar);
- `DELETE /usuarios/{id}/foto`        — o administrador tira a foto de alguém
                                        (foto imprópria), com auditoria.

Ninguém troca a foto de outra pessoa: o único jeito de mexer na foto alheia é
removê-la, e só com `usuario/atualizar`.
"""

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id, require_tenant_slug
from ..auth.perms import require_permission
from ..database import get_db, tenant_filter
from ..models import Usuario
from ..services.audit import log as audit_log
from ..services.foto_usuario import (
    MAX_FOTO_MB,
    FotoUsuarioError,
    apagar_foto,
    caminho_da_foto,
    salvar_foto,
    url_da_foto,
)

router = APIRouter(tags=["foto-usuario"])


async def _usuario_do_tenant(db: AsyncSession, usuario_id: int, tenant_id: int) -> Usuario:
    stmt = tenant_filter(select(Usuario).where(Usuario.id == usuario_id), Usuario, tenant_id)
    user = (await db.execute(stmt)).scalar_one_or_none()
    if user is None or user.excluido:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuário não encontrado")
    return user


@router.put("/auth/me/foto")
async def enviar_minha_foto(
    file: UploadFile = File(...),
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | None]:
    # Lê um byte além do limite: o bastante para saber que passou, sem ler
    # um arquivo enorme inteiro na memória.
    conteudo = await file.read(MAX_FOTO_MB * 1024 * 1024 + 1)
    try:
        nome = salvar_foto(conteudo, tenant_slug=tenant_slug)
    except FotoUsuarioError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    user = await _usuario_do_tenant(db, current.id, tenant_id)
    antigo = user.foto_arquivo
    user.foto_arquivo = nome
    await db.commit()
    apagar_foto(tenant_slug, antigo)
    return {"foto_url": url_da_foto(user.id, nome)}


@router.delete("/auth/me/foto", status_code=status.HTTP_204_NO_CONTENT)
async def remover_minha_foto(
    current: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = await _usuario_do_tenant(db, current.id, tenant_id)
    antigo = user.foto_arquivo
    user.foto_arquivo = None
    await db.commit()
    apagar_foto(tenant_slug, antigo)


@router.get("/usuarios/{usuario_id}/foto")
async def ver_foto(
    usuario_id: int,
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
):
    user = await _usuario_do_tenant(db, usuario_id, tenant_id)
    achado = caminho_da_foto(tenant_slug, user.foto_arquivo)
    if achado is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Sem foto")
    caminho, media = achado
    # `private`: é dado de pessoa, não vai para cache compartilhado. A URL muda
    # quando a foto muda (`?v=`), então pode ficar um dia no navegador.
    return FileResponse(
        path=str(caminho), media_type=media, headers={"Cache-Control": "private, max-age=86400"}
    )


@router.delete("/usuarios/{usuario_id}/foto", status_code=status.HTTP_204_NO_CONTENT)
async def remover_foto_de_usuario(
    usuario_id: int,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    tenant_slug: str = Depends(require_tenant_slug),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = await _usuario_do_tenant(db, usuario_id, tenant_id)
    antigo = user.foto_arquivo
    if antigo is None:
        return
    user.foto_arquivo = None
    await audit_log(
        db,
        tenant_id=tenant_id,
        id_usuario=current.id,
        acao="usuario.foto_removida_por_admin",
        entidade="usuario",
        id_entidade=user.id,
        payload={"id_usuario_afetado": user.id},
        request=request,
    )
    await db.commit()
    apagar_foto(tenant_slug, antigo)
