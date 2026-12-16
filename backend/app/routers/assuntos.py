from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import get_current_user, require_tenant_id
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..database import get_db, tenant_filter
from ..models import Assunto, AssuntoTipoProcessoTipoAnexo, TipoAnexo, TipoProcesso, Usuario
from ..schemas.assunto import (
    AssuntoCreate,
    AssuntoOut,
    AssuntoTipoAnexoCreate,
    AssuntoTipoAnexoOut,
    AssuntoTipoAnexoUpdate,
    AssuntoUpdate,
    TipoAnexoCreate,
    TipoAnexoOut,
    TipoAnexoUpdate,
    TipoProcessoCreate,
    TipoProcessoOut,
    TipoProcessoUpdate,
)
from ..schemas.common import Paginated
from ._crud import get_or_404, paginated_list

router = APIRouter(tags=["assuntos"])


# --- TipoProcesso -------------------------------------------------------------
@router.get(
    "/tipos-processo",
    response_model=list[TipoProcessoOut],
    dependencies=[Depends(require_modulo("protocolo"))],
)
async def list_tipos_processo(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(TipoProcesso).where(TipoProcesso.excluido.is_(False))
    stmt = tenant_filter(stmt, TipoProcesso, tenant_id).order_by(TipoProcesso.tipo_processo)
    return [TipoProcessoOut.model_validate(t) for t in (await db.execute(stmt)).scalars().all()]


@router.post("/tipos-processo", response_model=TipoProcessoOut, status_code=status.HTTP_201_CREATED)
async def create_tipo_processo(
    payload: TipoProcessoCreate,
    _: Usuario = Depends(require_permission("catalogo", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = TipoProcesso(**payload.model_dump(), tenant_id=tenant_id, excluido=False)
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return TipoProcessoOut.model_validate(t)


@router.put("/tipos-processo/{tipo_id}", response_model=TipoProcessoOut)
async def update_tipo_processo(
    tipo_id: int,
    payload: TipoProcessoUpdate,
    _: Usuario = Depends(require_permission("catalogo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = await get_or_404(db, TipoProcesso, tipo_id, tenant_id=tenant_id, label="Tipo de processo")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    await db.commit()
    await db.refresh(t)
    return TipoProcessoOut.model_validate(t)


@router.delete("/tipos-processo/{tipo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tipo_processo(
    tipo_id: int,
    _: Usuario = Depends(require_permission("catalogo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = await get_or_404(db, TipoProcesso, tipo_id, tenant_id=tenant_id, label="Tipo de processo")
    t.excluido = True
    await db.commit()


# --- Assunto ------------------------------------------------------------------
async def _resolver_nivel_pai(
    db: AsyncSession,
    tenant_id: int,
    id_assunto_pai: int | None,
    *,
    assunto_id_atual: int | None = None,
) -> int:
    """Valida `id_assunto_pai` (mesmo tenant, 404 senão — nunca 403, é
    catálogo interno) e devolve o `nivel` correspondente (raiz = 1, cliente
    nunca escolhe). Em UPDATE (`assunto_id_atual` setado), barra ciclo: o pai
    escolhido não pode ser o próprio nó nem descender dele.
    """
    if id_assunto_pai is None:
        return 1
    if id_assunto_pai == assunto_id_atual:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Um assunto não pode ser pai de si mesmo",
        )
    pai = await get_or_404(db, Assunto, id_assunto_pai, tenant_id=tenant_id, label="Assunto pai")
    if assunto_id_atual is not None:
        cursor = pai
        visitados: set[int] = {pai.id}
        while cursor.id_assunto_pai is not None:
            if cursor.id_assunto_pai == assunto_id_atual:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Isso criaria um ciclo na hierarquia de assuntos",
                )
            if cursor.id_assunto_pai in visitados:
                break  # ciclo pré-existente (não deveria haver); não gira pra sempre
            visitados.add(cursor.id_assunto_pai)
            cursor = await get_or_404(
                db, Assunto, cursor.id_assunto_pai, tenant_id=tenant_id, label="Assunto pai"
            )
    return pai.nivel + 1


@router.get(
    "/assuntos",
    response_model=Paginated[AssuntoOut],
    dependencies=[Depends(require_modulo("protocolo")), Depends(require_permission("assunto"))],
)
async def list_assuntos(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    q: str | None = None,
    id_tipo_processo: int | None = None,
    id_assunto_pai: int | None = None,
    apenas_raiz: bool = False,
):
    """`id_assunto_pai` filtra os filhos DIRETOS de um ramo; `apenas_raiz`
    lista só o nível 1. Combinar os dois não faz sentido — `id_assunto_pai`
    prevalece."""
    extra = Assunto.id_tipo_processo == id_tipo_processo if id_tipo_processo else None
    if id_assunto_pai is not None:
        filtro_pai = Assunto.id_assunto_pai == id_assunto_pai
    elif apenas_raiz:
        filtro_pai = Assunto.id_assunto_pai.is_(None)
    else:
        filtro_pai = None
    if filtro_pai is not None:
        extra = filtro_pai if extra is None else (extra & filtro_pai)
    return await paginated_list(
        db,
        Assunto,
        tenant_id=tenant_id,
        out_model=AssuntoOut,
        page=page,
        page_size=page_size,
        q=q,
        search_fields=[Assunto.assunto],
        order_by=Assunto.assunto,
        extra_filter=extra,
    )


@router.post("/assuntos", response_model=AssuntoOut, status_code=status.HTTP_201_CREATED)
async def create_assunto(
    payload: AssuntoCreate,
    _: Usuario = Depends(require_permission("assunto", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    nivel = await _resolver_nivel_pai(db, tenant_id, payload.id_assunto_pai)
    a = Assunto(**payload.model_dump(), tenant_id=tenant_id, excluido=False, nivel=nivel)
    db.add(a)
    await db.commit()
    await db.refresh(a)
    return AssuntoOut.model_validate(a)


@router.put("/assuntos/{assunto_id}", response_model=AssuntoOut)
async def update_assunto(
    assunto_id: int,
    payload: AssuntoUpdate,
    _: Usuario = Depends(require_permission("assunto", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    a = await get_or_404(db, Assunto, assunto_id, tenant_id=tenant_id, label="Assunto")
    dados = payload.model_dump(exclude_unset=True)
    if "id_assunto_pai" in dados:
        dados["nivel"] = await _resolver_nivel_pai(
            db, tenant_id, dados["id_assunto_pai"], assunto_id_atual=assunto_id,
        )
    for k, v in dados.items():
        setattr(a, k, v)
    await db.commit()
    await db.refresh(a)
    return AssuntoOut.model_validate(a)


@router.delete("/assuntos/{assunto_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assunto(
    assunto_id: int,
    _: Usuario = Depends(require_permission("assunto", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    a = await get_or_404(db, Assunto, assunto_id, tenant_id=tenant_id, label="Assunto")
    a.excluido = True
    await db.commit()


# --- TipoAnexo ----------------------------------------------------------------
@router.get(
    "/tipos-anexo",
    response_model=list[TipoAnexoOut],
    dependencies=[Depends(require_modulo("protocolo"))],
)
async def list_tipos_anexo(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(TipoAnexo).where(TipoAnexo.excluido.is_(False))
    stmt = tenant_filter(stmt, TipoAnexo, tenant_id).order_by(TipoAnexo.tipo_anexo)
    return [TipoAnexoOut.model_validate(t) for t in (await db.execute(stmt)).scalars().all()]


@router.post("/tipos-anexo", response_model=TipoAnexoOut, status_code=status.HTTP_201_CREATED)
async def create_tipo_anexo(
    payload: TipoAnexoCreate,
    _: Usuario = Depends(require_permission("catalogo", "inserir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = TipoAnexo(**payload.model_dump(), tenant_id=tenant_id, excluido=False)
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return TipoAnexoOut.model_validate(t)


@router.put("/tipos-anexo/{tipo_id}", response_model=TipoAnexoOut)
async def update_tipo_anexo(
    tipo_id: int,
    payload: TipoAnexoUpdate,
    _: Usuario = Depends(require_permission("catalogo", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = await get_or_404(db, TipoAnexo, tipo_id, tenant_id=tenant_id, label="Tipo de anexo")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    await db.commit()
    await db.refresh(t)
    return TipoAnexoOut.model_validate(t)


@router.delete("/tipos-anexo/{tipo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tipo_anexo(
    tipo_id: int,
    _: Usuario = Depends(require_permission("catalogo", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    t = await get_or_404(db, TipoAnexo, tipo_id, tenant_id=tenant_id, label="Tipo de anexo")
    t.excluido = True
    await db.commit()


# --- AssuntoTipoAnexo (relacionamento) ----------------------------------------
@router.get(
    "/assunto-tipo-anexo",
    response_model=list[AssuntoTipoAnexoOut],
    dependencies=[Depends(require_modulo("protocolo"))],
)
async def list_assunto_tipo_anexo(
    _: Usuario = Depends(get_current_user),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
    id_assunto: int | None = None,
    id_tipo_anexo: int | None = None,
):
    stmt = select(AssuntoTipoProcessoTipoAnexo).where(
        AssuntoTipoProcessoTipoAnexo.excluido.is_(False)
    )
    stmt = tenant_filter(stmt, AssuntoTipoProcessoTipoAnexo, tenant_id)
    if id_assunto:
        stmt = stmt.where(AssuntoTipoProcessoTipoAnexo.id_assunto == id_assunto)
    if id_tipo_anexo:
        stmt = stmt.where(AssuntoTipoProcessoTipoAnexo.id_tipo_anexo == id_tipo_anexo)
    return [
        AssuntoTipoAnexoOut.model_validate(r)
        for r in (await db.execute(stmt)).scalars().all()
    ]


@router.post(
    "/assunto-tipo-anexo",
    response_model=AssuntoTipoAnexoOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_assunto_tipo_anexo(
    payload: AssuntoTipoAnexoCreate,
    _: Usuario = Depends(require_permission("assunto", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    # SI-65 — a regra passou a ter tela e a valer (aviso no processo). As FKs
    # são "soft" quanto ao tenant: o Postgres aceitaria assunto ou tipo de
    # anexo de outra prefeitura, então a conferência é aqui, com 404 igual ao
    # de recurso inexistente. A regra é do assunto OU do tipo de processo
    # (`CHECK chk_ou_exclusivo`); as duas ou nenhuma é 400, não 500.
    if (payload.id_assunto is None) == (payload.id_tipo_processo is None):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Informe o assunto ou o tipo de processo — um dos dois.",
        )
    if payload.id_assunto is not None:
        await get_or_404(db, Assunto, payload.id_assunto, tenant_id=tenant_id, label="Assunto")
        alvo = AssuntoTipoProcessoTipoAnexo.id_assunto == payload.id_assunto
    else:
        await get_or_404(
            db, TipoProcesso, payload.id_tipo_processo, tenant_id=tenant_id, label="Tipo de processo"
        )
        alvo = AssuntoTipoProcessoTipoAnexo.id_tipo_processo == payload.id_tipo_processo
    await get_or_404(db, TipoAnexo, payload.id_tipo_anexo, tenant_id=tenant_id, label="Tipo de anexo")
    ja_existe = (
        await db.execute(
            select(AssuntoTipoProcessoTipoAnexo.id).where(
                AssuntoTipoProcessoTipoAnexo.tenant_id == tenant_id,
                alvo,
                AssuntoTipoProcessoTipoAnexo.id_tipo_anexo == payload.id_tipo_anexo,
                AssuntoTipoProcessoTipoAnexo.excluido.is_not(True),
            )
        )
    ).first()
    if ja_existe:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Este tipo de anexo já está vinculado aqui."
        )
    r = AssuntoTipoProcessoTipoAnexo(**payload.model_dump(), tenant_id=tenant_id, excluido=False)
    db.add(r)
    await db.commit()
    await db.refresh(r)
    return AssuntoTipoAnexoOut.model_validate(r)


@router.put("/assunto-tipo-anexo/{rel_id}", response_model=AssuntoTipoAnexoOut)
async def update_assunto_tipo_anexo(
    rel_id: int,
    payload: AssuntoTipoAnexoUpdate,
    _: Usuario = Depends(require_permission("assunto", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    r = await get_or_404(db, AssuntoTipoProcessoTipoAnexo, rel_id, tenant_id=tenant_id, label="Vínculo")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(r, k, v)
    await db.commit()
    await db.refresh(r)
    return AssuntoTipoAnexoOut.model_validate(r)


@router.delete("/assunto-tipo-anexo/{rel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_assunto_tipo_anexo(
    rel_id: int,
    _: Usuario = Depends(require_permission("assunto", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
):
    r = await get_or_404(db, AssuntoTipoProcessoTipoAnexo, rel_id, tenant_id=tenant_id, label="Vínculo")
    r.excluido = True
    await db.commit()
