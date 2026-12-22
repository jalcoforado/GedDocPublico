"""Quem acompanha o processo: corresponsáveis (SI-76, RF-09) e cópias para
pessoas e unidades (SI-96, RF-08). Regras em `services/corresponsaveis.py`.

Todas as rotas passam pelo guard de sigilo ANTES de resolver qualquer coisa
(404 para quem não pode ver o processo, sem distinguir de "não existe").
"""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import require_tenant_id
from ..auth.perms import require_permission
from ..database import get_db
from ..models import Usuario
from ..schemas.corresponsavel import (
    CorresponsavelCreate,
    CorresponsavelOpcao,
    CorresponsavelOut,
    PapelUpdate,
)
from ..services import corresponsaveis as svc
from ..services.sigilo import SigiloAcessoError, assert_acesso_processo

router = APIRouter(tags=["corresponsaveis"])


def _http(e: svc.CorresponsavelError) -> HTTPException:
    codigo = status.HTTP_400_BAD_REQUEST
    if isinstance(e, svc.CorresponsavelNaoEncontrado):
        codigo = status.HTTP_404_NOT_FOUND
    elif isinstance(e, svc.CorresponsavelConflito):
        codigo = status.HTTP_409_CONFLICT
    elif isinstance(e, svc.CorresponsavelInvalido):
        codigo = status.HTTP_422_UNPROCESSABLE_ENTITY
    elif isinstance(e, svc.CorresponsavelProibido):
        codigo = status.HTTP_403_FORBIDDEN
    return HTTPException(status_code=codigo, detail=str(e))


async def _exigir_acesso(db: AsyncSession, processo_id: int, tenant_id: int, usuario) -> None:
    try:
        await assert_acesso_processo(
            db, tenant_id=tenant_id, processo_id=processo_id, usuario=usuario
        )
    except SigiloAcessoError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Processo não encontrado")


async def _pode_editar(db: AsyncSession, current: Usuario, tenant_id: int) -> bool:
    from ..services.permissoes import load_permissions

    perms = await load_permissions(db, current.id, tenant_id=tenant_id)
    item = next((p for p in perms.items if p.codigo == "processo"), None)
    return perms.is_super_usuario or bool(item and item.atualizar)


@router.get(
    "/processos/{processo_id}/corresponsaveis", response_model=list[CorresponsavelOut]
)
async def listar_corresponsaveis(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOut]:
    """Atuais e histórico (removidos), com quem adicionou e quem removeu."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.listar(db, processo_id, tenant_id=tenant_id)
    except svc.CorresponsavelError as e:
        raise _http(e)


@router.get(
    "/processos/{processo_id}/corresponsaveis/candidatos",
    response_model=list[CorresponsavelOpcao],
)
async def candidatos_corresponsavel(
    processo_id: int,
    q: str | None = Query(None, max_length=100),
    tipo: Literal["pessoa", "unidade"] = Query("pessoa"),
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOpcao]:
    """Seletor do "Adicionar" (pessoas, ou unidades para cópia). Mesma
    permissão de adicionar: a lista só serve a quem vai incluir."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.listar_candidatos(
            db, processo_id, tenant_id=tenant_id, busca=q, tipo=tipo
        )
    except svc.CorresponsavelError as e:
        raise _http(e)


@router.post(
    "/processos/{processo_id}/corresponsaveis",
    response_model=list[CorresponsavelOut],
    status_code=status.HTTP_201_CREATED,
)
async def adicionar_corresponsavel(
    processo_id: int,
    body: CorresponsavelCreate,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOut]:
    """Mesma regra de quem atribui responsável (`processo:atualizar` + acesso
    ao processo). Devolve a lista atualizada."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.adicionar(
            db,
            processo_id,
            tenant_id=tenant_id,
            usuario_id=current.id,
            papel=body.papel,
            id_usuario=body.id_usuario,
            id_unidade=body.id_unidade,
        )
    except svc.CorresponsavelError as e:
        raise _http(e)


@router.delete(
    "/processos/{processo_id}/corresponsaveis/{id_usuario}",
    response_model=list[CorresponsavelOut],
)
async def remover_corresponsavel(
    processo_id: int,
    id_usuario: int,
    # Leitura basta para SAIR da lista (decisão 2); tirar outra pessoa exige
    # `processo:atualizar`, conferido abaixo.
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOut]:
    await _exigir_acesso(db, processo_id, tenant_id, current)
    pode_editar = await _pode_editar(db, current, tenant_id)
    try:
        return await svc.remover(
            db,
            processo_id,
            id_usuario,
            tenant_id=tenant_id,
            usuario_id=current.id,
            pode_editar=pode_editar,
        )
    except svc.CorresponsavelError as e:
        raise _http(e)


# SI-96 — por LINHA (pessoa ou unidade). Dois segmentos depois de
# `/corresponsaveis`, então não colidem com `/{id_usuario}` acima.
@router.patch(
    "/processos/{processo_id}/corresponsaveis/linha/{linha_id}",
    response_model=list[CorresponsavelOut],
)
async def trocar_papel(
    processo_id: int,
    linha_id: int,
    body: PapelUpdate,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOut]:
    """Corresponsável ⇄ em cópia (só pessoa). Mesma permissão de adicionar."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.trocar_papel(
            db, processo_id, linha_id, body.papel, tenant_id=tenant_id, usuario_id=current.id
        )
    except svc.CorresponsavelError as e:
        raise _http(e)


@router.delete(
    "/processos/{processo_id}/corresponsaveis/linha/{linha_id}",
    response_model=list[CorresponsavelOut],
)
async def remover_linha(
    processo_id: int,
    linha_id: int,
    # Leitura basta para SAIR (a própria pessoa, ou lotado na unidade em
    # cópia); tirar outro exige `processo:atualizar`, conferido no service.
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[CorresponsavelOut]:
    await _exigir_acesso(db, processo_id, tenant_id, current)
    pode_editar = await _pode_editar(db, current, tenant_id)
    try:
        return await svc.remover_linha(
            db,
            processo_id,
            linha_id,
            tenant_id=tenant_id,
            usuario_id=current.id,
            pode_editar=pode_editar,
        )
    except svc.CorresponsavelError as e:
        raise _http(e)
