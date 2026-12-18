"""Atendimento — schemas das rotas `/suporte` (regras em `services/suporte.py`)."""
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class SuporteContextoOut(BaseModel):
    equipe: bool
    # Chamados em que é a vez de quem pergunta: o servidor vê os seus com
    # resposta da equipe; a equipe vê os que têm mensagem do servidor.
    badge: int


class SuporteAnexoOut(BaseModel):
    id: int
    nome: str
    mime: str
    bytes: int


class SuporteMensagemOut(BaseModel):
    id: int
    lado: str
    tipo: str
    corpo: str
    interna: bool
    autor_nome: str | None
    minha: bool
    criado_em: datetime
    anexos: list[SuporteAnexoOut] = Field(default_factory=list)


class SuporteChamadoLinha(BaseModel):
    id: int
    assunto: str
    tipo: str
    status: str
    solicitante_nome: str | None
    responsavel_nome: str | None
    tela_rotulo: str | None
    ultima_msg_em: datetime
    ultima_msg_lado: str
    criado_em: datetime
    # De quem pergunta: True quando a última palavra é do outro lado e o
    # chamado não está resolvido.
    sua_vez: bool


class SuporteAcoes(BaseModel):
    responder: bool
    mudar_status: bool
    assumir: bool
    excluir: bool
    nota_interna: bool
    pacote_claude: bool


class SuporteChamadoDetalhe(SuporteChamadoLinha):
    tela_rota: str | None
    contexto: dict[str, Any] | None
    resolvido_em: datetime | None
    equipe: bool
    acoes: SuporteAcoes
    mensagens: list[SuporteMensagemOut]


class SuporteChamadoAlterar(BaseModel):
    status: str | None = None
    assumir: bool = False
    excluir: bool = False
