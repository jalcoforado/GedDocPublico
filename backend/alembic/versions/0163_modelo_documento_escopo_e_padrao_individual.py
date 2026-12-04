"""Modelos de documento: "só para mim" × para todos, e padrão individual (SI-87).

Revision ID: 0163
Revises: 0152
Create Date: 2026-12-04

Decisão da squad de 01/12 (reunião com o Ramom e o Jorge, 30/11):

1. `protocolos.template_documento.so_para_mim` — falso = o modelo é de todos da
   prefeitura (o que todo modelo era até aqui); verdadeiro = só quem o criou
   (`id_usuario_criacao`) vê e usa. Por isso o CHECK exige dono no modelo
   pessoal. O padrão da prefeitura (SI-53, `padrao`) é sempre um modelo de
   todos: o segundo CHECK recusa "padrão da prefeitura" num modelo pessoal.

2. O nome único deixa de ser um só por prefeitura: os modelos de todos seguem
   únicos entre si, e os pessoais são únicos por dono. Sem isso, o "Ofício"
   pessoal de uma pessoa barraria o de outra — e a mensagem de conflito
   revelaria um modelo que ela não pode ver.

3. `protocolos.template_documento_padrao_usuario` — o "Usar como padrão" de
   cada pessoa: no máximo uma linha por (prefeitura, usuário). Quem não tem
   linha continua com o padrão da prefeitura. Tabela nova, com o boilerplate
   de RLS do CLAUDE.md (§Migrations). É preferência, não dado de negócio: a
   linha se apaga de verdade ao trocar de volta para o padrão da prefeitura.

`ADD COLUMN` herda RLS e grants. Tudo o que já existe vira "de todos", então
nenhuma prefeitura muda de comportamento com a migration.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0163"
down_revision: str | Sequence[str] | None = "0152"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABELA = "protocolos.template_documento_padrao_usuario"
_GUC = "NULLIF(current_setting('app.tenant_id', true), '')::int"


def upgrade() -> None:
    # ---------------------------------------------- escopo do modelo -------
    op.execute("""
        ALTER TABLE protocolos.template_documento
            ADD COLUMN so_para_mim boolean NOT NULL DEFAULT false
    """)
    op.execute("""
        ALTER TABLE protocolos.template_documento
            ADD CONSTRAINT ck_template_documento_pessoal_tem_dono
            CHECK (NOT so_para_mim OR id_usuario_criacao IS NOT NULL)
    """)
    op.execute("""
        ALTER TABLE protocolos.template_documento
            ADD CONSTRAINT ck_template_documento_padrao_e_de_todos
            CHECK (NOT (so_para_mim AND padrao))
    """)

    # ---------------------------------------------- nome único por escopo --
    op.execute("DROP INDEX IF EXISTS protocolos.uq_template_documento_tenant_nome")
    op.execute("""
        CREATE UNIQUE INDEX uq_template_documento_tenant_nome
            ON protocolos.template_documento (tenant_id, nome)
            WHERE excluido = false AND so_para_mim = false
    """)
    op.execute("""
        CREATE UNIQUE INDEX uq_template_documento_dono_nome
            ON protocolos.template_documento (tenant_id, id_usuario_criacao, nome)
            WHERE excluido = false AND so_para_mim = true
    """)

    # ---------------------------------------------- padrão individual ------
    op.execute(f"""
        CREATE TABLE {_TABELA} (
            id serial PRIMARY KEY,
            tenant_id integer NOT NULL REFERENCES aprimora_py.tenant(id),
            id_usuario integer NOT NULL REFERENCES utils.usuario(id),
            id_template integer NOT NULL REFERENCES protocolos.template_documento(id),
            criado_em timestamp NOT NULL DEFAULT now()
        )
    """)
    op.execute(f"""
        CREATE UNIQUE INDEX uq_template_padrao_usuario
            ON {_TABELA} (tenant_id, id_usuario)
    """)
    op.execute(f"""
        CREATE INDEX ix_template_padrao_usuario_template
            ON {_TABELA} (tenant_id, id_template)
    """)
    op.execute(f"ALTER TABLE {_TABELA} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {_TABELA} FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        CREATE POLICY tenant_isolation_select ON {_TABELA}
            FOR SELECT
            USING (tenant_id = {_GUC})
    """)
    op.execute(f"""
        CREATE POLICY tenant_isolation_modify ON {_TABELA}
            FOR ALL
            USING (tenant_id = {_GUC})
            WITH CHECK (tenant_id = {_GUC})
    """)
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON {_TABELA} TO aprimora_app")
    op.execute(f"GRANT USAGE, SELECT ON {_TABELA}_id_seq TO aprimora_app")


def downgrade() -> None:
    op.execute(f"DROP TABLE IF EXISTS {_TABELA}")

    op.execute("DROP INDEX IF EXISTS protocolos.uq_template_documento_dono_nome")
    op.execute("DROP INDEX IF EXISTS protocolos.uq_template_documento_tenant_nome")
    # Volta ao índice de antes; falha se dois modelos pessoais de donos
    # diferentes tiverem o mesmo nome — renomeie um deles antes de descer.
    op.execute("""
        CREATE UNIQUE INDEX uq_template_documento_tenant_nome
            ON protocolos.template_documento (tenant_id, nome)
            WHERE excluido = false
    """)

    op.execute("""
        ALTER TABLE protocolos.template_documento
            DROP CONSTRAINT IF EXISTS ck_template_documento_padrao_e_de_todos
    """)
    op.execute("""
        ALTER TABLE protocolos.template_documento
            DROP CONSTRAINT IF EXISTS ck_template_documento_pessoal_tem_dono
    """)
    op.execute(
        "ALTER TABLE protocolos.template_documento DROP COLUMN IF EXISTS so_para_mim"
    )
