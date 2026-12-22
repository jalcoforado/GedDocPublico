"""Pedido de prioridade de pagamento à tesouraria (SI-109)

Revision ID: 0168
Revises: 0167
Create Date: 2026-12-20

Quem autoriza vê o que autorizou e ainda não foi pago e pede prioridade à
tesouraria pelo sistema, com uma mensagem opcional que só a tesouraria (e
quem pediu) vê.

`pagamentos.pedido_prioridade`: UM pedido por despesa (índice único em
`(tenant_id, id_debito)`), então pedir de novo não duplica. O histórico do
débito ganha a linha PRIORIDADE_PEDIDA sem o texto: o histórico todos veem.
`ON DELETE CASCADE` no débito: débito não se apaga em produção (soft-delete);
a cascata só poupa as limpezas de teste.

Encadeada na 0166: a 0167 é a faixa do João Paulo (SI-114/115). Quem entrar
depois na branch da sprint ajusta o `down_revision`.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0168"
down_revision: str | Sequence[str] | None = "0167"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "pagamentos"
T = "pedido_prioridade"
GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"

# Ações do histórico até a 0144 (a última que mexeu no CHECK) + a nova.
_ANTES = (
    "CRIADO", "ENVIADO", "APROVADO", "VALIDADO", "ENCAMINHADO", "DEVOLVIDO",
    "REJEITADO", "AUTORIZADO", "LIBERADO", "LIBERACAO_REVOGADA", "PAGAMENTO",
    "ESTORNO", "CANCELADO", "LIQUIDADO", "SUSPENSO", "REATIVADO", "CONCILIADO",
    "AUTORIZADO_GESTOR", "REJEITADO_GESTOR", "AJUSTE_SOLICITADO",
    "AJUSTE_RESPONDIDO", "INDEFERIDO", "ENVIADO_TESOURARIA", "REVOGADO",
    "PAGO", "PROCESSANDO", "ESTORNADO", "REENVIADO", "APROVACOES_INVALIDADAS",
    "MARCO_REGRAVADO", "FILA_REAVALIADA", "EXCECAO_AUTORIZADA", "LOTE_CRIADO",
    "LOTE_PROGRAMADO", "LOTE_ENVIADO", "PAGAMENTO_CONFIRMADO",
    "PAGAMENTO_FALHOU", "LOTE_CANCELADO", "RETENCAO_RECOLHIDA",
    "CONCILIACAO_DESFEITA",
    "EMPENHO_REGISTRADO",
)
_DEPOIS = (*_ANTES, "PRIORIDADE_PEDIDA")


def _check_acoes(acoes: Sequence[str]) -> None:
    lista = ", ".join(f"'{a}'" for a in acoes)
    op.execute("ALTER TABLE pagamentos.debito_historico DROP CONSTRAINT ck_debhist_acao")
    op.execute(
        "ALTER TABLE pagamentos.debito_historico ADD CONSTRAINT ck_debhist_acao "
        f"CHECK (acao::text = ANY (ARRAY[{lista}]::text[]))"
    )


def upgrade() -> None:
    _check_acoes(_DEPOIS)
    op.create_table(
        T,
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("tenant_id", sa.Integer, sa.ForeignKey("aprimora_py.tenant.id"), nullable=False),
        sa.Column(
            "id_debito",
            sa.Integer,
            sa.ForeignKey("pagamentos.debito.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("mensagem", sa.String(500), nullable=True),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        schema=S,
    )
    op.execute(f"CREATE UNIQUE INDEX uq_{T}_debito ON {S}.{T} (tenant_id, id_debito)")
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
    # Trilha com a ação nova ficaria inválida no CHECK antigo; apagá-la
    # destruiria auditoria, então o downgrade falha alto (como a 0144).
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pagamentos.debito_historico
                       WHERE acao = 'PRIORIDADE_PEDIDA') THEN
                RAISE EXCEPTION
                    'Há trilha com acao=PRIORIDADE_PEDIDA; downgrade apagaria auditoria.';
            END IF;
        END $$
    """)
    _check_acoes(_ANTES)
    op.drop_table(T, schema=S)
