"""Corresponsáveis pelo processo (SI-76, RF-09)."""
from datetime import datetime

from pydantic import BaseModel


class CorresponsavelCreate(BaseModel):
    """Quem passa a acompanhar o processo. Quem adiciona vem do token."""

    id_usuario: int


class CorresponsavelOut(BaseModel):
    """Uma linha do histórico. `ativo=False` = removido (a linha fica)."""

    id: int
    id_usuario: int
    nome: str | None = None
    unidade: str | None = None
    ativo: bool
    id_usuario_adicionou: int
    nome_adicionou: str | None = None
    adicionado_em: datetime
    id_usuario_removeu: int | None = None
    nome_removeu: str | None = None
    removido_em: datetime | None = None


class CorresponsavelOpcao(BaseModel):
    """Servidor que pode ser adicionado (seletor da tela)."""

    id: int
    nome: str
    unidade: str | None = None
    cargo: str | None = None
