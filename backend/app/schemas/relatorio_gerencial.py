"""Página gerencial de relatórios (SI-34) — uma tela, cinco seções.

Cada seção conta pela SUA data (decisão de 2026-11-11): entrada pela
abertura, saída pelo arquivamento, gargalos pela chegada na unidade,
assinaturas pelo pedido. "Andamento" é a situação de HOJE e não usa período.
Um seletor único de data no topo faria a saída contar "abertos em outubro que
um dia foram arquivados" — número plausível que responde outra pergunta.
"""
from datetime import date
from typing import Literal

from pydantic import BaseModel

from .relatorio_assinaturas import AssinaturasTotais


class CanalContagem(BaseModel):
    canal: str | None  # None = não informado (processos anteriores ao campo)
    rotulo: str
    count: int


class SecaoEntrada(BaseModel):
    abertos: int
    por_canal: list[CanalContagem]


class SecaoPrazos(BaseModel):
    """Prazo do SERVIÇO (`prazos.calcular_prazo`): abertura + N dias corridos.

    Só processos com prazo entram nas contas de prazo; os `*_sem_prazo` dizem
    quantos ficaram de fora, para um "95% no prazo" não esconder que fala de
    um quinto dos processos.
    """
    # Arquivados no período (pela data de arquivamento).
    concluidos_no_prazo: int
    concluidos_atrasados: int
    concluidos_sem_prazo: int
    # Não arquivados, hoje (sem período).
    dentro_do_prazo: int
    vencendo: int
    atrasados: int
    em_aberto_sem_prazo: int


class PontoTendencia(BaseModel):
    inicio: date  # segunda-feira da semana, ou dia 1 do mês (dia local)
    abertos: int
    arquivados: int


class SecaoTendencia(BaseModel):
    granularidade: Literal["semana", "mes"]
    # O período do gráfico: o do filtro, ou as últimas 12 semanas sem filtro.
    desde: date
    ate: date
    pontos: list[PontoTendencia]


class SecaoDocumentacao(BaseModel):
    """Cada número é o total de uma visão de `relatorios_documentacao`."""
    # Abertos no período cujo serviço exige documentos; situação de hoje.
    pendentes: int
    parciais: int
    completos: int
    # Abertos no período sem documento exigido (fora da conta acima).
    sem_documentos_exigidos: int
    # Processos com pedido de complementação feito no período (data do pedido).
    complementacao_pedida: int
    # Processos com pedido aguardando o cidadão hoje (sem período).
    aguardando_cidadao: int
    # Processos com pedido respondido no período (data da resposta).
    complementacao_respondida: int
    # Do pedido à resposta, por pedido respondido no período.
    dias_medio_resposta: float | None


class SecaoAndamento(BaseModel):
    em_andamento: int
    em_transito: int
    parados: int
    dias_parado: int


class SecaoSaida(BaseModel):
    arquivados: int
    # Da abertura ao arquivamento, só dos arquivados no período.
    dias_medio_ate_arquivar: float | None


class GargaloUnidade(BaseModel):
    id_unidade: int | None
    unidade: str | None
    # Entradas na unidade no período: abertura (na unidade dona) ou recebimento
    # — as estadias da tramitação. Envio pendente ou recusado não entra.
    chegadas: int
    com_prazo: int
    atrasos: int  # das entradas com prazo, quantas saíram (ou seguem) após o fim do dia
    dias_medio: float | None  # permanência média das estadias já encerradas


class SecaoGargalos(BaseModel):
    unidades: list[GargaloUnidade]
    # A base é o relatório de tramitação, que tem teto de processos.
    cortado: bool


class AvaliadorContagem(BaseModel):
    id_usuario: int
    nome: str | None
    pendentes: int  # hoje
    concluidos: int  # pedidos concluídos no período


class SecaoAvaliacao(BaseModel):
    """Avaliação de documentos (RF-04, SI-81). Cada número pela sua data
    (decisão de 2026-12-02), como o resto da página: a fila é a de HOJE e
    bate com a caixa "Para avaliar"; o que foi decidido conta pela decisão."""
    # Hoje, sem período.
    pendentes: int  # pedidos com documento aguardando decisão
    prazo_vencido: int  # dos pendentes, prazo antes de hoje
    devolvidos_sem_correcao: int  # documentos devolvidos ainda não reenviados
    # No período.
    concluidos: int  # pedidos concluídos (data de conclusão)
    documentos_decididos: int  # pela data da decisão
    documentos_devolvidos: int
    taxa_devolucao: float | None  # % devolvidos ÷ decididos; None sem decisão
    # Por DOCUMENTO decidido: da entrada no pedido (ou do reenvio) à decisão.
    minutos_medio_decisao: float | None
    por_avaliador: list[AvaliadorContagem]


class GerencialResposta(BaseModel):
    descricao_filtros: list[str]
    entrada: SecaoEntrada
    andamento: SecaoAndamento
    saida: SecaoSaida
    prazos: SecaoPrazos
    tendencia: SecaoTendencia
    gargalos: SecaoGargalos
    assinaturas: AssinaturasTotais
    documentacao: SecaoDocumentacao
    avaliacao: SecaoAvaliacao
