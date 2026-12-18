"""Atendimento: chamados de suporte do servidor para a equipe Aprimora

Revision ID: 0167
Revises: 0166
Create Date: 2026-12-18

Versão enxuta do "Atendimento" do IAnalisys, para um município só: o servidor
abre um chamado pelo ícone de headset no topo, conversa com a equipe no mesmo
fio, anexa prints, e a equipe resolve com o Claude Code a partir de um pacote
(Markdown ou .zip) que sai do próprio chamado. Sem IA do nosso lado.

Quatro tabelas em `aprimora_py`:

- `suporte_chamado` — o chamado. `tela_*` e `contexto_json` vêm da tela, sem
  ninguém digitar; `ultima_msg_lado` diz de quem é a vez (selo no headset).
  Três estados: `aberto` → `em_atendimento` → `resolvido` (resposta do
  servidor reabre). Exclusão é soft-delete (`excluido`), só pela equipe.
- `suporte_mensagem` — a conversa. `tipo='evento'` = linha de mudança de
  status; `interna` = nota da equipe, nunca vai para o servidor.
- `suporte_anexo` — metadados; os bytes vão para o storage do tenant
  (`services/storage.py`), com `e_doc` próprio (`suporte-<uuid>.<ext>`).
- `suporte_equipe` — QUEM ATENDE. Não é permissão (`require_permission`)
  porque hoje todo grupo é super-usuário e o SU passa por cima do gate: todo
  mundo viraria equipe. A lista é mantida só pela CLI
  `app.cli.suporte_equipe` no host; o runtime municipal (`aprimora_app`) só
  LÊ, para ninguém se pôr na equipe por uma rota.

RLS/grants: boilerplate padrão (GUC `app.tenant_id`, ENABLE + FORCE), como a
0150. `aprimora_migrator` é coberto pelos default privileges.
Regras em `app/services/suporte.py`.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0167"
down_revision: str | Sequence[str] | None = "0166"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "aprimora_py"
GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"
TABELAS = ("suporte_chamado", "suporte_mensagem", "suporte_anexo", "suporte_equipe")


def _tenant() -> sa.Column:
    return sa.Column(
        "tenant_id", sa.Integer, sa.ForeignKey("aprimora_py.tenant.id"), nullable=False
    )


def _rls(t: str, *, so_leitura: bool = False) -> None:
    op.execute(f"ALTER TABLE {S}.{t} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {S}.{t} FORCE ROW LEVEL SECURITY")
    op.execute(
        f"CREATE POLICY tenant_isolation_select ON {S}.{t} "
        f"FOR SELECT USING (tenant_id = {GUC})"
    )
    op.execute(
        f"CREATE POLICY tenant_isolation_modify ON {S}.{t} "
        f"FOR ALL USING (tenant_id = {GUC}) WITH CHECK (tenant_id = {GUC})"
    )
    if so_leitura:
        op.execute(f"GRANT SELECT ON {S}.{t} TO aprimora_app")
    else:
        op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {S}.{t} TO aprimora_app")
        op.execute(f"GRANT USAGE, SELECT ON {S}.{t}_id_seq TO aprimora_app")


def upgrade() -> None:
    op.create_table(
        "suporte_chamado",
        sa.Column("id", sa.Integer, primary_key=True),
        _tenant(),
        sa.Column(
            "id_usuario_solicitante", sa.Integer, sa.ForeignKey("utils.usuario.id"),
            nullable=False,
        ),
        sa.Column("assunto", sa.String(160), nullable=False),
        sa.Column("tipo", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="aberto"),
        sa.Column(
            "id_usuario_responsavel", sa.Integer, sa.ForeignKey("utils.usuario.id"),
            nullable=True,
        ),
        sa.Column("tela_rotulo", sa.String(160), nullable=True),
        sa.Column("tela_rota", sa.String(255), nullable=True),
        sa.Column("contexto_json", JSONB, nullable=True),
        sa.Column("ultima_msg_em", sa.DateTime, nullable=False),
        sa.Column("ultima_msg_lado", sa.String(10), nullable=False, server_default="usuario"),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        sa.Column("atualizado_em", sa.DateTime, nullable=False),
        sa.Column("resolvido_em", sa.DateTime, nullable=True),
        sa.Column("excluido", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.CheckConstraint(
            "tipo IN ('duvida', 'erro', 'acesso', 'melhoria')", name="ck_suporte_chamado_tipo"
        ),
        sa.CheckConstraint(
            "status IN ('aberto', 'em_atendimento', 'resolvido')",
            name="ck_suporte_chamado_status",
        ),
        sa.CheckConstraint(
            "ultima_msg_lado IN ('usuario', 'equipe')", name="ck_suporte_chamado_lado"
        ),
        schema=S,
    )
    op.execute(
        f"CREATE INDEX ix_suporte_chamado_fila ON {S}.suporte_chamado "
        f"(tenant_id, status, ultima_msg_em) WHERE excluido = false"
    )
    op.execute(
        f"CREATE INDEX ix_suporte_chamado_solicitante ON {S}.suporte_chamado "
        f"(tenant_id, id_usuario_solicitante) WHERE excluido = false"
    )

    op.create_table(
        "suporte_mensagem",
        sa.Column("id", sa.Integer, primary_key=True),
        _tenant(),
        sa.Column(
            "id_chamado", sa.Integer, sa.ForeignKey("aprimora_py.suporte_chamado.id"),
            nullable=False,
        ),
        # NULL só em evento sem pessoa (hoje nenhum; reservado).
        sa.Column("id_usuario_autor", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=True),
        sa.Column("lado", sa.String(10), nullable=False),
        sa.Column("tipo", sa.String(10), nullable=False, server_default="mensagem"),
        sa.Column("corpo", sa.Text, nullable=False),
        sa.Column("interna", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        sa.CheckConstraint("lado IN ('usuario', 'equipe')", name="ck_suporte_mensagem_lado"),
        sa.CheckConstraint("tipo IN ('mensagem', 'evento')", name="ck_suporte_mensagem_tipo"),
        schema=S,
    )
    op.create_index(
        "ix_suporte_mensagem_chamado", "suporte_mensagem",
        ["tenant_id", "id_chamado", "criado_em"], schema=S,
    )

    op.create_table(
        "suporte_anexo",
        sa.Column("id", sa.Integer, primary_key=True),
        _tenant(),
        sa.Column(
            "id_chamado", sa.Integer, sa.ForeignKey("aprimora_py.suporte_chamado.id"),
            nullable=False,
        ),
        sa.Column(
            "id_mensagem", sa.Integer, sa.ForeignKey("aprimora_py.suporte_mensagem.id"),
            nullable=True,
        ),
        sa.Column("nome_original", sa.String(200), nullable=False),
        sa.Column("e_doc", sa.String(120), nullable=False),
        sa.Column("mime", sa.String(100), nullable=False),
        sa.Column("bytes", sa.Integer, nullable=False),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False),
        sa.Column("criado_em", sa.DateTime, nullable=False),
        schema=S,
    )
    op.create_index(
        "ix_suporte_anexo_chamado", "suporte_anexo", ["tenant_id", "id_chamado"], schema=S
    )

    op.create_table(
        "suporte_equipe",
        sa.Column("id", sa.Integer, primary_key=True),
        _tenant(),
        sa.Column("id_usuario", sa.Integer, sa.ForeignKey("utils.usuario.id"), nullable=False),
        sa.Column("adicionado_em", sa.DateTime, nullable=False),
        sa.UniqueConstraint("tenant_id", "id_usuario", name="uq_suporte_equipe_usuario"),
        schema=S,
    )

    _rls("suporte_chamado")
    _rls("suporte_mensagem")
    _rls("suporte_anexo")
    _rls("suporte_equipe", so_leitura=True)


def downgrade() -> None:
    for t in reversed(TABELAS):
        op.drop_table(t, schema=S)
