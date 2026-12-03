"""Foto de perfil do usuário (SI-93).

Revision ID: 0163
Revises: 0152
Create Date: 2026-12-02

Uma coluna, `utils.usuario.foto_arquivo`: o NOME do arquivo da foto (uuid hex
+ extensão), gravado em `{tenants_storage_root}/{slug}/fotos-usuario/`. Nulo =
sem foto, e o avatar mostra as iniciais. O arquivo não entra no banco: é
servido por `GET /api/v2/usuarios/{id}/foto`, que confere o tenant.

`ADD COLUMN` em tabela existente herda RLS e grants (o `UPDATE` de
`aprimora_app` em `utils.usuario` é de tabela, não por coluna). Idempotente
(`IF NOT EXISTS`) e reversível.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0163"
down_revision: str | Sequence[str] | None = "0152"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE utils.usuario ADD COLUMN IF NOT EXISTS foto_arquivo varchar(64)")


def downgrade() -> None:
    op.execute("ALTER TABLE utils.usuario DROP COLUMN IF EXISTS foto_arquivo")
