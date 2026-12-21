"""Atendimento — chamados de suporte (migration 0167). Regras em
`services/suporte.py`."""
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, false
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base


class SuporteChamado(Base):
    __tablename__ = "suporte_chamado"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_usuario_solicitante: Mapped[int] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=False
    )
    assunto: Mapped[str] = mapped_column(String(160), nullable=False)
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="aberto")
    id_usuario_responsavel: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    tela_rotulo: Mapped[str | None] = mapped_column(String(160), nullable=True)
    tela_rota: Mapped[str | None] = mapped_column(String(255), nullable=True)
    contexto_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    ultima_msg_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    ultima_msg_lado: Mapped[str] = mapped_column(String(10), nullable=False, default="usuario")
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    resolvido_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )


class SuporteMensagem(Base):
    __tablename__ = "suporte_mensagem"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_chamado: Mapped[int] = mapped_column(
        ForeignKey("aprimora_py.suporte_chamado.id"), nullable=False
    )
    id_usuario_autor: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True
    )
    lado: Mapped[str] = mapped_column(String(10), nullable=False)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False, default="mensagem")
    corpo: Mapped[str] = mapped_column(Text, nullable=False)
    interna: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default=false()
    )
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class SuporteAnexo(Base):
    __tablename__ = "suporte_anexo"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_chamado: Mapped[int] = mapped_column(
        ForeignKey("aprimora_py.suporte_chamado.id"), nullable=False
    )
    id_mensagem: Mapped[int | None] = mapped_column(
        ForeignKey("aprimora_py.suporte_mensagem.id"), nullable=True
    )
    nome_original: Mapped[str] = mapped_column(String(200), nullable=False)
    e_doc: Mapped[str] = mapped_column(String(120), nullable=False)
    mime: Mapped[str] = mapped_column(String(100), nullable=False)
    bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class SuporteEquipe(Base):
    """Quem atende os chamados. Só a CLI `app.cli.suporte_equipe` escreve aqui."""

    __tablename__ = "suporte_equipe"
    __table_args__ = {"schema": "aprimora_py"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    adicionado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
