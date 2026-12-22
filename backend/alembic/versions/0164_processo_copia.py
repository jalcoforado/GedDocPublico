"""Cópia do processo para unidades e pessoas que só acompanham (SI-96, RF-08)

Revision ID: 0164
Revises: 0163
Create Date: 2026-12-13

A tabela de corresponsáveis (0150, SI-76) vira a lista de "quem acompanha" o
processo, no estilo "compartilhar" do Google: cada linha tem um PAPEL e um
ALVO.

- `papel`: `corresponsavel` (só pessoa; aparece no "Meus") ou `copia` (pessoa
  ou unidade; só acompanha, com selo "Em cópia" na lista);
- alvo: `id_usuario` OU `id_unidade` (exatamente um). `id_usuario` deixa de
  ser NOT NULL.

As linhas existentes continuam corresponsáveis (default do `papel`). Uma
linha ATIVA por alvo e processo: os índices únicos parciais passam a ser dois,
um por tipo de alvo. Trocar o papel fecha a linha e abre outra (histórico).

A FK de `id_unidade` aponta para `utils.unidade_trabalho` e NÃO confere o
município: o service filtra o tenant (como a de `id_usuario`). Regras em
`docs/corresponsaveis.md`.

ADD COLUMN herda RLS e grants da 0150.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0164"
down_revision: str | Sequence[str] | None = "0163"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "aprimora_py"
T = "processo_corresponsavel"


def upgrade() -> None:
    op.add_column(
        T,
        sa.Column(
            "papel", sa.String(20), nullable=False, server_default="corresponsavel"
        ),
        schema=S,
    )
    op.add_column(
        T,
        sa.Column(
            "id_unidade", sa.Integer, sa.ForeignKey("utils.unidade_trabalho.id"), nullable=True
        ),
        schema=S,
    )
    op.alter_column(T, "id_usuario", nullable=True, schema=S)
    op.create_check_constraint(
        "ck_processo_corresponsavel_papel",
        T,
        "papel IN ('corresponsavel', 'copia')",
        schema=S,
    )
    op.create_check_constraint(
        "ck_processo_corresponsavel_alvo",
        T,
        "(id_usuario IS NULL) <> (id_unidade IS NULL)",
        schema=S,
    )
    # Corresponsável é sempre uma pessoa (vai para o "Meus" dela).
    op.create_check_constraint(
        "ck_processo_corresponsavel_papel_alvo",
        T,
        "papel = 'copia' OR id_usuario IS NOT NULL",
        schema=S,
    )

    op.execute(f"DROP INDEX {S}.uq_{T}_ativo")
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_ativo ON {S}.{T} (tenant_id, id_processo, id_usuario) "
        f"WHERE removido_em IS NULL AND id_usuario IS NOT NULL"
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_unidade_ativa ON {S}.{T} "
        f"(tenant_id, id_processo, id_unidade) "
        f"WHERE removido_em IS NULL AND id_unidade IS NOT NULL"
    )
    # Vínculo do restrito e selo "Em cópia" procuram pela unidade.
    op.execute(
        f"CREATE INDEX ix_{T}_unidade_ativa ON {S}.{T} (tenant_id, id_unidade) "
        f"WHERE removido_em IS NULL AND id_unidade IS NOT NULL"
    )


def downgrade() -> None:
    # Linhas de unidade não cabem no esquema antigo (id_usuario NOT NULL); as
    # cópias de pessoa somem junto para não virarem corresponsáveis.
    op.execute(f"DELETE FROM {S}.{T} WHERE papel = 'copia'")
    op.execute(f"DROP INDEX {S}.ix_{T}_unidade_ativa")
    op.execute(f"DROP INDEX {S}.uq_{T}_unidade_ativa")
    op.execute(f"DROP INDEX {S}.uq_{T}_ativo")
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_ativo ON {S}.{T} (tenant_id, id_processo, id_usuario) "
        f"WHERE removido_em IS NULL"
    )
    op.drop_constraint("ck_processo_corresponsavel_papel_alvo", T, schema=S)
    op.drop_constraint("ck_processo_corresponsavel_alvo", T, schema=S)
    op.drop_constraint("ck_processo_corresponsavel_papel", T, schema=S)
    op.alter_column(T, "id_usuario", nullable=False, schema=S)
    op.drop_column(T, "id_unidade", schema=S)
    op.drop_column(T, "papel", schema=S)
