"""Models do módulo de Pagamentos — cadastros (PAG-1). Schema `pagamentos`,
tenant-scoped com RLS (migration 0045). Dados bancários do fornecedor guardados
cifrados (colunas *_cif); a cifra/decifra é responsabilidade do serviço."""
from __future__ import annotations

import enum
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, Integer, Numeric, String, Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base


class Criticidade(str, enum.Enum):
    URGENTE = "URGENTE"; ALTA = "ALTA"; MEDIA = "MEDIA"; BAIXA = "BAIXA"


class GrupoDespesa(str, enum.Enum):
    PESSOAL = "PESSOAL"; CUSTEIO = "CUSTEIO"; INVESTIMENTO = "INVESTIMENTO"
    DIVIDA = "DIVIDA"; OUTRAS = "OUTRAS"


class Fornecedor(Base):
    __tablename__ = "fornecedor"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    tipo_pessoa: Mapped[str] = mapped_column(String(10), nullable=False)
    cnpj_cpf: Mapped[str] = mapped_column(String(18), nullable=False)
    nome: Mapped[str] = mapped_column(String(200), nullable=False)
    situacao_cadastral: Mapped[str] = mapped_column(String(10), nullable=False, default="REGULAR")
    motivo_pendencia: Mapped[str | None] = mapped_column(String(255), nullable=True)
    banco_cif: Mapped[str | None] = mapped_column(Text, nullable=True)
    agencia_cif: Mapped[str | None] = mapped_column(Text, nullable=True)
    conta_cif: Mapped[str | None] = mapped_column(Text, nullable=True)
    chave_pix_cif: Mapped[str | None] = mapped_column(Text, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class FornecedorSituacaoHistorico(Base):
    """Log append-only de mudanças de situação cadastral do fornecedor."""
    __tablename__ = "fornecedor_situacao_historico"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_fornecedor: Mapped[int] = mapped_column(ForeignKey("pagamentos.fornecedor.id"), nullable=False)
    situacao: Mapped[str] = mapped_column(String(10), nullable=False)
    motivo: Mapped[str | None] = mapped_column(String(255), nullable=True)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class NaturezaDespesa(Base):
    __tablename__ = "natureza_despesa"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    codigo: Mapped[str] = mapped_column(String(20), nullable=False)
    descricao: Mapped[str] = mapped_column(String(150), nullable=False)
    criticidade_padrao: Mapped[str] = mapped_column(String(10), nullable=False, default="MEDIA")
    ativa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class FonteRecursos(Base):
    __tablename__ = "fonte_recursos"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    codigo: Mapped[str] = mapped_column(String(20), nullable=False)
    descricao: Mapped[str] = mapped_column(String(200), nullable=False)
    grupos_despesa_permitidos: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    # Campos ricos v2.0 (RF-FON-01/07)
    exercicio: Mapped[int | None] = mapped_column(Integer, nullable=True)
    esfera_origem: Mapped[str | None] = mapped_column(String(20), nullable=True)
    tipo_vinculacao: Mapped[str | None] = mapped_column(String(30), nullable=True)
    # SI-114 — a despesa PAGA com esta fonte conta para o índice de Saúde ou de
    # Educação (recurso próprio). Nulo = não conta para índice nenhum.
    indice_aplicacao: Mapped[str | None] = mapped_column(String(20), nullable=True)
    situacao: Mapped[str] = mapped_column(String(20), nullable=False, default="ATIVA")
    vigencia_inicio: Mapped[date | None] = mapped_column(Date, nullable=True)
    vigencia_fim: Mapped[date | None] = mapped_column(Date, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)



class ReceitaIndice(Base):
    """SI-114 — valor BRUTO de uma receita da base dos índices constitucionais
    num mês (0173). `tipo` é chave de `services/pagamentos_indices.TIPOS`."""
    __tablename__ = "receita_indice"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    exercicio: Mapped[int] = mapped_column(Integer, nullable=False)
    mes: Mapped[int] = mapped_column(Integer, nullable=False)
    tipo: Mapped[str] = mapped_column(String(30), nullable=False)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ContaBancaria(Base):
    __tablename__ = "conta_bancaria"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    nome: Mapped[str] = mapped_column(String(150), nullable=False)
    banco: Mapped[str] = mapped_column(String(100), nullable=False)
    agencia: Mapped[str] = mapped_column(String(20), nullable=False)
    conta: Mapped[str] = mapped_column(String(30), nullable=False)
    id_fonte_recursos: Mapped[int] = mapped_column(ForeignKey("pagamentos.fonte_recursos.id"), nullable=False)
    grupo_despesa: Mapped[str] = mapped_column(String(20), nullable=False)
    saldo_minimo_alerta: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    saldo_inicial: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    ativa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # Campos ricos v2.0 (RF-CTA-01/08). modo_movimentacao='PAGA' → elegível como conta pagadora.
    digito: Mapped[str | None] = mapped_column(String(5), nullable=True)
    tipo: Mapped[str | None] = mapped_column(String(20), nullable=True)
    titularidade: Mapped[str | None] = mapped_column(String(150), nullable=True)
    orgao_gestor: Mapped[str | None] = mapped_column(String(150), nullable=True)
    finalidade: Mapped[str | None] = mapped_column(String(255), nullable=True)
    data_abertura: Mapped[date | None] = mapped_column(Date, nullable=True)
    modo_movimentacao: Mapped[str] = mapped_column(String(15), nullable=False, default="PAGA")
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Contrato(Base):
    __tablename__ = "contrato"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    numero: Mapped[str] = mapped_column(String(50), nullable=False)
    id_fornecedor: Mapped[int] = mapped_column(ForeignKey("pagamentos.fornecedor.id"), nullable=False)
    id_unidade: Mapped[int] = mapped_column(ForeignKey("utils.unidade_trabalho.id"), nullable=False)
    objeto: Mapped[str] = mapped_column(String(255), nullable=False)
    vigencia_inicio: Mapped[date] = mapped_column(Date, nullable=False)
    vigencia_fim: Mapped[date] = mapped_column(Date, nullable=False)
    valor_total: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    # Categoria para a fila cronológica (F3). Nullable de propósito: obrigar o
    # ente a classificar todo o histórico no dia do deploy travaria o módulo.
    categoria: Mapped[str | None] = mapped_column(String(20), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class MovimentacaoConta(Base):
    __tablename__ = "movimentacao_conta"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    origem: Mapped[str] = mapped_column(String(20), nullable=False)
    id_debito: Mapped[int | None] = mapped_column(Integer, nullable=True)
    id_parcela: Mapped[int | None] = mapped_column(Integer, nullable=True)
    data: Mapped[date] = mapped_column(Date, nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    descricao: Mapped[str | None] = mapped_column(String(255), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Debito(Base):
    __tablename__ = "debito"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_fornecedor: Mapped[int] = mapped_column(ForeignKey("pagamentos.fornecedor.id"), nullable=False)
    id_natureza: Mapped[int] = mapped_column(ForeignKey("pagamentos.natureza_despesa.id"), nullable=False)
    # Fonte do empenho — vinculante (v2.0 RN-02/05). A conta pagadora é escolhida
    # na autorização apenas entre contas desta fonte.
    id_fonte_recursos: Mapped[int] = mapped_column(ForeignKey("pagamentos.fonte_recursos.id"), nullable=False)
    # Conta sugerida na criação (não-vinculante, seção 6.1) — pode ser nula.
    id_conta: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=True)
    # Conta pagadora escolhida/reservada na autorização — imutável após gravada.
    id_conta_pagadora: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.conta_bancaria.id"), nullable=True)
    id_contrato: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.contrato.id"), nullable=True)
    valor_total: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    competencia: Mapped[str] = mapped_column(String(7), nullable=False)
    numero_ne: Mapped[str | None] = mapped_column(String(30), nullable=True)
    numero_nf: Mapped[str | None] = mapped_column(String(40), nullable=True)
    criticidade: Mapped[str] = mapped_column(String(10), nullable=False, default="MEDIA")
    urgente: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    justificativa_urgencia: Mapped[str | None] = mapped_column(String(255), nullable=True)
    descricao: Mapped[str] = mapped_column(String(255), nullable=False)
    # --- as três dimensões (F1, spec §4.1) ---------------------------------
    # Até a F5 existia um `status` legado de 16 valores, DERIVADO destas três
    # (services/pagamentos_estados.status_legado). A coluna foi removida
    # (migration 0122); quem precisa do valor legado calcula na hora.
    situacao_tramitacao: Mapped[str] = mapped_column(
        String(30), nullable=False, default="RASCUNHO")
    situacao_fila: Mapped[str] = mapped_column(
        String(30), nullable=False, default="NAO_REGISTRADA")
    situacao_pagamento: Mapped[str] = mapped_column(
        String(20), nullable=False, default="NAO_INICIADA")
    # Unidade administrativa de origem. Antes da F1 só existia via contrato —
    # débito sem contrato não tinha unidade nenhuma, o que inviabilizava tanto o
    # papel "Unidade Setorial" quanto a chave da fila cronológica da F3.
    id_unidade: Mapped[int] = mapped_column(
        ForeignKey("utils.unidade_trabalho.id"), nullable=False)
    versao: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    lock_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    id_gestor_decisor: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True)
    id_validador: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True)
    id_usuario_solicitante: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    # Liquidação (v2.0 RF-VAL-02/RN-01) — guarda antes de autorizar.
    liquidacao_confirmada: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    data_liquidacao: Mapped[date | None] = mapped_column(Date, nullable=True)
    # Retorno do sistema financeiro (migration 0144). NULL ≠ zero: NULL é "ainda
    # não voltou". Não entram no cálculo de saldo — `comprometido_conta` segue
    # olhando parcela em aberto de débito AUTORIZADO, não empenho.
    valor_empenhado: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    # Orçamento (0146). NULO em toda despesa anterior ao orçamento e em quem
    # não classificar: despesa sem dotação não entra na execução orçamentária,
    # e o painel diz quanto do pago está nessa situação em vez de ratear.
    id_dotacao: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.dotacao.id"), nullable=True)
    exercicio: Mapped[int | None] = mapped_column(Integer, nullable=True)
    valor_liquidado: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    # True quando os valores vieram do retorno; a edição material do débito
    # derruba para False, para a divergência aparecer em vez de passar calada.
    revisado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Categoria da fila cronológica (F3, migration 0108) — só usada quando o
    # débito NÃO tem contrato; com contrato, `categoria_do_debito` usa a do
    # contrato e esta coluna fica None.
    categoria: Mapped[str | None] = mapped_column(String(20), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Dotacao(Base):
    """Dotação orçamentária de um exercício (0146).

    A classificação funcional-programática mora em colunas, não em tabelas de
    catálogo: a prefeitura importa a classificação pronta do sistema
    orçamentário, e seis cadastros à mão não se manteriam. O valor ATUALIZADO
    não é coluna — é `valor_inicial + Σ créditos`, derivado na hora
    (`pagamentos_orcamento.posicao_dotacao`).
    """
    __tablename__ = "dotacao"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    exercicio: Mapped[int] = mapped_column(Integer, nullable=False)
    id_unidade: Mapped[int] = mapped_column(ForeignKey("utils.unidade_trabalho.id"), nullable=False)
    funcao: Mapped[str] = mapped_column(String(10), nullable=False)
    subfuncao: Mapped[str] = mapped_column(String(10), nullable=False)
    programa: Mapped[str] = mapped_column(String(20), nullable=False)
    acao: Mapped[str] = mapped_column(String(20), nullable=False)
    natureza_codigo: Mapped[str] = mapped_column(String(20), nullable=False)
    grupo_despesa: Mapped[str] = mapped_column(String(20), nullable=False)
    id_fonte_recursos: Mapped[int] = mapped_column(
        ForeignKey("pagamentos.fonte_recursos.id"), nullable=False)
    descricao: Mapped[str] = mapped_column(String(255), nullable=False)
    valor_inicial: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    ativa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class CreditoAdicional(Base):
    """Suplementação, crédito especial/extraordinário e anulação (0146).

    `valor` é SEMPRE positivo; quem decide o sinal é o `tipo`. Valor negativo
    gravado por engano viraria suplementação que diminui a dotação, e ninguém
    olha duas vezes para um número positivo numa soma.
    """
    __tablename__ = "credito_adicional"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_dotacao: Mapped[int] = mapped_column(ForeignKey("pagamentos.dotacao.id"), nullable=False)
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    data: Mapped[date] = mapped_column(Date, nullable=False)
    ato: Mapped[str] = mapped_column(String(120), nullable=False)
    justificativa: Mapped[str | None] = mapped_column(String(255), nullable=True)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Parcela(Base):
    __tablename__ = "parcela"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    numero: Mapped[int] = mapped_column(Integer, nullable=False)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    vencimento: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="A_PAGAR")
    data_pagamento: Mapped[date | None] = mapped_column(Date, nullable=True)
    forma_pagamento: Mapped[str | None] = mapped_column(String(20), nullable=True)
    id_movimentacao: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.movimentacao_conta.id"), nullable=True)
    data_liberacao: Mapped[date | None] = mapped_column(Date, nullable=True)
    id_usuario_liberacao: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    data_prevista_pagamento: Mapped[date | None] = mapped_column(Date, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class DebitoHistorico(Base):
    """Trilha imutável das transições do débito (append-only)."""
    __tablename__ = "debito_historico"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    status_anterior: Mapped[str | None] = mapped_column(String(25), nullable=True)
    status_novo: Mapped[str] = mapped_column(String(25), nullable=False)
    acao: Mapped[str] = mapped_column(String(30), nullable=False)
    justificativa: Mapped[str | None] = mapped_column(String(255), nullable=True)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    ip_origem: Mapped[str | None] = mapped_column(String(45), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # --- F2 (migration 0105) — versão do débito e as três situações lado a lado.
    # Todas nullable: linha antiga não tem essas dimensões, e não há backfill.
    versao_debito: Mapped[int | None] = mapped_column(Integer, nullable=True)
    situacao_tramitacao_anterior: Mapped[str | None] = mapped_column(String(30), nullable=True)
    situacao_tramitacao_nova: Mapped[str | None] = mapped_column(String(30), nullable=True)
    situacao_fila_anterior: Mapped[str | None] = mapped_column(String(30), nullable=True)
    situacao_fila_nova: Mapped[str | None] = mapped_column(String(30), nullable=True)
    situacao_pagamento_anterior: Mapped[str | None] = mapped_column(String(20), nullable=True)
    situacao_pagamento_nova: Mapped[str | None] = mapped_column(String(20), nullable=True)


class PedidoPrioridade(Base):
    """Pedido de prioridade de pagamento à tesouraria (SI-109, migration 0168).

    Um por despesa (UNIQUE): pedir de novo não duplica. A `mensagem` é só da
    tesouraria e de quem pediu; o histórico do débito ganha a linha
    PRIORIDADE_PEDIDA SEM o texto, porque o histórico todos veem."""
    __tablename__ = "pedido_prioridade"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(
        ForeignKey("pagamentos.debito.id", ondelete="CASCADE"), nullable=False)
    mensagem: Mapped[str | None] = mapped_column(String(500), nullable=True)
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class PedidoAjuste(Base):
    """Pedido formal de ajuste aberto por uma etapa (GESTOR/VALIDACAO/AUTORIDADE)
    sobre um débito, antes de decidir (F2, migration 0105)."""
    __tablename__ = "pedido_ajuste"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    versao_debito: Mapped[int] = mapped_column(Integer, nullable=False)
    etapa_solicitante: Mapped[str] = mapped_column(String(15), nullable=False)  # GESTOR | VALIDACAO | AUTORIDADE
    id_usuario_solicitante: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    motivo: Mapped[str] = mapped_column(String(255), nullable=False)
    descricao: Mapped[str] = mapped_column(Text, nullable=False)
    transacao_responsavel: Mapped[str] = mapped_column(String(50), nullable=False)
    tipo: Mapped[str] = mapped_column(String(15), nullable=False)  # MATERIAL | NAO_MATERIAL
    prazo: Mapped[date | None] = mapped_column(Date, nullable=True)
    campos_relacionados: Mapped[list | dict | None] = mapped_column(JSONB, nullable=True)
    situacao: Mapped[str] = mapped_column(String(15), nullable=False)  # ABERTO | RESPONDIDO | RESOLVIDO | CANCELADO
    resposta: Mapped[str | None] = mapped_column(Text, nullable=True)
    id_usuario_resposta: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    respondido_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolvido_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class DebitoVersao(Base):
    """Snapshot append-only dos campos materiais do débito, congelado a cada
    resposta de ajuste que os altera (F2, migration 0105). `versao` é a
    versão ANTERIOR à mudança; a corrente vive em `Debito.versao`."""
    __tablename__ = "debito_versao"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    versao: Mapped[int] = mapped_column(Integer, nullable=False)
    dados: Mapped[dict] = mapped_column(JSONB, nullable=False)
    id_pedido_ajuste: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.pedido_ajuste.id"), nullable=True)
    motivo: Mapped[str] = mapped_column(String(255), nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class AnexoDebito(Base):
    """Vínculo (soft-delete) entre um débito e um anexo de `protocolos.anexo`,
    versionado por `versao_debito` (F2, migration 0105)."""
    __tablename__ = "anexo_debito"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    id_anexo: Mapped[int] = mapped_column(ForeignKey("protocolos.anexo.id"), nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    versao_debito: Mapped[int] = mapped_column(Integer, nullable=False)
    id_pedido_ajuste: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.pedido_ajuste.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class OrdemPagamento(Base):
    __tablename__ = "ordem_pagamento"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    numero: Mapped[str] = mapped_column(String(20), nullable=False)
    id_usuario_autorizador: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    # Conta pagadora + valor reservado da autorização (registro histórico v2.0 seção 19).
    id_conta_pagadora: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.conta_bancaria.id"), nullable=True)
    valor_reservado: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    # RF-AUT-16: saldo disponível antes e projetado após a reserva (auditoria).
    saldo_antes: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    saldo_projetado_apos: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    valor_total: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    ip_origem: Mapped[str | None] = mapped_column(String(45), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    # RN-15 (migration 0091). Antes disto a exceção de saldo insuficiente só
    # existia como texto concatenado na justificativa do histórico, e o
    # relatório de exceções a achava por `LIKE` — que devolve zero linhas, em
    # silêncio, no dia em que alguém reescrever a frase.
    excecao_saldo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false"), default=False)
    justificativa_excecao: Mapped[str | None] = mapped_column(Text, nullable=True)


class OrdemPagamentoDebito(Base):
    __tablename__ = "ordem_pagamento_debito"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_ordem: Mapped[int] = mapped_column(ForeignKey("pagamentos.ordem_pagamento.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)


class Alcada(Base):
    __tablename__ = "alcada"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    id_natureza: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.natureza_despesa.id"), nullable=True)
    valor_maximo: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    # Dimensões opcionais v2.0 (RF-CAD-06) — nulas = alçada genérica.
    id_unidade: Mapped[int | None] = mapped_column(ForeignKey("utils.unidade_trabalho.id"), nullable=True)
    id_fonte: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.fonte_recursos.id"), nullable=True)
    tipo_despesa: Mapped[str | None] = mapped_column(String(20), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class BloqueioSaldo(Base):
    """Valor administrativamente bloqueado numa conta por período (RF-SLD-07)."""
    __tablename__ = "bloqueio_saldo"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    motivo: Mapped[str] = mapped_column(String(255), nullable=False)
    periodo_inicio: Mapped[date] = mapped_column(Date, nullable=False)
    periodo_fim: Mapped[date | None] = mapped_column(Date, nullable=True)
    id_usuario_responsavel: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    ativo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class SaldoHistorico(Base):
    """Snapshot diário dos saldos por conta (RF-SLD-03), preenchido por job."""
    __tablename__ = "saldo_historico"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    data: Mapped[date] = mapped_column(Date, nullable=False)
    saldo_bancario: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    saldo_conciliado: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    saldo_reservado: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    saldo_bloqueado: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class ContaFonteHistorico(Base):
    """Trilha append-only das trocas de fonte de uma conta (RF-CTA-06)."""
    __tablename__ = "conta_fonte_historico"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    id_fonte_anterior: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.fonte_recursos.id"), nullable=True)
    id_fonte_nova: Mapped[int] = mapped_column(ForeignKey("pagamentos.fonte_recursos.id"), nullable=False)
    justificativa: Mapped[str] = mapped_column(String(255), nullable=False)
    vigencia: Mapped[date] = mapped_column(Date, nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class ChecklistItem(Base):
    """Item parametrizável de checklist documental (RF-VAL-01/06). id_natureza
    nulo = aplica a todos os débitos; senão, só à natureza indicada."""
    __tablename__ = "checklist_item"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    descricao: Mapped[str] = mapped_column(String(200), nullable=False)
    obrigatorio: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    id_natureza: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.natureza_despesa.id"), nullable=True)
    ordem: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ativo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class DebitoChecklistMarca(Base):
    """Log append-only das marcações de checklist por débito (RF-VAL-06)."""
    __tablename__ = "debito_checklist_marca"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    id_checklist_item: Mapped[int] = mapped_column(
        ForeignKey("pagamentos.checklist_item.id"), nullable=False)
    marcado: Mapped[bool] = mapped_column(Boolean, nullable=False)
    observacao: Mapped[str | None] = mapped_column(String(255), nullable=True)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class TagPrioridade(Base):
    """Rótulos de priorização por tenant (RF-CAD-05)."""
    __tablename__ = "tag_prioridade"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    nome: Mapped[str] = mapped_column(String(50), nullable=False)
    cor: Mapped[str | None] = mapped_column(String(20), nullable=True)
    ordem: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ativa: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class Extrato(Base):
    """Arquivo de extrato bancário importado (RF-EXT-01/10)."""
    __tablename__ = "extrato"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    periodo_inicio: Mapped[date | None] = mapped_column(Date, nullable=True)
    periodo_fim: Mapped[date | None] = mapped_column(Date, nullable=True)
    nome_arquivo: Mapped[str] = mapped_column(String(255), nullable=False)
    hash: Mapped[str] = mapped_column(String(64), nullable=False)
    formato: Mapped[str] = mapped_column(String(10), nullable=False)
    status_processamento: Mapped[str] = mapped_column(String(20), nullable=False, default="IMPORTADO")
    qtd_lancamentos: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    importado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class LancamentoExtrato(Base):
    """Linha de um extrato (RF-EXT-02)."""
    __tablename__ = "lancamento_extrato"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_extrato: Mapped[int] = mapped_column(ForeignKey("pagamentos.extrato.id"), nullable=False)
    id_conta: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    data: Mapped[date] = mapped_column(Date, nullable=False)
    historico: Mapped[str] = mapped_column(String(255), nullable=False)
    documento: Mapped[str | None] = mapped_column(String(50), nullable=True)
    favorecido: Mapped[str | None] = mapped_column(String(150), nullable=True)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False)  # CREDITO | DEBITO
    conciliado: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # FITID do OFX — único por (tenant_id, id_conta) quando presente (índice
    # parcial da 0099); CSV não tem id, então fica None (dedupe só por hash
    # de arquivo, comportamento anterior à C2.2).
    id_externo: Mapped[str | None] = mapped_column(String(64), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class ExportContabilLote(Base):
    """Lote de export contábil (C2.1) — imutável após gerado. `numero` é
    sequencial POR tenant (índice único parcial); o conteúdo é reconstruído
    sob demanda a partir dos eventos vinculados e conferido contra `hash_conteudo`
    — reemissão nunca gera um segundo lote para os mesmos eventos."""
    __tablename__ = "export_contabil_lote"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    numero: Mapped[int] = mapped_column(Integer, nullable=False)
    periodo_inicio: Mapped[date | None] = mapped_column(Date, nullable=True)
    periodo_fim: Mapped[date | None] = mapped_column(Date, nullable=True)
    formato_versao: Mapped[str] = mapped_column(String(20), nullable=False, default="neutro-csv-v1")
    qtd_eventos: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    hash_conteudo: Mapped[str | None] = mapped_column(String(64), nullable=True)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    gerado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ExportContabilEvento(Base):
    """Evento contábil vinculado a um lote — o "pertence a exatamente um lote"
    é a unique `(tenant_id, tipo_evento, id_origem)`: um mesmo evento do
    domínio (débito empenhado, liquidação, pagamento, estorno, cancelamento)
    entra em um único lote, para sempre. `id_origem` referencia a linha real
    que originou o evento (ver `services/pagamentos_contabil.py`).

    `snapshot` (migration 0104, FIX WAVE — Critical do review final de C2)
    é o dict COMPLETO da linha do CSV, gravado no momento da geração do lote
    (`gerar_lote`). Antes dele, `reconstruir_csv` reidratava do domínio
    ATUAL (`_reidratar`) — uma edição legítima e posterior de cadastro (PUT
    fornecedor/fonte/conta, ou `atualizar_debito` mudando valor/numero_ne
    enquanto o débito está em RASCUNHO) alterava o valor recalculado e
    quebrava a conferência de hash, devolvendo 500 "Corrupção detectada"
    PERMANENTE para um lote que nunca foi corrompido de verdade. Com o
    snapshot, `reconstruir_csv` monta EXCLUSIVAMENTE dele — o hash confere
    porque a reconstrução é, por construção, sempre a mesma; as funções
    `_montar_de_historico`/`_montar_de_movimentacao` continuam existindo,
    mas só são usadas na geração, nunca mais na reconstrução."""
    __tablename__ = "export_contabil_evento"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_lote: Mapped[int] = mapped_column(ForeignKey("pagamentos.export_contabil_lote.id"), nullable=False)
    tipo_evento: Mapped[str] = mapped_column(String(30), nullable=False)
    id_origem: Mapped[int] = mapped_column(Integer, nullable=False)
    ocorrido_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)


class SistemaIntegrado(Base):
    """Credencial de um sistema externo M2M (C2.3) — chave `<prefixo>.<segredo>`
    enviada no header `X-Api-Key`. `prefixo` é único GLOBAL (cross-tenant): é o
    índice de busca da autenticação, procurado ANTES de o tenant ser conhecido
    — não dá pra escopar essa busca por tenant porque o tenant só se descobre
    DEPOIS de achar a linha. `hash_chave` é bcrypt do segredo (mesmo custo de
    `auth/password.py::hash_password`), nunca o segredo em claro. Ver
    `auth/sistema_integrado.py::get_current_sistema_integrado`."""
    __tablename__ = "sistema_integrado"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    nome: Mapped[str] = mapped_column(String(120), nullable=False)
    prefixo: Mapped[str] = mapped_column(String(12), nullable=False)
    hash_chave: Mapped[str] = mapped_column(String(100), nullable=False)
    escopo_leitura: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    escopo_escrita: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ativo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    revogado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    id_usuario_criador: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)


class Idempotencia(Base):
    """Registro de idempotência por chamada M2M (C2.3) — `(tenant_id, id_sistema,
    chave)` único: a mesma chave de idempotência do mesmo sistema integrado, no
    mesmo tenant, não reexecuta a operação; devolve `status_code`/`corpo_resposta`
    gravados na primeira vez. `hash_payload` permite detectar reuso da mesma
    chave com um payload diferente (uso incorreto pelo integrador).

    `status_code`/`corpo_resposta` são NULLABLE (migration 0103) — não porque a
    resposta seja opcional, mas porque `services/pagamentos_idempotencia.py`
    insere a linha ANTES de rodar a operação real (placeholder, protegido pelo
    unique) para que duas requisições concorrentes com a MESMA chave colidam
    no INSERT em vez de duplicar a execução. Uma linha com as duas colunas
    NULL significa "em processamento" (ou processo morto no meio do caminho);
    ver a docstring de `executar_idempotente`."""
    __tablename__ = "idempotencia"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_sistema: Mapped[int] = mapped_column(
        ForeignKey("pagamentos.sistema_integrado.id"), nullable=False)
    chave: Mapped[str] = mapped_column(String(64), nullable=False)
    hash_payload: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    corpo_resposta: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class Conciliacao(Base):
    """Correspondência entre um lançamento do extrato e a movimentação da conta
    (RF-EXT-04/05). Uma VIGENTE por lançamento e uma por movimentação (RN-14).

    Conciliação desfeita não é apagada: fica com `excluido=True` e os três
    campos `desfeita_*` (migration 0133). TODA consulta que pergunta "está
    conciliado?" tem de filtrar `excluido.is_(False)` — sem isso uma baixa
    desfeita continua contando no saldo conciliado e bloqueando nova baixa."""
    __tablename__ = "conciliacao"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_lancamento: Mapped[int] = mapped_column(
        ForeignKey("pagamentos.lancamento_extrato.id"), nullable=False)
    id_movimentacao: Mapped[int | None] = mapped_column(
        ForeignKey("pagamentos.movimentacao_conta.id"), nullable=True)
    id_parcela: Mapped[int | None] = mapped_column(ForeignKey("pagamentos.parcela.id"), nullable=True)
    tipo_correspondencia: Mapped[str] = mapped_column(String(15), nullable=False)
    id_usuario: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    desfeita_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    id_usuario_desfez: Mapped[int | None] = mapped_column(
        ForeignKey("utils.usuario.id"), nullable=True)
    motivo_desfeita: Mapped[str | None] = mapped_column(String(255), nullable=True)


class PosicaoCronologica(Base):
    """Uma linha por débito em fila cronológica (F3, spec §4.3) — unique
    `(tenant_id, id_debito)`. `situacao` espelha `debito.situacao_fila`; a
    chave de ordenação da fila é `(id_unidade, id_fonte_recursos, categoria,
    exercicio, marco_em)`, coberta por `ix_posicao_cronologica_fila`
    (migration 0107)."""
    __tablename__ = "posicao_cronologica"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    id_unidade: Mapped[int] = mapped_column(ForeignKey("utils.unidade_trabalho.id"), nullable=False)
    id_fonte_recursos: Mapped[int] = mapped_column(ForeignKey("pagamentos.fonte_recursos.id"), nullable=False)
    categoria: Mapped[str] = mapped_column(String(20), nullable=False)
    exercicio: Mapped[int] = mapped_column(Integer, nullable=False)
    marco_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    situacao: Mapped[str] = mapped_column(String(30), nullable=False)
    motivo_bloqueio: Mapped[str | None] = mapped_column(String(255), nullable=True)
    previsao_pagamento: Mapped[date | None] = mapped_column(Date, nullable=True)
    registrado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ExcecaoCronologica(Base):
    """Furo de ordem cronológica autorizado (LRF/lei de licitações),
    append-only — não há UPDATE nem DELETE previstos para o domínio
    (migration 0107)."""
    __tablename__ = "excecao_cronologica"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    justificativa: Mapped[str] = mapped_column(Text, nullable=False)
    fundamento: Mapped[str] = mapped_column(String(255), nullable=False)
    id_autoridade: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    data_autorizacao: Mapped[date] = mapped_column(Date, nullable=False)
    id_usuario_registro: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    documentos: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)


class LotePagamento(Base):
    """Artefato da EXECUÇÃO (F4, spec §4.3) — que parcelas foram ao banco
    juntas, numa conta pagadora só. Não confundir com `OrdemPagamento`, que é
    o artefato da AUTORIZAÇÃO (quem ordenou, que saldo reservou) e não é
    reaproveitado aqui. Máquina de estados: RASCUNHO -> PROGRAMADO -> ENVIADO
    -> PROCESSADO, com CANCELADO alcançável de RASCUNHO/PROGRAMADO (não de
    ENVIADO — depois de enviado ao banco só se resolve por retorno)."""
    __tablename__ = "lote_pagamento"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    numero: Mapped[str] = mapped_column(String(20), nullable=False)
    id_conta_pagadora: Mapped[int] = mapped_column(ForeignKey("pagamentos.conta_bancaria.id"), nullable=False)
    situacao: Mapped[str] = mapped_column(String(20), nullable=False, default="RASCUNHO")
    data_programada: Mapped[date | None] = mapped_column(Date, nullable=True)
    valor_total: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False, default=0)
    id_anexo_comprovante: Mapped[int | None] = mapped_column(
        ForeignKey("protocolos.anexo.id"), nullable=True)
    id_usuario: Mapped[int] = mapped_column(ForeignKey("utils.usuario.id"), nullable=False)
    id_usuario_envio: Mapped[int | None] = mapped_column(ForeignKey("utils.usuario.id"), nullable=True)
    enviado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    processado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class LotePagamentoParcela(Base):
    """Vínculo parcela<->lote (F4). `situacao` própria (PENDENTE/PAGA/FALHOU) —
    independente de `Parcela.status`. Uma parcela só pode ter uma linha ativa
    por vez (`UNIQUE (tenant_id, id_parcela) WHERE situacao <> 'FALHOU'`,
    migration 0121): falha libera a parcela para reentrar num lote novo, mas a
    linha falha permanece, imutável, como registro daquela tentativa."""
    __tablename__ = "lote_pagamento_parcela"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_lote: Mapped[int] = mapped_column(ForeignKey("pagamentos.lote_pagamento.id"), nullable=False)
    id_parcela: Mapped[int] = mapped_column(ForeignKey("pagamentos.parcela.id"), nullable=False)
    situacao: Mapped[str] = mapped_column(String(20), nullable=False, default="PENDENTE")
    motivo_falha: Mapped[str | None] = mapped_column(String(255), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Retencao(Base):
    """Retenção tributária sobre um débito (IRRF/INSS/ISS/PIS_COFINS_CSLL/
    OUTRAS, F4, spec §4.3). `Debito.valor_liquido` é sempre DERIVADO daqui
    (`valor_total - soma(valor) das não excluídas`) — nunca uma coluna. CRUD
    travado enquanto o débito tiver parcela em lote ativo (RASCUNHO/
    PROGRAMADO/ENVIADO) — ver `pagamentos_retencoes.py`."""
    __tablename__ = "retencao"
    __table_args__ = {"schema": "pagamentos"}
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey("aprimora_py.tenant.id"), nullable=False)
    id_debito: Mapped[int] = mapped_column(ForeignKey("pagamentos.debito.id"), nullable=False)
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    descricao: Mapped[str | None] = mapped_column(String(150), nullable=True)
    base_calculo: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    aliquota: Mapped[Decimal | None] = mapped_column(Numeric(6, 3), nullable=True)
    valor: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    recolhido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    data_recolhimento: Mapped[date | None] = mapped_column(Date, nullable=True)
    documento_recolhimento: Mapped[str | None] = mapped_column(String(50), nullable=True)
    criado_em: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    atualizado_em: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    excluido: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
