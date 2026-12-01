"""Corresponsáveis pelo processo (SI-76, RF-09)

Revision ID: 0150
Revises: 0149
Create Date: 2026-11-29

Tabela nova `aprimora_py.processo_corresponsavel`: pessoas que acompanham o
processo junto com o responsável (`protocolos.processo.id_usuario_responsavel`,
que continua um só). Ser corresponsável só faz o processo aparecer no "Meus"
da pessoa e conta como vínculo do sigilo restrito; não dá poder de tramitar.

Remover não apaga (histórico de quem adicionou e quem removeu). Uma linha
ATIVA por pessoa e processo, garantida por índice único parcial
(`removido_em IS NULL`).

A FK de `id_usuario` aponta para `utils.usuario` e NÃO confere o município: o
service filtra o tenant (regra do card).

RLS/grants: boilerplate padrão (GUC `app.tenant_id`, ENABLE + FORCE), o mesmo
da 0114.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0150"
down_revision: str | Sequence[str] | None = "0149"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "aprimora_py"
T = "processo_corresponsavel"
GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("tenant_id", sa.Integer, sa.ForeignKey("aprimora_py.tenant.id"), nullable=False),
        sa.Column("id_processo", sa.Integer, sa.ForeignKey("protocolos.processo.id"), nullable=False),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False),
        sa.Column(
            "id_usuario_adicionou", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False
        ),
        sa.Column("adicionado_em", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column(
            "id_usuario_removeu", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=True
        ),
        sa.Column("removido_em", sa.DateTime, nullable=True),
        sa.CheckConstraint(
            "(removido_em IS NULL) = (id_usuario_removeu IS NULL)",
            name="ck_processo_corresponsavel_remocao",
        ),
        schema=S,
    )
    op.create_index(f"ix_{T}_processo", T, ["tenant_id", "id_processo"], schema=S)
    # O filtro "Meus" e o vínculo do sigilo procuram pela pessoa.
    op.execute(
        f"CREATE INDEX ix_{T}_usuario_ativo ON {S}.{T} (tenant_id, id_usuario) "
        f"WHERE removido_em IS NULL"
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_ativo ON {S}.{T} (tenant_id, id_processo, id_usuario) "
        f"WHERE removido_em IS NULL"
    )

    op.execute(f"ALTER TABLE {S}.{T} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {S}.{T} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation_select ON {S}.{T} "
        f"FOR SELECT USING (tenant_id = {GUC})"
    )
    op.execute(
        f"CREATE POLICY tenant_isolation_modify ON {S}.{T} "
        f"FOR ALL USING (tenant_id = {GUC}) WITH CHECK (tenant_id = {GUC})"
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {S}.{T} TO aprimora_app")
    op.execute(f"GRANT USAGE, SELECT ON {S}.{T}_id_seq TO aprimora_app")


def downgrade() -> None:
    op.drop_table(T, schema=S)
