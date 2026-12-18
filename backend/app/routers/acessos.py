"""Tela "Usuários e acessos" — `/api/v2/acessos`.

Substitui, para a tela, `/grupos` e `PUT /usuarios/{id}/grupos` (que seguem
existindo para quem ainda os chama). Só HTTP: as regras moram em
`services/acessos.py` e `services/papeis.py`.

Gates: módulo `administracao` em tudo; leitura pede `usuario`; escrita
`usuario`/`atualizar` (excluir perfil, `usuario`/`excluir`). Ser
Administrador para mexer em perfil de nível 0 é regra do service (SI-94).

Criar pessoa, convite, senha e desativar continuam em `/usuarios`.
"""
from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import require_tenant_id
from ..auth.modulos import require_modulo
from ..auth.perms import require_permission
from ..database import get_db
from ..models import Usuario
from ..schemas.acessos import (
    AreaOut,
    CatalogoOut,
    PerfilCreate,
    PerfilOut,
    PerfilUpdate,
    PessoaOut,
    PessoaPerfisIn,
    PreviaIn,
    PreviaOut,
)
from ..services import acessos as svc
from ..services.acessos_catalogo import DEPENDENCIAS, NOME_MODULO, ROTULO_NIVEL
from ..services.modulos import slugs_contratados
from ..services.papeis import definir_grupos_do_usuario
from .usuarios import _get_usuario_or_404

router = APIRouter(
    prefix="/acessos",
    tags=["acessos"],
    dependencies=[Depends(require_modulo("administracao"))],
)

_LER = Depends(require_permission("usuario"))


@router.get("/catalogo", response_model=CatalogoOut, dependencies=[_LER])
async def catalogo(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> CatalogoOut:
    """Áreas dos módulos que a prefeitura tem, na ordem da tela."""
    modulos = await slugs_contratados(db, tenant_id)
    return CatalogoOut(
        areas=[
            AreaOut(
                chave=a.chave,
                modulo=a.modulo,
                modulo_nome=NOME_MODULO[a.modulo],
                nome=a.nome,
                descricao=a.descricao,
                tipo=a.tipo,
                dependencias=list(DEPENDENCIAS.get(a.chave, ())),
            )
            for a in svc.areas_visiveis(modulos)
        ],
        niveis=ROTULO_NIVEL,
    )


@router.get("/perfis", response_model=list[PerfilOut], dependencies=[_LER])
async def listar_perfis(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[PerfilOut]:
    return [PerfilOut(**p) for p in await svc.listar_perfis(db, tenant_id)]


@router.post("/perfis", response_model=PerfilOut, status_code=status.HTTP_201_CREATED)
async def criar_perfil(
    payload: PerfilCreate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> PerfilOut:
    g = await svc.criar_perfil(
        db,
        nome=payload.nome,
        descricao=payload.descricao,
        cor=payload.cor,
        administrador=payload.administrador,
        acessos=dict(payload.acessos),
        tenant_id=tenant_id,
        ator_id=current.id,
        request=request,
    )
    await db.commit()
    return PerfilOut(**await svc.perfil_out(db, g.id, tenant_id))


@router.put("/perfis/{perfil_id}", response_model=PerfilOut)
async def alterar_perfil(
    perfil_id: int,
    payload: PerfilUpdate,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> PerfilOut:
    g = await svc.carregar_perfil(db, perfil_id, tenant_id)
    await svc.alterar_perfil(
        db,
        grupo=g,
        dados=payload.model_dump(exclude_unset=True),
        tenant_id=tenant_id,
        ator_id=current.id,
        request=request,
    )
    await db.commit()
    return PerfilOut(**await svc.perfil_out(db, perfil_id, tenant_id))


@router.post("/perfis/{perfil_id}/previa", response_model=PreviaOut)
async def previa_perfil(
    perfil_id: int,
    payload: PreviaIn,
    _: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> PreviaOut:
    """O que muda se salvar assim (ganha / perde / quantas pessoas). Não grava."""
    g = await svc.carregar_perfil(db, perfil_id, tenant_id)
    return PreviaOut(
        **await svc.previa(
            db,
            grupo=g,
            administrador=payload.administrador,
            acessos=None if payload.acessos is None else dict(payload.acessos),
            tenant_id=tenant_id,
        )
    )


@router.delete("/perfis/{perfil_id}", status_code=status.HTTP_204_NO_CONTENT)
async def excluir_perfil(
    perfil_id: int,
    request: Request,
    mover_para: int | None = Query(None, description="Perfil que recebe as pessoas"),
    current: Usuario = Depends(require_permission("usuario", "excluir")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    g = await svc.carregar_perfil(db, perfil_id, tenant_id)
    await svc.excluir_perfil(
        db,
        grupo=g,
        mover_para=mover_para,
        tenant_id=tenant_id,
        ator_id=current.id,
        request=request,
    )
    await db.commit()


@router.get("/pessoas", response_model=list[PessoaOut], dependencies=[_LER])
async def listar_pessoas(
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> list[PessoaOut]:
    return [PessoaOut(**p) for p in await svc.listar_pessoas(db, tenant_id)]


@router.put("/pessoas/{usuario_id}/perfis", response_model=PessoaOut)
async def definir_perfis(
    usuario_id: int,
    payload: PessoaPerfisIn,
    request: Request,
    current: Usuario = Depends(require_permission("usuario", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> PessoaOut:
    await _get_usuario_or_404(db, usuario_id, tenant_id)
    if await definir_grupos_do_usuario(
        db,
        usuario_id=usuario_id,
        grupos=set(payload.perfis),
        ator_id=current.id,
        tenant_id=tenant_id,
        request=request,
        via="acessos",
    ):
        await db.commit()
    for p in await svc.listar_pessoas(db, tenant_id):
        if p["id"] == usuario_id:
            return PessoaOut(**p)
    raise AssertionError("pessoa carregada acima sumiu")  # pragma: no cover
