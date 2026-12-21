"""Tela "Usuários e acessos": descrição e cor do perfil, último acesso, nível Operacional.

Revision ID: 0171
Revises: 0170
Create Date: 2026-12-18

Fatia backend (PR 1) da tela única que substitui Usuários + Grupos &
Permissões. O perfil continua sendo `utils.grupo`; o que a tela precisa a mais:

1. `utils.grupo.descricao` e `utils.grupo.cor` — o que o perfil é ("Abre e
   tramita processos no balcão") e a cor do chip na lista de pessoas. Ambas
   opcionais: grupo antigo segue sem elas.
2. `utils.usuario.ultimo_acesso_em` — gravada no login (senha, 2FA e Google).
   Alimenta a coluna "Último acesso" e o contador "Nunca acessaram". UTC sem
   fuso, como o resto do schema (`app/utils/relogio.py`).
3. Nível `Operacional` (valor 1) no catálogo global `utils.nivel`. Até aqui só
   o 0 era garantido (seed_bootstrap), e grupo não-SU não tinha nível para
   apontar em banco limpo. O seed passa a garanti-lo também; aqui é para os
   bancos que já existem. O downgrade não o apaga: grupo pode já apontar
   para ele.

`ADD COLUMN` herda RLS e grants (o `UPDATE` de `aprimora_app` em
`utils.usuario` e `utils.grupo` é de tabela, não por coluna).
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0171"
down_revision: str | Sequence[str] | None = "0170"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TABLE utils.grupo ADD COLUMN descricao VARCHAR(500)")
    op.execute("ALTER TABLE utils.grupo ADD COLUMN cor VARCHAR(7)")
    op.execute(
        "ALTER TABLE utils.grupo ADD CONSTRAINT ck_grupo_cor_hex "
        "CHECK (cor IS NULL OR cor ~ '^#[0-9a-fA-F]{6}$')"
    )
    op.execute("ALTER TABLE utils.usuario ADD COLUMN ultimo_acesso_em TIMESTAMP")
    op.execute(
        "INSERT INTO utils.nivel (nivel, valor, excluido) "
        "SELECT 'Operacional', 1, false "
        "WHERE NOT EXISTS (SELECT 1 FROM utils.nivel WHERE valor = 1 AND excluido = false)"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE utils.usuario DROP COLUMN ultimo_acesso_em")
    op.execute("ALTER TABLE utils.grupo DROP CONSTRAINT ck_grupo_cor_hex")
    op.execute("ALTER TABLE utils.grupo DROP COLUMN cor")
    op.execute("ALTER TABLE utils.grupo DROP COLUMN descricao")
