"""Quem acompanha o processo: corresponsáveis (SI-76, RF-09) e cópias
(SI-96, RF-08)."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, model_validator

Papel = Literal["corresponsavel", "copia"]


class CorresponsavelCreate(BaseModel):
    """Quem passa a acompanhar o processo: UMA pessoa ou UMA unidade, com um
    papel. Sem papel = corresponsável (contrato do SI-76). Quem adiciona vem
    do token."""

    id_usuario: int | None = None
    id_unidade: int | None = None
    papel: Papel = "corresponsavel"

    @model_validator(mode="after")
    def _um_alvo(self) -> "CorresponsavelCreate":
        if (self.id_usuario is None) == (self.id_unidade is None):
            raise ValueError("Informe uma pessoa ou uma unidade.")
        if self.id_unidade is not None and self.papel != "copia":
            raise ValueError("Unidade só pode ficar em cópia.")
        return self


class PapelUpdate(BaseModel):
    """Troca o papel de quem já acompanha (corresponsável ⇄ em cópia)."""

    papel: Papel


class CorresponsavelOut(BaseModel):
    """Uma linha do histórico. `ativo=False` = removido (a linha fica).
    `nome` é o da pessoa ou o da unidade, conforme `tipo_alvo`; `unidade` é a
    lotação da pessoa (vazio para unidade)."""

    id: int
    papel: Papel = "corresponsavel"
    tipo_alvo: Literal["pessoa", "unidade"] = "pessoa"
    id_usuario: int | None = None
    id_unidade: int | None = None
    nome: str | None = None
    unidade: str | None = None
    ativo: bool
    id_usuario_adicionou: int
    nome_adicionou: str | None = None
    adicionado_em: datetime
    id_usuario_removeu: int | None = None
    nome_removeu: str | None = None
    removido_em: datetime | None = None
    # SI-97 — unidade que recebeu como ofício circular (ciência em `/circular`).
    circular: bool = False


class CorresponsavelOpcao(BaseModel):
    """Servidor ou unidade que pode passar a acompanhar (seletor da tela)."""

    id: int
    nome: str
    tipo: Literal["pessoa", "unidade"] = "pessoa"
    unidade: str | None = None
    cargo: str | None = None
