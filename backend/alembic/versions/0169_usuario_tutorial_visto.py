"""Tutorial inicial visto pelo usuário (SI-112).

Revision ID: 0169
Revises: 0166
Create Date: 2026-12-19

Uma coluna, `utils.usuario.tutorial_visto_em`: quando a pessoa terminou ou
pulou o tutorial da primeira entrada. Nulo = ainda não viu, e ele abre sozinho.
Quem já usa o sistema também nasce nulo, de propósito: o tutorial é novo para
todo mundo e aparece uma vez.

`ADD COLUMN` em tabela existente herda RLS e grants (o `UPDATE` de
`aprimora_app` em `utils.usuario` é de tabela, não por coluna). Idempotente
(`IF NOT EXISTS`) e reversível.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0169"
down_revision: str | Sequence[str] | None = "0166"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE utils.usuario ADD COLUMN IF NOT EXISTS tutorial_visto_em timestamp")


def downgrade() -> None:
    op.execute("ALTER TABLE utils.usuario DROP COLUMN IF EXISTS tutorial_visto_em")
