"""Índices constitucionais de Saúde (15%) e Educação (25%) — SI-114/SI-115.

Revision ID: 0173
Revises: 0172
Create Date: 2026-12-21

Duas peças, seguindo a classificação que o Ramom mandou em 21/12 ("Forma de
cálculo da aplicação mínima — Saúde/Educação"):

1. `pagamentos.receita_indice` — a BASE. A tesouraria lança, por mês, o valor
   BRUTO de cada receita que entra no cálculo (IPTU, ISS, FPM, ICMS…). Bruto
   porque a base se apura antes da retenção de 20% do Fundeb, e o banco
   credita as transferências já líquidas: o extrato não traz o número certo.
   O tipo é uma chave do catálogo fechado em `services/pagamentos_indices.py`;
   um lançamento por (exercício, mês, tipo).
2. `pagamentos.fonte_recursos.indice_aplicacao` — o APLICADO. A fonte diz se a
   despesa PAGA com ela conta para a Saúde ou para a Educação (recurso
   próprio). Nulo = não conta para índice nenhum.

Tabela nova com o boilerplate completo (RLS ENABLE + FORCE, as duas policies,
grants do `aprimora_app`); `ADD COLUMN` em `fonte_recursos` herda os grants.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0173"
down_revision: str | Sequence[str] | None = "0172"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "pagamentos"
T = "receita_indice"
GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"


def upgrade() -> None:
    op.execute(
        "ALTER TABLE pagamentos.fonte_recursos ADD COLUMN IF NOT EXISTS indice_aplicacao varchar(20)"
    )
    op.execute(
        "ALTER TABLE pagamentos.fonte_recursos ADD CONSTRAINT ck_fonte_indice_aplicacao "
        "CHECK (indice_aplicacao IS NULL OR indice_aplicacao IN ('SAUDE', 'EDUCACAO'))"
    )
    op.create_table(
        T,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("tenant_id", sa.Integer, sa.ForeignKey("aprimora_py.tenant.id"), nullable=False),
        sa.Column("exercicio", sa.Integer, nullable=False),
        sa.Column("mes", sa.Integer, nullable=False),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("valor", sa.Numeric(14, 2), nullable=False),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=True),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        sa.Column("atualizado_em", sa.DateTime, nullable=True),
        sa.Column("excluido", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.CheckConstraint("mes BETWEEN 1 AND 12", name="ck_receita_indice_mes"),
        sa.CheckConstraint("valor >= 0", name="ck_receita_indice_valor"),
        schema=S,
    )
    op.execute(
        f"CREATE UNIQUE INDEX uq_{T}_mes_tipo ON {S}.{T} (tenant_id, exercicio, mes, tipo) "
        "WHERE excluido = false"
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
    op.execute("ALTER TABLE pagamentos.fonte_recursos DROP CONSTRAINT IF EXISTS ck_fonte_indice_aplicacao")
    op.execute("ALTER TABLE pagamentos.fonte_recursos DROP COLUMN IF EXISTS indice_aplicacao")
