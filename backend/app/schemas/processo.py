from datetime import date, datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .marcador import MarcadorMini


class ProcessoCreate(BaseModel):
    id_assunto: int
    id_manifestante: int
    id_unidade_proprietaria: int
    observacao: str | None = Field(default=None, max_length=10000)
    corpo: str | None = Field(default=None, max_length=50000)
    numero_origem: str | None = None
    # `publico` é entrada legada; `nivel_sigilo` (ostensivo|interno|restrito) tem
    # precedência quando != ostensivo. Sigilo legal (reservado+) só via
    # endpoint de classificação, que captura o TCI.
    publico: bool = True
    nivel_sigilo: str = "ostensivo"
    # SI-64 — hipótese legal do restrito (vazio = a padrão, LAI art. 31).
    hipotese_legal: str | None = Field(default=None, max_length=2000)
    externo: bool = False
    virtual: bool = True
    # Só "interno"/"email" aqui — "balcao" e "portal" são setados pelos
    # fluxos dedicados (protocolo de balcão, portal do cidadão); "api" é
    # programático. Ver `CanalEntrada` em schemas/protocolo.py para o
    # domínio completo da coluna.
    canal_entrada: Literal["interno", "email"] = "interno"
    # E3 (benchmark SUiTE) — processo nasce sem número, situacao='rascunho'.
    # Emitido no primeiro encaminhar(). Exige os mesmos campos obrigatórios
    # de hoje (assunto/manifestante/unidade) — só o número falta.
    rascunho: bool = False
    # SI-97 — abre em RESPOSTA a um ofício circular: id da linha da unidade
    # na circular (`processo_corresponsavel`). O processo nasce nessa unidade.
    id_circular_resposta: int | None = None


class RascunhoUpdate(BaseModel):
    """Edição do rascunho (SI-16): os mesmos campos do formulário de abertura.

    Edição completa, não parcial — a tela manda o formulário inteiro, como na
    abertura. Situação, número, autor e tenant ficam de fora: são do servidor.
    Rascunho só nasce pela tela de abertura (o balcão e o portal não usam), por
    isso o canal fica no mesmo domínio de `ProcessoCreate`.
    """

    id_assunto: int
    id_manifestante: int
    id_unidade_proprietaria: int
    observacao: str | None = Field(default=None, max_length=10000)
    corpo: str | None = Field(default=None, max_length=50000)
    numero_origem: str | None = None
    publico: bool = True
    nivel_sigilo: str = "ostensivo"
    # SI-64 — hipótese legal do restrito (vazio = a padrão, LAI art. 31).
    hipotese_legal: str | None = Field(default=None, max_length=2000)
    externo: bool = False
    canal_entrada: Literal["interno", "email"] = "interno"


class ClassificarSigiloRequest(BaseModel):
    """Classifica/reclassifica o sigilo de um processo (LAI).

    Graus de sigilo legal (reservado/secreto/ultrassecreto) exigem
    `fundamento_legal` + `autoridade`; `prazo_anos` default = máximo legal.
    """

    nivel: str = Field(..., description="ostensivo|interno|reservado|secreto|ultrassecreto")
    fundamento_legal: str | None = Field(default=None, max_length=2000)
    autoridade: str | None = Field(default=None, max_length=300)
    prazo_anos: int | None = Field(default=None, ge=1, le=25)


class EncaminharRequest(BaseModel):
    id_unidade_destino: int
    id_prioridade: int
    quantidade_folhas: int = Field(default=0, ge=0)
    data_prazo: date | None = None
    despacho: str | None = Field(default=None, max_length=10000)
    # Strict workflow override: super-usuário pode quebrar o trilho do
    # workflow informando motivo. Será auditado.
    override_motivo: str | None = Field(default=None, max_length=500)
    # SI-96 — "Com cópia para": unidades que passam a acompanhar (só leitura).
    ids_unidades_copia: list[int] = Field(default_factory=list, max_length=20)


class RecusarEncaminhamentoRequest(BaseModel):
    """Recusa pelo destino. Motivo obrigatório: é o que a origem lê para
    decidir para onde mandar em seguida, e campo opcional vira campo vazio."""

    motivo: str = Field(min_length=5, max_length=2000)

    @field_validator("motivo")
    @classmethod
    def _motivo_nao_e_so_espaco(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 5:
            raise ValueError("Informe o motivo da recusa (mínimo de 5 caracteres).")
        return v


class DesarquivarRequest(BaseModel):
    """SI-60 (RF-01) — reabrir processo arquivado. Justificativa obrigatória:
    é ela que o histórico mostra ao lado do arquivamento que foi desfeito."""

    justificativa: str = Field(min_length=5, max_length=2000)

    @field_validator("justificativa")
    @classmethod
    def _justificativa_nao_e_so_espaco(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 5:
            raise ValueError(
                "Informe a justificativa do desarquivamento (mínimo de 5 caracteres)."
            )
        return v


class CancelarRecebimentoRequest(BaseModel):
    """SI-61 (RF-02) — desfazer um recebimento feito por engano. Justificativa
    obrigatória: é o que a unidade de origem lê para entender por que o
    processo voltou a ficar em trânsito."""

    justificativa: str = Field(min_length=5, max_length=2000)

    @field_validator("justificativa")
    @classmethod
    def _justificativa_nao_e_so_espaco(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 5:
            raise ValueError(
                "Informe a justificativa do cancelamento (mínimo de 5 caracteres)."
            )
        return v


class CancelarEncaminhamentoRequest(BaseModel):
    despacho: str | None = Field(default=None, max_length=2000)
    override_motivo: str | None = Field(default=None, max_length=500)


class PrioridadeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    prioridade: str
    fator: int
    cor: str


class ProcessoListItem(BaseModel):
    """Visão para listagem — campos enriquecidos com nomes via JOIN."""
    id: int
    # E3 — None enquanto situacao='rascunho' (numerado só no primeiro
    # encaminhar()).
    numero_processo: str | None
    nup: str | None = None  # Fase P2 — NUP federal (preenchido só se tenant tem flag)
    numero_origem: str | None
    situacao: str = "protocolado"
    data_hora_abertura: datetime
    # Desde quando o processo está no estado em que está: a data da ÚLTIMA
    # movimentação (abertura, encaminhamento, recebimento, arquivamento), ou a
    # de abertura quando não há nenhuma. É o "tempo na caixa" da listagem.
    # Opcional só para schema montado à mão (teste, fixture); a listagem
    # sempre preenche.
    parado_desde: datetime | None = None
    # O prazo que decide o destaque da linha na caixa de trabalho
    # (`services/prazos.py::prazo_da_caixa`): o do encaminhamento vigente ou,
    # sem ele, o do serviço. A LISTAGEM preenche; o detalhe deixa o default e
    # expõe o bloco `prazo`, mais completo.
    prazo_caixa_status: Literal["sem_prazo", "dentro_do_prazo", "vencendo", "atrasado"] = (
        "sem_prazo"
    )
    prazo_caixa_vence_em: datetime | None = None
    prazo_caixa_origem: Literal["encaminhamento", "servico"] | None = None
    # SI-60 — há arquivamento EM VIGOR (`processos.condicao_arquivado`). A tela
    # decidia isso procurando "ARQUIVAMENTO" na linha do tempo, o que deixou de
    # servir quando o processo passou a poder ser desarquivado: o arquivamento
    # antigo continua no histórico.
    arquivado: bool = False
    ativo: bool
    publico: bool
    nivel_sigilo: str = "ostensivo"
    externo: bool
    canal_entrada: str | None = None

    assunto: str | None
    tipo_processo: str | None
    manifestante: str | None
    manifestante_cpf_cnpj: str | None
    unidade_proprietaria: str | None
    local_atual: str | None

    # F2 — responsável-pessoa. `None` NÃO é ausência de dado: é o estado
    # "pendente de designação", que a tela mostra como tal. Default nos dois
    # para não quebrar quem monta o schema à mão (testes, fixtures), já que o
    # valor correto nesse caso é justamente "sem responsável".
    id_usuario_responsavel: int | None = None
    responsavel: str | None = None

    # F5 — acompanhamento pessoal e classificação, ambos independentes de
    # unidade/responsável. Default `False`/`[]` pelo mesmo motivo do bloco
    # acima: schema montado à mão (teste, fixture) sem favorito é o normal.
    favorito: bool = False
    # SI-96 — o processo está em cópia para quem consulta (pessoa ou lotação):
    # só acompanha; selo na lista e no detalhe.
    em_copia: bool = False
    marcadores: list[MarcadorMini] = Field(default_factory=list)


class EscopoProcesso(str, Enum):
    """Recorte da lista por responsabilidade. Ausente = sem recorte (tudo).

    `unidade` e `unidade_e_subordinadas` recortam pelo LOCAL ATUAL do processo,
    não pela unidade proprietária: o que interessa a quem opera é o que está na
    sua mesa agora, não o que nasceu ali e já saiu.
    """

    meus = "meus"
    unidade = "unidade"
    unidade_e_subordinadas = "unidade_e_subordinadas"


class OrdemProcesso(str, Enum):
    """Ordenação da listagem.

    `recentes` é o comportamento de sempre (abertura, do mais novo). `parados`
    põe no topo o que está há mais tempo sem movimentação — é a ordem de uma
    caixa de trabalho, onde o que importa é o que está esperando há mais tempo.
    """

    recentes = "recentes"
    parados = "parados"


class OrdenarProcesso(str, Enum):
    """SI-19 — coluna pela qual a listagem ordena (clique no título da
    coluna). Lista fechada de propósito: o valor vira ORDER BY, e campo livre
    vindo da URL não pode chegar ao SQL. Com `ordenar`, `ordem` é ignorada.
    """

    numero = "numero"
    abertura = "abertura"
    manifestante = "manifestante"
    assunto = "assunto"
    local_atual = "local_atual"
    responsavel = "responsavel"
    parado = "parado"


class CaixaProcesso(str, Enum):
    """Caixa de trabalho — o recorte "o que está comigo e em que estado".

    Diferente de `EscopoProcesso`, que só diz DE QUEM é o processo: a caixa
    cruza posse com o estado da tramitação. As cinco primeiras são da UNIDADE
    de lotação principal de quem consulta; as duas de assinatura são da PESSOA.

    As definições moram em `services/processos.py::_predicado_caixa`, e são
    disjuntas onde o operador espera que sejam: um processo encaminhado e ainda
    não recebido está na SAÍDA da origem e na ENTRADA do destino, e sai da
    ANÁLISE da origem — embora `id_local_atual` continue apontando para ela
    até o recebimento.

    `recusados` (migration 0135) é da unidade de ORIGEM: processos cujo último
    encaminhamento foi recusado pelo destino. Reencaminhar tira o processo de
    lá. Sobrepõe-se à análise de propósito, como `externos`: o processo
    recusado está na mesa da origem, e é um subconjunto que pede decisão.
    """

    entrada = "entrada"
    saida = "saida"
    analise = "analise"
    externos = "externos"
    aguardando_assinatura = "aguardando_assinatura"
    enviado_para_assinatura = "enviado_para_assinatura"
    arquivados = "arquivados"
    recusados = "recusados"
    # SI-97 — circulares para a unidade dar ciência (`services/circular.py`).
    ciencia = "ciencia"


class CaixasContagem(BaseModel):
    """Quantos processos em cada caixa — uma chave por `CaixaProcesso`."""

    entrada: int = 0
    saida: int = 0
    analise: int = 0
    externos: int = 0
    aguardando_assinatura: int = 0
    enviado_para_assinatura: int = 0
    arquivados: int = 0
    recusados: int = 0
    ciencia: int = 0


class PrazosDaUnidade(BaseModel):
    """Processos na mesa da unidade (a caixa Análise), pelo prazo que vale para
    cada um (`prazos.prazo_da_caixa`)."""

    vencidos: int = 0
    vencendo: int = 0
    no_prazo: int = 0
    sem_prazo: int = 0


class AguardandoRetorno(BaseModel):
    """O que a unidade enviou e o destino ainda não recebeu (a caixa Saída)."""

    total: int = 0
    atrasados: int = 0


class PainelUnidade(BaseModel):
    """Os números do painel de controle de quem consulta, numa chamada só.

    Tudo é recortado como as caixas: unidade de lotação principal, sigilo de
    quem consulta, sem rascunho. Cada número tem a caixa (ou a caixa + um
    recorte) que o lista, para o painel levar a ela com um clique.
    """

    caixas: CaixasContagem
    atribuidos_a_mim: int = 0
    sem_responsavel: int = 0
    prazos: PrazosDaUnidade
    aguardando_retorno: AguardandoRetorno


class CotaAnexacaoOut(BaseModel):
    """F6 — orçamento de anexação do processo, mostrado ANTES de tentar
    anexar (barra de progresso), não só quando o upload já falhou."""

    usado_bytes: int
    limite_bytes: int
    nivel_sigilo: str


class DestinosPermitidosOut(BaseModel):
    """F3 — unidades que o workflow ativo permite como próximo destino.

    `restrito=False` é o comportamento de hoje (nenhuma restrição — a tela
    oferece todas as unidades); `ids_unidade=None` só ocorre junto disso.
    """

    restrito: bool
    ids_unidade: list[int] | None = None
    motivo: str | None = None


class ArquivarRequest(BaseModel):
    """F4 — encerramento do processo por arquivamento.

    `motivo` é obrigatório pelo mesmo princípio de `apensamento.motivo`: ato que
    encerra o processo tem de dizer por quê, e campo opcional vira campo vazio.

    `observacao` não é coluna de `protocolos.arquivamento` — vira um `Despacho`
    ligado à movimentação, que é o mecanismo que a linha do tempo já renderiza.
    Criar coluna nova para texto livre duplicaria o que existe.

    Os campos de endereçamento físico (`local`, `estante`, `prateleira`,
    `caixa`, `pasta`) são colunas da tabela legada e ficam opcionais: processo
    virtual não tem prateleira.
    """

    motivo: str = Field(min_length=3, max_length=255)
    observacao: str | None = Field(default=None, max_length=10000)
    local: str | None = Field(default=None, max_length=255)
    estante: str | None = Field(default=None, max_length=255)
    prateleira: str | None = Field(default=None, max_length=255)
    caixa: str | None = Field(default=None, max_length=255)
    pasta: str | None = Field(default=None, max_length=255)
    permanente: bool = False
    # Workflow strict: arquivar fora de estado final é bloqueado; super-usuário
    # passa informando motivo, que é auditado. Mesmo contrato de `encaminhar`.
    override_motivo: str | None = Field(default=None, max_length=500)


class AtribuirResponsavelRequest(BaseModel):
    """`id_usuario=None` desatribui — volta ao estado pendente de designação."""

    id_usuario: int | None = None


AcaoDoLote = Literal["receber", "encaminhar", "atribuir_responsavel", "arquivar"]

# Teto de um lote. Cada processo é um ato completo (workflow, auditoria,
# notificação); acima disso a requisição fica longa demais para a tela esperar.
MAXIMO_DO_LOTE = 100


class LoteRequest(BaseModel):
    """A mesma ação sobre vários processos (`services/processos_lote.py`).
    Cada ação traz o seu corpo — o mesmo da rota individual — e só ele."""

    ids: list[int] = Field(min_length=1, max_length=MAXIMO_DO_LOTE)
    acao: AcaoDoLote
    encaminhar: EncaminharRequest | None = None
    arquivar: ArquivarRequest | None = None
    responsavel: AtribuirResponsavelRequest | None = None

    @model_validator(mode="after")
    def _corpo_da_acao(self) -> "LoteRequest":
        exigido = {
            "encaminhar": self.encaminhar,
            "arquivar": self.arquivar,
            "atribuir_responsavel": self.responsavel,
        }
        if self.acao in exigido and exigido[self.acao] is None:
            campo = "responsavel" if self.acao == "atribuir_responsavel" else self.acao
            raise ValueError(f"A ação '{self.acao}' exige o campo '{campo}'.")
        if len(set(self.ids)) != len(self.ids):
            raise ValueError("A seleção tem processos repetidos.")
        return self


class ItemDoLote(BaseModel):
    id: int
    ok: bool
    erro: str | None = None


class LoteResultado(BaseModel):
    """Um item por processo pedido, na ordem do pedido."""

    itens: list[ItemDoLote]
    concluidos: int
    falhas: int


class DocumentoObrigatorioPendente(BaseModel):
    """SI-65 — tipo de anexo que o assunto exige e o processo ainda não tem."""

    id_tipo_anexo: int
    tipo_anexo: str | None = None


class AnexoNoProcesso(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int  # id do Anexo (file row)
    id_anexo_processo: int | None = None  # id do join AnexoProcesso (pra desentranhar)
    descricao: str | None
    publico: bool
    qtd_paginas: int | None
    e_doc: str | None
    tipo_anexo: str | None = None
    ordem: int | None = None
    # F8 (benchmark SUiTE) — posição no processo, pra citar "fls. 70" sem
    # gerar o PDF completo antes. `documento_numero` é a posição sequencial
    # entre TODOS os anexos (PDF ou não); `pagina_processo` é a página final
    # cumulativa (capa + anexos PDF anteriores + este) — só definida para
    # anexo PDF com `qtd_paginas` conhecido, porque é estimativa sobre esse
    # cache, não uma releitura do arquivo a cada listagem.
    documento_numero: int | None = None
    pagina_processo: int | None = None
    # SI-62: documento que este arquivo acompanha (anexos do despacho).
    id_anexo_principal: int | None = None
    # SI-72 (RF-04 V1) — versões. A versão substituída CONTINUA na lista, com
    # o mesmo número e as mesmas folhas (folha não se renumera); a tela a
    # recolhe sob a vigente. `id_anexo_substituto` = quem a substituiu
    # (None = vigente). `aceita_nova_versao` = regras do documento; o estado
    # do processo (arquivado, inativo) a tela já conhece pelo próprio processo.
    versao: int = 1
    id_anexo_anterior: int | None = None
    id_anexo_substituto: int | None = None
    motivo_versao: str | None = None
    aceita_nova_versao: bool = False
    # Gerado por minuta ("Redigir documento"): a versão nova redigida já nasce
    # com o texto dele.
    redigido: bool = False
    # SI-73 (RF-04 V2): a avaliação mais recente DESTA versão — `aguardando`,
    # `aprovado`, `devolvido` — ou None se nunca foi pedida. Versão nova nasce
    # sem avaliação: a aprovação da anterior não passa adiante.
    avaliacao: str | None = None


class EncaminhamentoOut(BaseModel):
    id: int
    unidade_origem: str | None
    unidade_destino: str
    prioridade: str | None
    quantidade_folhas: int
    data_prazo: date | None
    recebido: bool
    data_hora_recebimento: datetime | None
    cancelado: bool
    recusado: bool = False
    data_hora_recusa: datetime | None = None
    motivo_recusa: str | None = None


class AnexoDoDespacho(BaseModel):
    """Arquivo que acompanha o despacho (filho do PDF assinado, SI-62)."""
    id: int
    descricao: str | None


class DespachoOut(BaseModel):
    id: int
    despacho: str
    usuario: str | None
    # SI-62: PDF assinado do despacho avulso; nulo nos despachos que vêm
    # junto de encaminhar, recusar, cancelar ou arquivar.
    id_anexo: int | None = None
    # Os arquivos enviados junto (filhos do PDF), não assinados.
    anexos: list[AnexoDoDespacho] = []


class PermanenciaNo(BaseModel):
    """Quanto tempo o processo ficou NESTE nó da linha do tempo.

    `natureza` separa fila de trabalho: `espera` é o processo encaminhado
    aguardando alguém receber, `analise` é o processo nas mãos de alguém,
    `encerrado` é o trecho posterior ao arquivamento — que não é nenhum dos
    dois e não entra no total ativo. A regra vive em `services/permanencia.py`.

    Segundos, e não `timedelta`: Pydantic serializa `timedelta` como duração
    ISO-8601 (`P1DT2H`), que o front teria de reparsear para formatar.
    """

    segundos: int
    natureza: Literal["espera", "analise", "encerrado"]
    # `aberto` = não há nó posterior; este tempo ainda está correndo.
    aberto: bool


class PermanenciaProcesso(BaseModel):
    """O agregado do processo. Sempre presente, como `prazo`."""

    # Espera + análise. NÃO é abertura->agora: ver `PermanenciaNo.natureza`.
    total_ativo_segundos: int
    espera_segundos: int
    analise_segundos: int
    tramitacoes: int
    em_curso: bool


class MovimentacaoItem(BaseModel):
    """Item da timeline — agrega acao + despacho + encaminhamento opcionais."""
    id: int
    data_hora_movimentacao: datetime
    acao_flag: str
    acao: str
    status_acao: str
    status_movimentacao: str
    unidade_responsavel: str | None
    usuario: str | None
    despacho: DespachoOut | None = None
    encaminhamento: EncaminhamentoOut | None = None
    permanencia: PermanenciaNo


class PrazoInfo(BaseModel):
    """Bloco de prazo no detalhe do processo (admin). PR 5b.

    `status` reflete o cálculo end-to-end do processo a partir de
    `prazo_servico_dias_snapshot` (congelado na abertura). Cidadão recebe
    versão reduzida em `PrazoCidadao` (schemas/cidadao.py).
    """

    status: Literal[
        "sem_prazo",
        "dentro_do_prazo",
        "vencendo",
        "atrasado",
        "concluido_no_prazo",
        "concluido_atrasado",
    ]
    prazo_servico_dias_snapshot: int | None
    prazo_previsto_em: datetime | None
    dias_restantes: int | None  # >0 quando há folga; None se sem_prazo/atrasado
    dias_atraso: int | None  # >0 quando em atraso; None se não atrasado
    concluido_em: datetime | None
    origem: Literal["servico"] | None  # None quando status='sem_prazo'


class ProcessoDetail(ProcessoListItem):
    # SI-16 — os ids do que o formulário de abertura escolhe, para a edição do
    # rascunho se pré-preencher. Os nomes já vêm de `ProcessoListItem`.
    id_assunto: int | None = None
    id_tipo_processo: int | None = None
    id_manifestante: int | None = None
    id_unidade_proprietaria: int | None = None
    observacao: str | None
    corpo: str | None
    virtual: bool
    migrado: bool
    id_processo_pai: int | None

    # Sigilo gradual — TCI (preenchido só para graus de sigilo legal).
    sigilo_fundamento_legal: str | None = None
    sigilo_autoridade: str | None = None
    sigilo_prazo_anos: int | None = None
    sigilo_data_classificacao: datetime | None = None
    sigilo_data_desclassificacao: date | None = None

    movimentacoes: list[MovimentacaoItem]
    anexos: list[AnexoNoProcesso]

    # PR 5b — bloco de prazo end-to-end (sempre presente; status='sem_prazo'
    # em processos legados ou sem prazo definido no serviço).
    prazo: PrazoInfo

    # F1 — permanência agregada. Sempre presente; zerada em processo sem
    # movimentação (que não existe no fluxo normal, mas existe em base migrada).
    permanencia: PermanenciaProcesso

    # F6 — orçamento de anexação, sempre presente.
    cota_anexacao: CotaAnexacaoOut

    # SI-65 — documentos que o assunto exige e ainda não foram anexados. É
    # aviso, não barreira: a abertura não tem campo de anexo, e os documentos
    # chegam depois. Lista vazia = nada a cobrar (ou o assunto não exige nada).
    documentos_obrigatorios_pendentes: list[DocumentoObrigatorioPendente] = Field(
        default_factory=list
    )

    # O que QUEM CONSULTA pode decidir sobre o encaminhamento pendente
    # (`acoes_processo.pode_decidir_encaminhamento`, a mesma regra dos atos).
    # `None` quando não há pendente ou o detalhe foi montado sem usuário — a
    # tela então não restringe, e o servidor continua sendo a barreira.
    pode_receber_encaminhamento: bool | None = None
    pode_cancelar_encaminhamento: bool | None = None
    # SI-61 — o último recebimento pode ser desfeito por quem consulta?
    # `None` = não há recebimento a cancelar (nunca recebido, em trânsito,
    # arquivado) ou detalhe sem usuário. `False` vem com o motivo, que a tela
    # mostra em vez de um botão cinza sem explicação. A permissão específica
    # (`processo_cancelar_recebimento`) a tela confere à parte, por `can`.
    pode_cancelar_recebimento: bool | None = None
    motivo_cancelar_recebimento: str | None = None
