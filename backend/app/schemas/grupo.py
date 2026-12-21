from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from ..services.tela_inicial import TELA_POR_CHAVE


def _tela_da_lista(chave: str | None) -> str | None:
    if chave is not None and chave not in TELA_POR_CHAVE:
        raise ValueError("Tela inicial desconhecida.")
    return chave


TelaInicial = Annotated[str | None, AfterValidator(_tela_da_lista)]


class GrupoBase(BaseModel):
    grupo: str = Field(min_length=1, max_length=255)
    id_nivel: int
    id_sistema: int


class GrupoCreate(GrupoBase):
    tela_inicial: TelaInicial = None


class GrupoUpdate(BaseModel):
    grupo: str | None = Field(default=None, min_length=1, max_length=255)
    id_nivel: int | None = None
    id_sistema: int | None = None
    tela_inicial: TelaInicial = None


class GrupoOut(GrupoBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    # Sem validar contra a lista: chave aposentada não pode derrubar a leitura.
    tela_inicial: str | None = None


class TelaInicialOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    chave: str
    rotulo: str


class TransacaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    transacao: str
    codigo: str


class GrupoTransacaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id_transacao: int
    inserir: bool
    atualizar: bool
    excluir: bool


class GrupoTransacaoSet(BaseModel):
    id_transacao: int
    inserir: bool = False
    atualizar: bool = False
    excluir: bool = False


class GrupoTransacoesUpdate(BaseModel):
    transacoes: list[GrupoTransacaoSet]


class NivelOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    nivel: str
    valor: int


class SistemaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    sistema: str
    app: str | None = None
