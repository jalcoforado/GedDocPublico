"""Catálogo de ÁREAS da tela "Usuários e acessos" — o vocabulário do admin.

O RBAC continua sendo o do legado: `utils.grupo` (o *perfil*), `utils.transacao`
e `utils.grupo_transacao` com as flags `inserir`/`atualizar`/`excluir`, e
`require_permission` lendo isso nas rotas. Nada disso muda aqui. Este módulo é
só a TRADUÇÃO entre o que o admin entende e o que o banco guarda:

- **Área** é o que a tela mostra ("Processos", "Pagar (tesouraria)"). Uma área
  cobre uma ou mais transações (`cidade` e `endereco` viram "Cidades e
  endereços") e pertence a um módulo de `MODULO_TRANSACOES`.
- **Nível** é um de quatro degraus, em vez da grade Incluir/Alterar/Excluir:

  | nível        | linha em grupo_transacao                      |
  |--------------|-----------------------------------------------|
  | sem_acesso   | nenhuma (ou `excluido`)                        |
  | consultar    | existe, as três flags falsas — basta para ler  |
  | operar       | inserir + atualizar                            |
  | total        | inserir + atualizar + excluir                  |

  Combinação que não é nenhuma dessas (já gravada pela tela antiga) vira
  `personalizado` e é PRESERVADA até alguém escolher um nível de propósito.
- **Tipo** diz que controle a tela usa: `niveis` (os quatro degraus),
  `consulta` (só sim/não de leitura — a transação não tem escrita) e `poder`
  (sim/não de um ato à parte, como desarquivar). `poder` ligado grava as três
  flags: hoje nenhuma dessas rotas pede `action`, e "tem o poder" significa
  poder tudo o que a transação cobre.
- **Dependência** é leitura que outra área precisa para a tela abrir. Dar
  Processos sem Unidades deixa o `UnidadePicker` em 403 e ninguém abre
  processo (RUNBOOK, "Antes de criar um grupo NÃO super-usuário"). Quem
  recebe a área recebe também Consultar nas dependências — gravado de
  verdade, não só mostrado, porque é a linha que libera o GET.

`test_acessos.py::test_catalogo_cobre_toda_transacao_de_modulo` reprova
transação de `MODULO_TRANSACOES` sem área (ou em duas): transação nova
precisa de nome para o admin no mesmo PR.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Nivel = Literal["sem_acesso", "consultar", "operar", "total"]
NivelLido = Literal["sem_acesso", "consultar", "operar", "total", "personalizado"]
TipoArea = Literal["niveis", "consulta", "poder"]

NIVEIS: tuple[Nivel, ...] = ("sem_acesso", "consultar", "operar", "total")
ROTULO_NIVEL: dict[str, str] = {
    "sem_acesso": "Sem acesso",
    "consultar": "Consultar",
    "operar": "Operar",
    "total": "Total",
    "personalizado": "Personalizado",
}

# (inserir, atualizar, excluir) de cada nível; None = sem linha.
FLAGS_DO_NIVEL: dict[str, tuple[bool, bool, bool] | None] = {
    "sem_acesso": None,
    "consultar": (False, False, False),
    "operar": (True, True, False),
    "total": (True, True, True),
}

# Transações que existem em `utils.transacao` mas não pertencem a módulo
# nenhum — códigos órfãos do legado. Ficam fora da tela e intocadas.
TRANSACOES_FORA_DA_TELA: frozenset[str] = frozenset(
    {"pagamento_aprovar", "pagamento_encaminhar"}
)


@dataclass(frozen=True)
class Area:
    chave: str
    modulo: str
    nome: str
    descricao: str
    tipo: TipoArea
    transacoes: tuple[str, ...]


def _a(chave, modulo, nome, descricao, tipo="niveis", transacoes=None) -> Area:
    return Area(chave, modulo, nome, descricao, tipo, tuple(transacoes or (chave,)))


# Ordem = ordem da tela.
AREAS: tuple[Area, ...] = (
    # Protocolo
    _a("processo", "protocolo", "Processos",
       "Abrir, tramitar e consultar processos, PDFs e relatórios"),
    _a("assunto", "protocolo", "Assuntos e tipos", "Classificação dos processos"),
    _a("manifestante", "protocolo", "Manifestantes", "Quem pede: cidadãos e empresas"),
    _a("catalogo", "protocolo", "Catálogos do protocolo", "Listas auxiliares do protocolo"),
    _a("servico", "protocolo", "Catálogo de serviços", "Serviços oferecidos ao cidadão"),
    _a("minuta_template", "protocolo", "Modelos de documento", "Modelos e minutas"),
    _a("endereco", "protocolo", "Cidades e endereços", "Cadastro de cidades e logradouros",
       transacoes=("cidade", "endereco")),
    _a("processo_desarquivar", "protocolo", "Desarquivar processos",
       "Reabrir processo que foi encerrado", "poder"),
    _a("processo_cancelar_recebimento", "protocolo", "Cancelar recebimento",
       "Desfazer um recebimento feito por engano", "poder"),
    _a("documento_avaliar", "protocolo", "Avaliar documentos",
       "Aprovar ou devolver documento de processo", "poder"),
    # Pagamentos
    _a("pagamento_cadastro", "pagamentos", "Cadastros de pagamentos",
       "Fornecedores, contas e demais cadastros"),
    _a("pagamento_solicitar", "pagamentos", "Solicitações de pagamento",
       "Abrir e acompanhar pedidos de pagamento"),
    _a("pagamento_autorizar", "pagamentos", "Autorizar pagamento",
       "Ordenar a despesa", "poder"),
    _a("pagamento_validar", "pagamentos", "Validar pagamento", "Conferência", "poder"),
    _a("pagamento_pagar", "pagamentos", "Pagar (tesouraria)",
       "Dar baixa e movimentar conta", "poder"),
    _a("pagamento_auditar", "pagamentos", "Auditar pagamentos", "Controle interno", "poder"),
    _a("pagamento_gerir", "pagamentos", "Gerir a pasta",
       "Gestão da pasta de pagamentos", "poder"),
    # Frota e transporte
    _a("frota", "frota", "Frota pública", "Veículos, motoristas e solicitações"),
    _a("transporte_regulado", "transporte", "Transporte regulado",
       "Permissões, alvarás e recadastramento"),
    # Administração
    _a("usuario", "administracao", "Pessoas",
       "Consultar mostra quem fez o quê; Operar cria e edita pessoas e dá perfis"),
    _a("unidadeTrabalho", "administracao", "Unidades e organograma", "Secretarias e setores"),
    _a("configuracao", "administracao", "Configurações e aparência",
       "Dados da prefeitura e identidade visual"),
    _a("auditoria", "administracao", "Trilha de auditoria",
       "Quem mudou o quê e quando", "consulta"),
    # Comum
    _a("dashboard", "comum", "Painel executivo", "Indicadores gerais", "consulta"),
    _a("workflow", "comum", "Fluxos de trabalho",
       "Tramitação automática e editor de fluxos"),
)

AREA_POR_CHAVE: dict[str, Area] = {a.chave: a for a in AREAS}
AREA_DA_TRANSACAO: dict[str, Area] = {t: a for a in AREAS for t in a.transacoes}

# Leitura que a área exige para a tela dela funcionar (ver docstring).
DEPENDENCIAS: dict[str, tuple[str, ...]] = {
    "processo": ("unidadeTrabalho", "usuario", "assunto", "manifestante"),
}

NOME_MODULO: dict[str, str] = {
    "protocolo": "Protocolo",
    "pagamentos": "Pagamentos",
    "frota": "Frota",
    "transporte": "Transporte",
    "administracao": "Administração",
    "comum": "Geral",
}


def nivel_das_flags(inserir: bool, atualizar: bool, excluir: bool) -> NivelLido:
    """Linha existente → nível. A ausência de linha é `sem_acesso` (fora daqui)."""
    flags = (bool(inserir), bool(atualizar), bool(excluir))
    for nivel, esperado in FLAGS_DO_NIVEL.items():
        if esperado == flags:
            return nivel  # type: ignore[return-value]
    return "personalizado"


def nivel_da_area(area: Area, flags_por_codigo: dict[str, tuple[bool, bool, bool]]) -> NivelLido:
    """Nível da área a partir das linhas vivas do grupo (`codigo → flags`).

    Área de várias transações só tem nível se todas concordam; senão é
    `personalizado`. Área `poder`/`consulta` vira `total`/`consultar` com
    qualquer linha — é sim/não.
    """
    lidos = {
        (nivel_das_flags(*flags_por_codigo[t]) if t in flags_por_codigo else "sem_acesso")
        for t in area.transacoes
    }
    if len(lidos) != 1:
        return "personalizado"
    nivel = lidos.pop()
    if area.tipo == "poder" and nivel != "sem_acesso":
        return "total"
    if area.tipo == "consulta" and nivel != "sem_acesso":
        return "consultar"
    return nivel


def normalizar_nivel(area: Area, nivel: str) -> str:
    """Nível pedido pela API → nível gravável para o tipo da área.

    `poder`: qualquer coisa além de `sem_acesso` liga (grava `total`).
    `consulta`: idem, grava `consultar`. `personalizado` passa intacto — o
    gravador entende como "não mexer".
    """
    if nivel in ("sem_acesso", "personalizado"):
        return nivel
    if area.tipo == "poder":
        return "total"
    if area.tipo == "consulta":
        return "consultar"
    return nivel


def aplicar_dependencias(niveis: dict[str, str]) -> tuple[dict[str, str], dict[str, str]]:
    """Devolve (níveis efetivos, {área implícita: área que a exigiu}).

    Só ELEVA a `consultar` o que está abaixo disso; nunca rebaixa nem mexe em
    `personalizado`.
    """
    efetivos = dict(niveis)
    implicitas: dict[str, str] = {}
    for origem, deps in DEPENDENCIAS.items():
        if efetivos.get(origem, "sem_acesso") == "sem_acesso":
            continue
        for dep in deps:
            if efetivos.get(dep, "sem_acesso") == "sem_acesso":
                efetivos[dep] = "consultar"
                implicitas[dep] = origem
    return efetivos, implicitas
