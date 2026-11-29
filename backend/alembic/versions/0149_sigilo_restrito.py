"""Sigilo restrito e nível mínimo por tipo/assunto (SI-64).

Revision ID: 0149
Revises: 0148
Create Date: 2026-11-29

- Nível novo `restrito` (dado pessoal, LAI art. 31) entre `interno` e
  `reservado`, nos CHECKs de `protocolos.processo.nivel_sigilo` e
  `utils.usuario.nivel_acesso_sigilo`. A regra de acesso (vínculo: quem abriu,
  responsável, unidade dona, onde está, para onde foi enviado) mora em
  `app/services/sigilo.py`; o banco só guarda a string.
- `nivel_sigilo_minimo` em `protocolos.tipo_processo` e `protocolos.assunto`
  (NULL = sem mínimo; só `interno`/`restrito`, que são os níveis que a
  abertura aceita). No assunto vale o dele; se NULL, o do tipo.

`ADD COLUMN` herda RLS e grants das tabelas. Nenhuma linha existente muda: o
catálogo sugerido (`seed_catalogo_protocolo`) marca os assuntos/tipos
sugeridos como restritos ao ser rodado de novo.

Downgrade: processo `restrito` vira `reservado` — o nível antigo mais próximo
que CONTINUA fechado (virar `interno` abriria dado pessoal a todo servidor).
Credencial `restrito` volta a `interno`, o padrão.
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0149"
down_revision: str | Sequence[str] | None = "0148"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_NIVEIS_NOVOS = "'ostensivo','interno','restrito','reservado','secreto','ultrassecreto'"
_NIVEIS_ANTIGOS = "'ostensivo','interno','reservado','secreto','ultrassecreto'"


def _trocar_check(tabela: str, schema: str, nome: str, coluna: str, niveis: str) -> None:
    op.drop_constraint(nome, tabela, type_="check", schema=schema)
    op.create_check_constraint(nome, tabela, f"{coluna} IN ({niveis})", schema=schema)


def upgrade() -> None:
    _trocar_check("processo", "protocolos", "ck_processo_nivel_sigilo", "nivel_sigilo", _NIVEIS_NOVOS)
    _trocar_check(
        "usuario", "utils", "ck_usuario_nivel_acesso_sigilo", "nivel_acesso_sigilo", _NIVEIS_NOVOS
    )
    for tabela in ("tipo_processo", "assunto"):
        op.add_column(
            tabela,
            sa.Column("nivel_sigilo_minimo", sa.String(length=20), nullable=True),
            schema="protocolos",
        )
        op.create_check_constraint(
            f"ck_{tabela}_nivel_sigilo_minimo",
            tabela,
            "nivel_sigilo_minimo IS NULL OR nivel_sigilo_minimo IN ('interno','restrito')",
            schema="protocolos",
        )


def downgrade() -> None:
    for tabela in ("assunto", "tipo_processo"):
        op.drop_constraint(
            f"ck_{tabela}_nivel_sigilo_minimo", tabela, type_="check", schema="protocolos"
        )
        op.drop_column(tabela, "nivel_sigilo_minimo", schema="protocolos")
    op.execute(
        "UPDATE utils.usuario SET nivel_acesso_sigilo = 'interno' "
        "WHERE nivel_acesso_sigilo = 'restrito'"
    )
    op.execute(
        "UPDATE protocolos.processo SET nivel_sigilo = 'reservado' "
        "WHERE nivel_sigilo = 'restrito'"
    )
    _trocar_check(
        "usuario", "utils", "ck_usuario_nivel_acesso_sigilo", "nivel_acesso_sigilo", _NIVEIS_ANTIGOS
    )
    _trocar_check("processo", "protocolos", "ck_processo_nivel_sigilo", "nivel_sigilo", _NIVEIS_ANTIGOS)
