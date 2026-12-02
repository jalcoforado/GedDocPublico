from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class TipoAssinaturaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    tipo_assinatura: str
    flag: str | None = None
    externa: bool


class SolicitarAssinaturaRequest(BaseModel):
    id_assinantes: list[int] = Field(min_length=1)
    id_anexos: list[int] = Field(min_length=1)
    id_tipo_assinatura: int | None = None


class PosicaoSelo(BaseModel):
    """Onde o selo da assinatura aparece no PDF (SI-68).

    `x`/`y` são o canto superior esquerdo do quadrado em FRAÇÃO da página como
    ela é vista na tela (0–1, origem no canto superior esquerdo, rotação já
    aplicada). O backend converte para pontos e mantém o selo dentro da página.
    """
    pagina: int = Field(ge=1)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


class AssinarRequest(BaseModel):
    senha: str = Field(min_length=1)
    # SI-68: opcional. Sem ela a assinatura vale como antes, sem selo no PDF.
    posicao: PosicaoSelo | None = None


class AssinaturaAnexoStatus(BaseModel):
    id: int
    id_anexo: int
    anexo_descricao: str | None
    assinado: bool
    dt_assinatura: datetime | None
    # Assinatura v2 (aditivo)
    status: str = "pendente"
    nivel: str = "legado"
    tem_hash: bool = False


class AssinanteStatus(BaseModel):
    id_usuario_assinatura: int
    id_assinante: int
    nome_assinante: str | None
    realizada: bool
    ordem: int
    # Assinatura v2 (aditivo)
    status: str = "pendente"
    motivo_recusa: str | None = None
    anexos: list[AssinaturaAnexoStatus]


class RecusarRequest(BaseModel):
    motivo: str = Field(min_length=3, max_length=1000)


class RevogarValidacaoPublicaRequest(BaseModel):
    # PR2f — motivo opcional (sem fluxo de aprovação).
    motivo: str | None = Field(default=None, max_length=1000)


class ValidacaoOut(BaseModel):
    """Resultado da validação on-demand de uma assinatura de anexo."""
    id_assinatura_anexo: int
    legado: bool
    integro: bool | None  # None quando legado/sem hash
    nivel: str
    status: str
    documento_hash: str | None
    hash_atual: str | None
    dt_assinatura: datetime | None
    detalhe: str


class EvidenciasOut(BaseModel):
    id_assinatura_anexo: int
    id_anexo: int
    id_processo: int | None
    numero_processo: str | None = None
    anexo_descricao: str | None = None
    nome_assinante: str | None
    nivel: str
    status: str
    metodo_autenticacao: str | None
    documento_hash: str | None
    hash_algoritmo: str | None
    documento_versao: int | None
    ip_assinatura: str | None
    user_agent_assinatura: str | None
    dt_assinatura: datetime | None
    id_audit_log: int | None
    evidencias: dict | None
    # PR2e — código público de validação (para o servidor compartilhar/imprimir).
    codigo_validacao: str | None = None
    # PR2f — URL pública + status calculado (fonte única no backend; a UI só reflete).
    # status ∈ ativa|revogada|bloqueada_sigilo|indisponivel|nao_aplicavel
    validacao_publica_url: str | None = None
    validacao_publica_status: str = "nao_aplicavel"


class ValidacaoPublicaOut(BaseModel):
    """Resposta pública de validação por código (sem autenticação).

    Minimizada (LGPD): expõe só o probatório. Resposta neutra (token
    inexistente/revogado/sigiloso/etc.) = apenas `valido=False`, todo o resto
    None — indistinguível entre os casos negativos.
    """
    valido: bool
    integro: bool | None = None
    signatario: str | None = None
    processo_numero: str | None = None
    # Hora de Brasília, sem fuso (SI-68) — a mesma do selo no PDF.
    assinado_em: datetime | None = None
    hash: str | None = None
    algoritmo: str | None = None
    versao_documento: int | None = None
    status: str | None = None
    detalhe: str | None = None
    aviso: str | None = None
    # SI-72: True quando o documento assinado foi substituído no processo por
    # uma versão posterior. A assinatura continua valendo para ESTE arquivo.
    substituido: bool | None = None


class SolicitacaoOut(BaseModel):
    id: int
    id_processo: int
    numero_processo: str | None = None
    id_solicitante: int
    nome_solicitante: str | None
    realizada: bool
    cancelada: bool
    dt_inicio: datetime
    dt_fim: datetime | None
    assinantes: list[AssinanteStatus]


class PendenciaAssinatura(BaseModel):
    """Item da lista 'para assinar': cada par assinatura_anexo pendente do usuário corrente."""
    id_assinatura_anexo: int
    id_anexo: int
    anexo_descricao: str | None
    id_solicitacao: int
    id_processo: int
    numero_processo: str | None  # E3 — None se processo ainda é rascunho
    nome_solicitante: str | None
    dt_inicio: datetime
    # SI-68: só PDF aceita posição do selo; a tela só oferece o quadrado nesse caso.
    anexo_pdf: bool = False
