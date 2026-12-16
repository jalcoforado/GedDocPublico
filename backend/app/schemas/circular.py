"""Ofício circular (SI-97, RF-07): um processo enviado a várias unidades, com
ciência por unidade. Regras em `services/circular.py`."""
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class CircularEnvio(BaseModel):
    """Unidades que passam a receber o processo como circular. Quem envia vem
    do token; o processo fica onde está."""

    ids_unidade: list[int] = Field(min_length=1, max_length=500)

    @field_validator("ids_unidade")
    @classmethod
    def _sem_repetir(cls, v: list[int]) -> list[int]:
        return list(dict.fromkeys(v))


class CircularDestinoOut(BaseModel):
    """Uma unidade que recebeu a circular (linha ativa ou histórica)."""

    id: int  # linha de quem acompanha
    id_unidade: int
    unidade: str | None = None
    ativo: bool
    id_usuario_enviou: int
    nome_enviou: str | None = None
    enviado_em: datetime
    ciencia_em: datetime | None = None
    id_usuario_ciencia: int | None = None
    nome_ciencia: str | None = None
    id_processo_resposta: int | None = None
    numero_resposta: str | None = None
    respondido_em: datetime | None = None
    removido_em: datetime | None = None
    nome_removeu: str | None = None


class CircularPainel(BaseModel):
    """Acompanhamento da circular no detalhe do processo.

    `minhas_pendentes`: linhas em que quem consulta pode dar ciência (é
    lotado na unidade e ela ainda não deu). `minhas_unidades`: linhas ativas
    das unidades de quem consulta, para o botão "Responder"."""

    destinos: list[CircularDestinoOut]
    total: int
    com_ciencia: int
    com_resposta: int
    minhas_pendentes: list[int]
    minhas_unidades: list[int]


class UnidadeDestinoOpcao(BaseModel):
    """Unidade do município para o seletor da circular. `id_unidade_pai` e
    `tipo` alimentam os atalhos do organograma na tela."""

    id: int
    nome: str
    sigla: str | None = None
    id_unidade_pai: int | None = None
    id_tipo: int | None = None
    tipo: str | None = None
    # Já recebeu esta circular (linha ativa) ou é onde o processo está.
    indisponivel: str | None = None


class ListaUnidadesIn(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    ids_unidade: list[int] = Field(min_length=1, max_length=500)

    @field_validator("nome")
    @classmethod
    def _nome(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Dê um nome à lista.")
        return v

    @field_validator("ids_unidade")
    @classmethod
    def _sem_repetir(cls, v: list[int]) -> list[int]:
        return list(dict.fromkeys(v))


class ListaUnidadesOut(BaseModel):
    id: int
    nome: str
    # Só as unidades que ainda existem no município.
    ids_unidade: list[int]
    atualizado_em: datetime
