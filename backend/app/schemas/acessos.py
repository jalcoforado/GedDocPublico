"""Schemas da tela "Usuários e acessos" (`/api/v2/acessos`).

Níveis e tipos de área: ver `services/acessos_catalogo.py`.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

NivelEntrada = Literal["sem_acesso", "consultar", "operar", "total", "personalizado"]
Situacao = Literal["ativo", "convite_pendente", "convite_expirado", "inativo"]


class AreaOut(BaseModel):
    chave: str
    modulo: str
    modulo_nome: str
    nome: str
    descricao: str
    tipo: Literal["niveis", "consulta", "poder"]
    dependencias: list[str]


class CatalogoOut(BaseModel):
    areas: list[AreaOut]
    niveis: dict[str, str]


class PerfilOut(BaseModel):
    id: int
    nome: str
    descricao: str | None
    cor: str | None
    administrador: bool
    pessoas: int
    acessos: dict[str, str]
    resumo: str


class PerfilCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=255)
    descricao: str | None = Field(default=None, max_length=500)
    cor: str | None = None
    administrador: bool = False
    acessos: dict[str, NivelEntrada] = Field(default_factory=dict)


class PerfilUpdate(BaseModel):
    nome: str | None = Field(default=None, min_length=1, max_length=255)
    descricao: str | None = Field(default=None, max_length=500)
    cor: str | None = None
    administrador: bool | None = None
    acessos: dict[str, NivelEntrada] | None = None


class PreviaIn(BaseModel):
    administrador: bool | None = None
    acessos: dict[str, NivelEntrada] | None = None


class PreviaOut(BaseModel):
    ganha: list[str]
    perde: list[str]
    pessoas: int
    resumo: str


class PessoaOut(BaseModel):
    id: int
    nome: str
    email: str | None
    cargo: str | None
    lotacao: str | None
    perfis: list[int]
    administrador: bool
    situacao: Situacao
    ultimo_acesso_em: datetime | None
    foto_url: str | None = None


class PessoaPerfisIn(BaseModel):
    perfis: list[int]
