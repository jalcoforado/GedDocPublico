"""Corresponsáveis pelo processo (SI-76, RF-09, migration 0150)."""
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base


class ProcessoCorresponsavel(Base):
    """Pessoa que ACOMPANHA o processo junto com o responsável.

    Só faz o processo aparecer no "Meus" dela (e conta como vínculo do sigilo
    restrito, SI-64); não dá poder de encaminhar, arquivar nem nada mais.

    Remover não apaga a linha: `removido_em`/`id_usuario_removeu` guardam o
    histórico de quem tirou. Ativo = `removido_em IS NULL` (índice único
    parcial: uma linha ativa por pessoa e processo; readicionar cria outra).
    """

    __tablename__ = "processo_corresponsavel"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("aprimora_py.tenant.id"), nullable=False
    )
    id_processo: Mapped[int] = mapped_column(
        ForeignKey("protocolos.processo.id"), nullable=False
    )
    id_usuario: Mapped[int] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=False
    )
    id_usuario_adicionou: Mapped[int] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=False
    )
    adicionado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    id_usuario_removeu: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    removido_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
