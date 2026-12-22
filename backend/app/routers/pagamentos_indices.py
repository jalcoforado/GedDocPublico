"""Índices constitucionais de Saúde e Educação (SI-114/SI-115).

Leitura (o card da Visão geral e a tela de receitas) para quem lê a Despesa;
lançar as receitas do mês é cadastro (`pagamento_cadastro`/`atualizar`).
Regras em `services/pagamentos_indices.py`.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.deps import require_tenant_id
from ..auth.perms import require_any_permission, require_permission
from ..database import get_db
from ..models import Usuario
from ..schemas.pagamentos import IndicesOut, ReceitasDoMesIn, ReceitasIndiceOut
from ..services import pagamentos_indices as svc
from .pagamentos_debitos import PERMS_LEITURA

indices_router = APIRouter(prefix="/pagamentos/indices", tags=["pagamentos-indices"])


@indices_router.get("", response_model=IndicesOut)
async def indices(
    exercicio: int | None = None,
    _: Usuario = Depends(require_any_permission(*PERMS_LEITURA)),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> IndicesOut:
    """Saúde (15%) e Educação (25%): base, mínimo, aplicado e o que falta."""
    return await svc.calcular(db, tenant_id=tenant_id, exercicio=exercicio)


@indices_router.get("/receitas", response_model=ReceitasIndiceOut)
async def receitas(
    exercicio: int,
    _: Usuario = Depends(require_any_permission(*PERMS_LEITURA)),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> ReceitasIndiceOut:
    """O catálogo de receitas da base e o que já foi lançado no exercício."""
    return await svc.listar_receitas(db, tenant_id=tenant_id, exercicio=exercicio)


@indices_router.put(
    "/receitas/{exercicio}/{mes}", status_code=status.HTTP_204_NO_CONTENT, response_model=None
)
async def gravar_receitas_do_mes(
    exercicio: int,
    mes: int,
    payload: ReceitasDoMesIn,
    usuario: Usuario = Depends(require_permission("pagamento_cadastro", "atualizar")),
    tenant_id: int = Depends(require_tenant_id),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Os valores BRUTOS do mês (antes dos 20% do Fundeb). Nulo apaga o tipo."""
    await svc.gravar_mes(
        db, tenant_id=tenant_id, exercicio=exercicio, mes=mes,
        valores=payload.valores, id_usuario=usuario.id,
    )
