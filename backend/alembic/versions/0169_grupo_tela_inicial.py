"""Tela inicial por perfil (SI-111).

Revision ID: 0169
Revises: 0168
Create Date: 2026-12-19

Uma coluna, `utils.grupo.tela_inicial`: a CHAVE da tela (ex.:
`despesa_visao_geral`) para onde o login leva quem tem o perfil. Nulo = Início.
O banco guarda a chave, nunca a URL; a lista fechada e a regra de escolha
moram em `app/services/tela_inicial.py`.

Numerada 0169 porque 0167 e 0168 estão reservadas nesta sprint. Se uma delas
entrar antes, só o `down_revision` daqui muda.

`ADD COLUMN` em tabela existente herda RLS e grants.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0169"
down_revision: str | Sequence[str] | None = "0168"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE utils.grupo ADD COLUMN IF NOT EXISTS tela_inicial varchar(40)")


def downgrade() -> None:
    op.execute("ALTER TABLE utils.grupo DROP COLUMN IF EXISTS tela_inicial")
