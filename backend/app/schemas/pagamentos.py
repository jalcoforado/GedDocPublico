"""Schemas dos cadastros de Pagamentos. `*Update` são whitelist (nunca aceitam
tenant_id/id/excluido/timestamps). FornecedorOut mascara dados bancários; a revelação
decifrada é um schema/endpoint separado e auditado."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

TipoPessoa = Literal["FISICA", "JURIDICA"]
SituacaoCadastral = Literal["REGULAR", "PENDENTE", "IRREGULAR"]
CriticidadeLit = Literal["URGENTE", "ALTA", "MEDIA", "BAIXA"]
GrupoDespesaLit = Literal["PESSOAL", "CUSTEIO", "INVESTIMENTO", "DIVIDA", "OUTRAS"]
SituacaoFonte = Literal["ATIVA", "SUSPENSA", "ENCERRADA"]
ModoMovimentacao = Literal["PAGA", "RECEBE", "TRANSFERE", "RESTRITA"]
CategoriaLit = Literal["BENS", "LOCACOES", "SERVICOS", "OBRAS"]


# ---------- fornecedor ----------
class DadosBancarios(BaseModel):
    banco: str | None = Field(default=None, max_length=200)
    agencia: str | None = Field(default=None, max_length=200)
    conta: str | None = Field(default=None, max_length=200)
    chave_pix: str | None = Field(default=None, max_length=200)


class FornecedorCreate(BaseModel):
    tipo_pessoa: TipoPessoa
    cnpj_cpf: str = Field(min_length=1, max_length=18)
    nome: str = Field(min_length=1, max_length=200)
    situacao_cadastral: SituacaoCadastral = "REGULAR"
    motivo_pendencia: str | None = Field(default=None, max_length=255)
    dados_bancarios: DadosBancarios | None = None


class FornecedorUpdate(BaseModel):
    tipo_pessoa: TipoPessoa | None = None
    cnpj_cpf: str | None = Field(default=None, max_length=18)
    nome: str | None = Field(default=None, max_length=200)
    situacao_cadastral: SituacaoCadastral | None = None
    motivo_pendencia: str | None = Field(default=None, max_length=255)
    dados_bancarios: DadosBancarios | None = None


class FornecedorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    tipo_pessoa: TipoPessoa
    cnpj_cpf: str
    nome: str
    situacao_cadastral: SituacaoCadastral
    motivo_pendencia: str | None
    tem_dados_bancarios: bool  # true se qualquer *_cif != null (preenchido no serviço)
    criado_em: datetime
    atualizado_em: datetime | None


class FornecedorDadosBancariosOut(DadosBancarios):
    pass


class FornecedorSituacaoHistoricoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    situacao: SituacaoCadastral
    motivo: str | None
    id_usuario: int | None
    criado_em: datetime


# ---------- natureza_despesa ----------
class NaturezaCreate(BaseModel):
    codigo: str = Field(min_length=1, max_length=20)
    descricao: str = Field(min_length=1, max_length=150)
    criticidade_padrao: CriticidadeLit = "MEDIA"
    ativa: bool = True


class NaturezaUpdate(BaseModel):
    codigo: str | None = Field(default=None, max_length=20)
    descricao: str | None = Field(default=None, max_length=150)
    criticidade_padrao: CriticidadeLit | None = None
    ativa: bool | None = None


class NaturezaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; codigo: str; descricao: str; criticidade_padrao: CriticidadeLit; ativa: bool
    criado_em: datetime; atualizado_em: datetime | None


# ---------- fonte_recursos ----------
# SI-114 — índice constitucional para o qual a despesa paga com a fonte conta.
IndiceAplicacao = Literal["SAUDE", "EDUCACAO"]


class FonteCreate(BaseModel):
    codigo: str = Field(min_length=1, max_length=20)
    descricao: str = Field(min_length=1, max_length=200)
    grupos_despesa_permitidos: list[GrupoDespesaLit] = Field(default_factory=list)
    exercicio: int | None = None
    esfera_origem: str | None = Field(default=None, max_length=20)
    tipo_vinculacao: str | None = Field(default=None, max_length=30)
    # SI-114 — a despesa paga com a fonte conta para este índice (recurso próprio).
    indice_aplicacao: IndiceAplicacao | None = None
    situacao: SituacaoFonte = "ATIVA"
    vigencia_inicio: date | None = None
    vigencia_fim: date | None = None


class FonteUpdate(BaseModel):
    codigo: str | None = Field(default=None, max_length=20)
    descricao: str | None = Field(default=None, max_length=200)
    grupos_despesa_permitidos: list[GrupoDespesaLit] | None = None
    exercicio: int | None = None
    esfera_origem: str | None = Field(default=None, max_length=20)
    tipo_vinculacao: str | None = Field(default=None, max_length=30)
    indice_aplicacao: IndiceAplicacao | None = None
    situacao: SituacaoFonte | None = None
    vigencia_inicio: date | None = None
    vigencia_fim: date | None = None


class FonteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; codigo: str; descricao: str; grupos_despesa_permitidos: list[str]
    exercicio: int | None = None; esfera_origem: str | None = None
    tipo_vinculacao: str | None = None; situacao: SituacaoFonte = "ATIVA"
    indice_aplicacao: IndiceAplicacao | None = None
    vigencia_inicio: date | None = None; vigencia_fim: date | None = None
    criado_em: datetime; atualizado_em: datetime | None


# ---------- conta_bancaria ----------
class ContaCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=150)
    banco: str = Field(min_length=1, max_length=100)
    agencia: str = Field(min_length=1, max_length=20)
    conta: str = Field(min_length=1, max_length=30)
    id_fonte_recursos: int
    grupo_despesa: GrupoDespesaLit
    saldo_minimo_alerta: Decimal = Decimal("0")
    saldo_inicial: Decimal = Decimal("0")
    ativa: bool = True
    digito: str | None = Field(default=None, max_length=5)
    tipo: str | None = Field(default=None, max_length=20)
    titularidade: str | None = Field(default=None, max_length=150)
    orgao_gestor: str | None = Field(default=None, max_length=150)
    finalidade: str | None = Field(default=None, max_length=255)
    data_abertura: date | None = None
    modo_movimentacao: ModoMovimentacao = "PAGA"


class ContaUpdate(BaseModel):
    nome: str | None = Field(default=None, max_length=150)
    banco: str | None = Field(default=None, max_length=100)
    agencia: str | None = Field(default=None, max_length=20)
    conta: str | None = Field(default=None, max_length=30)
    id_fonte_recursos: int | None = None
    grupo_despesa: GrupoDespesaLit | None = None
    saldo_minimo_alerta: Decimal | None = None
    saldo_inicial: Decimal | None = None
    ativa: bool | None = None
    digito: str | None = Field(default=None, max_length=5)
    tipo: str | None = Field(default=None, max_length=20)
    titularidade: str | None = Field(default=None, max_length=150)
    orgao_gestor: str | None = Field(default=None, max_length=150)
    finalidade: str | None = Field(default=None, max_length=255)
    data_abertura: date | None = None
    modo_movimentacao: ModoMovimentacao | None = None
    # RF-CTA-06: obrigatória ao trocar a fonte vinculada (gera trilha).
    justificativa_troca_fonte: str | None = Field(default=None, max_length=255)


class ContaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; nome: str; banco: str; agencia: str; conta: str
    id_fonte_recursos: int; grupo_despesa: GrupoDespesaLit
    saldo_minimo_alerta: Decimal; saldo_inicial: Decimal; ativa: bool
    digito: str | None = None; tipo: str | None = None; titularidade: str | None = None
    orgao_gestor: str | None = None; finalidade: str | None = None
    data_abertura: date | None = None; modo_movimentacao: ModoMovimentacao = "PAGA"
    criado_em: datetime; atualizado_em: datetime | None


# ---------- contrato ----------
class ContratoCreate(BaseModel):
    numero: str = Field(min_length=1, max_length=50)
    id_fornecedor: int
    id_unidade: int
    objeto: str = Field(min_length=1, max_length=255)
    vigencia_inicio: date
    vigencia_fim: date
    valor_total: Decimal
    # Categoria da fila cronológica (F3, spec §4.4) — obrigatória desde a
    # 0107/Task 2: todo contrato novo já nasce classificado, e é dela que
    # `categoria_do_debito` deriva a categoria dos débitos vinculados.
    categoria: CategoriaLit


class ContratoUpdate(BaseModel):
    numero: str | None = Field(default=None, max_length=50)
    id_fornecedor: int | None = None
    id_unidade: int | None = None
    objeto: str | None = Field(default=None, max_length=255)
    vigencia_inicio: date | None = None
    vigencia_fim: date | None = None
    valor_total: Decimal | None = None
    categoria: CategoriaLit | None = None


class ContratoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; numero: str; id_fornecedor: int; id_unidade: int; objeto: str
    vigencia_inicio: date; vigencia_fim: date; valor_total: Decimal
    categoria: CategoriaLit | None = None
    criado_em: datetime; atualizado_em: datetime | None


# ---------- alcada ----------
class AlcadaCreate(BaseModel):
    id_usuario: int
    id_natureza: int | None = None
    valor_maximo: Decimal
    id_unidade: int | None = None
    id_fonte: int | None = None
    tipo_despesa: GrupoDespesaLit | None = None


class AlcadaUpdate(BaseModel):
    id_usuario: int | None = None
    id_natureza: int | None = None
    valor_maximo: Decimal | None = None
    id_unidade: int | None = None
    id_fonte: int | None = None
    tipo_despesa: GrupoDespesaLit | None = None


class AlcadaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_usuario: int; id_natureza: int | None; valor_maximo: Decimal
    id_unidade: int | None = None; id_fonte: int | None = None
    tipo_despesa: GrupoDespesaLit | None = None
    criado_em: datetime; atualizado_em: datetime | None


# ---------- bloqueio_saldo (v2.0) ----------
class BloqueioSaldoCreate(BaseModel):
    id_conta: int
    valor: Decimal = Field(gt=0)
    motivo: str = Field(min_length=1, max_length=255)
    periodo_inicio: date
    periodo_fim: date | None = None


class BloqueioSaldoUpdate(BaseModel):
    valor: Decimal | None = Field(default=None, gt=0)
    motivo: str | None = Field(default=None, max_length=255)
    periodo_inicio: date | None = None
    periodo_fim: date | None = None
    ativo: bool | None = None


class BloqueioSaldoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_conta: int; valor: Decimal; motivo: str
    periodo_inicio: date; periodo_fim: date | None
    id_usuario_responsavel: int | None; ativo: bool
    criado_em: datetime; atualizado_em: datetime | None


# ---------- tag_prioridade (v2.0) ----------
class TagPrioridadeCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=50)
    cor: str | None = Field(default=None, max_length=20)
    ordem: int = 0
    ativa: bool = True


class TagPrioridadeUpdate(BaseModel):
    nome: str | None = Field(default=None, max_length=50)
    cor: str | None = Field(default=None, max_length=20)
    ordem: int | None = None
    ativa: bool | None = None


class TagPrioridadeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; nome: str; cor: str | None; ordem: int; ativa: bool
    criado_em: datetime; atualizado_em: datetime | None


# ---------- movimentacao_conta (caixa) ----------
TipoMov = Literal["ENTRADA", "SAIDA"]
OrigemMov = Literal["APORTE", "RECEITA", "AJUSTE", "PAGAMENTO", "ESTORNO"]


class MovimentacaoCreate(BaseModel):
    id_conta: int
    tipo: TipoMov
    valor: Decimal = Field(gt=0)
    origem: OrigemMov
    data: date
    descricao: str | None = Field(default=None, max_length=255)


class MovimentacaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_conta: int; tipo: TipoMov; valor: Decimal; origem: OrigemMov
    data: date; descricao: str | None; id_usuario: int | None; criado_em: datetime


class SaldoConta(BaseModel):
    id_conta: int; saldo_inicial: Decimal; total_entradas: Decimal
    total_saidas: Decimal; saldo_atual: Decimal
    comprometido: Decimal = Decimal("0"); disponivel: Decimal = Decimal("0")
    # v2.0 — 5 saldos (spec seção 10). Até a Fase 3, conciliado := bancário.
    bloqueado: Decimal = Decimal("0")
    saldo_bancario: Decimal = Decimal("0")
    saldo_conciliado: Decimal = Decimal("0")
    disponivel_projetado: Decimal = Decimal("0")


class ContaDisponibilidadeItem(BaseModel):
    """Uma conta na barra empilhada de disponibilidade (painel executivo).

    As três parcelas são **mutuamente exclusivas** e somam o saldo bancário:
    `disponivel + comprometido + bloqueado = saldo_atual`. Empilhar valores
    que se sobrepõem (autorizado + empenhado + liquidado, por exemplo) daria
    uma barra maior que o dinheiro que existe.

    `insuficiencia` é o caso em que comprometido + bloqueado passa do saldo:
    aí `disponivel` é negativo e a barra fica MAIOR que o saldo, de propósito
    — é assim que a falta aparece em vez de ser arredondada para zero.
    """
    id_conta: int; nome: str; banco: str; grupo_despesa: str
    # Destinação do recurso: sem ela, "disponível" se lê como dinheiro livre.
    fonte_codigo: str | None = None
    fonte_descricao: str | None = None
    # NULO quando a prefeitura ainda não classificou a fonte. Vazio é
    # informação: sem isto o painel NÃO sabe separar recurso livre de
    # vinculado, e a tela precisa dizer isso em vez de insinuar que o
    # "disponível" é dinheiro de livre aplicação.
    fonte_vinculacao: str | None = None
    finalidade: str | None = None
    saldo_atual: Decimal
    # Pode ser NEGATIVO — ver `insuficiencia`.
    disponivel: Decimal
    comprometido: Decimal
    bloqueado: Decimal
    # max(0, -disponivel): quanto das obrigações não tem lastro na conta.
    insuficiencia: Decimal = Decimal("0")
    abaixo_minimo: bool = False


class ContaSaldoPainel(BaseModel):
    id_conta: int; nome: str; banco: str; grupo_despesa: str
    saldo_inicial: Decimal; total_entradas: Decimal; total_saidas: Decimal
    saldo_atual: Decimal; saldo_minimo_alerta: Decimal; abaixo_minimo: bool
    comprometido: Decimal = Decimal("0"); disponivel: Decimal = Decimal("0")
    bloqueado: Decimal = Decimal("0")
    saldo_conciliado: Decimal = Decimal("0")
    disponivel_projetado: Decimal = Decimal("0")


# ---------- débito / parcelas / ordem de pagamento (R2) ----------
StatusParcela = Literal["A_PAGAR", "LIBERADA", "PAGA", "CANCELADA"]
FormaPagamento = Literal["PIX", "TED", "BOLETO", "DINHEIRO", "OUTRO"]

# --- as três dimensões (F1, spec §4.1) -------------------------------------
SituacaoTramitacao = Literal[
    "RASCUNHO", "AGUARDANDO_GESTOR", "AJUSTE_GESTOR", "AGUARDANDO_VALIDACAO",
    "AJUSTE_VALIDACAO", "AGUARDANDO_AUTORIDADE", "AJUSTE_AUTORIDADE",
    "AUTORIZADA", "REJEITADA_GESTOR", "INDEFERIDA_AUTORIDADE", "CANCELADA"]
SituacaoFila = Literal[
    "NAO_REGISTRADA", "REGISTRADA", "BLOQUEADA", "ELEGIVEL",
    "AGUARDANDO_DISPONIBILIDADE", "EXCECAO_AUTORIZADA", "CONCLUIDA", "RETIRADA"]
SituacaoPagamento = Literal[
    "NAO_INICIADA", "PROGRAMADA", "ENVIADA_BANCO", "EM_PROCESSAMENTO",
    "PAGA_PARCIAL", "PAGA", "FALHOU", "CANCELADA", "ESTORNADA", "CONCILIADA"]
CategoriaContrato = Literal["BENS", "LOCACOES", "SERVICOS", "OBRAS"]
# ----------------------------------------------------------------------------

# --- F4: lote de pagamento e retenções (spec §4.3) --------------------------
TipoRetencaoLit = Literal["IRRF", "INSS", "ISS", "PIS_COFINS_CSLL", "OUTRAS"]
SituacaoLoteLit = Literal["RASCUNHO", "PROGRAMADO", "ENVIADO", "PROCESSADO", "CANCELADO"]
SituacaoLoteParcelaLit = Literal["PENDENTE", "PAGA", "FALHOU"]
# ----------------------------------------------------------------------------


class ParcelaCreate(BaseModel):
    numero: int = Field(ge=1)
    valor: Decimal = Field(gt=0)
    vencimento: date


class DebitoCreate(BaseModel):
    id_fornecedor: int
    id_natureza: int
    id_fonte_recursos: int           # fonte do empenho (vinculante, v2.0)
    id_conta: int | None = None      # conta sugerida (não-vinculante)
    id_contrato: int | None = None
    id_unidade: int                  # unidade setorial de origem (F1)
    valor_total: Decimal = Field(gt=0)
    competencia: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    numero_ne: str | None = Field(default=None, max_length=30)
    numero_nf: str | None = Field(default=None, max_length=40)
    criticidade: CriticidadeLit = "MEDIA"
    urgente: bool = False
    justificativa_urgencia: str | None = Field(default=None, max_length=255)
    descricao: str = Field(min_length=1, max_length=255)
    parcelas: list[ParcelaCreate] = Field(min_length=1)
    # Categoria da fila cronológica (F3) — só relevante quando não há
    # contrato: com contrato, `categoria_do_debito` usa a dele.
    categoria: CategoriaLit | None = None


class DebitoUpdate(BaseModel):
    id_fornecedor: int | None = None
    id_natureza: int | None = None
    id_fonte_recursos: int | None = None
    id_conta: int | None = None
    id_contrato: int | None = None
    id_unidade: int | None = None
    valor_total: Decimal | None = Field(default=None, gt=0)
    competencia: str | None = Field(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    numero_ne: str | None = Field(default=None, max_length=30)
    numero_nf: str | None = Field(default=None, max_length=40)
    criticidade: CriticidadeLit | None = None
    urgente: bool | None = None
    justificativa_urgencia: str | None = Field(default=None, max_length=255)
    descricao: str | None = Field(default=None, min_length=1, max_length=255)
    parcelas: list[ParcelaCreate] | None = Field(default=None, min_length=1)
    categoria: CategoriaLit | None = None
    # Correção da data de liquidação (F3) — material (CAMPOS_MATERIAIS); se o
    # débito já tem posição na fila cronológica, regrava o marco.
    data_liquidacao: date | None = None


# ---------- pedido de prioridade à tesouraria (SI-109) ----------
class PedirPrioridadeIn(BaseModel):
    mensagem: str | None = Field(default=None, max_length=500)


class PrioridadePedidaOut(BaseModel):
    """A marca "prioridade pedida" de uma despesa. `mensagem` só vem para a
    tesouraria (pagamento_pagar) e para quem pediu; os demais recebem None e
    `tem_mensagem` diz só que existe um texto."""
    pedida_em: datetime
    id_usuario: int
    pedida_por: str | None = None
    tem_mensagem: bool = False
    mensagem: str | None = None


class ParcelaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_debito: int; numero: int; valor: Decimal; vencimento: date
    status: StatusParcela; data_pagamento: date | None; forma_pagamento: FormaPagamento | None
    id_movimentacao: int | None
    data_liberacao: date | None = None
    id_usuario_liberacao: int | None = None
    data_prevista_pagamento: date | None = None


class DebitoOut(BaseModel):
    id: int; id_fornecedor: int; nome_fornecedor: str; id_natureza: int
    id_fonte_recursos: int; id_conta: int | None; id_conta_pagadora: int | None
    id_contrato: int | None; valor_total: Decimal; competencia: str
    numero_ne: str | None; numero_nf: str | None; criticidade: CriticidadeLit
    urgente: bool; justificativa_urgencia: str | None; descricao: str
    situacao_tramitacao: SituacaoTramitacao
    situacao_fila: SituacaoFila
    situacao_pagamento: SituacaoPagamento
    id_unidade: int
    versao: int = 1
    lock_version: int = 0
    id_gestor_decisor: int | None = None
    id_validador: int | None = None
    id_usuario_solicitante: int
    liquidacao_confirmada: bool = False; data_liquidacao: date | None = None
    # Retorno do sistema financeiro (0144). None = ainda não voltou (≠ zero).
    valor_empenhado: Decimal | None = None
    valor_liquidado: Decimal | None = None
    revisado: bool = False
    categoria: CategoriaLit | None = None
    criado_em: datetime; atualizado_em: datetime | None


class EmpenhoIn(BaseModel):
    """Retorno do sistema financeiro sobre o empenho (`POST /debitos/{id}/empenho`).

    `numero_ne` é opcional: quando vem, atualiza o número junto com o valor;
    quando não vem, o número que já estava no débito é preservado.
    """
    valor_empenhado: Decimal = Field(ge=0)
    numero_ne: str | None = Field(default=None, max_length=30)


class LiquidarIn(BaseModel):
    """Corpo opcional de `POST /debitos/{id}/liquidar` na porta M2M.

    Sem corpo, a rota continua se comportando como antes da 0144 — confirma a
    liquidação e não escreve valor nenhum.
    """
    valor_liquidado: Decimal | None = Field(default=None, ge=0)
    data_liquidacao: date | None = None


class DebitoHistoricoOut(BaseModel):
    id: int; acao: str; status_anterior: str | None; status_novo: str
    justificativa: str | None; id_usuario: int | None; nome_usuario: str | None
    criado_em: datetime


class DebitoDetalheOut(DebitoOut):
    parcelas: list[ParcelaOut]
    historico: list[DebitoHistoricoOut]
    prioridade: PrioridadePedidaOut | None = None  # SI-109
    # Pode pedir prioridade agora: autorizada, não paga e quem pede autoriza.
    pode_pedir_prioridade: bool = False


class JustificativaIn(BaseModel):
    justificativa: str = Field(min_length=1, max_length=255)


class LiquidacaoIn(BaseModel):
    data_liquidacao: date | None = None  # default = hoje no serviço


class ExcecaoCronologicaIn(BaseModel):
    """Furo formal de ordem cronológica (LRF/lei de licitações, F3 Task 5).
    `documentos` são ids de `AnexoDebito` já vinculados ao débito."""
    justificativa: str = Field(min_length=1)
    fundamento: str = Field(min_length=1, max_length=255)
    data_autorizacao: date
    documentos: list[int] | None = None


class GrupoAutorizacaoIn(BaseModel):
    """Autorização de um lote de débitos de uma fonte, pagos por uma conta escolhida."""
    id_fonte: int
    id_conta_pagadora: int
    debito_ids: list[int] = Field(min_length=1)
    # RN-15: exceção de saldo insuficiente — só quando expressamente autorizada e
    # justificada; a justificativa é gravada no histórico (auditável).
    permitir_saldo_insuficiente: bool = False
    justificativa_excecao: str | None = Field(default=None, max_length=255)


class DecisaoIn(BaseModel):
    """Payload das decisões do rito. `lock_version` é obrigatório: sem ele não
    há como distinguir 'decidiu sobre o estado que viu' de 'decidiu sobre um
    estado que outro usuário já mudou' (spec §6.3)."""
    lock_version: int


class DecisaoJustificadaIn(DecisaoIn):
    justificativa: str = Field(min_length=1, max_length=255)


class AutoridadeAprovarIn(DecisaoIn):
    """Aprovação de UM débito pela autoridade, a partir do detalhe.

    Carrega o mesmo que um grupo de `AutorizarLoteIn` (a fonte vem do próprio
    débito): aprovar é escolher a conta pagadora e ordenar o pagamento. Sem a
    conta não há ordem de pagamento, e débito autorizado sem ordem não é
    pagável."""
    id_conta_pagadora: int
    permitir_saldo_insuficiente: bool = False
    justificativa_excecao: str | None = Field(default=None, max_length=255)


class SolicitarAjusteIn(DecisaoIn):
    """Solicitação de ajuste na despesa, a partir de qualquer etapa decisória
    (F2). Substitui o `justificativa` solto da F1 por um pedido estruturado:
    `motivo` é o resumo curto (também vira a justificativa da transição de
    estado), `descricao` é o texto livre, `transacao_responsavel` é quem
    precisa responder e `tipo` distingue alteração material de não material."""
    etapa: Literal["GESTOR", "VALIDACAO", "AUTORIDADE"]
    motivo: str = Field(min_length=1, max_length=255)
    descricao: str = Field(min_length=1)
    transacao_responsavel: str
    tipo: Literal["MATERIAL", "NAO_MATERIAL"]
    prazo: date | None = None
    campos_relacionados: list[str] | None = None


class PedidoAjusteCreate(BaseModel):
    """Pedido adicional sobre um débito já em ajuste — a etapa vem da situação
    atual do débito, não do payload."""
    motivo: str = Field(min_length=1, max_length=255)
    descricao: str = Field(min_length=1)
    transacao_responsavel: str
    tipo: Literal["MATERIAL", "NAO_MATERIAL"]
    prazo: date | None = None
    campos_relacionados: list[str] | None = None


class PedidoAjusteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    id_debito: int
    versao_debito: int
    etapa_solicitante: Literal["GESTOR", "VALIDACAO", "AUTORIDADE"]
    id_usuario_solicitante: int | None
    motivo: str
    descricao: str
    transacao_responsavel: str
    tipo: Literal["MATERIAL", "NAO_MATERIAL"]
    prazo: date | None
    campos_relacionados: list[str] | None
    situacao: Literal["ABERTO", "RESPONDIDO", "RESOLVIDO", "CANCELADO"]
    resposta: str | None
    id_usuario_resposta: int | None
    respondido_em: datetime | None
    resolvido_em: datetime | None
    criado_em: datetime


class DebitoVersaoOut(BaseModel):
    """Snapshot congelado dos campos materiais do débito antes de uma
    alteração material (F2, `GET /debitos/{id}/versoes`)."""
    model_config = ConfigDict(from_attributes=True)
    id: int
    versao: int
    dados: dict
    id_pedido_ajuste: int | None
    motivo: str
    id_usuario: int | None
    criado_em: datetime


class PedidoAjusteResponderIn(BaseModel):
    resposta: str = Field(min_length=1)


class AnexoDebitoOut(BaseModel):
    """Vínculo débito-anexo (F2, Task 5) — enriquecido com nome/tamanho/tipo
    do `Anexo` (`protocolos.anexo`) que o vínculo aponta."""
    model_config = ConfigDict(from_attributes=True)
    id: int
    id_anexo: int
    nome: str | None
    tamanho: int | None
    tipo: str | None
    versao_debito: int
    id_pedido_ajuste: int | None
    id_usuario: int | None
    nome_usuario: str | None = None
    criado_em: datetime


class AutorizarLoteIn(BaseModel):
    grupos: list[GrupoAutorizacaoIn] = Field(min_length=1)


class PagarParcelaIn(BaseModel):
    forma_pagamento: FormaPagamento
    data_pagamento: date | None = None


class OrdemPagamentoOut(BaseModel):
    id: int; numero: str; valor_total: Decimal; id_usuario_autorizador: int
    nome_autorizador: str | None; qtd_debitos: int; criado_em: datetime
    id_conta_pagadora: int | None = None; valor_reservado: Decimal | None = None


class ParcelaFilaOut(BaseModel):
    id: int; id_debito: int; numero: int; valor: Decimal; vencimento: date
    nome_fornecedor: str; descricao_debito: str; vencida: bool


class PendenciaAjusteOut(BaseModel):
    """Pedido de ajuste `ABERTO` endereçado a uma transação do usuário
    (F2, Task 6) — item de `MinhaFilaOut.pendencias_ajuste`."""
    id_pedido: int
    id_debito: int
    descricao_debito: str
    motivo: str
    prazo: date | None
    criado_em: datetime
    etapa_solicitante: Literal["GESTOR", "VALIDACAO", "AUTORIDADE"]


class MinhaFilaOut(BaseModel):
    solicitar: list[DebitoOut] | None = None    # meus RASCUNHO/DEVOLVIDO
    validar: list[DebitoOut] | None = None      # EM_VALIDACAO
    encaminhar: list[DebitoOut] | None = None   # VALIDADO
    autorizar: list[DebitoOut] | None = None    # ENVIADO_SECRETARIO/AGUARDANDO_AUTORIZACAO
    liberar: list[ParcelaFilaOut] | None = None  # A_PAGAR de autorizados/tesouraria
    pagar: list[ParcelaFilaOut] | None = None   # LIBERADA
    pendencias_ajuste: list[PendenciaAjusteOut] | None = None  # pedidos ABERTO da minha transação


# ---------- filas agregadas por conta (autorização / liberação / tesouraria) ----------
class DebitoFilaItem(BaseModel):
    id: int; nome_fornecedor: str; descricao: str; natureza_codigo: str
    natureza_descricao: str; competencia: str; urgente: bool
    aprovado_por: str | None; aprovado_em: datetime | None; valor_total: Decimal


class ParcelaFilaLibItem(BaseModel):
    id: int; id_debito: int; nome_fornecedor: str; descricao_debito: str
    numero: int; qtd_parcelas: int; valor: Decimal; vencimento: date
    vencida: bool; dias_atraso: int; op_numero: str | None; op_id: int | None
    prioridade: PrioridadePedidaOut | None = None  # SI-109


class ParcelaTesourariaItem(ParcelaFilaLibItem):
    data_liberacao: date | None; liberado_por: str | None
    data_prevista_pagamento: date | None
    data_pagamento: date | None = None


class GrupoConta(BaseModel):
    id_conta: int; nome_conta: str; disponivel: Decimal; abaixo_minimo: bool


class ContaElegivelOut(BaseModel):
    """Conta ativa de uma fonte, elegível como conta pagadora (v2.0 RF-AUT-02/05)."""
    id_conta: int; nome: str; banco: str; agencia: str; conta_mascarada: str
    saldo_atual: Decimal; disponivel: Decimal; abaixo_minimo: bool
    # RF-AUT-05: reservado, conciliado, disponível projetado e última atualização.
    reservado: Decimal = Decimal("0"); bloqueado: Decimal = Decimal("0")
    saldo_conciliado: Decimal = Decimal("0"); disponivel_projetado: Decimal = Decimal("0")
    atualizado_em: datetime | None = None


# ---------- conciliação bancária (Onda B / Fase 3) ----------
class ImportarExtratoIn(BaseModel):
    """Importa um extrato em CSV (data;historico;documento;favorecido;valor;tipo).
    tipo = CREDITO|DEBITO; data em DD/MM/AAAA ou AAAA-MM-DD; valor decimal."""
    id_conta: int
    nome_arquivo: str = Field(min_length=1, max_length=255)
    formato: Literal["CSV", "OFX", "XLSX", "CNAB240"] = "CSV"
    conteudo: str = Field(min_length=1)


class ExtratoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_conta: int; nome_arquivo: str; formato: str
    periodo_inicio: date | None; periodo_fim: date | None
    status_processamento: str; qtd_lancamentos: int; importado_em: datetime


class LancamentoExtratoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_extrato: int; data: date; historico: str
    documento: str | None; favorecido: str | None; valor: Decimal
    tipo: str; conciliado: bool; id_externo: str | None = None


class ImportarExtratoResultadoOut(BaseModel):
    """Relato da importação (C2.2). `ignorados_por_id_externo` conta linhas
    puladas por já existir `(id_conta, id_externo)` igual — só se aplica a
    formato com id de lançamento (OFX); `possiveis_duplicatas` é um aviso
    (data+valor+tipo já existentes na conta) e NÃO pula nada — pular por
    esses campos esconderia lançamento real (dois pagamentos iguais no
    mesmo dia são legítimos)."""
    total_no_arquivo: int
    importados: int
    ignorados_por_id_externo: int
    possiveis_duplicatas: int
    extrato: ExtratoOut


class SugestaoBaixaOut(BaseModel):
    """Sugestão de baixa de um lançamento contra uma movimentação (RF-EXT-04/05)."""
    id_lancamento: int; lancamento_data: date; lancamento_historico: str; lancamento_valor: Decimal
    id_movimentacao: int; id_parcela: int | None; id_debito: int | None
    nome_fornecedor: str | None; movimentacao_data: date; movimentacao_valor: Decimal
    tipo_correspondencia: str  # EXATA | PROVAVEL


class ConciliarIn(BaseModel):
    id_lancamento: int
    id_movimentacao: int


class ConciliacaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_lancamento: int; id_movimentacao: int | None
    id_parcela: int | None; tipo_correspondencia: str; criado_em: datetime


class ChecklistItemCreate(BaseModel):
    descricao: str = Field(min_length=1, max_length=200)
    obrigatorio: bool = True
    id_natureza: int | None = None
    ordem: int = 0


class ChecklistItemUpdate(BaseModel):
    descricao: str | None = Field(default=None, max_length=200)
    obrigatorio: bool | None = None
    id_natureza: int | None = None
    ordem: int | None = None
    ativo: bool | None = None


class ChecklistItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; descricao: str; obrigatorio: bool; id_natureza: int | None; ordem: int; ativo: bool


class ChecklistDebitoItemOut(BaseModel):
    """Item do checklist aplicável a um débito, com seu estado atual (RF-VAL-01/06)."""
    id_checklist_item: int; descricao: str; obrigatorio: bool
    marcado: bool; observacao: str | None; atualizado_em: datetime | None


class MarcarChecklistIn(BaseModel):
    id_checklist_item: int
    marcado: bool
    observacao: str | None = Field(default=None, max_length=255)


# ---------- panorama da Visão geral ----------
class SecretariaFiltroItem(BaseModel):
    """Uma opção do filtro por secretaria do painel de Despesa (SI-95): uma
    unidade que é origem de pelo menos uma despesa."""
    id: int
    sigla: str | None = None
    nome: str


class EtapaValorItem(BaseModel):
    """Uma etapa do rito com QUANTIDADE e VALOR.

    O valor é o que a contagem não diz: cinco despesas de R$ 2 mil e cinco de
    R$ 2 milhões dão o mesmo número e pedem urgências opostas.
    """
    chave: str; rotulo: str; qtd: int; valor: Decimal


class ItemEtapaPanorama(BaseModel):
    """Uma linha do drill-down do "Despesas por etapa" (SI-85).

    Nas etapas de débito `id` é o débito; nas de parcela, a parcela (e `valor`
    é o da parcela, que é o que a barra soma). `id_debito` é sempre para onde
    a linha leva.
    """
    id: int; id_debito: int
    nome_fornecedor: str; descricao: str
    valor: Decimal; urgente: bool
    criado_em: datetime
    parado_desde: datetime | None = None
    parcela_numero: int | None = None
    qtd_parcelas: int | None = None
    vencimento: date | None = None
    vencida: bool = False
    #: Só nas autorizações do gráfico de fluxo: quando o ato aconteceu.
    autorizado_em: datetime | None = None


class ItensEtapaPanoramaOut(BaseModel):
    chave: str; rotulo: str
    tipo: Literal["debito", "parcela"]
    itens: list[ItemEtapaPanorama] = []


class ItemConta(BaseModel):
    """Uma conta ativa no drill-down de "Saldo total"/"Disponível" (SI-85)."""
    id_conta: int; nome: str; banco: str
    saldo_atual: Decimal; comprometido: Decimal; bloqueado: Decimal; disponivel: Decimal


class ItensContasOut(BaseModel):
    itens: list[ItemConta] = []


class ItemMovimentacao(BaseModel):
    """Uma linha do drill-down de pagamentos e movimentações do painel (SI-85).
    Pagamento traz a despesa (`id_debito`, credor e objeto); aporte, receita
    e ajuste, não."""
    id: int; data: date; tipo: str; origem: str; valor: Decimal
    descricao: str | None = None
    id_conta: int; nome_conta: str
    id_debito: int | None = None
    nome_fornecedor: str | None = None
    descricao_debito: str | None = None


class ItensMovimentacaoOut(BaseModel):
    chave: str; rotulo: str
    itens: list[ItemMovimentacao] = []


class EnvelhecimentoItem(BaseModel):
    faixa: str; qtd: int; valor: Decimal


class FluxoSemanalItem(BaseModel):
    semana: str; rotulo: str; entraram: int; autorizadas: int


class PanoramaVisaoGeralOut(BaseModel):
    etapas: list[EtapaValorItem] = []
    envelhecimento: list[EnvelhecimentoItem] = []
    fluxo_semanal: list[FluxoSemanalItem] = []
    em_curso_qtd: int = 0
    em_curso_valor: Decimal = Decimal("0")
    mais_antigo_dias: int = 0
    apurado_em: datetime | None = None


# ---------- os 4 cards grandes do topo da Visão geral (SI-105) ----------
class ContaTopoItem(BaseModel):
    """Uma conta ativa nos cards "Saldo nas contas" e "Saldo não comprometido".
    `nao_comprometido` = saldo − comprometido − bloqueado (o "Disponível" do
    Caixa). `conta` vem mascarada (só os 4 últimos dígitos)."""
    id_conta: int; nome: str; banco: str; agencia: str; conta: str
    id_fonte: int | None = None
    fonte_codigo: str | None = None; fonte_descricao: str | None = None
    #: Fim do período do último extrato importado (ou o dia da importação).
    ultimo_extrato: date | None = None
    #: Quando esse extrato foi importado (UTC sem fuso; a tela mostra em Brasília).
    ultimo_extrato_importado_em: datetime | None = None
    dias_sem_extrato: int | None = None
    saldo_atual: Decimal; comprometido: Decimal; bloqueado: Decimal
    nao_comprometido: Decimal


class FonteTopoItem(BaseModel):
    """O não comprometido das contas de uma fonte contra o que aguarda
    autorização nela. `excede` quando o que aguarda passa do não comprometido."""
    id_fonte: int; codigo: str; descricao: str
    nao_comprometido: Decimal
    aguardando_autorizacao: Decimal
    qtd_aguardando: int
    excede: bool


class ItemAutorizadoTopo(BaseModel):
    """Uma parcela autorizada e não paga. `id` é a parcela; `id_debito` leva
    à despesa (e ao "Pedir prioridade", SI-109)."""
    id: int; id_debito: int
    nome_fornecedor: str; descricao: str
    secretaria: str | None = None
    fonte_codigo: str | None = None; fonte_descricao: str | None = None
    valor: Decimal
    parcela_numero: int; qtd_parcelas: int
    vencimento: date
    urgente: bool = False
    autorizado_em: datetime | None = None
    dias_autorizado: int | None = None
    prioridade: PrioridadePedidaOut | None = None  # SI-109


class ItemAguardandoTopo(BaseModel):
    """Uma despesa aguardando autorização. `acima_do_nao_comprometido`
    (SI-106): o valor dela, sozinho, passa do não comprometido da fonte
    (consolidado, o mesmo número do card 3)."""
    id: int; id_debito: int
    nome_fornecedor: str; descricao: str
    secretaria: str | None = None
    fonte_codigo: str | None = None; fonte_descricao: str | None = None
    valor: Decimal
    urgente: bool = False
    parado_desde: datetime | None = None
    acima_do_nao_comprometido: bool = False


class TopoVisaoGeralOut(BaseModel):
    """Os 4 cards e o detalhe de cada um. Os totais são a soma das linhas, e
    por isso o card bate com o detalhe por construção."""
    saldo_total: Decimal
    autorizado_nao_pago_total: Decimal
    autorizado_nao_pago_qtd: int
    nao_comprometido_total: Decimal
    aguardando_total: Decimal
    aguardando_qtd: int
    fontes_excedidas: int
    contas: list[ContaTopoItem] = []
    fontes: list[FonteTopoItem] = []
    autorizado_nao_pago: list[ItemAutorizadoTopo] = []
    aguardando_autorizacao: list[ItemAguardandoTopo] = []
    apurado_em: datetime


# ---------- secretarias e credores da Visão geral (SI-108) ----------
class SecretariaVisaoGeral(BaseModel):
    """Uma barra de "Por secretaria": as três partes e o total."""
    id_unidade: int | None = None
    nome: str
    em_tramitacao: Decimal
    autorizado_nao_pago: Decimal
    pago_no_mes: Decimal
    total: Decimal
    qtd_processos: int


class CredorVisaoGeral(BaseModel):
    """Uma linha de "Maiores credores". `id_fornecedor` None = "Demais
    credores". `em_aberto` = em tramitação + autorizado e não pago;
    `participacao` em %, de (em aberto + pago no mês) sobre a tabela toda."""
    id_fornecedor: int | None = None
    nome: str
    cnpj_cpf: str | None = None
    qtd_pedidos: int
    em_aberto: Decimal
    pago_no_mes: Decimal
    participacao: Decimal


class SecretariasCredoresOut(BaseModel):
    secretarias: list[SecretariaVisaoGeral] = []
    credores: list[CredorVisaoGeral] = []
    total_em_tramitacao: Decimal
    total_autorizado_nao_pago: Decimal
    total_pago_no_mes: Decimal
    #: Soma da tabela de credores (sem folha e benefício a pessoa física).
    total_credores: Decimal
    #: Quanto ficou fora dos credores por ser folha ou benefício.
    fora_dos_credores: Decimal
    apurado_em: datetime


class ItemSecretariaCredor(BaseModel):
    """Uma linha do detalhe. `id` é a despesa (em tramitação), a parcela
    (autorizado e não pago) ou o pagamento (pago no mês); `chave` é única
    na lista. `data`: parada desde / vencimento / dia do pagamento."""
    chave: str
    situacao: Literal["tramitando", "autorizado", "pago_mes"]
    id: int; id_debito: int
    secretaria: str | None = None
    nome_fornecedor: str; cnpj_cpf: str | None = None
    descricao: str
    valor: Decimal
    data: date | None = None
    parcela_numero: int | None = None
    qtd_parcelas: int | None = None
    situacao_tramitacao: str | None = None


class ItensSecretariaCredorOut(BaseModel):
    itens: list[ItemSecretariaCredor] = []


# ---------- orçamento (O1, migration 0146) ----------
class DotacaoCreate(BaseModel):
    exercicio: int = Field(ge=2000, le=2100)
    id_unidade: int
    funcao: str = Field(min_length=1, max_length=10)
    subfuncao: str = Field(min_length=1, max_length=10)
    programa: str = Field(min_length=1, max_length=20)
    acao: str = Field(min_length=1, max_length=20)
    natureza_codigo: str = Field(min_length=1, max_length=20)
    grupo_despesa: str = Field(min_length=1, max_length=20)
    id_fonte_recursos: int
    descricao: str = Field(min_length=1, max_length=255)
    valor_inicial: Decimal = Field(ge=0)


class DotacaoOut(BaseModel):
    id: int; exercicio: int
    id_unidade: int; nome_unidade: str
    funcao: str; subfuncao: str; programa: str; acao: str
    natureza_codigo: str; grupo_despesa: str
    id_fonte_recursos: int; codigo_fonte: str
    descricao: str; valor_inicial: Decimal; ativa: bool


class CreditoCreate(BaseModel):
    """Crédito adicional ou anulação.

    `valor` é sempre positivo: quem decide o sinal é o `tipo`. Valor negativo
    viraria suplementação que diminui a dotação, e ninguém confere duas vezes
    um número positivo numa soma.
    """
    id_dotacao: int
    tipo: Literal["SUPLEMENTAR", "ESPECIAL", "EXTRAORDINARIO", "ANULACAO"]
    valor: Decimal = Field(ge=0)
    data: date
    ato: str = Field(min_length=1, max_length=120)
    justificativa: str | None = Field(default=None, max_length=255)


class CreditoOut(BaseModel):
    id: int; id_dotacao: int; tipo: str; valor: Decimal
    data: date; ato: str; justificativa: str | None = None
    criado_em: datetime


class PosicaoDotacaoItem(BaseModel):
    """Uma dotação com a execução dela.

    `despesas_sem_retorno` não é detalhe técnico: execução baixa pode
    significar "gastou pouco" ou "o retorno do sistema financeiro não chegou",
    e as duas leituras pedem ações opostas.
    """
    id_dotacao: int; exercicio: int; descricao: str
    nome_unidade: str; funcao: str; programa: str
    natureza_codigo: str; codigo_fonte: str
    valor_inicial: Decimal
    creditos: Decimal
    dotacao_atualizada: Decimal
    empenhado: Decimal
    disponivel: Decimal
    execucao_pct: float
    despesas_com_retorno: int
    despesas_sem_retorno: int
    estourada: bool


class ExecucaoOrcamentariaOut(BaseModel):
    exercicio: int | None = None
    qtd_dotacoes: int = 0
    dotacao_inicial: Decimal = Decimal("0")
    creditos: Decimal = Decimal("0")
    dotacao_atualizada: Decimal = Decimal("0")
    empenhado: Decimal = Decimal("0")
    disponivel: Decimal = Decimal("0")
    execucao_pct: float = 0.0
    dotacoes_estouradas: int = 0
    despesas_sem_retorno: int = 0
    # Despesa paga sem dotação vinculada: explica a diferença entre o que o
    # município gastou e o que o orçamento registra. Contada, nunca rateada.
    despesas_sem_dotacao_qtd: int = 0
    despesas_sem_dotacao_valor: Decimal = Decimal("0")
    itens: list[PosicaoDotacaoItem] = []
    apurado_em: datetime | None = None


class IndicadorCatalogo(BaseModel):
    """Uma ficha do catálogo de indicadores (§12 do brief).

    `disponivel=False` é tão informativo quanto o resto: diz que o conceito
    existe na gestão pública, que o brief o pede, e que o sistema NÃO o tem —
    com o motivo em `restricoes`. Omitir a ficha faria o leitor concluir que
    esqueceram; mostrá-la diz o que falta para ele existir.
    """
    codigo: str
    nome: str
    grupo: str
    definicao: str
    formula: str
    fonte: str
    granularidade: str
    periodicidade: str
    restricoes: str
    # O par que mais gera discussão em reunião — "isto não é aquilo".
    nao_confundir: str
    disponivel: bool = True


SeveridadeAlerta = Literal["CRITICO", "ALTO", "MEDIO", "INFORMATIVO"]


class AlertaItem(BaseModel):
    """Um alerta gerencial, com tudo que o §11 do brief exige de um.

    Cada campo existe para responder uma pergunta que o gestor faz ao ler:
    `titulo`/`descricao` → o que aconteceu; `impacto_valor`/`impacto_qtd` →
    quanto custa; `escopo` → onde (conta, fonte, unidade); `origem` → de onde
    saiu o número, para quem quiser conferir; `acao` → o que dá para fazer;
    `href` → por onde ir ver.

    Alerta sem `acao` não deveria existir: é barulho que o gestor aprende a
    ignorar, e aí ele ignora junto os que importam.
    """
    codigo: str
    severidade: SeveridadeAlerta
    titulo: str
    descricao: str
    impacto_valor: Decimal | None = None
    impacto_qtd: int | None = None
    escopo: str | None = None
    origem: str
    acao: str
    href: str | None = None


class AlertasOut(BaseModel):
    itens: list[AlertaItem] = []
    criticos: int = 0
    altos: int = 0
    medios: int = 0
    informativos: int = 0
    apurado_em: datetime | None = None


class PrevisaoHorizonteItem(BaseModel):
    """Uma janela da previsão. Cumulativa: 30 dias inclui o que vence em 7."""
    dias: int
    ate: date
    # Tudo que vence até `ate`, incluindo o já vencido e não pago.
    vence_acumulado: Decimal
    # Só o que entra NESTA janela (acumulado menos o da janela anterior).
    vence_na_janela: Decimal
    qtd_parcelas: int
    saldo_projetado: Decimal
    suficiente: bool


class PrevisaoContaRisco(BaseModel):
    id_conta: int; nome: str
    saldo_atual: Decimal
    vence_no_horizonte: Decimal
    qtd_parcelas: int
    saldo_projetado: Decimal
    falta: Decimal


class PrevisaoFinanceiraOut(BaseModel):
    """Projeção de SAÍDA de caixa (§10 do brief).

    `base_projecao` = saldo bancário − bloqueado. Parte do SALDO, não do
    `disponivel`: o disponível já desconta o comprometido, que é a soma das
    mesmas parcelas que a projeção percorre — partir dele contaria cada
    obrigação duas vezes.

    `considera_receita` é sempre `False` nesta fatia e existe para a tela ser
    obrigada a dizer: não há módulo de receita, então nenhuma entrada futura
    entra nesta conta.
    """
    saldo_atual: Decimal
    bloqueado: Decimal
    base_projecao: Decimal
    vencidas_valor: Decimal
    vencidas_qtd: int
    horizontes: list[PrevisaoHorizonteItem] = []
    contas_em_risco: list[PrevisaoContaRisco] = []
    considera_receita: bool = False
    apurado_em: datetime | None = None


class ImpactoFonteItem(BaseModel):
    """O que as pendências de UMA fonte fazem com o caixa dela."""
    id_fonte: int; codigo: str; descricao: str
    qtd_debitos: int
    pendente: Decimal
    disponivel_antes: Decimal
    disponivel_depois: Decimal
    suficiente: bool
    # Quanto falta, quando não cabe. Zero quando cabe.
    falta: Decimal = Decimal("0")


class ImpactoUnidadeItem(BaseModel):
    sigla: str; nome: str; valor: Decimal; qtd_debitos: int


class ImpactoAutorizacoesOut(BaseModel):
    """Impacto financeiro das despesas que esperam autorização (§8 do brief).

    **O número que decide é o POR FONTE, não o total.** Um débito só pode ser
    pago por conta da sua própria fonte (RN-02/05): somar o caixa inteiro
    contra as pendências inteiras responde uma pergunta que ninguém faz e
    esconde a única que importa — "esta fonte aguenta o que está parado nela?".
    O consolidado existe para dimensionar, não para decidir, e é por isso que
    `fontes_insuficientes` vem separado.
    """
    qtd_debitos: int
    total_pendente: Decimal
    disponivel_total: Decimal
    disponivel_total_depois: Decimal
    fontes: list[ImpactoFonteItem] = []
    fontes_insuficientes: int = 0
    por_unidade: list[ImpactoUnidadeItem] = []
    apurado_em: datetime | None = None


class SimulacaoAutorizacaoIn(BaseModel):
    """Simulação do impacto de um pagamento numa conta (RF-PNL-05). Informe
    `debito_ids` (soma os valores) ou um `valor` direto."""
    id_conta: int
    debito_ids: list[int] | None = None
    valor: Decimal | None = None


class SimulacaoAutorizacaoOut(BaseModel):
    id_conta: int; valor_simulado: Decimal
    disponivel_antes: Decimal; disponivel_projetado_apos: Decimal; suficiente: bool


class FichaFonteContaItem(BaseModel):
    """Conta vinculada a uma fonte, com saldos e situação (RF-FON-06)."""
    id_conta: int; nome: str; banco: str; conta_mascarada: str
    ativa: bool; modo_movimentacao: str
    saldo_bancario: Decimal; saldo_conciliado: Decimal; reservado: Decimal
    bloqueado: Decimal; disponivel_projetado: Decimal; atualizado_em: datetime | None


class FichaFonteOut(BaseModel):
    """Ficha da fonte: dados + todas as contas vinculadas com saldos (RF-FON-06)."""
    id_fonte: int; codigo: str; descricao: str; situacao: str
    exercicio: int | None; tipo_vinculacao: str | None
    disponivel_total: Decimal
    contas: list[FichaFonteContaItem]


class PosicaoFilaItem(BaseModel):
    """Uma linha da fila cronológica, com a `posicao` calculada por
    `row_number()` na consulta — nunca armazenada (F3, Task 3)."""
    posicao: int; id_debito: int; fornecedor_nome: str; descricao: str
    valor_total: Decimal; marco_em: datetime; situacao: str
    motivo_bloqueio: str | None; previsao_pagamento: date | None; tem_excecao: bool


class FilaCronologicaGrupo(BaseModel):
    """Débitos da fila cronológica agrupados pela chave `(id_unidade,
    id_fonte_recursos, categoria, exercicio)`, ordenados por `marco_em, id`."""
    id_unidade: int; unidade_nome: str | None
    id_fonte_recursos: int; fonte_nome: str
    categoria: str; exercicio: int
    itens: list[PosicaoFilaItem]


class ExcecaoCronologicaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; justificativa: str; fundamento: str; id_autoridade: int
    data_autorizacao: date; criado_em: datetime
    id_usuario_registro: int | None = None
    documentos: dict | None = None


class PosicaoDebitoOut(BaseModel):
    """Posição de um débito específico na fila cronológica (F3, Task 3)."""
    posicao: int; total_grupo: int; situacao: str
    motivo_bloqueio: str | None; marco_em: datetime
    excecoes: list[ExcecaoCronologicaOut]


class FilaAutorizacaoFonteGrupo(BaseModel):
    """Débitos APROVADO de uma fonte + contas elegíveis para pagá-los (v2.0)."""
    id_fonte: int; codigo_fonte: str; descricao_fonte: str
    debitos: list[DebitoFilaItem]
    contas_elegiveis: list[ContaElegivelOut]


class FilaLiberacaoGrupo(GrupoConta):
    parcelas: list[ParcelaFilaLibItem]


class FilaTesourariaOut(BaseModel):
    liberadas: list[ParcelaTesourariaItem]      # ordenadas por data_prevista/vencimento
    pagas_recentes: list[ParcelaTesourariaItem]  # últimas 15, com data_pagamento no lugar


# ---------- dashboard financeiro ----------
class DashboardKpis(BaseModel):
    saldo_total: Decimal; disponivel_total: Decimal; comprometido_total: Decimal
    a_pagar_30d: Decimal; vencidas_qtd: int; vencidas_valor: Decimal
    pago_no_mes: Decimal; aguardando_aprovacao_qtd: int; aguardando_autorizacao_qtd: int


class FluxoMensalItem(BaseModel):
    mes: str  # 'YYYY-MM'
    entradas: Decimal; saidas: Decimal


class ComposicaoItem(BaseModel):
    codigo: str; descricao: str; valor: Decimal
    # Id da dimensão, para a barra virar filtro ao ser clicada. NULO na linha
    # agregada ("Outras"): ela junta várias dimensões, e clicar nela não seria
    # um recorte, seriam vários ao mesmo tempo.
    id: int | None = None


class DebitoResumoItem(BaseModel):
    id: int; nome_fornecedor: str; descricao: str; valor_total: Decimal
    # `status`: valor legado calculado (não lido de coluna, F5) — mantido para
    # não quebrar o payload; a verdade são as duas colunas abaixo (F1).
    status: str; competencia: str
    situacao_tramitacao: SituacaoTramitacao
    situacao_pagamento: SituacaoPagamento


class ParcelaAlertaItem(BaseModel):
    id: int; id_debito: int; nome_fornecedor: str; valor: Decimal
    vencimento: date; dias_atraso: int


class ContaAlertaItem(BaseModel):
    id_conta: int; nome: str; saldo_atual: Decimal; saldo_minimo_alerta: Decimal


class ContaDesatualizadaItem(BaseModel):
    """Conta sem atualização de saldo no dia útil corrente (RF-SLD-06)."""
    id_conta: int; nome: str; atualizado_em: datetime | None


class DashboardAlertas(BaseModel):
    parcelas_vencidas: list[ParcelaAlertaItem]
    parcelas_7dias: list[ParcelaAlertaItem]
    contas_abaixo_minimo: list[ContaAlertaItem]
    contas_desatualizadas: list[ContaDesatualizadaItem] = []


class DashboardOut(BaseModel):
    kpis: DashboardKpis
    fluxo_mensal: list[FluxoMensalItem]
    por_natureza: list[ComposicaoItem]
    por_fonte: list[ComposicaoItem]
    # Painel executivo (fatia 2): as três dimensões que o prefeito pergunta e
    # que o painel não respondia — secretaria, fornecedor e contrato. Default
    # vazio para não quebrar consumidor que ainda não conhece os campos.
    por_secretaria: list[ComposicaoItem] = []
    top_fornecedores: list[ComposicaoItem] = []
    top_contratos: list[ComposicaoItem] = []
    # Onde o dinheiro está e quanto dele está livre, conta a conta (fatia 3).
    disponibilidade_contas: list[ContaDisponibilidadeItem] = []
    maiores_debitos: list[DebitoResumoItem]
    alertas: DashboardAlertas
    # Procedência do número mostrado: de quando é, e desde quando conta.
    periodo_inicio: date | None = None
    apurado_em: datetime | None = None
    # Recorte ativo (dimensão → id) e o total pago dentro dele. Os KPIs de
    # SALDO continuam consolidados: saldo é da conta bancária e não se recorta
    # por secretaria ou fornecedor. A tela usa este campo para dizer isso.
    filtros_ativos: dict[str, int] = {}
    total_filtrado: Decimal | None = None


# ---------- export contábil (C2.1) ----------
class ExportContabilGerarIn(BaseModel):
    ate: date


class ExportContabilLoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; numero: int
    periodo_inicio: date | None; periodo_fim: date | None
    formato_versao: str; qtd_eventos: int
    hash_conteudo: str | None
    id_usuario: int | None
    # Preenchido pelo router; a tela mostrava "Usuário #7".
    nome_usuario: str | None = None
    gerado_em: datetime


# ---------- sistema integrado (C2.3) ----------
class SistemaIntegradoCreate(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    escopo_leitura: bool = True
    escopo_escrita: bool = False


class SistemaIntegradoOut(BaseModel):
    """Gestão — NUNCA carrega segredo nem hash. `revogado_em` presente = revogada."""
    model_config = ConfigDict(from_attributes=True)
    id: int; nome: str; prefixo: str
    escopo_leitura: bool; escopo_escrita: bool
    ativo: bool
    criado_em: datetime
    revogado_em: datetime | None
    id_usuario_criador: int | None


class SistemaIntegradoCriadoOut(SistemaIntegradoOut):
    """Resposta do POST de criação — única vez em que a chave completa aparece."""
    chave: str


# ---------- F4: retenções (spec §4.3) ----------
class RetencaoCreate(BaseModel):
    tipo: TipoRetencaoLit
    descricao: str | None = Field(default=None, max_length=150)
    base_calculo: Decimal = Field(gt=0)
    aliquota: Decimal | None = Field(default=None, ge=0)
    valor: Decimal = Field(gt=0)


class RetencaoUpdate(BaseModel):
    tipo: TipoRetencaoLit | None = None
    descricao: str | None = Field(default=None, max_length=150)
    base_calculo: Decimal | None = Field(default=None, gt=0)
    aliquota: Decimal | None = Field(default=None, ge=0)
    valor: Decimal | None = Field(default=None, gt=0)


class RetencaoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_debito: int; tipo: TipoRetencaoLit
    descricao: str | None; base_calculo: Decimal; aliquota: Decimal | None
    valor: Decimal; recolhido: bool
    data_recolhimento: date | None; documento_recolhimento: str | None
    criado_em: datetime; atualizado_em: datetime | None


class RetencaoRecolherIn(BaseModel):
    data_recolhimento: date
    documento_recolhimento: str = Field(min_length=1, max_length=50)


class RetencoesDebitoOut(BaseModel):
    """Lista de retenções do débito + o líquido resultante — sempre calculado,
    nunca uma coluna (spec §4.3)."""
    valor_bruto: Decimal
    valor_liquido: Decimal
    retencoes: list[RetencaoOut]


# ---------- F4: lote de pagamento (spec §4.3, §7.6) ----------
class LoteCriarIn(BaseModel):
    id_conta_pagadora: int
    parcela_ids: list[int] = Field(min_length=1)


class LoteParcelaIn(BaseModel):
    parcela_id: int


class LotePagamentoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; numero: str; id_conta_pagadora: int
    situacao: SituacaoLoteLit
    data_programada: date | None; valor_total: Decimal
    id_anexo_comprovante: int | None
    id_usuario: int; id_usuario_envio: int | None
    enviado_em: datetime | None; processado_em: datetime | None
    criado_em: datetime; atualizado_em: datetime | None


class LotePagamentoParcelaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int; id_lote: int; id_parcela: int
    situacao: SituacaoLoteParcelaLit
    motivo_falha: str | None
    criado_em: datetime; atualizado_em: datetime | None


class LoteDetalheOut(LotePagamentoOut):
    parcelas: list[LotePagamentoParcelaOut]


class LoteProgramarIn(BaseModel):
    data_programada: date


class RetornoParcelaIn(BaseModel):
    parcela_id: int
    resultado: Literal["PAGA", "FALHOU"]
    motivo_falha: str | None = Field(default=None, max_length=255)
    data_pagamento: date | None = None
    # Como o banco pagou. Ausente = "TED", que era o valor gravado para todo
    # retorno de lote, inclusive os pagos por PIX ou boleto.
    forma_pagamento: FormaPagamento | None = None


class ParcelaElegivelOut(ParcelaOut):
    """Parcela que pode entrar num lote, com o que identifica a despesa para
    quem monta o lote — a tela mostrava só "Débito #12"."""
    nome_fornecedor: str | None = None
    descricao_debito: str | None = None
    prioridade: PrioridadePedidaOut | None = None  # SI-109
    # A lista abre com todas as contas (SI-109): o lote é de UMA conta, e a
    # tela usa isto para dizer de qual conta é cada parcela.
    id_conta_pagadora: int | None = None


class RetornoLoteIn(BaseModel):
    retornos: list[RetornoParcelaIn] = Field(min_length=1)


# ---------- índices constitucionais (SI-114/SI-115) ----------
class TipoReceitaIndiceOut(BaseModel):
    """Uma receita do catálogo do Ramom: em que base entra e se o Fundeb retém 20%."""
    chave: str
    rotulo: str
    base_saude: bool
    base_educacao: bool
    retencao_fundeb: bool


class LancamentoReceitaIndice(BaseModel):
    mes: int
    tipo: str
    valor: Decimal


class ReceitasIndiceOut(BaseModel):
    exercicio: int
    tipos: list[TipoReceitaIndiceOut]
    lancamentos: list[LancamentoReceitaIndice]


class ReceitasDoMesIn(BaseModel):
    """Os valores BRUTOS do mês, por tipo. Tipo ausente fica como está; valor
    nulo apaga o lançamento daquele tipo."""
    valores: dict[str, Decimal | None]


class IndiceOut(BaseModel):
    """Um índice (Saúde 15% ou Educação 25%) no exercício, até `calculado_ate`."""
    chave: Literal["saude", "educacao"]
    rotulo: str
    minimo_pct: Decimal
    base: Decimal
    minimo: Decimal
    aplicado: Decimal
    # Educação: os 20% retidos para o Fundeb já contam como aplicados.
    retencao_fundeb: Decimal = Decimal("0")
    aplicado_proprio: Decimal
    percentual: Decimal | None
    falta: Decimal
    atingido: bool


class IndicesOut(BaseModel):
    exercicio: int
    calculado_ate: date | None
    meses_lancados: list[int]
    indices: list[IndiceOut]
    # Nenhuma fonte marcada para o índice: o "aplicado" próprio sai zero e a
    # tela avisa, em vez de afirmar que nada foi gasto.
    fontes_saude: int
    fontes_educacao: int
