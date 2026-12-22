"""Tela inicial escolhida pela própria pessoa (complemento do SI-111).

Revision ID: 0172
Revises: 0171
Create Date: 2026-12-21

Uma coluna, `utils.usuario.tela_inicial`: a chave (de
`services/tela_inicial.py::TELAS`) que a pessoa escolheu em Meu perfil. Nulo =
vale a tela do perfil (`utils.grupo.tela_inicial`) e, sem ela, `/home`. Guarda
a chave, nunca a URL, como o grupo.

`ADD COLUMN` em tabela existente herda RLS e grants (o `UPDATE` de
`aprimora_app` em `utils.usuario` é de tabela, não por coluna — ver 0170).
Idempotente (`IF NOT EXISTS`) e reversível.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0172"
down_revision: str | Sequence[str] | None = "0171"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE utils.usuario ADD COLUMN IF NOT EXISTS tela_inicial varchar(40)")


def downgrade() -> None:
    op.execute("ALTER TABLE utils.usuario DROP COLUMN IF EXISTS tela_inicial")
