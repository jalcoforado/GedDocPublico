"""Ofício circular: um processo enviado a várias unidades, com ciência (SI-97, RF-07)

Revision ID: 0165
Revises: 0164
Create Date: 2026-12-14

A circular não é um processo por destino nem vários encaminhamentos: o
processo continua em UM lugar (com quem enviou) e as unidades de destino
entram na lista de quem acompanha (0164) como CÓPIA que exige CIÊNCIA.

Em `processo_corresponsavel`:

- `circular`: a linha veio de um envio circular (só unidade em cópia);
- `ciencia_em` / `id_usuario_ciencia`: quem, lotado na unidade, deu a
  ciência em nome dela (uma por unidade);
- `id_processo_resposta`: o processo novo que a unidade abriu em resposta.

Tabela nova `lista_unidades`: grupos de unidades salvos POR USUÁRIO para
reaproveitar no envio ("Salvar esta seleção como…"). Só o dono vê.

Regras em `docs/oficio-circular.md`. As FKs para `utils.unidade_trabalho` e
`protocolos.processo` não conferem município: o service filtra o tenant.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0165"
down_revision: str | Sequence[str] | None = "0164"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "aprimora_py"
T = "processo_corresponsavel"
L = "lista_unidades"
GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"


def upgrade() -> None:
    op.add_column(
        T,
        sa.Column("circular", sa.Boolean, nullable=False, server_default=sa.false()),
        schema=S,
    )
    op.add_column(T, sa.Column("ciencia_em", sa.DateTime, nullable=True), schema=S)
    op.add_column(
        T,
        sa.Column(
            "id_usuario_ciencia", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=True
        ),
        schema=S,
    )
    op.add_column(
        T,
        sa.Column(
            "id_processo_resposta",
            sa.Integer,
            sa.ForeignKey("protocolos.processo.id"),
            nullable=True,
        ),
        schema=S,
    )
    # Circular é sempre UNIDADE em cópia.
    op.create_check_constraint(
        "ck_processo_corresponsavel_circular",
        T,
        "NOT circular OR (papel = 'copia' AND id_unidade IS NOT NULL)",
        schema=S,
    )
    # Ciência e resposta só existem na circular; ciência tem quem e quando.
    op.create_check_constraint(
        "ck_processo_corresponsavel_ciencia",
        T,
        "(ciencia_em IS NULL) = (id_usuario_ciencia IS NULL) "
        "AND (circular OR (ciencia_em IS NULL AND id_processo_resposta IS NULL))",
        schema=S,
    )
    # Um processo responde a no máximo UMA circular.
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_resposta ON {S}.{T} (id_processo_resposta) "
        f"WHERE id_processo_resposta IS NOT NULL"
    )
    # Caixa "Ciência pendente" da unidade.
    op.execute(
        f"CREATE INDEX ix_{T}_ciencia_pendente ON {S}.{T} (tenant_id, id_unidade) "
        f"WHERE removido_em IS NULL AND circular AND ciencia_em IS NULL"
    )

    op.create_table(
        L,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("tenant_id", sa.Integer, sa.ForeignKey("aprimora_py.tenant.id"), nullable=False),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False),
        sa.Column("nome", sa.String(80), nullable=False),
        sa.Column("ids_unidade", postgresql.ARRAY(sa.Integer), nullable=False),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        sa.Column("atualizado_em", sa.DateTime, nullable=False),
        sa.CheckConstraint("cardinality(ids_unidade) > 0", name="ck_lista_unidades_nao_vazia"),
        schema=S,
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_{L}_nome ON {S}.{L} (tenant_id, id_usuario, lower(nome))"
    )
    op.execute(f"ALTER TABLE {S}.{L} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {S}.{L} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation_select ON {S}.{L} "
        f"FOR SELECT USING (tenant_id = {GUC})"
    )
    op.execute(
        f"CREATE POLICY tenant_isolation_modify ON {S}.{L} "
        f"FOR ALL USING (tenant_id = {GUC}) WITH CHECK (tenant_id = {GUC})"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {S}.{L} TO aprimora_app")
    op.execute(f"GRANT USAGE, SELECT ON {S}.{L}_id_seq TO aprimora_app")


def downgrade() -> None:
    op.drop_table(L, schema=S)
    op.execute(f"DROP INDEX {S}.ix_{T}_ciencia_pendente")
    op.execute(f"DROP INDEX {S}.uq_{T}_resposta")
    op.drop_constraint("ck_processo_corresponsavel_ciencia", T, schema=S)
    op.drop_constraint("ck_processo_corresponsavel_circular", T, schema=S)
    op.drop_column(T, "id_processo_resposta", schema=S)
    op.drop_column(T, "id_usuario_ciencia", schema=S)
    op.drop_column(T, "ciencia_em", schema=S)
    op.drop_column(T, "circular", schema=S)
