"""O módulo `protocolo` passa a se chamar "Processo Digital" na tela (SI-78).

Revision ID: 0152
Revises: 0151
Create Date: 2026-12-01

Pedido da prefeitura na pré-reunião de 2026-11-24. Mesmo molde da `0145`
(Pagamentos → Despesa): troca UM dado, `aprimora_py.modulo.nome`, que é o
rótulo do launcher (`/modulos`) e do seletor de módulo. O `slug` continua
`protocolo`, e com ele ficam intactos a URL `/m/protocolo`, as tabelas
`protocolos.*`, as transações, a API e os `link_url` já gravados em
`notificacao` — o porquê de não mexer no slug está na docstring da `0145`.

Idempotente e reversível: o `WHERE slug` não depende de id.
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0152"
down_revision: str | Sequence[str] | None = "0151"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("UPDATE aprimora_py.modulo SET nome = 'Processo Digital' WHERE slug = 'protocolo'")


def downgrade() -> None:
    op.execute("UPDATE aprimora_py.modulo SET nome = 'Protocolo' WHERE slug = 'protocolo'")
