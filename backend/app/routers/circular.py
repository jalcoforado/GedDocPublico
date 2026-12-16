"""Ofício circular (SI-97, RF-07) e listas de unidades salvas pelo usuário.
Regras em `services/circular.py`.

As rotas do processo passam pelo guard de sigilo ANTES de resolver qualquer
coisa (404 para quem não pode ver o processo). As listas são do próprio
usuário: a de outro é 404.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import require_tenant_id
from ..auth.perms import require_permission
from ..database import get_db
from ..models import Usuario
from ..schemas.circular import (
    CircularEnvio,
    CircularPainel,
    ListaUnidadesIn,
    ListaUnidadesOut,
    UnidadeDestinoOpcao,
)
from ..services import circular as svc
from ..services.corresponsaveis import CorresponsavelError
from .corresponsaveis import _exigir_acesso, _http

router = APIRouter(tags=["circular"])




@router.get("/processos/{processo_id}/circular", response_model=CircularPainel)
async def painel_circular(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> CircularPainel:
    """Quem recebeu, quem deu ciência, quem respondeu; e o que quem consulta
    pode fazer em nome das suas unidades."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.painel(db, processo_id, tenant_id=tenant_id, usuario_id=current.id)
    except CorresponsavelError as e:
        raise _http(e)


@router.get(
    "/processos/{processo_id}/circular/unidades",
    response_model=list[UnidadeDestinoOpcao],
)
async def unidades_da_circular(
    processo_id: int,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[UnidadeDestinoOpcao]:
    """Seletor do envio, com pai e tipo para os atalhos do organograma. Mesma
    permissão de enviar: a lista só serve a quem vai enviar."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.unidades_destino(db, processo_id, tenant_id=tenant_id)
    except CorresponsavelError as e:
        raise _http(e)


@router.post(
    "/processos/{processo_id}/circular",
    response_model=CircularPainel,
    status_code=status.HTTP_201_CREATED,
)
async def enviar_circular(
    processo_id: int,
    body: CircularEnvio,
    current: Usuario = Depends(require_permission("processo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> CircularPainel:
    """Mesma regra de quem põe em cópia (`processo:atualizar` + acesso)."""
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.enviar(
            db, processo_id, body.ids_unidade, tenant_id=tenant_id, usuario_id=current.id
        )
    except CorresponsavelError as e:
        raise _http(e)


@router.post(
    "/processos/{processo_id}/circular/{linha_id}/ciencia",
    response_model=CircularPainel,
)
async def dar_ciencia(
    processo_id: int,
    linha_id: int,
    # Leitura basta: quem dá ciência é o lotado na unidade (conferido no service).
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> CircularPainel:
    await _exigir_acesso(db, processo_id, tenant_id, current)
    try:
        return await svc.dar_ciencia(
            db, processo_id, linha_id, tenant_id=tenant_id, usuario_id=current.id
        )
    except CorresponsavelError as e:
        raise _http(e)


@router.get("/listas-unidades", response_model=list[ListaUnidadesOut])
async def listar_listas(
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[ListaUnidadesOut]:
    """As listas de unidades salvas por quem consulta."""
    return await svc.listar_listas(db, tenant_id=tenant_id, usuario_id=current.id)


@router.post(
    "/listas-unidades", response_model=ListaUnidadesOut, status_code=status.HTTP_201_CREATED
)
async def criar_lista(
    body: ListaUnidadesIn,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ListaUnidadesOut:
    try:
        return await svc.criar_lista(
            db, body.nome, body.ids_unidade, tenant_id=tenant_id, usuario_id=current.id
        )
    except CorresponsavelError as e:
        raise _http(e)


@router.put("/listas-unidades/{lista_id}", response_model=ListaUnidadesOut)
async def atualizar_lista(
    lista_id: int,
    body: ListaUnidadesIn,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ListaUnidadesOut:
    try:
        return await svc.atualizar_lista(
            db, lista_id, body.nome, body.ids_unidade, tenant_id=tenant_id, usuario_id=current.id
        )
    except CorresponsavelError as e:
        raise _http(e)


@router.delete("/listas-unidades/{lista_id}", status_code=status.HTTP_204_NO_CONTENT)
async def excluir_lista(
    lista_id: int,
    current: Usuario = Depends(require_permission("processo")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    try:
        await svc.excluir_lista(db, lista_id, tenant_id=tenant_id, usuario_id=current.id)
    except CorresponsavelError as e:
        raise _http(e)
