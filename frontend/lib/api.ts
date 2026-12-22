import type { PosicaoSelo } from "./selo-assinatura";

const BROWSER_API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8090/api/v2";
const SERVER_API_URL = process.env.INTERNAL_API_URL ?? BROWSER_API_URL;

function baseUrl(): string {
  return typeof window === "undefined" ? SERVER_API_URL : BROWSER_API_URL;
}

export interface LoginResponse {
  /** Vazios quando `requer_2fa`: ainda não há sessão, só o desafio. */
  access_token: string | null;
  token_type: string;
  expires_in: number | null;
  usuario_id: number | null;
  usuario_email: string | null;
  nome: string | null;
  /** SEC-1 Commit 4 — true quando o usuário acabou de receber senha temporária
   * (provisionamento, reset administrativo, POST /usuarios). O frontend
   * deve redirecionar para /alterar-senha-obrigatoria. */
  must_change_password: boolean;
  /** 2FA por e-mail (0136): senha certa, falta o código de 6 dígitos. */
  requer_2fa?: boolean;
  /** Apresentado com o código em `/auth/login/2fa`. Vale 10 minutos. */
  desafio?: string | null;
  /** Para onde o código foi, mascarado (`ad•••@prefeitura.gov.br`). */
  email_mascarado?: string | null;
  /** SI-111 — caminho da tela inicial do perfil; nulo = `/home`. */
  tela_inicial?: string | null;
}

/** Resposta das rotas de link por e-mail: para qual login mandar a pessoa. */
export interface ContaConfirmada {
  tipo: "servidor" | "cidadao";
}

// Fase 15 — branding/white-label do tenant atual (resolvido pelo Host header).
export interface BrandingResponse {
  slug: string;
  nome: string;
  /** Conta por e-mail ligada (convite, confirmação, "Não lembro a senha",
   * 2FA)? Desligada por padrão desde 2026-11-09: a tela esconde essas partes. */
  conta_por_email?: boolean;
  /** "Entrar com o Google" (SI-32): o servidor tem client ID/secret do Google.
   * Sem eles o botão não aparece (backend: `auth_google_login.py`). */
  login_google?: boolean;
  cor_primaria: string | null;
  /** Tema do município: com `cor_primaria`, `lib/tema-cores.ts` deriva a paleta. */
  cor_destaque: string | null;
  cor_lateral: string | null;
  /** Títulos (0132): cor `#RRGGBB` e fonte (chave de `FONTES` em tema-cores). */
  cor_titulos: string | null;
  fonte_titulos: string | null;
  logo_url: string | null;
  /** Tela de login: marca própria (qualquer proporção) e foto do painel esquerdo. */
  logo_login_url: string | null;
  imagem_login_url: string | null;
  /** Atribuição da foto do login, quando a licença dela exigir. */
  imagem_login_credito: string | null;
}

export interface MeResponse {
  id: number;
  nome: string;
  email: string;
  cargo: string | null;
  id_unidade_trabalho: number | null;
  /** SEC-1 Commit 4 — espelho da flag, consultável a qualquer momento. */
  must_change_password: boolean;
  /** SI-93 — URL da foto de perfil; nulo = sem foto (o avatar usa as iniciais). */
  foto_url?: string | null;
  /** SI-112 — false = o tutorial inicial abre sozinho nesta entrada. */
  tutorial_visto: boolean;
  is_super_usuario: boolean;
  /** SI-111 — caminho da tela inicial (a da pessoa, senão a do perfil); nulo = `/home`. */
  tela_inicial?: string | null;
  /** Meu perfil › "Minha tela inicial": a chave que a pessoa escolheu; nulo = segue a do perfil. */
  tela_inicial_escolhida?: string | null;
  /** Nome da tela do perfil, para a opção "Padrão do perfil"; nulo = Início. */
  tela_inicial_do_perfil?: string | null;
  /** O cardápio de Meu perfil: só as telas que a pessoa alcança. */
  telas_iniciais?: { chave: string; rotulo: string }[];
  permissoes: PermissaoItem[];
  /** E1 (benchmark SUiTE) — lotação ATIVA da sessão (pode divergir de
   * `id_unidade_trabalho` depois de um "alterar setor"). */
  unidade_contexto_id: number | null;
  /** Lotações que o usuário pode ativar: principal + secundárias. */
  lotacoes: LotacaoOut[];
}

export interface LotacaoOut {
  id: number;
  nome: string;
  principal: boolean;
}

export interface PermissaoItem {
  codigo: string;
  transacao: string;
  inserir: boolean;
  atualizar: boolean;
  excluir: boolean;
}
export interface PermissaoMeResponse {
  usuario_id: number;
  is_super_usuario: boolean;
  nivel_valor: number | null;
  permissoes: PermissaoItem[];
}

export interface ModuloOut {
  slug: string;
  nome: string;
  icone: string | null;
  ordem: number;
}
export interface ModulosMeResponse {
  itens: ModuloOut[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

// Fase 1
export interface Usuario {
  id: number;
  nome: string;
  email: string;
  cpf: string;
  id_unidade_trabalho: number | null;
  cargo: string | null;
  ativo: boolean;
  /** Sigilo gradual — credencial de acesso (só super-usuário altera) */
  nivel_acesso_sigilo: NivelSigilo;
  /** `null` = convite enviado e ainda não aceito (0136). */
  email_verificado_em?: string | null;
  /** SI-93 — foto de perfil; nulo = sem foto. */
  foto_url?: string | null;
}
export interface UsuarioDetail extends Usuario {
  grupos: number[];
  unidades_extras: number[];
}
export interface UsuarioInput {
  nome: string;
  email: string;
  cpf: string;
  id_unidade_trabalho?: number | null;
  cargo?: string | null;
  ativo?: boolean;
  senha?: string;
  grupos?: number[];
  /** Só aplicado em update e apenas por super-usuário */
  nivel_acesso_sigilo?: NivelSigilo;
}

export interface UnidadeTrabalho {
  id: number;
  unidade_trabalho: string;
  sigla: string | null;
  id_unidade_pai: number | null;
  id_tipo_unidade_trabalho: number | null;
}

export interface Grupo {
  id: number;
  grupo: string;
  id_nivel: number;
  id_sistema: number;
  /** SI-111 — chave de uma `TelaInicial`; nulo = Início. */
  tela_inicial: string | null;
}

export interface TelaInicial {
  chave: string;
  rotulo: string;
}

export interface Transacao {
  id: number;
  transacao: string;
  codigo: string;
}

export interface GrupoTransacao {
  id_transacao: number;
  inserir: boolean;
  atualizar: boolean;
  excluir: boolean;
}

// ---- Usuários e acessos (`/api/v2/acessos`) --------------------------------
// Espelham `backend/app/schemas/acessos.py`. Perfil = `utils.grupo`; o nível
// de cada área é traduzido das flags de `grupo_transacao` pelo servidor.

/** Nível de uma área. `personalizado` = combinação antiga de flags que nenhum
 * nível descreve; o servidor a preserva até alguém escolher um nível. */
export type NivelAcesso = "sem_acesso" | "consultar" | "operar" | "total" | "personalizado";

/** `niveis`: Sem acesso → Total; `consulta`: só ver ou não; `poder`: sim/não
 * (ligado grava `total`). */
export type TipoAreaAcesso = "niveis" | "consulta" | "poder";

export interface AreaAcesso {
  chave: string;
  modulo: string;
  modulo_nome: string;
  nome: string;
  descricao: string;
  tipo: TipoAreaAcesso;
  /** Áreas que ganham pelo menos Consultar quando esta tem algum acesso. */
  dependencias: string[];
}

export interface CatalogoAcessos {
  areas: AreaAcesso[];
  niveis: Record<string, string>;
}

export interface PerfilAcesso {
  id: number;
  nome: string;
  descricao: string | null;
  cor: string | null;
  administrador: boolean;
  pessoas: number;
  acessos: Record<string, NivelAcesso>;
  resumo: string;
}

export interface PerfilAcessoInput {
  nome?: string;
  descricao?: string | null;
  cor?: string | null;
  administrador?: boolean;
  acessos?: Record<string, NivelAcesso>;
}

export interface PreviaPerfil {
  ganha: string[];
  perde: string[];
  pessoas: number;
  resumo: string;
}

export type SituacaoPessoa = "ativo" | "convite_pendente" | "convite_expirado" | "inativo";

export interface PessoaAcesso {
  id: number;
  nome: string;
  email: string | null;
  cargo: string | null;
  lotacao: string | null;
  perfis: number[];
  administrador: boolean;
  situacao: SituacaoPessoa;
  ultimo_acesso_em: string | null;
  foto_url: string | null;
}

export interface Nivel {
  id: number;
  nivel: string;
  valor: number;
}

export interface Sistema {
  id: number;
  sistema: string;
  app: string | null;
}

export interface TipoUnidade {
  id: number;
  tipo_unidade_trabalho: string;
  codigo: string | null;
}

// Fase 2
export interface Estado {
  id: number;
  estado: string;
  uf: string;
}
export interface Cidade {
  id: number;
  cidade: string;
  id_estado: number | null;
}
export interface Bairro {
  id: number;
  bairro: string;
  id_cidade: number | null;
  ativo: boolean;
}
export interface Endereco {
  id: number;
  id_cidade: number | null;
  id_bairro: number | null;
  id_estado: number | null;
  rua: string | null;
  numero: string | null;
  complemento: string | null;
  latitude: number | null;
  longitude: number | null;
}
export interface TipoManifestante {
  id: number;
  tipo_manifestante: string;
  id_categoria: number;
  /** "F" pessoa física (CPF), "J" pessoa jurídica (CNPJ) — migration 0136. */
  natureza: "F" | "J";
  ativo: boolean;
}
export interface Manifestante {
  id: number;
  id_tipo_manifestante: number;
  cpf_cnpj: string | null;
  nome: string | null;
  responsavel: string | null;
  organizacao: string | null;
  telefone_celular: string | null;
  telefone_residencial: string | null;
  telefone_comercial: string | null;
  email: string | null;
  observacao: string | null;
  ativo: boolean;
}
export interface TipoProcesso {
  id: number;
  tipo_processo: string;
  exige_processo_pai: boolean;
  /** SI-64 — sigilo mínimo de quem abre por este tipo. null = sem mínimo. */
  nivel_sigilo_minimo?: NivelSigiloMinimo | null;
  ativo: boolean;
}
export interface Assunto {
  id: number;
  assunto: string;
  id_tipo_processo: number;
  exige_processo_pai: boolean;
  /** SI-64 — sigilo mínimo do assunto; null = vale o do tipo. */
  nivel_sigilo_minimo?: NivelSigiloMinimo | null;
  ativo: boolean;
  /** E2 (benchmark SUiTE) — hierarquia local por tenant. Raiz = 1; sempre
   * calculada pelo backend a partir do pai, nunca enviada em create/update. */
  id_assunto_pai: number | null;
  nivel: number;
  codigo: string | null;
}
export interface TipoAnexo {
  id: number;
  tipo_anexo: string;
}
/** SI-65 — documento exigido que o processo ainda não tem. */
export interface DocumentoObrigatorioPendente {
  id_tipo_anexo: number;
  tipo_anexo: string | null;
}
/** Regra do cadastro: é do assunto OU do tipo de processo inteiro, nunca dos
 *  dois (CHECK no banco). `opcional` é herança do legado e espelha
 *  `!obrigatorio` quando gravada por esta tela. */
export interface AssuntoTipoAnexo {
  id: number;
  id_assunto: number | null;
  id_tipo_processo: number | null;
  id_tipo_anexo: number;
  obrigatorio: boolean;
  opcional: boolean;
}

// Fase 3
export type PrazoCaixaStatus = "sem_prazo" | "dentro_do_prazo" | "vencendo" | "atrasado";

export interface ProcessoListItem {
  id: number;
  /** E3 — null enquanto situacao='rascunho' (numerado só no primeiro encaminhamento) */
  numero_processo: string | null;
  /** Fase P2 — NUP federal, só preenchido quando tenant tem usar_nup_federal=true */
  nup?: string | null;
  numero_origem: string | null;
  /** E3 — 'rascunho' | 'protocolado' */
  situacao: "rascunho" | "protocolado";
  data_hora_abertura: string;
  /** Desde quando está no estado atual: última movimentação, ou a abertura
   * quando não há nenhuma. É o "tempo na caixa". A LISTAGEM sempre preenche;
   * o detalhe (`ProcessoDetail` herda este tipo) não o calcula e manda null —
   * lá a informação é o bloco de permanência. */
  parado_desde?: string | null;
  /** O prazo que decide o destaque da linha na caixa de trabalho: o do
   * encaminhamento vigente ou, sem ele, o do serviço. Só a LISTAGEM calcula;
   * no detalhe vem o default e vale o bloco `prazo`. */
  prazo_caixa_status?: PrazoCaixaStatus;
  prazo_caixa_vence_em?: string | null;
  prazo_caixa_origem?: "encaminhamento" | "servico" | null;
  /** SI-60 — há arquivamento em vigor. Não procure "ARQUIVAMENTO" na linha do
   *  tempo: depois de um desarquivamento ele continua lá, como histórico. */
  arquivado: boolean;
  ativo: boolean;
  publico: boolean;
  /** Sigilo gradual (LAI): ostensivo|interno|restrito|reservado|secreto|ultrassecreto */
  nivel_sigilo: NivelSigilo;
  externo: boolean;
  canal_entrada?: string | null;
  assunto: string | null;
  tipo_processo: string | null;
  manifestante: string | null;
  manifestante_cpf_cnpj: string | null;
  unidade_proprietaria: string | null;
  local_atual: string | null;
  /** F2 — `null` é o estado "pendente de designação", não ausência de dado. */
  id_usuario_responsavel: number | null;
  responsavel: string | null;
  /** F5 — acompanhamento pessoal de quem consultou. Default false: schema
   * montado à mão (teste, fixture) sem favorito é o normal. */
  favorito: boolean;
  /** SI-96 — em cópia para quem consulta (ele ou uma lotação dele): só
   *  acompanha. Selo na lista e no detalhe. */
  em_copia?: boolean;
  marcadores: MarcadorMini[];
}

/** F5 — só o que a listagem/badge precisa, sem o catálogo inteiro. */
export interface MarcadorMini {
  id: number;
  nome: string;
  cor: string;
}

/** F5 — item do catálogo de marcadores (tela de administração). */
export interface MarcadorOut {
  id: number;
  id_unidade_trabalho: number | null;
  nome: string;
  cor: string;
  ativo: boolean;
}

export interface MarcadorInput {
  id_unidade_trabalho?: number | null;
  nome: string;
  cor: string;
  ativo?: boolean;
}

export type NivelSigilo =
  | "ostensivo"
  | "interno"
  | "restrito"
  | "reservado"
  | "secreto"
  | "ultrassecreto";

export const NIVEL_SIGILO_LABEL: Record<NivelSigilo, string> = {
  ostensivo: "Ostensivo",
  interno: "Interno",
  restrito: "Restrito",
  reservado: "Reservado",
  secreto: "Secreto",
  ultrassecreto: "Ultrassecreto",
};

/** SI-64 — níveis aceitos na abertura (reservado+ só em "Classificar sigilo"). */
export const NIVEIS_ABERTURA: NivelSigilo[] = ["ostensivo", "interno", "restrito"];

/** SI-64 — espelha `sigilo.HIPOTESE_LEGAL_PADRAO`: vale quando ninguém escreve outra. */
export const HIPOTESE_LEGAL_PADRAO = "Informação pessoal (Lei nº 12.527/2011, art. 31)";

/** SI-64 — mínimo de sigilo configurável no tipo/assunto. */
export type NivelSigiloMinimo = "interno" | "restrito";

/** Ordem da escada (rank). Restrito fica entre interno e reservado. */
export const NIVEL_SIGILO_ORDEM: NivelSigilo[] = [
  "ostensivo",
  "interno",
  "restrito",
  "reservado",
  "secreto",
  "ultrassecreto",
];

/** SI-64 — o mínimo que vale para o assunto: o dele; se não tiver, o do tipo. */
export function nivelMinimoDoAssunto(
  assunto: Pick<Assunto, "nivel_sigilo_minimo" | "id_tipo_processo"> | undefined,
  tipos: Pick<TipoProcesso, "id" | "nivel_sigilo_minimo">[] | undefined,
): NivelSigiloMinimo | null {
  if (!assunto) return null;
  if (assunto.nivel_sigilo_minimo) return assunto.nivel_sigilo_minimo;
  return tipos?.find((t) => t.id === assunto.id_tipo_processo)?.nivel_sigilo_minimo ?? null;
}

/** Graus de sigilo legal (LAI) que exigem TCI: fundamento + autoridade + prazo. */
export const GRAUS_SIGILO_LEGAL: NivelSigilo[] = [
  "reservado",
  "secreto",
  "ultrassecreto",
];

/** Prazo máximo de restrição por grau (LAI art. 24 §1º). */
export const NIVEL_PRAZO_MAX: Partial<Record<NivelSigilo, number>> = {
  reservado: 5,
  secreto: 15,
  ultrassecreto: 25,
};

export interface AnexoNoProcesso {
  id: number;
  /** SI-62 — documento que este arquivo acompanha (ex.: anexo do despacho). */
  id_anexo_principal?: number | null;
  /** Fase P6 — id do JOIN (necessário pra desentranhar) */
  id_anexo_processo?: number | null;
  descricao: string | null;
  publico: boolean;
  qtd_paginas: number | null;
  e_doc: string | null;
  tipo_anexo: string | null;
  ordem: number | null;
  /** F8 — posição entre todos os anexos (PDF ou não), 1-based. */
  documento_numero: number | null;
  /** F8 — página final cumulativa no PDF consolidado (capa + PDFs
   * anteriores + este); `null` quando não é PDF ou a contagem de página
   * não foi calculada no upload. */
  pagina_processo: number | null;
  /** SI-72 — versões do documento. A substituída CONTINUA na lista, com o
   * mesmo número e as mesmas folhas; a tela a recolhe sob a vigente.
   * Opcionais só para fixtures antigas: o backend sempre manda. */
  versao?: number;
  id_anexo_anterior?: number | null;
  /** Quem substituiu esta versão; `null` = é a vigente. */
  id_anexo_substituto?: number | null;
  motivo_versao?: string | null;
  /** Regras do documento (herdado, despacho, minuta, já substituído). O
   * estado do processo (arquivado, inativo) a tela confere à parte. */
  aceita_nova_versao?: boolean;
  /** Gerado por "Redigir documento": a versão redigida começa do texto dele. */
  redigido?: boolean;
  /** SI-73 — avaliação mais recente DESTA versão; `null` = nunca avaliada. */
  avaliacao?: SituacaoAvaliacao | null;
}

// --- SI-73/SI-74 (RF-04): avaliação de documentos -----------------------------

export type SituacaoAvaliacao = "aguardando" | "aprovado" | "devolvido";

/** Espelha `AvaliacaoItemOut` — um documento (a versão exata) de um pedido. */
export interface AvaliacaoItem {
  id: number;
  id_anexo: number;
  descricao_anexo: string | null;
  versao: number;
  situacao: SituacaoAvaliacao;
  justificativa: string | null;
  id_usuario_decisao: number | null;
  decidido_em: string | null;
  /** Reenvio: o item devolvido que este corrige (pode estar em outro pedido). */
  id_avaliacao_anterior: number | null;
  id_pedido_anterior?: number | null;
  versao_anterior?: number | null;
  justificativa_anterior?: string | null;
  /** Devolvido já reenviado: o item novo, com a versão corrigida (pelo
   *  "Reenviar" ou num pedido novo, SI-74). */
  id_avaliacao_reenvio: number | null;
  id_pedido_reenvio?: number | null;
  versao_reenvio?: number | null;
  /** Devolvido cujo documento já tem versão nova, ainda não reenviada. */
  pode_reenviar: boolean;
}

/** Espelha `AvaliacaoPedidoOut`. */
export interface AvaliacaoPedido {
  id: number;
  id_processo: number;
  numero_processo: string | null;
  id_usuario_solicitante: number;
  nome_solicitante: string | null;
  id_usuario_avaliador: number;
  nome_avaliador: string | null;
  orientacao: string | null;
  prazo: string | null;
  situacao: "pendente" | "concluida";
  criado_em: string;
  concluido_em: string | null;
  itens: AvaliacaoItem[];
  /** Há devolvido que ainda não voltou ao avaliador (pede ação de quem tramita). */
  precisa_corrigir?: boolean;
}

/** Filtros das caixas (SI-74); datas AAAA-MM-DD, inclusivas. */
export interface FiltrosAvaliacao {
  situacao?: "pendente" | "concluida";
  numero?: string;
  precisa_corrigir?: boolean;
  prazo_vencido?: boolean;
  criado_de?: string;
  criado_ate?: string;
  prazo_de?: string;
  prazo_ate?: string;
}

export interface AvaliacaoPedidoInput {
  id_avaliador: number;
  id_anexos: number[];
  orientacao?: string | null;
  prazo?: string | null;
}

export interface DecisaoDocumentoInput {
  id_item: number;
  resultado: "aprovado" | "devolvido";
  justificativa?: string | null;
}

/** Espelha `AvaliadorOpcao` — quem pode avaliar documentos de um processo. */
export interface AvaliadorOpcao {
  id: number;
  nome: string;
  unidade: string | null;
  cargo: string | null;
}

/** SI-76/SI-96 — papel de quem acompanha o processo (estilo "compartilhar"). */
export type PapelAcompanhante = "corresponsavel" | "copia";

/** SI-76/SI-96 — uma linha do histórico de quem acompanha (`ativo=false` =
 *  removido). Alvo é uma pessoa OU uma unidade (`tipo_alvo`); `nome` é o de
 *  quem for o alvo e `unidade` é a lotação da pessoa. */
export interface Corresponsavel {
  id: number;
  papel: PapelAcompanhante;
  tipo_alvo: "pessoa" | "unidade";
  id_usuario: number | null;
  id_unidade: number | null;
  nome: string | null;
  unidade: string | null;
  ativo: boolean;
  id_usuario_adicionou: number;
  nome_adicionou: string | null;
  adicionado_em: string;
  id_usuario_removeu: number | null;
  nome_removeu: string | null;
  removido_em: string | null;
  /** SI-97 — unidade que recebeu como ofício circular. */
  circular?: boolean;
}

/** SI-97 (RF-07) — uma unidade que recebeu o ofício circular. */
export interface CircularDestino {
  id: number; // linha de quem acompanha
  id_unidade: number;
  unidade: string | null;
  ativo: boolean;
  id_usuario_enviou: number;
  nome_enviou: string | null;
  enviado_em: string;
  ciencia_em: string | null;
  id_usuario_ciencia: number | null;
  nome_ciencia: string | null;
  id_processo_resposta: number | null;
  numero_resposta: string | null;
  respondido_em: string | null;
  removido_em: string | null;
  nome_removeu: string | null;
}

/** SI-97 — acompanhamento da circular no detalhe do processo. */
export interface CircularPainel {
  destinos: CircularDestino[];
  total: number;
  com_ciencia: number;
  com_resposta: number;
  /** Linhas em que quem consulta pode dar ciência (lotado, ainda sem ciência). */
  minhas_pendentes: number[];
  /** Linhas ativas das unidades de quem consulta (botão "Responder"). */
  minhas_unidades: number[];
}

/** SI-97 — unidade do município para o seletor da circular (com pai e tipo,
 *  para os atalhos do organograma). */
export interface UnidadeDestinoOpcao {
  id: number;
  nome: string;
  sigla: string | null;
  id_unidade_pai: number | null;
  id_tipo: number | null;
  tipo: string | null;
  /** Motivo de não poder receber agora (já recebeu / o processo está lá). */
  indisponivel: string | null;
}

/** SI-97 — grupo de unidades salvo pelo próprio usuário. */
export interface ListaUnidades {
  id: number;
  nome: string;
  ids_unidade: number[];
  atualizado_em: string;
}

/** SI-76/SI-96 — servidor ou unidade que pode passar a acompanhar. */
export interface CorresponsavelOpcao {
  id: number;
  nome: string;
  tipo: "pessoa" | "unidade";
  unidade?: string | null;
  cargo?: string | null;
}

export interface NovaVersaoInput {
  file: File;
  /** O que mudou em relação à versão anterior (opcional, até 1000). */
  motivo?: string;
}

export interface EncaminhamentoOut {
  id: number;
  unidade_origem: string | null;
  unidade_destino: string;
  prioridade: string | null;
  quantidade_folhas: number;
  data_prazo: string | null;
  recebido: boolean;
  data_hora_recebimento: string | null;
  cancelado: boolean;
  /** Recusado pelo destino. Todo recusado é também `cancelado`. */
  recusado?: boolean;
  data_hora_recusa?: string | null;
  motivo_recusa?: string | null;
}

export interface DespachoOut {
  id: number;
  despacho: string;
  usuario: string | null;
  /** SI-62 — PDF assinado do despacho avulso; null nos despachos que vêm junto
   * de encaminhar, recusar, cancelar ou arquivar. */
  id_anexo?: number | null;
  /** SI-62 — arquivos enviados junto com o despacho (filhos do PDF). */
  anexos?: { id: number; descricao: string | null }[];
}

/**
 * F1 — natureza do tempo de um nó da linha do tempo.
 *
 * `espera` = encaminhado, aguardando alguém receber (gargalo de fila).
 * `analise` = nas mãos de alguém (gargalo de trabalho).
 * `encerrado` = trecho posterior ao arquivamento; não entra no total ativo.
 */
export type NaturezaPermanencia = "espera" | "analise" | "encerrado";

/** F1 — quanto tempo o processo ficou NESTE nó. Sempre presente. */
export interface PermanenciaNo {
  segundos: number;
  natureza: NaturezaPermanencia;
  /** Sem nó posterior: este tempo ainda está correndo. */
  aberto: boolean;
}

/** F1 — agregado do processo. Sempre presente, como `prazo`. */
export interface PermanenciaProcesso {
  /** Espera + análise. NÃO é abertura->agora: exclui o trecho arquivado. */
  total_ativo_segundos: number;
  espera_segundos: number;
  analise_segundos: number;
  tramitacoes: number;
  em_curso: boolean;
}

export interface MovimentacaoItem {
  id: number;
  data_hora_movimentacao: string;
  acao_flag: string;
  acao: string;
  status_acao: string;
  status_movimentacao: string;
  unidade_responsavel: string | null;
  usuario: string | null;
  despacho: DespachoOut | null;
  encaminhamento: EncaminhamentoOut | null;
  /** F1 — sempre presente. */
  permanencia: PermanenciaNo;
}

/** PR 5b — status admin do prazo end-to-end do processo. */
export type StatusPrazo =
  | "sem_prazo"
  | "dentro_do_prazo"
  | "vencendo"
  | "atrasado"
  | "concluido_no_prazo"
  | "concluido_atrasado";

/** PR 5b — bloco de prazo no detalhe admin. `origem='servico'` quando há snapshot. */
export interface PrazoInfo {
  status: StatusPrazo;
  prazo_servico_dias_snapshot: number | null;
  prazo_previsto_em: string | null;
  /** >0 quando há folga; null se sem_prazo/atrasado/concluido_atrasado. */
  dias_restantes: number | null;
  /** >0 quando em atraso; null se não atrasado. */
  dias_atraso: number | null;
  concluido_em: string | null;
  origem: "servico" | null;
}

export interface ProcessoDetail extends ProcessoListItem {
  /** Quem consulta pode receber/recusar e cancelar o encaminhamento
   *  pendente. `null`/ausente = sem pendente ou não informado: a tela não
   *  restringe e o servidor decide. */
  pode_receber_encaminhamento?: boolean | null;
  pode_cancelar_encaminhamento?: boolean | null;
  /** SI-61 — o último recebimento pode ser desfeito por quem consulta?
   *  `null`/ausente = não há recebimento a cancelar (ou você não é da unidade
   *  que recebeu); `false` vem com `motivo_cancelar_recebimento`. A permissão
   *  `processo_cancelar_recebimento` confira à parte, com `can`. */
  pode_cancelar_recebimento?: boolean | null;
  motivo_cancelar_recebimento?: string | null;
  /** SI-16 — os ids do que o formulário de abertura escolhe, para a edição
   *  do rascunho se pré-preencher. Os nomes vêm de `ProcessoListItem`. */
  id_assunto?: number | null;
  id_tipo_processo?: number | null;
  id_manifestante?: number | null;
  id_unidade_proprietaria?: number | null;
  observacao: string | null;
  corpo: string | null;
  virtual: boolean;
  migrado: boolean;
  id_processo_pai: number | null;
  /** TCI — preenchido só para graus de sigilo legal */
  sigilo_fundamento_legal: string | null;
  sigilo_autoridade: string | null;
  sigilo_prazo_anos: number | null;
  sigilo_data_classificacao: string | null;
  sigilo_data_desclassificacao: string | null;
  movimentacoes: MovimentacaoItem[];
  anexos: AnexoNoProcesso[];
  /** PR 5b — sempre presente. status='sem_prazo' em legado ou sem snapshot. */
  prazo: PrazoInfo;
  /** F1 — sempre presente; zerado em processo sem movimentação. */
  permanencia: PermanenciaProcesso;
  /** F6 — orçamento de anexação, sempre presente. */
  cota_anexacao: CotaAnexacaoOut;
  /** SI-65 — tipos de anexo que o assunto (ou o tipo de processo) exige e o
   *  processo ainda não tem. Aviso, não barreira: vazio = nada a cobrar. */
  documentos_obrigatorios_pendentes: DocumentoObrigatorioPendente[];
}

/** F6 — mostrado ANTES de tentar anexar, não só quando o upload já falhou. */
export interface CotaAnexacaoOut {
  usado_bytes: number;
  limite_bytes: number;
  nivel_sigilo: string;
}

/**
 * F4 — arquivamento.
 *
 * `motivo` é obrigatório: ato que encerra o processo tem de dizer por quê. Os
 * campos de endereçamento físico são da tabela legada e só fazem sentido em
 * processo não virtual.
 */
export interface ArquivarInput {
  motivo: string;
  observacao?: string | null;
  local?: string | null;
  estante?: string | null;
  prateleira?: string | null;
  caixa?: string | null;
  pasta?: string | null;
  permanente?: boolean;
  override_motivo?: string | null;
}

export interface ClassificarSigiloInput {
  nivel: NivelSigilo;
  fundamento_legal?: string | null;
  autoridade?: string | null;
  prazo_anos?: number | null;
}

/**
 * F2 — recorte da lista por responsabilidade.
 *
 * `unidade` e `unidade_e_subordinadas` recortam pelo LOCAL ATUAL do processo,
 * não pela unidade proprietária: interessa o que está na mesa agora, não o que
 * nasceu ali e já saiu. `unidade` INCLUI os processos sem responsável.
 */
export type EscopoProcesso = "meus" | "unidade" | "unidade_e_subordinadas";

/**
 * Caixa de trabalho: posse cruzada com o estado da tramitação. As cinco
 * primeiras são da unidade de lotação PRINCIPAL de quem consulta; as duas de
 * assinatura são da pessoa. Não existe "recusados": o sistema não tem recusa
 * de encaminhamento. Definições em `services/processos.py::_predicado_caixa`.
 */
export type CaixaProcesso =
  | "entrada"
  | "saida"
  | "analise"
  | "externos"
  | "aguardando_assinatura"
  | "enviado_para_assinatura"
  | "arquivados"
  | "recusados"
  | "ciencia";

/** Quantos processos em cada caixa — espelha `CaixasContagem` do backend. */
export type CaixasContagem = Record<CaixaProcesso, number>;

/** Ações em lote (`POST /processos/lote`) — espelha `LoteRequest`. Cada
 *  ação leva o corpo da sua rota individual, e só ele. */
export interface LoteRequest {
  acao: "receber" | "encaminhar" | "atribuir_responsavel" | "arquivar";
  ids: number[];
  encaminhar?: EncaminharInput;
  arquivar?: ArquivarInput;
  responsavel?: { id_usuario: number | null };
}

/** Um item por processo pedido, na ordem do pedido. */
export interface LoteResultado {
  itens: { id: number; ok: boolean; erro: string | null }[];
  concluidos: number;
  falhas: number;
}

/** Painel de controle do protocolo (`/m/protocolo/painel`) — espelha `PainelUnidade`. */
export interface PainelUnidade {
  caixas: CaixasContagem;
  atribuidos_a_mim: number;
  sem_responsavel: number;
  prazos: { vencidos: number; vencendo: number; no_prazo: number; sem_prazo: number };
  aguardando_retorno: { total: number; atrasados: number };
}

export interface ProcessoListFilters {
  page?: number;
  page_size?: number;
  q?: string;
  id_assunto?: number;
  id_manifestante?: number;
  id_unidade?: number;
  apenas_ativos?: boolean;
  desde?: string;
  ate?: string;
  /** Ausente = sem recorte. */
  escopo?: EscopoProcesso;
  /** F5 — só os favoritados por mim. */
  favoritos?: boolean;
  /** F5 — filtra por marcador. */
  id_marcador?: number;
  /** E3 — "rascunho" | "protocolado" | "todos". Ausente = exclui rascunho. */
  situacao?: "rascunho" | "protocolado" | "todos";
  /** Caixa de trabalho. Ausente = sem recorte. */
  caixa?: CaixaProcesso;
  /** "recentes" (abertura, do mais novo — padrão) | "parados" (há mais tempo
   * sem movimentação primeiro). */
  ordem?: "recentes" | "parados";
  /** SI-19 — coluna clicada na tabela. Com ela, `ordem` é ignorada. */
  ordenar?: ColunaProcesso;
  direcao?: DirecaoOrdenacao;
}

/** SI-19 — colunas pelas quais o servidor ordena (`OrdenarProcesso`). */
export type ColunaProcesso =
  | "numero"
  | "abertura"
  | "manifestante"
  | "assunto"
  | "local_atual"
  | "responsavel"
  | "parado";
export type DirecaoOrdenacao = "asc" | "desc";

export interface ProcessoCreateInput {
  id_assunto: number;
  id_manifestante: number;
  id_unidade_proprietaria: number;
  observacao?: string | null;
  corpo?: string | null;
  numero_origem?: string | null;
  publico?: boolean;
  /** ostensivo|interno|restrito na abertura; sigilo legal exige classificação posterior */
  nivel_sigilo?: NivelSigilo;
  /** SI-64 — hipótese legal do restrito; vazio = a padrão (LAI art. 31). */
  hipotese_legal?: string | null;
  externo?: boolean;
  virtual?: boolean;
  /** "balcao"/"portal" vêm dos fluxos dedicados; aqui só interno|email */
  canal_entrada?: "interno" | "email";
  /** E3 — nasce sem número (situacao='rascunho'). Ganha número em "Abrir
   *  processo" (SI-16) ou no 1º encaminhamento. */
  rascunho?: boolean;
  /** SI-97 — abre em resposta a um ofício circular (id da linha da unidade). */
  id_circular_resposta?: number | null;
}

/** SI-16 — edição do rascunho: o formulário de abertura inteiro, sem
 *  `rascunho`/`virtual` (o rascunho continua rascunho até ser aberto). */
export type RascunhoUpdateInput = Omit<ProcessoCreateInput, "rascunho" | "virtual">;

export interface EncaminharInput {
  id_unidade_destino: number;
  id_prioridade: number;
  quantidade_folhas?: number;
  data_prazo?: string | null;
  despacho?: string | null;
  /** SI-96 — "Com cópia para": unidades que passam a acompanhar. */
  ids_unidades_copia?: number[];
}

/** F3 — `restrito=false` é o comportamento de hoje (todas as unidades). */
export interface DestinosPermitidosOut {
  restrito: boolean;
  ids_unidade: number[] | null;
  motivo: string | null;
}

export interface CancelarEncaminhamentoInput {
  despacho?: string | null;
}

export interface Prioridade {
  id: number;
  prioridade: string;
  fator: number;
  cor: string;
}

// Fase 6 — Relatórios (refeitos no SI-34: `backend/app/services/relatorios_comum.py`)
/** Unidade em três sentidos: dona ou onde está (padrão), só a dona (a
 * proprietária) ou só onde está agora. "Por onde passou" saiu em 2026-11-12;
 * na tramitação pela data de entrada, a unidade é onde o processo deu entrada. */
export type ModoUnidadeRelatorio = "envolvida" | "dona" | "atual";
/** Situação real, pelas mesmas condições das caixas de trabalho. */
export type SituacaoRelatorio = "em_andamento" | "em_transito" | "arquivado";

export interface RelatorioFiltroInput {
  id_unidade?: number;
  modo_unidade?: ModoUnidadeRelatorio;
  id_assunto?: number;
  id_tipo_processo?: number;
  id_servico?: number;
  /** Dia LOCAL (Brasília), `AAAA-MM-DD`, inclusive. */
  desde?: string;
  ate?: string;
  /** Por qual data o período conta. Processos: abertura | arquivamento;
   * tramitação: abertura | chegada. */
  data_base?: "abertura" | "arquivamento" | "chegada";
  situacao?: SituacaoRelatorio;
  parado_ha_dias?: number;
  prazo?: StatusPrazoRelatorio;
  /** Lista de processos: o critério dos cartões Sigilosos e Externos. */
  sigilo?: FiltroSigiloRelatorio;
  origem?: FiltroOrigemRelatorio;
  /** Tramitação: só processos com alguma etapa atrasada. */
  com_atraso?: boolean;
  max_rows?: number;
}

export type FiltroSigiloRelatorio = "ostensivo" | "sigiloso";
export type FiltroOrigemRelatorio = "interna" | "externa";

export interface RelatorioTotais {
  total: number;
  em_andamento: number;
  em_transito: number;
  arquivados: number;
  sigilosos: number;
  externos: number;
}

export interface RelatorioBreakdownItem {
  label: string;
  count: number;
  pct: number;
}

/** Datas dos relatórios chegam em hora de Brasília, SEM fuso
 * (`2026-10-10T23:30:00`): formatar o texto, não converter. */
export interface RelatorioProcessoRow {
  id: number;
  numero_processo: string;
  data_hora_abertura: string;
  data_hora_arquivamento: string | null;
  ultima_movimentacao: string | null;
  situacao: SituacaoRelatorio;
  manifestante: string | null;
  tipo_processo: string | null;
  assunto: string | null;
  unidade_proprietaria: string | null;
  local_atual: string | null;
  publico: boolean;
  nivel_sigilo: NivelSigilo;
  externo: boolean;
}

export interface RelatorioResposta {
  filtros_aplicados: RelatorioFiltroInput;
  /** O recorte em frases — igual na tela, no CSV e no PDF. */
  descricao_filtros: string[];
  nome_unidade: string | null;
  totais: RelatorioTotais;
  por_tipo_processo: RelatorioBreakdownItem[];
  por_unidade_proprietaria: RelatorioBreakdownItem[];
  /** Onde o processo está agora (arquivado: onde foi arquivado). */
  por_local_atual: RelatorioBreakdownItem[];
  por_assunto: RelatorioBreakdownItem[];
  por_servico: RelatorioBreakdownItem[];
  processos: RelatorioProcessoRow[];
  /** A lista tem teto; os totais, não. */
  cortado: boolean;
}

// Fase 6.2 — Relatório de tramitação
export interface TramitacaoEtapa {
  id_unidade: number | null;
  unidade: string | null;
  chegou_em: string | null;
  saiu_em: string | null;
  minutos_no_local: number | null;
  prazo_estipulado: string | null;
  atrasou: boolean;
}

export interface TramitacaoProcesso {
  id: number;
  numero_processo: string;
  data_hora_abertura: string;
  situacao: SituacaoRelatorio;
  manifestante: string | null;
  assunto: string | null;
  qtd_encaminhamentos: number;
  qtd_unidades_visitadas: number;
  minutos_total: number;
  minutos_em_andamento: number;
  teve_atraso: boolean;
  qtd_atrasos: number;
  local_atual: string | null;
  etapas: TramitacaoEtapa[];
}

export interface TramitacaoPorUnidade {
  id_unidade: number | null;
  unidade: string | null;
  qtd_passagens: number;
  qtd_atrasos: number;
  minutos_total: number;
  minutos_medio: number;
}

export interface RelatorioTramitacaoResposta {
  filtros_aplicados: RelatorioFiltroInput;
  descricao_filtros: string[];
  nome_unidade: string | null;
  /** Total do recorte; a lista, os atrasos e as médias são dos `qtd_listados`. */
  qtd_processos: number;
  qtd_listados: number;
  cortado: boolean;
  qtd_processos_com_atraso: number;
  minutos_medio_por_processo: number;
  por_unidade: TramitacaoPorUnidade[];
  processos: TramitacaoProcesso[];
}

// Fase 6.3 — Relatório de assinaturas
export type StatusSolicitacaoAssin = "pendente" | "concluida" | "cancelada";

export interface AssinaturasFiltroInput {
  /** Recorte comum, sobre o PROCESSO da solicitação. */
  id_unidade?: number;
  modo_unidade?: ModoUnidadeRelatorio;
  id_assunto?: number;
  id_tipo_processo?: number;
  id_servico?: number;
  /** Dia LOCAL, `AAAA-MM-DD`, pela data do pedido ou da conclusão. */
  desde?: string;
  ate?: string;
  data_base?: "pedido" | "conclusao";
  id_solicitante?: number;
  id_assinante?: number;
  status?: StatusSolicitacaoAssin;
  max_rows?: number;
}

export interface AssinaturasTotais {
  total: number;
  pendentes: number;
  concluidas: number;
  canceladas: number;
  minutos_medio_conclusao: number;
}

export interface AssinanteAgregado {
  id_assinante: number;
  nome: string | null;
  pendentes: number;
  concluidas: number;
  minutos_medio: number;
}

export interface SolicitanteAgregado {
  id_solicitante: number;
  nome: string | null;
  total: number;
  pendentes: number;
  concluidas: number;
  canceladas: number;
}

export interface SolicitacaoRow {
  id: number;
  id_processo: number;
  numero_processo: string | null;
  id_solicitante: number;
  nome_solicitante: string | null;
  status: StatusSolicitacaoAssin;
  dt_inicio: string;
  dt_fim: string | null;
  minutos_decorridos: number | null;
  qtd_assinantes: number;
  qtd_assinantes_concluidos: number;
  qtd_anexos: number;
  qtd_anexos_assinados: number;
  assinantes_resumo: string[];
}

export interface RelatorioAssinaturasResposta {
  filtros_aplicados: AssinaturasFiltroInput;
  descricao_filtros: string[];
  /** Totais e agregados contam o recorte inteiro; só a lista tem teto. */
  totais: AssinaturasTotais;
  por_assinante: AssinanteAgregado[];
  por_solicitante: SolicitanteAgregado[];
  solicitacoes: SolicitacaoRow[];
  cortado: boolean;
}

// SI-34 — página gerencial: uma tela, cinco seções, cada uma pela SUA data.
export interface GerencialFiltroInput {
  id_unidade?: number;
  modo_unidade?: ModoUnidadeRelatorio;
  id_assunto?: number;
  id_tipo_processo?: number;
  id_servico?: number;
  desde?: string;
  ate?: string;
  dias_parado?: number;
}

/** Status do prazo do SERVIÇO (`prazos.calcular_prazo`). */
export type StatusPrazoRelatorio =
  | "sem_prazo"
  | "dentro_do_prazo"
  | "vencendo"
  | "atrasado"
  | "concluido_no_prazo"
  | "concluido_atrasado";

export interface GerencialResposta {
  descricao_filtros: string[];
  entrada: {
    abertos: number;
    por_canal: { canal: string | null; rotulo: string; count: number }[];
  };
  andamento: { em_andamento: number; em_transito: number; parados: number; dias_parado: number };
  saida: { arquivados: number; dias_medio_ate_arquivar: number | null };
  /** Prazo do serviço; os `*_sem_prazo` dizem quantos ficaram fora da conta. */
  prazos: {
    concluidos_no_prazo: number;
    concluidos_atrasados: number;
    concluidos_sem_prazo: number;
    dentro_do_prazo: number;
    vencendo: number;
    atrasados: number;
    em_aberto_sem_prazo: number;
  };
  tendencia: {
    granularidade: "semana" | "mes";
    desde: string;
    ate: string;
    pontos: { inicio: string; abertos: number; arquivados: number }[];
  };
  gargalos: {
    unidades: {
      id_unidade: number | null;
      unidade: string | null;
      /** Entradas na unidade: abertura (na dona) ou recebimento. */
      chegadas: number;
      com_prazo: number;
      atrasos: number;
      dias_medio: number | null;
    }[];
    cortado: boolean;
  };
  assinaturas: AssinaturasTotais;
  /** Cada número é o total de uma visão de `/relatorios/documentacao`. */
  documentacao: {
    /** Abertos no período cujo serviço exige documentos; situação de hoje. */
    pendentes: number;
    parciais: number;
    completos: number;
    sem_documentos_exigidos: number;
    /** Processos: pedido no período / aguardando hoje / respondido no período. */
    complementacao_pedida: number;
    aguardando_cidadao: number;
    complementacao_respondida: number;
    dias_medio_resposta: number | null;
  };
  /** SI-81 — avaliação de documentos (RF-04). A fila é a de hoje (bate com a
   * caixa "Para avaliar"); concluídos, decisões, taxa e tempo, no período. */
  avaliacao: {
    pendentes: number;
    prazo_vencido: number;
    devolvidos_sem_correcao: number;
    concluidos: number;
    documentos_decididos: number;
    documentos_devolvidos: number;
    /** % devolvidos ÷ decididos; null sem decisão no período. */
    taxa_devolucao: number | null;
    /** Por documento decidido: da entrada no pedido (ou do reenvio) à decisão. */
    minutos_medio_decisao: number | null;
    por_avaliador: { id_usuario: number; nome: string | null; pendentes: number; concluidos: number }[];
  };
}

/** Uma visão = a lista de um número do grupo Documentação. */
export type VisaoDocumentacao =
  | "documentos"
  | "doc_pendente"
  | "doc_parcial"
  | "doc_completo"
  | "compl_pedida"
  | "compl_aberta"
  | "compl_respondida";

export interface DocumentacaoFiltroInput extends RelatorioFiltroInput {
  visao?: VisaoDocumentacao;
}

export interface DocumentacaoProcessoRow {
  id: number;
  numero_processo: string;
  /** Hora de Brasília, sem fuso. */
  data_hora_abertura: string;
  servico: string | null;
  status_documental: StatusDocumental;
  obrigatorios_total: number;
  obrigatorios_enviados: number;
  /** O pedido de complementação mais recente do processo. */
  complementacao_status: "aberta" | "respondida" | "cancelada" | null;
  complementacao_pedida_em: string | null;
  complementacao_respondida_em: string | null;
  local_atual: string | null;
  nivel_sigilo: NivelSigilo;
}

export interface RelatorioDocumentacaoResposta {
  visao: VisaoDocumentacao;
  descricao_filtros: string[];
  totais: {
    total: number;
    pendentes: number;
    parciais: number;
    completos: number;
    aguardando_cidadao: number;
  };
  processos: DocumentacaoProcessoRow[];
  cortado: boolean;
}

// SI-35 — relatório montado pela própria pessoa. Espelha
// `backend/app/schemas/relatorio_montado.py`: catálogo FECHADO, o backend
// recusa (422) coluna ou chave fora dele. Sem CPF, telefone e e-mail.
export type ColunaMontado =
  | "nup" | "aberto_em" | "arquivado_em" | "situacao" | "tipo" | "assunto" | "servico"
  | "unidade_dona" | "local_atual" | "responsavel" | "manifestante" | "sigilo" | "origem" | "canal"
  | "ultima_movimentacao" | "dias_parado" | "prazo_situacao" | "prazo_previsto"
  | "doc_situacao" | "doc_obrigatorios" | "complementacao"
  | "tram_envios" | "tram_unidades" | "tram_atrasos" | "tram_ultimo_envio" | "tram_unidade_mais_tempo"
  | "ass_pedidas" | "ass_concluidas" | "ass_pendentes" | "ass_ultima_conclusao"
  | "aval_pendentes" | "corresponsaveis";
export type OrdemMontado =
  | "numero" | "aberto_em" | "arquivado_em" | "ultima_movimentacao"
  | "assunto" | "servico" | "unidade_dona" | "local_atual";
export type AgruparPorMontado = "situacao" | "tipo" | "unidade_dona" | "local_atual" | "assunto" | "servico";
export type TipoPeriodoMontado = "sem" | "fixo" | "ultimos_dias" | "mes_atual" | "mes_anterior" | "ano_atual";
export type StatusDocFiltroMontado = "sem_documentos_exigidos" | "pendente" | "parcial" | "completo";

export interface PeriodoMontado {
  tipo: TipoPeriodoMontado;
  desde?: string | null;
  ate?: string | null;
  dias?: number | null;
}

export interface FiltrosMontado {
  id_unidade?: number | null;
  modo_unidade?: ModoUnidadeRelatorio;
  id_assunto?: number | null;
  id_tipo_processo?: number | null;
  id_servico?: number | null;
  data_base?: "abertura" | "arquivamento";
  situacao?: SituacaoRelatorio | null;
  parado_ha_dias?: number | null;
  prazo?: StatusPrazoRelatorio | null;
  sigilo?: FiltroSigiloRelatorio | null;
  origem?: FiltroOrigemRelatorio | null;
  documentacao?: StatusDocFiltroMontado | null;
  complementacao_aberta?: boolean;
  com_atraso?: boolean;
  assinatura_pendente?: boolean;
  tem_corresponsavel?: boolean;
}

export interface DefinicaoMontado {
  versao?: 1;
  colunas: ColunaMontado[];
  filtros?: FiltrosMontado;
  periodo?: PeriodoMontado;
  agrupar_por?: AgruparPorMontado | null;
  ordem?: OrdemMontado | null;
  ordem_desc?: boolean;
}

export interface ColunaMontadoInfo {
  chave: ColunaMontado;
  rotulo: string;
  grupo: string;
  tipo: "texto" | "numero" | "data" | "data_hora";
}

export interface CatalogoMontado {
  colunas: ColunaMontadoInfo[];
  colunas_padrao: ColunaMontado[];
  ordens: Record<OrdemMontado, string>;
  agrupamentos: Record<AgruparPorMontado, string>;
  max_colunas: number;
}

export interface ResultadoMontado {
  definicao: DefinicaoMontado;
  colunas: ColunaMontadoInfo[];
  descricao_filtros: string[];
  desde: string | null;
  ate: string | null;
  totais: { total: number; em_andamento: number; em_transito: number; arquivados: number };
  rotulo_agrupamento: string | null;
  agrupamento: RelatorioBreakdownItem[] | null;
  linhas: {
    id: number;
    numero_processo: string;
    nivel_sigilo: NivelSigilo;
    /** Data e hora em ISO, hora de Brasília, sem fuso. */
    valores: Partial<Record<ColunaMontado, string | number | null>>;
  }[];
  cortado: boolean;
  avisos: string[];
}

export interface RelatorioSalvoResumo {
  id: number;
  nome: string;
  criado_em: string;
  atualizado_em: string;
}

export interface RelatorioSalvoOut extends RelatorioSalvoResumo {
  definicao: DefinicaoMontado;
  avisos: string[];
}

// Fase 7 — Jobs assíncronos
export type JobStatus = "pendente" | "em_andamento" | "concluido" | "falhou";

export interface JobOut {
  id: number;
  tipo: string;
  descricao: string | null;
  status: JobStatus;
  parametros: Record<string, unknown> | null;
  resultado_path: string | null;
  erro: string | null;
  id_usuario: number;
  nome_usuario: string | null;
  celery_task_id: string | null;
  criado_em: string;
  iniciado_em: string | null;
  concluido_em: string | null;
}

export interface AgendaItem {
  nome: string;
  task: string;
  schedule: string;
  kwargs: Record<string, unknown> | null;
}

// Fase 8 — Cidadão
export interface CidadaoMe {
  id: number;
  nome: string | null;
  cpf_cnpj: string | null;
  email: string | null;
  telefone: string | null;
  telefone_whatsapp: boolean;
  ativo: boolean;
  /** `null` = cadastro esperando a confirmação por e-mail. */
  email_verificado_em?: string | null;
}

export interface CidadaoLoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  cidadao: CidadaoMe;
}

export interface CidadaoCadastroInput {
  cpf_cnpj: string;
  nome: string;
  email: string;
  senha: string;
  telefone?: string;
  telefone_whatsapp?: boolean;
}

export interface CidadaoAssunto {
  id: number;
  assunto: string;
  tipo_processo: string | null;
}

export interface CidadaoEspecie {
  id: number;
  codigo: string;
  nome: string;
}

export interface CidadaoAnexo {
  id: number;
  descricao: string | null;
  e_doc: string | null;
  qtd_paginas: number | null;
  publico: boolean;
}

export interface CidadaoProcessoListItem {
  id: number;
  numero_processo: string;
  nup: string | null;
  data_hora_abertura: string;
  assunto: string | null;
  tipo_processo: string | null;
  local_atual: string | null;
  ativo: boolean;
  publico: boolean;
}

export interface CidadaoMovimentacao {
  id: number;
  data_hora_movimentacao: string;
  acao: string;
  unidade_responsavel: string | null;
  despacho_publico: string | null;
}

/** PR 5b — status reduzido do prazo no Portal do Cidadão. Linguagem
 * deliberadamente cuidadosa — sem "garantia", "SLA" ou "prazo legal". */
export type StatusPrazoCidadao =
  | "sem_previsao"
  | "dentro_da_previsao"
  | "proximo_do_prazo"
  | "fora_da_previsao"
  | "concluido";

/** PR 5b — bloco de prazo reduzido para o cidadão. SEM contagem de dias. */
export interface PrazoCidadao {
  prazo_estimado_em: string | null;
  status: StatusPrazoCidadao;
}

export interface CidadaoProcessoDetail extends CidadaoProcessoListItem {
  observacao: string | null;
  corpo: string | null;
  especie_nome: string | null;
  ccd_codigo: string | null;
  ccd_nome: string | null;
  movimentacoes: CidadaoMovimentacao[];
  anexos: CidadaoAnexo[];
  /** PR 5b — sempre presente. status='sem_previsao' em legado. */
  prazo: PrazoCidadao;
}

export interface AbrirProcessoCidadaoInput {
  id_assunto: number;
  corpo: string;
  observacao?: string;
  id_especie_documental?: number;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** SEC-1 Commit 5 — Rotas que NÃO devem disparar redirect ao receber
 * 403 + X-Must-Change-Password=true. Evita loop (já está na tela / no
 * login) e protege o portal do cidadão (cookie/fluxo separado). */
function _suprimeRedirectMustChange(pathname: string): boolean {
  if (pathname === "/login") return true;
  if (pathname === "/alterar-senha-obrigatoria") return true;
  if (pathname.startsWith("/cidadao/")) return true;
  return false;
}

/** SEC-1 Commit 5 — Interceptor de 403 com header X-Must-Change-Password.
 * Roda **apenas no browser** (escopo admin/servidor — request() não é usada
 * pelo portal do cidadão). Faz hard navigation via window.location.assign
 * para garantir que toda a árvore React remonte sem o layout principal. */
function _interceptaMustChangePassword(res: Response): void {
  if (typeof window === "undefined") return;
  if (res.status !== 403) return;
  if (res.headers.get("x-must-change-password") !== "true") return;
  const pathname = window.location.pathname;
  if (_suprimeRedirectMustChange(pathname)) return;
  window.location.assign("/alterar-senha-obrigatoria");
}

/** Sessão expirada — interceptor de 401 em `request()` (escopo admin/servidor;
 * o portal do cidadão usa `requestCidadao`, que não passa por aqui e por isso
 * nunca dispara este redirect pro login do admin).
 *
 * Guard de disparo único: o sino de notificações faz poll e, quando o token
 * expira em pleno uso, várias chamadas tomam 401 quase ao mesmo tempo. Sem o
 * guard, cada uma chamaria `window.location.assign` — mesmo destino, mas
 * ruído. `_redirecionandoSessaoExpirada` garante um redirect só; a navegação
 * real destrói o módulo (e o estado junto), então não precisa ser resetado
 * em produção — só em teste, via `_resetGuardSessaoExpiradaParaTeste`. */
let _redirecionandoSessaoExpirada = false;

/** Rotas/paths onde um 401 NÃO deve virar redirect pro login do admin. */
function _suprimeRedirectSessaoExpirada(pathname: string, path: string): boolean {
  // A própria requisição de login: 401 aqui é credencial errada, não sessão
  // expirada. Precisa aparecer na tela (mensagem "e-mail ou senha inválidos"),
  // não virar redirect — senão a tela de login vira um loop.
  if (path === "/auth/login" || path.startsWith("/auth/login/")) return true;
  // Já na tela de login (ou numa das telas de conta sob ela — código de 2FA,
  // redefinir senha, convite): redirecionar para /login é ruído e pode laçar
  // com o middleware.
  if (pathname === "/login" || pathname.startsWith("/login/")) return true;
  // Portal do cidadão: cookie e login próprios (aprimora_cidadao_token,
  // /cidadao/login). Defensivo — `request()` não é usada pelo cidadão hoje,
  // mas um 401 vindo de uma página `/cidadao/*` não pode mandar pro login
  // do admin.
  if (pathname.startsWith("/cidadao")) return true;
  return false;
}

function _interceptaSessaoExpirada(res: Response, path: string): void {
  if (typeof window === "undefined") return;
  if (res.status !== 401) return;
  const pathname = window.location.pathname;
  if (_suprimeRedirectSessaoExpirada(pathname, path)) return;
  if (_redirecionandoSessaoExpirada) return;
  _redirecionandoSessaoExpirada = true;
  window.location.assign("/login");
}

/** Exportado só para teste: reseta o guard de disparo único entre casos. */
export function _resetGuardSessaoExpiradaParaTeste(): void {
  _redirecionandoSessaoExpirada = false;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string
): Promise<T> {
  const headers = new Headers(init.headers);
  // Não setar Content-Type para FormData — fetch monta o boundary sozinho.
  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // Cookie HttpOnly: JS não pode ler (`readCookie` retorna null). O navegador
  // envia o cookie automaticamente em requests same-origin, e o backend tem
  // fallback em `get_current_user`. Só usamos Bearer se houver token explícito
  // (testes, scripts curl).
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "include",  // garante envio de cookies cross-origin (dev: 8090 → 3000)
  });
  // SEC-1: interceptor antes do parsing — não importa o corpo da resposta,
  // o redirect já está em curso. O throw abaixo segue normal para o caller
  // que pode estar em meio a uma mutation (vai cair em catch sem efeito,
  // pois o navegador já está navegando).
  _interceptaMustChangePassword(res);
  // Sessão expirada — mesma lógica: dispara o redirect antes de tentar
  // interpretar o corpo. path === "/auth/login" é a exceção que evita o
  // loop na tela de login (ver `_suprimeRedirectSessaoExpirada`).
  _interceptaSessaoExpirada(res, path);
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail.map((d: any) => d.msg).join("; ")
          : `Erro ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

// Versão da função `request` que usa o cookie `aprimora_cidadao_token` em vez
// do cookie de admin. Necessária pra coexistência (mesmo navegador pode estar
// logado como admin E como cidadão sem que um sobrescreva o outro).
async function requestCidadao<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // Cookie HttpOnly (aprimora_cidadao_token) enviado automaticamente same-origin.
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "include",
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data?.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail.map((d: any) => d.msg).join("; ")
          : `Erro ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export function anexoDownloadUrl(anexoId: number): string {
  // Auth via cookie `aprimora_token` (servida no fallback do backend).
  return `${BROWSER_API_URL}/anexos/${anexoId}/download`;
}

export function anexoInlineUrl(anexoId: number): string {
  return `${BROWSER_API_URL}/anexos/${anexoId}/download?inline=1`;
}

/** PDF carimbado do anexo. `processoId` diz qual número de processo vai no
 *  carimbo — o mesmo anexo pode estar em mais de um processo (SI-70). */
export function anexoCarimbadoUrl(
  anexoId: number,
  { processoId, inline = true }: { processoId?: number; inline?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (processoId !== undefined) params.set("processo_id", String(processoId));
  if (!inline) params.set("inline", "false");
  const qs = params.toString();
  return `${BROWSER_API_URL}/anexos/${anexoId}/carimbado.pdf${qs ? `?${qs}` : ""}`;
}

export function processoCapaUrl(processoId: number, inline = true): string {
  return `${BROWSER_API_URL}/processos/${processoId}/capa.pdf${inline ? "" : "?inline=false"}`;
}

export function processoCompletoUrl(processoId: number, inline = true): string {
  return `${BROWSER_API_URL}/processos/${processoId}/completo.pdf${inline ? "" : "?inline=false"}`;
}

export function etiquetaUnicaUrl(processoId: number, inline = true): string {
  return `${BROWSER_API_URL}/processos/${processoId}/etiqueta-unica.pdf${inline ? "" : "?inline=false"}`;
}

export function etiquetaDuplaUrl(processoId: number, inline = true): string {
  return `${BROWSER_API_URL}/processos/${processoId}/etiqueta-dupla.pdf${inline ? "" : "?inline=false"}`;
}

/** F7 — folha de ocorrências: Data/Hora · Ocorrência · Usuário/Unidade · Observação. */
export function folhaOcorrenciasUrl(processoId: number, inline = true): string {
  return `${BROWSER_API_URL}/processos/${processoId}/folha-ocorrencias.pdf${inline ? "" : "?inline=false"}`;
}

export function comprovanteUrl(
  encaminhamentoId: number,
  tipo: "envio" | "recebimento",
  inline = true,
): string {
  const qs = inline ? `tipo=${tipo}` : `tipo=${tipo}&inline=false`;
  return `${BROWSER_API_URL}/processos/encaminhamentos/${encaminhamentoId}/comprovante.pdf?${qs}`;
}

function relatorioQs(f: RelatorioFiltroInput): string {
  return qs({
    id_unidade: f.id_unidade,
    // O modo só faz sentido com uma unidade escolhida.
    modo_unidade: f.id_unidade ? f.modo_unidade : undefined,
    id_assunto: f.id_assunto,
    id_tipo_processo: f.id_tipo_processo,
    id_servico: f.id_servico,
    desde: f.desde,
    ate: f.ate,
    data_base: f.data_base,
    situacao: f.situacao,
    parado_ha_dias: f.parado_ha_dias,
    prazo: f.prazo,
    sigilo: f.sigilo,
    origem: f.origem,
    com_atraso: f.com_atraso || undefined,
    max_rows: f.max_rows,
  });
}

function documentacaoQs(f: DocumentacaoFiltroInput): string {
  return qs({
    id_unidade: f.id_unidade,
    modo_unidade: f.id_unidade ? f.modo_unidade : undefined,
    id_assunto: f.id_assunto,
    id_tipo_processo: f.id_tipo_processo,
    id_servico: f.id_servico,
    desde: f.desde,
    ate: f.ate,
    visao: f.visao,
    max_rows: f.max_rows,
  });
}

export function documentacaoCsvUrl(f: DocumentacaoFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/documentacao.csv${documentacaoQs(f)}`;
}

export function documentacaoPdfUrl(f: DocumentacaoFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/documentacao.pdf${documentacaoQs(f)}`;
}

/** SI-35 — a definição vai em JSON no `d`: o CSV e o PDF são links comuns. */
function montadoQs(d: DefinicaoMontado, extra: Record<string, string | undefined> = {}): string {
  return qs({ d: JSON.stringify(d), ...extra });
}

export function montadoCsvUrl(d: DefinicaoMontado): string {
  return `${BROWSER_API_URL}/relatorios/montado.csv${montadoQs(d)}`;
}

export function montadoPdfUrl(d: DefinicaoMontado, nome?: string): string {
  return `${BROWSER_API_URL}/relatorios/montado.pdf${montadoQs(d, { nome: nome || undefined })}`;
}

function gerencialQs(f: GerencialFiltroInput): string {
  return qs({
    id_unidade: f.id_unidade,
    modo_unidade: f.id_unidade ? f.modo_unidade : undefined,
    id_assunto: f.id_assunto,
    id_tipo_processo: f.id_tipo_processo,
    id_servico: f.id_servico,
    desde: f.desde,
    ate: f.ate,
    dias_parado: f.dias_parado,
  });
}

export function gerencialPdfUrl(f: GerencialFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/gerencial.pdf${gerencialQs(f)}`;
}

export function relatorioCsvUrl(f: RelatorioFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/processos.csv${relatorioQs(f)}`;
}

export function relatorioPdfUrl(f: RelatorioFiltroInput, inline = true): string {
  const baseQs = relatorioQs(f);
  if (inline) return `${BROWSER_API_URL}/relatorios/processos.pdf${baseQs}`;
  const sep = baseQs ? "&" : "?";
  return `${BROWSER_API_URL}/relatorios/processos.pdf${baseQs}${sep}inline=false`;
}

export function tramitacaoCsvUrl(f: RelatorioFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/tramitacao.csv${relatorioQs(f)}`;
}

export function tramitacaoPdfUrl(f: RelatorioFiltroInput, inline = true): string {
  const baseQs = relatorioQs(f);
  if (inline) return `${BROWSER_API_URL}/relatorios/tramitacao.pdf${baseQs}`;
  const sep = baseQs ? "&" : "?";
  return `${BROWSER_API_URL}/relatorios/tramitacao.pdf${baseQs}${sep}inline=false`;
}

function assinaturasQs(f: AssinaturasFiltroInput): string {
  return qs({
    id_unidade: f.id_unidade,
    modo_unidade: f.id_unidade ? f.modo_unidade : undefined,
    id_assunto: f.id_assunto,
    id_tipo_processo: f.id_tipo_processo,
    id_servico: f.id_servico,
    desde: f.desde,
    ate: f.ate,
    data_base: f.data_base,
    id_solicitante: f.id_solicitante,
    id_assinante: f.id_assinante,
    status: f.status,
    max_rows: f.max_rows,
  });
}

export function assinaturasCsvUrl(f: AssinaturasFiltroInput): string {
  return `${BROWSER_API_URL}/relatorios/assinaturas.csv${assinaturasQs(f)}`;
}

export function assinaturasPdfUrl(f: AssinaturasFiltroInput, inline = true): string {
  const baseQs = assinaturasQs(f);
  if (inline) return `${BROWSER_API_URL}/relatorios/assinaturas.pdf${baseQs}`;
  const sep = baseQs ? "&" : "?";
  return `${BROWSER_API_URL}/relatorios/assinaturas.pdf${baseQs}${sep}inline=false`;
}

export function jobResultadoUrl(jobId: number): string {
  return `${BROWSER_API_URL}/jobs/${jobId}/resultado`;
}

export interface AnexoUploadInput {
  file: File;
  descricao?: string;
  id_tipo_anexo?: number;
  publico?: boolean;
}

// Minutas de documento + templates (editor interno / Google Docs)
export type MinutaOrigem = "interno" | "google";
export type MinutaStatus = "rascunho" | "finalizada" | "cancelada";
/** SI-62 — "despacho" = rascunho de despacho avulso. */
export type MinutaFinalidade = "documento" | "despacho";

/** Resposta de `POST /minutas/{id}/concluir-despacho` (SI-62). */
export interface DespachoConcluido {
  id: number;
  id_movimentacao: number | null;
  id_anexo: number | null;
}

export interface PlaceholderInfo {
  chave: string;
  descricao: string;
}

export interface TemplateDocumento {
  id: number;
  nome: string;
  descricao: string | null;
  // F10 — substitui a antiga `categoria` (texto livre).
  id_especie_documental: number | null;
  /** Quem ADMINISTRA o template (setorial) — não é precedência/visibilidade. */
  id_unidade_trabalho: number | null;
  corpo_html: string;
  placeholders_utilizados: string[] | null;
  ativo: boolean;
  /** SI-53 — padrão da prefeitura: vem selecionado ao redigir para quem não
   *  escolheu o seu (`meu_padrao`). No máximo um por prefeitura. */
  padrao: boolean;
  /** SI-87 — só quem criou vê e usa. Falso = de todos da prefeitura. */
  so_para_mim: boolean;
  /** SI-87 — o padrão que QUEM PEDIU escolheu ("Usar como meu padrão"). */
  meu_padrao: boolean;
  /** SI-87 — quem pediu é quem criou o modelo. */
  eh_meu: boolean;
  id_usuario_criacao: number | null;
  criado_em: string;
  atualizado_em: string | null;
}

/** `GET /templates-documento/estilo-impressao` — o mesmo que o PDF imprime. */
export interface EstiloImpressao {
  css: string;
  css_tela: string;
  /** Brasão e nome da prefeitura, acima do título. */
  cabecalho_html: string;
  /** Endereço e contatos; vazio quando a prefeitura não tem nenhum. */
  rodape_html: string;
}

export interface TemplateDocumentoInput {
  nome: string;
  descricao?: string | null;
  id_especie_documental?: number | null;
  id_unidade_trabalho?: number | null;
  corpo_html: string;
  ativo?: boolean;
  /** Marcar desmarca o padrão anterior da prefeitura. */
  padrao?: boolean;
  /** SI-87 — sem `minuta_template.inserir`, o servidor só aceita `true`. */
  so_para_mim?: boolean;
}

export interface Minuta {
  id: number;
  id_processo: number;
  id_template_origem: number | null;
  titulo: string;
  /** F10 — alimenta `{{destinatario.nome}}`; sem fonte automática. */
  destinatario: string | null;
  origem: MinutaOrigem;
  finalidade: MinutaFinalidade;
  status: MinutaStatus;
  versao: number;
  corpo_html: string | null;
  google_doc_id: string | null;
  google_doc_url: string | null;
  id_anexo_final: number | null;
  id_usuario_criacao: number;
  id_usuario_finalizacao: number | null;
  finalizada_em: string | null;
  criado_em: string;
  atualizado_em: string | null;
  /** SI-72 — rascunho que, finalizado, vira a versão nova deste anexo. */
  id_anexo_substitui?: number | null;
  motivo_versao?: string | null;
}

export interface MinutaListItem {
  id: number;
  id_processo: number;
  titulo: string;
  origem: MinutaOrigem;
  finalidade: MinutaFinalidade;
  status: MinutaStatus;
  versao: number;
  id_anexo_final: number | null;
  id_usuario_criacao: number;
  criado_em: string;
  atualizado_em: string | null;
  /** SI-72 — rascunho de versão nova de um anexo. */
  id_anexo_substitui?: number | null;
}

// ---------- Pagamentos (PAG-1) — cadastros ----------
export interface Fornecedor {
  id: number;
  tipo_pessoa: "FISICA" | "JURIDICA";
  cnpj_cpf: string;
  nome: string;
  situacao_cadastral: "REGULAR" | "PENDENTE" | "IRREGULAR";
  motivo_pendencia: string | null;
  tem_dados_bancarios: boolean;
  criado_em: string;
  atualizado_em: string | null;
}

export interface FornecedorSituacaoHistorico {
  id: number;
  situacao: "REGULAR" | "PENDENTE" | "IRREGULAR";
  motivo: string | null;
  id_usuario: number | null;
  criado_em: string;
}

export interface DadosBancarios {
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  chave_pix: string | null;
}

export interface NaturezaDespesa {
  id: number;
  codigo: string;
  descricao: string;
  criticidade_padrao: "URGENTE" | "ALTA" | "MEDIA" | "BAIXA";
  ativa: boolean;
  criado_em: string;
  atualizado_em: string | null;
}

export interface FonteRecursos {
  id: number;
  codigo: string;
  descricao: string;
  grupos_despesa_permitidos: string[];
  // v2.0
  exercicio: number | null;
  esfera_origem: string | null;
  tipo_vinculacao: string | null;
  /** SI-114 — a despesa paga com a fonte conta para este índice; nulo = nenhum. */
  indice_aplicacao?: "SAUDE" | "EDUCACAO" | null;
  situacao: "ATIVA" | "SUSPENSA" | "ENCERRADA";
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

/** Uma receita da base dos índices (catálogo do Ramom, SI-114/SI-115). */
export interface TipoReceitaIndice {
  chave: string;
  rotulo: string;
  base_saude: boolean;
  base_educacao: boolean;
  retencao_fundeb: boolean;
}

export interface ReceitasIndice {
  exercicio: number;
  tipos: TipoReceitaIndice[];
  lancamentos: { mes: number; tipo: string; valor: string | number }[];
}

/** Saúde (15%) ou Educação (25%) no exercício, até `calculado_ate`. */
export interface IndiceConstitucional {
  chave: "saude" | "educacao";
  rotulo: string;
  minimo_pct: string | number;
  base: string | number;
  minimo: string | number;
  aplicado: string | number;
  /** Educação: os 20% retidos para o Fundeb, que já contam como aplicados. */
  retencao_fundeb: string | number;
  aplicado_proprio: string | number;
  percentual: string | number | null;
  falta: string | number;
  atingido: boolean;
}

export interface IndicesConstitucionais {
  exercicio: number;
  /** Data civil do corte; nulo = nenhuma receita lançada no exercício. */
  calculado_ate: string | null;
  meses_lancados: number[];
  indices: IndiceConstitucional[];
  fontes_saude: number;
  fontes_educacao: number;
}

export interface ContaBancaria {
  id: number;
  nome: string;
  banco: string;
  agencia: string;
  conta: string;
  id_fonte_recursos: number;
  grupo_despesa: "PESSOAL" | "CUSTEIO" | "INVESTIMENTO" | "DIVIDA" | "OUTRAS";
  saldo_inicial: string;
  saldo_minimo_alerta: string;
  ativa: boolean;
  // v2.0
  digito: string | null;
  tipo: string | null;
  titularidade: string | null;
  orgao_gestor: string | null;
  finalidade: string | null;
  data_abertura: string | null;
  modo_movimentacao: "PAGA" | "RECEBE" | "TRANSFERE" | "RESTRITA";
  criado_em: string;
  atualizado_em: string | null;
}

// Caixa — movimentações e painel de saldo (Decimals/dates chegam como string)
export type TipoMovimentacao = "ENTRADA" | "SAIDA";
export type OrigemMovimentacao = "APORTE" | "RECEITA" | "AJUSTE" | "PAGAMENTO" | "ESTORNO";

export interface Movimentacao {
  id: number;
  id_conta: number;
  tipo: TipoMovimentacao;
  valor: string;
  origem: OrigemMovimentacao;
  data: string;
  descricao: string | null;
  id_usuario: number | null;
  criado_em: string;
}

export interface MovimentacaoInput {
  id_conta: number;
  tipo: TipoMovimentacao;
  valor: number;
  origem: OrigemMovimentacao;
  data: string;
  descricao?: string | null;
}

// Conciliação bancária (Onda B / Fase 3)
export interface ExtratoBancario {
  id: number;
  id_conta: number;
  nome_arquivo: string;
  formato: string;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  status_processamento: string;
  qtd_lancamentos: number;
  importado_em: string;
}

export interface LancamentoExtrato {
  id: number;
  id_extrato: number;
  data: string;
  historico: string;
  documento: string | null;
  favorecido: string | null;
  valor: string;
  tipo: "CREDITO" | "DEBITO";
  conciliado: boolean;
  id_externo: string | null;
}

/** EXATA = mesmo valor e mesma data; PROVAVEL = mesmo valor, até 3 dias de diferença. */
export type TipoCorrespondencia = "EXATA" | "PROVAVEL";

export interface SugestaoBaixa {
  id_lancamento: number;
  lancamento_data: string;
  lancamento_historico: string;
  lancamento_valor: string;
  id_movimentacao: number;
  id_parcela: number | null;
  id_debito: number | null;
  nome_fornecedor: string | null;
  movimentacao_data: string;
  movimentacao_valor: string;
  tipo_correspondencia: TipoCorrespondencia;
}

export interface ConciliacaoBancaria {
  id: number;
  id_lancamento: number;
  id_movimentacao: number | null;
  id_parcela: number | null;
  tipo_correspondencia: string;
  criado_em: string;
}

export interface ImportarExtratoInput {
  id_conta: number;
  nome_arquivo: string;
  formato?: "CSV" | "OFX" | "XLSX" | "CNAB240";
  conteudo: string;
}

/** Relato da importação (C2.2). `ignorados_por_id_externo` só se aplica a
 * formato com id de lançamento (OFX) — linha cujo (conta, FITID) já existe
 * é pulada. `possiveis_duplicatas` é aviso (data+valor+tipo já existentes
 * na conta) e NÃO foi pulado. */
export interface ImportarExtratoResultado {
  total_no_arquivo: number;
  importados: number;
  ignorados_por_id_externo: number;
  possiveis_duplicatas: number;
  extrato: ExtratoBancario;
}

export interface SaldoConta {
  id_conta: number;
  saldo_inicial: string;
  total_entradas: string;
  total_saidas: string;
  saldo_atual: string;
  comprometido: string;
  disponivel: string;
  // v2.0 — 5 saldos
  bloqueado: string;
  saldo_bancario: string;
  saldo_conciliado: string;
  disponivel_projetado: string;
}

export interface ContaSaldoPainel {
  id_conta: number;
  nome: string;
  banco: string;
  grupo_despesa: string;
  saldo_inicial: string;
  total_entradas: string;
  total_saidas: string;
  saldo_atual: string;
  comprometido: string;
  disponivel: string;
  saldo_minimo_alerta: string;
  abaixo_minimo: boolean;
  // v2.0
  bloqueado: string;
  saldo_conciliado: string;
  disponivel_projetado: string;
}

export interface BloqueioSaldo {
  id: number;
  id_conta: number;
  valor: string;
  motivo: string;
  periodo_inicio: string;
  periodo_fim: string | null;
  id_usuario_responsavel: number | null;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string | null;
}

export interface BloqueioSaldoInput {
  id_conta: number;
  valor: number;
  motivo: string;
  periodo_inicio: string;
  periodo_fim?: string | null;
}

/** Categoria da fila cronológica (F3, spec §4.4) — deriva a categoria dos
 *  débitos vinculados ao contrato quando não há categoria própria no débito. */
export type CategoriaContrato = "BENS" | "LOCACOES" | "SERVICOS" | "OBRAS";

export const CATEGORIA_CONTRATO_LABEL: Record<CategoriaContrato, string> = {
  BENS: "Bens",
  LOCACOES: "Locações",
  SERVICOS: "Serviços",
  OBRAS: "Obras",
};

export interface Contrato {
  id: number;
  numero: string;
  id_fornecedor: number;
  id_unidade: number;
  objeto: string;
  vigencia_inicio: string;
  vigencia_fim: string;
  valor_total: string;
  // Obrigatória no `ContratoCreate` do backend desde a 0107/Task 2 — pode vir
  // `null` num contrato legado que ainda não passou pelo backfill (defensivo).
  categoria: CategoriaContrato | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface Alcada {
  id: number;
  id_usuario: number;
  id_natureza: number | null;
  valor_maximo: string;
  criado_em: string;
  atualizado_em: string | null;
}

// ---------- Pagamentos (R2) — débitos, parcelas, autorização, OP ----------
export type StatusParcela = "A_PAGAR" | "LIBERADA" | "PAGA" | "CANCELADA";

export interface Parcela {
  id: number; id_debito: number; numero: number; valor: string; vencimento: string;
  status: StatusParcela; data_pagamento: string | null;
  forma_pagamento: string | null; id_movimentacao: number | null;
  data_liberacao?: string | null; id_usuario_liberacao?: number | null;
  data_prevista_pagamento?: string | null;
}

/** Categoria da fila cronológica — espelha `CategoriaLit` (backend). */
export type CategoriaDebito = "BENS" | "LOCACOES" | "SERVICOS" | "OBRAS";

export interface Debito {
  id: number; id_fornecedor: number; nome_fornecedor: string; id_natureza: number;
  id_fonte_recursos: number; id_conta: number | null; id_conta_pagadora: number | null;
  id_contrato: number | null; valor_total: string; competencia: string;
  numero_ne: string | null; numero_nf: string | null; criticidade: string; urgente: boolean;
  justificativa_urgencia: string | null; descricao: string;
  id_usuario_solicitante: number;
  liquidacao_confirmada: boolean; data_liquidacao: string | null;
  // Só relevante sem contrato: com contrato, a categoria é a dele.
  categoria?: CategoriaDebito | null;
  criado_em: string; atualizado_em: string | null;
}

export interface DebitoHistorico {
  id: number; acao: string; status_anterior: string | null; status_novo: string;
  justificativa: string | null; id_usuario: number | null; nome_usuario: string | null;
  criado_em: string;
}

/** Marca "prioridade pedida" de uma despesa (SI-109). `mensagem` só vem
 *  para a tesouraria e para quem pediu; `tem_mensagem` diz só que existe. */
export interface PrioridadePedida {
  pedida_em: string;
  id_usuario: number;
  pedida_por: string | null;
  tem_mensagem: boolean;
  mensagem: string | null;
}

export interface DebitoDetalhe extends DebitoOut {
  parcelas: Parcela[]; historico: DebitoHistorico[];
  prioridade?: PrioridadePedida | null;
  pode_pedir_prioridade?: boolean;
}

// Tipos para o novo fluxo de pagamentos (F1, Tarefa 7+)
export type SituacaoTramitacao =
  | "RASCUNHO"
  | "AGUARDANDO_GESTOR"
  | "AJUSTE_GESTOR"
  | "AGUARDANDO_VALIDACAO"
  | "AJUSTE_VALIDACAO"
  | "AGUARDANDO_AUTORIDADE"
  | "AJUSTE_AUTORIDADE"
  | "AUTORIZADA"
  | "REJEITADA_GESTOR"
  | "INDEFERIDA_AUTORIDADE"
  | "CANCELADA";

export type SituacaoFila =
  | "NAO_REGISTRADA"
  | "REGISTRADA"
  | "BLOQUEADA"
  | "ELEGIVEL"
  | "AGUARDANDO_DISPONIBILIDADE"
  | "EXCECAO_AUTORIZADA"
  | "CONCLUIDA"
  | "RETIRADA";

export type SituacaoPagamento =
  | "NAO_INICIADA"
  | "PROGRAMADA"
  | "ENVIADA_BANCO"
  | "EM_PROCESSAMENTO"
  | "PAGA_PARCIAL"
  | "PAGA"
  | "FALHOU"
  | "CANCELADA"
  | "ESTORNADA"
  | "CONCILIADA";

export interface DebitoOut extends Debito {
  situacao_tramitacao: SituacaoTramitacao;
  situacao_fila: SituacaoFila;
  situacao_pagamento: SituacaoPagamento;
  id_unidade: number;
  versao: number;
  lock_version: number;
  id_gestor_decisor: number | null;
  id_validador: number | null;
}

// ---------- Ordem cronológica (F3) ----------
/** Uma linha da fila, com `posicao` calculada por `row_number()` na consulta
 *  — nunca armazenada (espelha `PosicaoFilaItem`, backend). */
export interface PosicaoFilaItem {
  posicao: number;
  id_debito: number;
  fornecedor_nome: string;
  descricao: string;
  valor_total: string;
  marco_em: string;
  situacao: SituacaoFila;
  motivo_bloqueio: string | null;
  previsao_pagamento: string | null;
  tem_excecao: boolean;
}

/** Débitos agrupados pela chave `(id_unidade, id_fonte_recursos, categoria,
 *  exercicio)`, ordenados por `marco_em, id` (espelha `FilaCronologicaGrupo`). */
export interface FilaCronologicaGrupo {
  id_unidade: number;
  unidade_nome: string | null;
  id_fonte_recursos: number;
  fonte_nome: string;
  categoria: string;
  exercicio: number;
  itens: PosicaoFilaItem[];
}

export interface ExcecaoCronologicaOut {
  id: number;
  justificativa: string;
  fundamento: string;
  id_autoridade: number;
  data_autorizacao: string;
  criado_em: string;
  id_usuario_registro: number | null;
  documentos: { anexo_debito_ids?: number[] } | null;
}

export interface ExcecaoCronologicaInput {
  justificativa: string;
  fundamento: string;
  data_autorizacao: string;
  documentos?: number[] | null;
}

/** Posição de UM débito na fila (espelha `PosicaoDebitoOut`). ATENÇÃO:
 *  `total_grupo` muda de semântica quando o débito é terminal (review T3) —
 *  não comparar lado a lado com a tela `/m/pagamentos/fila`; apresentar como
 *  "posição N de M na fila". */
export interface PosicaoDebitoOut {
  posicao: number;
  total_grupo: number;
  situacao: SituacaoFila;
  motivo_bloqueio: string | null;
  marco_em: string;
  excecoes: ExcecaoCronologicaOut[];
}

// Payloads para as decisões do fluxo
export interface DecisaoPayload {
  lock_version: number;
}

export interface DecisaoJustificadaPayload extends DecisaoPayload {
  justificativa: string;
}

// Aprovar pelo detalhe é ordenar o pagamento: exige a conta pagadora, como a
// autorização em lote. A exceção de saldo (RN-15) só vale com justificativa.
export interface AutoridadeAprovarPayload extends DecisaoPayload {
  id_conta_pagadora: number;
  permitir_saldo_insuficiente?: boolean;
  justificativa_excecao?: string | null;
}

export type EtapaAjuste = "GESTOR" | "VALIDACAO" | "AUTORIDADE";
export type TipoAjuste = "MATERIAL" | "NAO_MATERIAL";
export type SituacaoPedidoAjuste = "ABERTO" | "RESPONDIDO" | "RESOLVIDO" | "CANCELADO";

/** F2 — substitui o `justificativa` solto por um pedido estruturado. */
export interface SolicitarAjustePayload extends DecisaoPayload {
  etapa: EtapaAjuste;
  motivo: string;
  descricao: string;
  transacao_responsavel: string;
  tipo: TipoAjuste;
  prazo?: string | null;
  campos_relacionados?: string[] | null;
}

/** Pedido adicional sobre um débito já em ajuste — etapa vem da situação atual. */
export interface PedidoAjusteCreatePayload {
  motivo: string;
  descricao: string;
  transacao_responsavel: string;
  tipo: TipoAjuste;
  prazo?: string | null;
  campos_relacionados?: string[] | null;
}

export interface PedidoAjusteResponderPayload {
  resposta: string;
}

export interface PedidoAjuste {
  id: number;
  id_debito: number;
  versao_debito: number;
  etapa_solicitante: EtapaAjuste;
  id_usuario_solicitante: number | null;
  motivo: string;
  descricao: string;
  transacao_responsavel: string;
  tipo: TipoAjuste;
  prazo: string | null;
  campos_relacionados: string[] | null;
  situacao: SituacaoPedidoAjuste;
  resposta: string | null;
  id_usuario_resposta: number | null;
  respondido_em: string | null;
  resolvido_em: string | null;
  criado_em: string;
}

/** Snapshot congelado dos campos materiais do débito antes de uma alteração
 *  material (F2, `GET /debitos/{id}/versoes`). */
export interface DebitoVersao {
  id: number;
  versao: number;
  dados: Record<string, unknown>;
  id_pedido_ajuste: number | null;
  motivo: string;
  id_usuario: number | null;
  criado_em: string;
}

/** Vínculo débito-anexo (F2, Task 5) — documento anexado a uma solicitação
 *  de pagamento, reaproveitando o storage de anexos de protocolo. */
export interface AnexoDebitoOut {
  id: number;
  id_anexo: number;
  nome: string | null;
  tamanho: number | null;
  tipo: string | null;
  versao_debito: number;
  id_pedido_ajuste: number | null;
  id_usuario: number | null;
  nome_usuario?: string | null;
  criado_em: string;
}

/** Pedido de ajuste `ABERTO` endereçado a uma transação do usuário (F2) —
 *  item de `MinhaFila.pendencias_ajuste`. */
export interface PendenciaAjuste {
  id_pedido: number;
  id_debito: number;
  descricao_debito: string;
  motivo: string;
  prazo: string | null;
  criado_em: string;
  etapa_solicitante: EtapaAjuste;
}

export interface OrdemPagamento {
  id: number; numero: string; valor_total: string; id_usuario_autorizador: number;
  nome_autorizador: string | null; qtd_debitos: number; criado_em: string;
  id_conta_pagadora?: number | null; valor_reservado?: string | null;
}

// ---------- export contábil (Onda C2, C2.1) ----------
export interface ExportContabilLote {
  id: number; numero: number;
  periodo_inicio: string | null; periodo_fim: string | null;
  formato_versao: string; qtd_eventos: number; hash_conteudo: string | null;
  id_usuario: number | null; nome_usuario?: string | null; gerado_em: string;
}

// ---------- sistema integrado M2M (Onda C2, C2.3) ----------
export interface SistemaIntegrado {
  id: number; nome: string; prefixo: string;
  escopo_leitura: boolean; escopo_escrita: boolean;
  ativo: boolean; criado_em: string; revogado_em: string | null;
  id_usuario_criador: number | null;
}

/** Só existe UMA vez, na resposta do POST de criação — `chave` (`<prefixo>.<segredo>`)
 * não é recuperável depois; a listagem devolve `SistemaIntegrado` sem ela. */
export interface SistemaIntegradoCriado extends SistemaIntegrado {
  chave: string;
}

export interface SistemaIntegradoInput {
  nome: string;
  escopo_leitura?: boolean;
  escopo_escrita?: boolean;
}

export interface ParcelaFila {
  id: number; id_debito: number; numero: number; valor: string; vencimento: string;
  nome_fornecedor: string; descricao_debito: string; vencida: boolean;
}

export interface MinhaFila {
  solicitar: Debito[] | null; validar: Debito[] | null;
  encaminhar: Debito[] | null; autorizar: Debito[] | null;
  liberar: ParcelaFila[] | null; pagar: ParcelaFila[] | null;
  pendencias_ajuste: PendenciaAjuste[] | null;
}

// ---------- filas agregadas por conta (autorização / liberação / tesouraria) ----------
export interface DebitoFilaItem {
  id: number; nome_fornecedor: string; descricao: string; natureza_codigo: string;
  natureza_descricao: string; competencia: string; urgente: boolean;
  aprovado_por: string | null; aprovado_em: string | null; valor_total: string;
}

export interface ParcelaFilaLibItem {
  id: number; id_debito: number; nome_fornecedor: string; descricao_debito: string;
  numero: number; qtd_parcelas: number; valor: string; vencimento: string;
  vencida: boolean; dias_atraso: number; op_numero: string | null; op_id: number | null;
  prioridade?: PrioridadePedida | null;
}

export interface ParcelaTesourariaItem extends ParcelaFilaLibItem {
  data_liberacao: string | null; liberado_por: string | null;
  data_prevista_pagamento: string | null; data_pagamento?: string | null;
}

export interface GrupoConta {
  id_conta: number; nome_conta: string; disponivel: string; abaixo_minimo: boolean;
}

// v2.0: contas elegíveis como conta pagadora de uma fonte (na autorização)
export interface ContaElegivel {
  id_conta: number; nome: string; banco: string; agencia: string; conta_mascarada: string;
  saldo_atual: string; disponivel: string; abaixo_minimo: boolean;
  // RF-AUT-05: reservado, conciliado, disponível projetado e última atualização.
  reservado: string; bloqueado: string; saldo_conciliado: string;
  disponivel_projetado: string; atualizado_em: string | null;
}

// RF-FON-06: ficha da fonte com contas + saldos
export interface FichaFonteConta {
  id_conta: number; nome: string; banco: string; conta_mascarada: string;
  ativa: boolean; modo_movimentacao: string;
  saldo_bancario: string; saldo_conciliado: string; reservado: string;
  bloqueado: string; disponivel_projetado: string; atualizado_em: string | null;
}
export interface FichaFonte {
  id_fonte: number; codigo: string; descricao: string; situacao: string;
  exercicio: number | null; tipo_vinculacao: string | null;
  disponivel_total: string; contas: FichaFonteConta[];
}

// Relatório de exceções (Onda C, C1.2). As linhas são heterogêneas: cada
// regra devolve os campos que fazem sentido para ela.
export interface RegraExcecao {
  codigo: string; titulo: string; descricao: string;
  severidade: "alta" | "media" | "baixa" | string;
  /** Total real; `exibindo` é quantas linhas vieram em `itens`. */
  total: number; exibindo: number;
  itens: Record<string, unknown>[];
}
export interface RelatorioExcecoes {
  gerado_em: string; total_excecoes: number; regras: RegraExcecao[];
}

// RF-VAL-06: item de checklist parametrizável (template)
export interface ChecklistItemTemplate {
  id: number; descricao: string; obrigatorio: boolean;
  id_natureza: number | null; ordem: number; ativo: boolean;
}

// RF-VAL-01/06: checklist documental do débito
export interface ChecklistItemDebito {
  id_checklist_item: number; descricao: string; obrigatorio: boolean;
  marcado: boolean; observacao: string | null; atualizado_em: string | null;
}

// RF-PNL-05: simulação do impacto de um pagamento
export interface SimulacaoAutorizacao {
  id_conta: number; valor_simulado: string;
  disponivel_antes: string; disponivel_projetado_apos: string; suficiente: boolean;
}

// v2.0: fila de autorização agrupada por FONTE (não mais por conta)
export interface FilaAutorizacaoFonteGrupo {
  id_fonte: number; codigo_fonte: string; descricao_fonte: string;
  debitos: DebitoFilaItem[]; contas_elegiveis: ContaElegivel[];
}

export interface FilaLiberacaoGrupo extends GrupoConta {
  parcelas: ParcelaFilaLibItem[];
}

export interface FilaTesourariaOut {
  liberadas: ParcelaTesourariaItem[];
  pagas_recentes: ParcelaTesourariaItem[];
}

// ---------- F4: retenções ----------
export type TipoRetencao = "IRRF" | "INSS" | "ISS" | "PIS_COFINS_CSLL" | "OUTRAS";

export interface Retencao {
  id: number; id_debito: number; tipo: TipoRetencao;
  descricao: string | null; base_calculo: string; aliquota: string | null;
  valor: string; recolhido: boolean;
  data_recolhimento: string | null; documento_recolhimento: string | null;
  criado_em: string; atualizado_em: string | null;
}

export interface RetencaoInput {
  tipo: TipoRetencao; descricao?: string | null;
  base_calculo: string; aliquota?: string | null; valor: string;
}

export interface RetencoesDebito {
  valor_bruto: string; valor_liquido: string; retencoes: Retencao[];
}

// ---------- F4: lote de pagamento ----------
export type SituacaoLote = "RASCUNHO" | "PROGRAMADO" | "ENVIADO" | "PROCESSADO" | "CANCELADO";
export type SituacaoLoteParcela = "PENDENTE" | "PAGA" | "FALHOU";

export interface LotePagamento {
  id: number; numero: string; id_conta_pagadora: number;
  situacao: SituacaoLote; data_programada: string | null; valor_total: string;
  id_anexo_comprovante: number | null;
  id_usuario: number; id_usuario_envio: number | null;
  enviado_em: string | null; processado_em: string | null;
  criado_em: string; atualizado_em: string | null;
}

export interface LotePagamentoParcela {
  id: number; id_lote: number; id_parcela: number;
  situacao: SituacaoLoteParcela; motivo_falha: string | null;
  criado_em: string; atualizado_em: string | null;
}

export interface LoteDetalhe extends LotePagamento {
  parcelas: LotePagamentoParcela[];
}

export interface RetornoParcelaInput {
  parcela_id: number; resultado: "PAGA" | "FALHOU";
  motivo_falha?: string | null; data_pagamento?: string | null;
  /** Como o banco pagou; ausente, o backend grava "TED". */
  forma_pagamento?: FormaPagamentoLote | null;
}

export type FormaPagamentoLote = "PIX" | "TED" | "BOLETO" | "DINHEIRO" | "OUTRO";

/** Parcela que pode entrar num lote, com fornecedor e descrição da despesa. */
export interface ParcelaElegivel extends Parcela {
  nome_fornecedor?: string | null;
  descricao_debito?: string | null;
  prioridade?: PrioridadePedida | null;
  id_conta_pagadora?: number | null;
}

// ---------- dashboard financeiro ----------
export interface DashboardKpis {
  saldo_total: string; disponivel_total: string; comprometido_total: string;
  a_pagar_30d: string; vencidas_qtd: number; vencidas_valor: string;
  pago_no_mes: string; aguardando_aprovacao_qtd: number; aguardando_autorizacao_qtd: number;
}

export interface FluxoMensalItem {
  mes: string; // 'YYYY-MM'
  entradas: string; saidas: string;
}

export interface ComposicaoItem {
  codigo: string; descricao: string; valor: string;
  /** Id da dimensão — a barra só é clicável quando ele existe. Nulo na linha
   *  agregada ("Outras"), que junta várias dimensões. */
  id?: number | null;
}

export interface DebitoResumoItem {
  id: number; nome_fornecedor: string; descricao: string; valor_total: string;
  // `status`: valor legado calculado no backend (F5) — mantido no payload;
  // a verdade são as duas colunas abaixo.
  status: string; competencia: string;
  situacao_tramitacao: SituacaoTramitacao;
  situacao_pagamento: SituacaoPagamento;
}

export interface ParcelaAlertaItem {
  id: number; id_debito: number; nome_fornecedor: string; valor: string;
  vencimento: string; dias_atraso: number;
}

export interface ContaAlertaItem {
  id_conta: number; nome: string; saldo_atual: string; saldo_minimo_alerta: string;
}

export interface DashboardAlertas {
  parcelas_vencidas: ParcelaAlertaItem[];
  parcelas_7dias: ParcelaAlertaItem[];
  contas_abaixo_minimo: ContaAlertaItem[];
}

export interface EtapaValorItem {
  chave: string;
  rotulo: string;
  qtd: number;
  /** O valor é o que a contagem não diz. */
  valor: string | number;
}

export interface EnvelhecimentoItem {
  faixa: string;
  qtd: number;
  valor: string | number;
}

export interface FluxoSemanalItem {
  semana: string;
  rotulo: string;
  entraram: number;
  autorizadas: number;
}

/** Uma linha do drill-down do "Despesas por etapa" (SI-85). Nas etapas de
 *  débito `id` é o débito; nas de parcela, a parcela (e `valor` é o dela).
 *  `id_debito` é sempre para onde a linha leva. */
export interface ItemEtapaPanorama {
  id: number;
  id_debito: number;
  nome_fornecedor: string;
  descricao: string;
  valor: string;
  urgente: boolean;
  criado_em: string;
  parado_desde: string | null;
  parcela_numero: number | null;
  qtd_parcelas: number | null;
  vencimento: string | null;
  vencida: boolean;
  /** Só nas autorizações do gráfico de fluxo: quando o ato aconteceu. */
  autorizado_em?: string | null;
}

/** Uma opção do filtro por secretaria do painel de Despesa (SI-95). */
export interface SecretariaFiltro {
  id: number;
  sigla: string | null;
  nome: string;
}

export interface ItensEtapaPanorama {
  chave: string;
  rotulo: string;
  tipo: "debito" | "parcela";
  itens: ItemEtapaPanorama[];
}

/** Uma linha do drill-down de pagamentos e movimentações do painel (SI-85).
 *  Pagamento traz a despesa; aporte, receita e ajuste, não. */
export interface ItemMovimentacao {
  id: number;
  data: string;
  tipo: "ENTRADA" | "SAIDA" | string;
  origem: string;
  valor: string;
  descricao: string | null;
  id_conta: number;
  nome_conta: string;
  id_debito: number | null;
  nome_fornecedor: string | null;
  descricao_debito: string | null;
}

/** Uma conta ativa no drill-down de "Saldo total"/"Disponível" (SI-85). */
export interface ItemConta {
  id_conta: number;
  nome: string;
  banco: string;
  saldo_atual: string;
  comprometido: string;
  bloqueado: string;
  disponivel: string;
}

export interface ItensMovimentacao {
  chave: string;
  rotulo: string;
  itens: ItemMovimentacao[];
}

/** Uma conta ativa nos cards "Saldo nas contas" e "Saldo não comprometido"
 *  (SI-105). `conta` vem mascarada; `nao_comprometido` = saldo −
 *  comprometido − bloqueado (o "Disponível" do Caixa). */
export interface ContaTopo {
  id_conta: number;
  nome: string;
  banco: string;
  agencia: string;
  conta: string;
  id_fonte: number | null;
  fonte_codigo: string | null;
  fonte_descricao: string | null;
  /** Fim do período do último extrato (ou o dia da importação). */
  ultimo_extrato: string | null;
  /** Quando esse extrato foi importado (instante da API, UTC sem fuso). */
  ultimo_extrato_importado_em: string | null;
  dias_sem_extrato: number | null;
  saldo_atual: string | number;
  comprometido: string | number;
  bloqueado: string | number;
  nao_comprometido: string | number;
}

/** O não comprometido das contas de uma fonte contra o que aguarda
 *  autorização nela (SI-105). */
export interface FonteTopo {
  id_fonte: number;
  codigo: string;
  descricao: string;
  nao_comprometido: string | number;
  aguardando_autorizacao: string | number;
  qtd_aguardando: number;
  excede: boolean;
}

/** Uma parcela autorizada e não paga (SI-105). `id` é a parcela. */
export interface ItemAutorizadoTopo {
  id: number;
  id_debito: number;
  nome_fornecedor: string;
  descricao: string;
  secretaria: string | null;
  fonte_codigo: string | null;
  fonte_descricao: string | null;
  valor: string | number;
  parcela_numero: number;
  qtd_parcelas: number;
  vencimento: string;
  urgente: boolean;
  autorizado_em: string | null;
  dias_autorizado: number | null;
  prioridade?: PrioridadePedida | null;
}

/** Uma despesa aguardando autorização (SI-105). */
export interface ItemAguardandoTopo {
  id: number;
  id_debito: number;
  nome_fornecedor: string;
  descricao: string;
  secretaria: string | null;
  fonte_codigo: string | null;
  fonte_descricao: string | null;
  valor: string | number;
  urgente: boolean;
  parado_desde: string | null;
  /** O valor sozinho passa do não comprometido da fonte (SI-106). */
  acima_do_nao_comprometido: boolean;
}

/** Os 4 cards grandes do topo da Visão geral e o detalhe de cada um
 *  (SI-105). Os totais são a soma das listas. */
export interface TopoVisaoGeral {
  saldo_total: string | number;
  autorizado_nao_pago_total: string | number;
  autorizado_nao_pago_qtd: number;
  nao_comprometido_total: string | number;
  aguardando_total: string | number;
  aguardando_qtd: number;
  fontes_excedidas: number;
  contas: ContaTopo[];
  fontes: FonteTopo[];
  autorizado_nao_pago: ItemAutorizadoTopo[];
  aguardando_autorizacao: ItemAguardandoTopo[];
  apurado_em: string;
}

/** Uma barra de "Por secretaria" (SI-108). */
export interface SecretariaVisaoGeral {
  id_unidade: number | null;
  nome: string;
  em_tramitacao: string | number;
  autorizado_nao_pago: string | number;
  pago_no_mes: string | number;
  total: string | number;
  qtd_processos: number;
}

/** Uma linha de "Maiores credores" (SI-108). `id_fornecedor` null = "Demais credores". */
export interface CredorVisaoGeral {
  id_fornecedor: number | null;
  nome: string;
  cnpj_cpf: string | null;
  qtd_pedidos: number;
  em_aberto: string | number;
  pago_no_mes: string | number;
  participacao: string | number;
}

export interface SecretariasCredores {
  secretarias: SecretariaVisaoGeral[];
  credores: CredorVisaoGeral[];
  total_em_tramitacao: string | number;
  total_autorizado_nao_pago: string | number;
  total_pago_no_mes: string | number;
  total_credores: string | number;
  fora_dos_credores: string | number;
  apurado_em: string;
}

export type SituacaoSecretariaCredor = "tramitando" | "autorizado" | "pago_mes";

/** Uma linha do detalhe de uma secretaria ou de um credor (SI-108). */
export interface ItemSecretariaCredor {
  chave: string;
  situacao: SituacaoSecretariaCredor;
  id: number;
  id_debito: number;
  secretaria: string | null;
  nome_fornecedor: string;
  cnpj_cpf: string | null;
  descricao: string;
  valor: string | number;
  data: string | null;
  parcela_numero: number | null;
  qtd_parcelas: number | null;
  situacao_tramitacao: string | null;
}

export interface PanoramaVisaoGeral {
  etapas: EtapaValorItem[];
  envelhecimento: EnvelhecimentoItem[];
  fluxo_semanal: FluxoSemanalItem[];
  em_curso_qtd: number;
  em_curso_valor: string | number;
  mais_antigo_dias: number;
  apurado_em?: string | null;
}

export interface DotacaoOut {
  id: number;
  exercicio: number;
  id_unidade: number;
  nome_unidade: string;
  funcao: string;
  subfuncao: string;
  programa: string;
  acao: string;
  natureza_codigo: string;
  grupo_despesa: string;
  id_fonte_recursos: number;
  codigo_fonte: string;
  descricao: string;
  valor_inicial: string | number;
  ativa: boolean;
}

export interface CreditoOut {
  id: number;
  id_dotacao: number;
  tipo: string;
  valor: string | number;
  data: string;
  ato: string;
  justificativa?: string | null;
  criado_em: string;
}

export interface PosicaoDotacaoItem {
  id_dotacao: number;
  exercicio: number;
  descricao: string;
  nome_unidade: string;
  funcao: string;
  programa: string;
  natureza_codigo: string;
  codigo_fonte: string;
  valor_inicial: string | number;
  creditos: string | number;
  dotacao_atualizada: string | number;
  empenhado: string | number;
  disponivel: string | number;
  execucao_pct: number;
  despesas_com_retorno: number;
  /** Execução baixa pode ser "gastou pouco" ou "o retorno não chegou". */
  despesas_sem_retorno: number;
  estourada: boolean;
}

export interface ExecucaoOrcamentaria {
  exercicio?: number | null;
  qtd_dotacoes: number;
  dotacao_inicial: string | number;
  creditos: string | number;
  dotacao_atualizada: string | number;
  empenhado: string | number;
  disponivel: string | number;
  execucao_pct: number;
  dotacoes_estouradas: number;
  despesas_sem_retorno: number;
  /** Despesa paga sem dotação: contada, nunca rateada. */
  despesas_sem_dotacao_qtd: number;
  despesas_sem_dotacao_valor: string | number;
  itens: PosicaoDotacaoItem[];
  apurado_em?: string | null;
}

/** Ficha do catálogo de indicadores. `disponivel: false` significa que o
 *  conceito é pedido pela gestão pública e NÃO existe no sistema — com o
 *  motivo em `restricoes`. */
export interface IndicadorCatalogo {
  codigo: string;
  nome: string;
  grupo: string;
  definicao: string;
  formula: string;
  fonte: string;
  granularidade: string;
  periodicidade: string;
  restricoes: string;
  nao_confundir: string;
  disponivel: boolean;
}

export type SeveridadeAlerta = "CRITICO" | "ALTO" | "MEDIO" | "INFORMATIVO";

export interface AlertaItem {
  codigo: string;
  severidade: SeveridadeAlerta;
  titulo: string;
  descricao: string;
  impacto_valor?: string | number | null;
  impacto_qtd?: number | null;
  escopo?: string | null;
  /** De onde saiu o número — para quem quiser conferir sem perguntar. */
  origem: string;
  acao: string;
  href?: string | null;
}

export interface Alertas {
  itens: AlertaItem[];
  criticos: number;
  altos: number;
  medios: number;
  informativos: number;
  apurado_em?: string | null;
}

export interface PrevisaoHorizonteItem {
  dias: number;
  ate: string;
  vence_acumulado: string | number;
  vence_na_janela: string | number;
  qtd_parcelas: number;
  saldo_projetado: string | number;
  suficiente: boolean;
}

export interface PrevisaoContaRisco {
  id_conta: number;
  nome: string;
  saldo_atual: string | number;
  vence_no_horizonte: string | number;
  qtd_parcelas: number;
  saldo_projetado: string | number;
  falta: string | number;
}

/** Projeção de saída. `considera_receita` é sempre false: não há módulo de
 *  receita, e a tela precisa dizer isso. */
export interface PrevisaoFinanceira {
  saldo_atual: string | number;
  bloqueado: string | number;
  base_projecao: string | number;
  vencidas_valor: string | number;
  vencidas_qtd: number;
  horizontes: PrevisaoHorizonteItem[];
  contas_em_risco: PrevisaoContaRisco[];
  considera_receita: boolean;
  apurado_em?: string | null;
}

export interface ImpactoFonteItem {
  id_fonte: number;
  codigo: string;
  descricao: string;
  qtd_debitos: number;
  pendente: string | number;
  disponivel_antes: string | number;
  disponivel_depois: string | number;
  suficiente: boolean;
  falta: string | number;
}

export interface ImpactoUnidadeItem {
  sigla: string;
  nome: string;
  valor: string | number;
  qtd_debitos: number;
}

/** Impacto de autorizar as despesas pendentes. A leitura que decide é a da
 *  FONTE: o débito só pode ser pago por conta da própria fonte. */
export interface ImpactoAutorizacoes {
  qtd_debitos: number;
  total_pendente: string | number;
  disponivel_total: string | number;
  disponivel_total_depois: string | number;
  fontes: ImpactoFonteItem[];
  fontes_insuficientes: number;
  por_unidade: ImpactoUnidadeItem[];
  apurado_em?: string | null;
}

export interface ContaDisponibilidadeItem {
  id_conta: number;
  nome: string;
  banco: string;
  grupo_despesa: string;
  fonte_codigo?: string | null;
  fonte_descricao?: string | null;
  /** Nulo quando a prefeitura não classificou a fonte — ver insight do painel. */
  fonte_vinculacao?: string | null;
  finalidade?: string | null;
  saldo_atual: string | number;
  /** Pode ser NEGATIVO quando comprometido + bloqueado passa do saldo. */
  disponivel: string | number;
  comprometido: string | number;
  bloqueado: string | number;
  insuficiencia?: string | number;
  abaixo_minimo?: boolean;
}

/** Dimensões pelas quais o painel recorta a despesa paga. Só entram as que o
 *  débito carrega de verdade — filtrar por algo inferido erraria o número. */
export type DimensaoDespesa = "unidade" | "fornecedor" | "contrato" | "natureza" | "fonte";

export type FiltrosDespesa = Partial<Record<DimensaoDespesa, number>>;

export interface PagamentosDashboard {
  kpis: DashboardKpis;
  fluxo_mensal: FluxoMensalItem[];
  por_natureza: ComposicaoItem[];
  por_fonte: ComposicaoItem[];
  /** Painel executivo: secretaria, fornecedor e contrato — as três dimensões
   * que o gestor pergunta primeiro. Opcionais porque o backend as devolve
   * vazias quando não há pagamento no período, e para não quebrar quem
   * consome uma versão anterior da resposta. */
  por_secretaria?: ComposicaoItem[];
  top_fornecedores?: ComposicaoItem[];
  top_contratos?: ComposicaoItem[];
  /** Onde o dinheiro está e quanto dele é livre, conta a conta. */
  disponibilidade_contas?: ContaDisponibilidadeItem[];
  maiores_debitos: DebitoResumoItem[];
  alertas: DashboardAlertas;
  /** Procedência do número: desde quando os gráficos contam, e o instante da apuração. */
  periodo_inicio?: string | null;
  apurado_em?: string | null;
  /** Recorte ativo e o total pago dentro dele. Os KPIs de saldo NÃO são
   *  recortados: saldo é da conta bancária, não da secretaria. */
  filtros_ativos?: FiltrosDespesa;
  total_filtrado?: string | number | null;
}

export interface MinutaCreateInput {
  titulo: string;
  origem?: MinutaOrigem;
  id_template_origem?: number | null;
  corpo_html?: string | null;
  /** F10 — resolve `{{destinatario.nome}}` no INSTANTE da criação (mail-merge
   * é snapshot; preencher depois não re-resolve o template). */
  destinatario?: string | null;
  /** SI-62 — "despacho": rascunho de despacho avulso (só o autor vê). */
  finalidade?: MinutaFinalidade;
  /** SI-72 — redigir a versão nova deste anexo (ao finalizar). */
  id_anexo_substitui?: number | null;
  motivo_versao?: string | null;
}

export interface MinutaUpdateInput {
  titulo?: string;
  corpo_html?: string | null;
  destinatario?: string | null;
  versao?: number;
}

/** SI-67 — `POST /minutas/{id}/aplicar-modelo`. */
export interface MinutaAplicarModeloInput {
  /** `null` = documento em branco. */
  id_template: number | null;
  /** Alimenta `{{destinatario.nome}}` e fica gravado na minuta. */
  destinatario?: string | null;
  versao?: number;
}

type QsValue = string | number | boolean | undefined | null;

/** Lista vira o parâmetro repetido (`k=a&k=b`), que é como o FastAPI lê
 *  `list[str] = Query(...)`. Lista vazia não emite nada. */
function qs(params: Record<string, QsValue | readonly QsValue[]>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item !== undefined && item !== null && item !== "") s.append(k, String(item));
      }
    } else if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  }
  const q = s.toString();
  return q ? `?${q}` : "";
}

function crud<T, C = Partial<T>, U = Partial<T>>(path: string) {
  return {
    list: (params?: Record<string, any>) =>
      request<Paginated<T>>(`${path}${qs(params ?? {})}`),
    listAll: (params?: Record<string, any>) => request<T[]>(`${path}${qs(params ?? {})}`),
    get: (id: number) => request<T>(`${path}/${id}`),
    create: (data: C) =>
      request<T>(path, { method: "POST", body: JSON.stringify(data) }),
    update: (id: number, data: U) =>
      request<T>(`${path}/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    remove: (id: number) => request<void>(`${path}/${id}`, { method: "DELETE" }),
  };
}

// PR3a — admin SaaS / tenants
export interface AdminMe {
  email: string;
  is_platform_admin: boolean;
}
export interface AdminTenant {
  id: number;
  slug: string;
  nome: string;
  cnpj: string | null;
  id_cidade: number | null;
  ativo: boolean;
  plano: string;
  cor_primaria: string | null;
  logo_url: string | null;
  codigo_orgao_nup: string | null;
  usar_nup_federal: boolean;
  limite_usuarios: number | null;
  limite_armazenamento_mb: number | null;
  criado_em: string;
  atualizado_em: string | null;
  modulos: string[];
}
export interface AdminTenantCreateInput {
  slug: string;
  nome: string;
  admin_email: string;
  admin_nome: string;
  admin_cpf: string;
  cnpj?: string | null;
  plano?: string;
  cor_primaria?: string | null;
  limite_usuarios?: number | null;
  limite_armazenamento_mb?: number | null;
}
export interface AdminTenantUpdateInput {
  nome?: string;
  cnpj?: string | null;
  plano?: string;
  cor_primaria?: string | null;
  limite_usuarios?: number | null;
  limite_armazenamento_mb?: number | null;
}
// F2 Task 7 — aba Módulos do admin de tenant. Espelha `ModuloAdminOut`
// (backend/app/schemas/modulo.py): catálogo contratável com `contratado`
// (o tenant tem vínculo vivo) e `ativo` (o módulo existe na plataforma) —
// um módulo pode estar contratado e inativo ao mesmo tempo, e é esse caso
// que a interface tem que deixar descontratar mas não recontratar.
export interface AdminTenantModulo {
  id: number;
  slug: string;
  nome: string;
  icone: string | null;
  ordem: number;
  contratado: boolean;
  ativo: boolean;
}
export interface AdminTenantCreated {
  tenant: AdminTenant;
  admin_email: string;
  senha_temporaria: string;
  aviso: string;
}

// --- Frota Pública -----------------------------------------------------------
export type VeiculoSituacao =
  | "disponivel"
  | "em_uso"
  | "manutencao"
  | "inativo"
  | "baixado";
export type VeiculoFormaPosse = "proprio" | "locado" | "cedido" | "convenio";

export interface Veiculo {
  id: number;
  placa: string;
  /** Tombo patrimonial — chave da futura ligação com o módulo de patrimônio. */
  numero_tombo: string | null;
  renavam: string | null;
  chassi: string | null;
  marca: string | null;
  modelo: string | null;
  ano_fabricacao: number | null;
  ano_modelo: number | null;
  cor: string | null;
  tipo_veiculo: string | null;
  tipo_combustivel: string | null;
  situacao: VeiculoSituacao;
  id_unidade_responsavel: number | null;
  quilometragem_atual: number;
  data_aquisicao: string | null;
  forma_posse: VeiculoFormaPosse;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export type MotoristaSituacao = "ativo" | "afastado" | "inativo";
export type CnhCategoria = "A" | "B" | "AB" | "C" | "D" | "E" | "AC" | "AD" | "AE";

export interface Motorista {
  id: number;
  nome: string;
  cpf: string;
  matricula: string | null;
  cnh_numero: string;
  cnh_categoria: CnhCategoria;
  cnh_validade: string;
  telefone: string | null;
  email: string | null;
  id_unidade: number | null;
  id_usuario: number | null;
  situacao: MotoristaSituacao;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export type SolicitacaoStatus =
  | "solicitada"
  | "aprovada"
  | "rejeitada"
  | "cancelada"
  | "em_uso"
  | "concluida";

export interface SolicitacaoVeiculo {
  id: number;
  id_usuario_solicitante: number;
  id_unidade_solicitante: number | null;
  finalidade: string;
  destino: string;
  data_saida_prevista: string;
  data_retorno_prevista: string;
  quantidade_passageiros: number;
  necessita_motorista: boolean;
  observacoes: string | null;
  status: SolicitacaoStatus;
  justificativa_rejeicao: string | null;
  id_veiculo_designado: number | null;
  id_motorista_designado: number | null;
  id_usuario_designador: number | null;
  data_designacao: string | null;
  observacoes_designacao: string | null;
  data_saida_real: string | null;
  data_retorno_real: string | null;
  km_saida: number | null;
  km_retorno: number | null;
  observacoes_saida: string | null;
  observacoes_retorno: string | null;
  id_usuario_registro_saida: number | null;
  id_usuario_registro_retorno: number | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface DesignacaoInput {
  id_veiculo: number;
  id_motorista?: number | null;
  observacoes_designacao?: string | null;
}

export interface RegistrarSaidaInput {
  km_saida: number;
  observacoes_saida?: string | null;
}

export interface RegistrarRetornoInput {
  km_retorno: number;
  observacoes_retorno?: string | null;
}

// Documentos do Veículo (PR Frota-6) — apenas metadados + alertas.
export type TipoDocumento =
  | "crlv"
  | "seguro"
  | "licenciamento"
  | "autorizacao"
  | "vistoria"
  | "outro";
export type DocumentoStatus = "ativo" | "vencido" | "substituido" | "cancelado";

export interface VeiculoDocumento {
  id: number;
  id_veiculo: number;
  tipo_documento: TipoDocumento;
  numero: string | null;
  orgao_emissor: string | null;
  data_emissao: string | null;
  data_vencimento: string;
  status: DocumentoStatus;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoDocumentoInput {
  tipo_documento: TipoDocumento;
  numero?: string | null;
  orgao_emissor?: string | null;
  data_emissao?: string | null;
  data_vencimento: string;
  status?: DocumentoStatus;
  observacoes?: string | null;
}

export interface VeiculoDocumentoAlertas {
  dias: number;
  vencidos: VeiculoDocumento[];
  a_vencer: VeiculoDocumento[];
}

// Manutenção de veículos (Frota operacional)
export type ManutencaoTipo = "preventiva" | "corretiva";
export type ManutencaoStatus = "aberta" | "em_andamento" | "concluida" | "cancelada";

export interface VeiculoManutencao {
  id: number;
  id_veiculo: number;
  tipo: ManutencaoTipo;
  descricao: string;
  data_abertura: string;
  data_prevista: string | null;
  data_conclusao: string | null;
  km_atual: number | null;
  fornecedor: string | null;
  custo_estimado: number | null;
  custo_final: number | null;
  status: ManutencaoStatus;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoManutencaoInput {
  id_veiculo: number;
  tipo: ManutencaoTipo;
  descricao: string;
  data_abertura?: string | null;
  data_prevista?: string | null;
  km_atual?: number | null;
  fornecedor?: string | null;
  custo_estimado?: number | null;
  observacoes?: string | null;
}

export interface ManutencaoConcluirInput {
  data_conclusao?: string | null;
  custo_final?: number | null;
  km_atual?: number | null;
  observacoes?: string | null;
}

// Abastecimentos (Frota operacional)
export interface VeiculoAbastecimento {
  id: number;
  id_veiculo: number;
  id_motorista: number | null;
  data_abastecimento: string;
  km_atual: number;
  tipo_combustivel: string | null;
  litros: number;
  valor_total: number;
  posto: string | null;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoAbastecimentoInput {
  id_veiculo: number;
  id_motorista?: number | null;
  data_abastecimento?: string | null;
  km_atual: number;
  tipo_combustivel?: string | null;
  litros: number;
  valor_total: number;
  posto?: string | null;
  observacoes?: string | null;
}

export interface AbastecimentoResumo {
  total_abastecimentos: number;
  total_litros: number;
  total_valor: number;
  media_valor_litro: number | null;
  ultimo_abastecimento: string | null;
}

// Vistoria / checklist interno (Frota operacional)
export type VistoriaTipo = "saida" | "retorno" | "periodica";
export type VistoriaResultado = "aprovada" | "reprovada" | "com_ressalvas";

export interface VeiculoVistoria {
  id: number;
  id_veiculo: number;
  data_vistoria: string;
  tipo: VistoriaTipo;
  resultado: VistoriaResultado;
  pneus_ok: boolean;
  luzes_ok: boolean;
  freios_ok: boolean;
  documentacao_ok: boolean;
  limpeza_ok: boolean;
  equipamentos_ok: boolean;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoVistoriaInput {
  id_veiculo: number;
  data_vistoria?: string | null;
  tipo: VistoriaTipo;
  resultado: VistoriaResultado;
  pneus_ok?: boolean;
  luzes_ok?: boolean;
  freios_ok?: boolean;
  documentacao_ok?: boolean;
  limpeza_ok?: boolean;
  equipamentos_ok?: boolean;
  observacoes?: string | null;
}

// Ocorrências internas (Frota operacional)
export type OcorrenciaTipo =
  | "avaria"
  | "multa"
  | "sinistro"
  | "documentacao"
  | "uso_indevido"
  | "outro";
export type OcorrenciaGravidade = "baixa" | "media" | "alta" | "critica";
export type OcorrenciaStatus = "aberta" | "em_tratamento" | "resolvida" | "cancelada";

export interface VeiculoOcorrencia {
  id: number;
  id_veiculo: number;
  id_motorista: number | null;
  tipo: OcorrenciaTipo;
  data_ocorrencia: string;
  descricao: string;
  gravidade: OcorrenciaGravidade;
  status: OcorrenciaStatus;
  providencias: string | null;
  data_resolucao: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoOcorrenciaInput {
  id_veiculo: number;
  id_motorista?: number | null;
  tipo: OcorrenciaTipo;
  data_ocorrencia?: string | null;
  descricao: string;
  gravidade?: OcorrenciaGravidade;
  providencias?: string | null;
}

export interface OcorrenciaResolverInput {
  data_resolucao?: string | null;
  providencias?: string | null;
}

// --- Frota: telemetria (posições GPS) ---------------------------------------
// Espelha `schemas/frota_telemetria.py`. Decimais chegam como string (Pydantic
// serializa `Decimal` assim). `data_hora` é UTC sem fuso.
export interface VeiculoPosicao {
  id: number;
  id_veiculo: number;
  data_hora: string;
  latitude: string;
  longitude: string;
  velocidade: string | null;
  ignicao_ligada: boolean | null;
  criado_em: string;
}

export interface VeiculoPosicaoInput {
  data_hora: string;
  latitude: string | number;
  longitude: string | number;
  velocidade?: string | number | null;
  ignicao_ligada?: boolean | null;
}

export interface VeiculoPosicoesLoteOut {
  recebidas: number;
  registradas: number;
  ignoradas: number;
}

// --- Transporte Regulado: Permissionário ------------------------------------
export type TipoServico =
  | "taxi"
  | "mototaxi"
  | "transporte_escolar"
  | "motofrete"
  | "transporte_distrital"
  | "aplicativo"
  | "outro";
// ------------------------------------------------------------- P6: pontos

export type PontoSituacao = "ativo" | "inativo";

export interface Ponto {
  id: number;
  nome: string;
  codigo: string | null;
  tipo_servico: TipoServico;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cep: string | null;
  /** Decimais chegam como string (Pydantic serializa `Decimal` assim). */
  latitude: string | null;
  longitude: string | null;
  vagas_total: number;
  situacao: PontoSituacao;
  observacoes: string | null;
  vagas_ocupadas: number;
  criado_em: string;
  atualizado_em: string | null;
}

export type PontoCreate = Omit<
  Ponto,
  "id" | "vagas_ocupadas" | "criado_em" | "atualizado_em"
>;
export type PontoUpdate = Partial<PontoCreate>;

export interface PontoOcupacao {
  id: number;
  id_ponto: number;
  numero_vaga: number;
  id_permissionario: number;
  nome_permissionario: string | null;
  cpf_permissionario: string | null;
  desde: string;
  ate: string | null;
  motivo_liberacao: string | null;
  observacoes: string | null;
}

/** `ocupacao` nula = vaga livre. O mapa traz SEMPRE as `vagas_total` vagas. */
export interface PontoVaga {
  numero_vaga: number;
  ocupacao: PontoOcupacao | null;
}

export interface PontoMapa {
  id_ponto: number;
  nome: string;
  situacao: PontoSituacao;
  vagas_total: number;
  vagas_ocupadas: number;
  vagas: PontoVaga[];
}

export interface PontoOcuparInput {
  numero_vaga: number;
  id_permissionario: number;
  desde?: string | null;
  observacoes?: string | null;
}

export interface PontoLiberarInput {
  ate?: string | null;
  motivo_liberacao?: string | null;
}

// ------------------------------------------------------------- P6b: linhas

export type LinhaSituacao = "ativa" | "inativa";

export interface LinhaParada {
  id: number;
  ordem: number;
  descricao: string;
  observacoes: string | null;
}

export interface LinhaHorario {
  id: number;
  /** 0=segunda … 6=domingo. */
  dia_semana: number;
  /** "HH:MM:SS" — o backend serializa `time` assim. */
  partida: string;
}

// "LinhaTransporte", não "Linha": neste arquivo "linha" já significa linha
// de tabela em vários contextos.
export interface LinhaTransporte {
  id: number;
  nome: string;
  codigo: string | null;
  tipo_servico: TipoServico;
  id_empresa: number | null;
  id_permissionario: number | null;
  origem: string;
  destino: string;
  situacao: LinhaSituacao;
  observacoes: string | null;
  operador_nome: string | null;
  total_horarios: number;
  criado_em: string;
  atualizado_em: string | null;
  paradas: LinhaParada[];
  horarios: LinhaHorario[];
}

export type LinhaTransporteCreate = Omit<
  LinhaTransporte,
  | "id"
  | "operador_nome"
  | "total_horarios"
  | "criado_em"
  | "atualizado_em"
  | "paradas"
  | "horarios"
>;
export type LinhaTransporteUpdate = Partial<LinhaTransporteCreate>;

// ---------------------------------------------------------- P7: ocorrências
//
// "OcorrenciaTipoTransporte" e não "OcorrenciaTipo": esse último já é o enum
// de causa das ocorrências de frota (VeiculoOcorrencia), acima. Aqui é
// cadastro (id/nome/ativo) do transporte regulado — entidade diferente.

export type OcorrenciaOrigem = "fiscalizacao" | "denuncia" | "outro";
export type OcorrenciaSituacao =
  | "registrada"
  | "em_apuracao"
  | "procedente"
  | "improcedente"
  | "arquivada";

export interface OcorrenciaTipoTransporte {
  id: number;
  nome: string;
  descricao: string | null;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string | null;
}

export interface OcorrenciaTipoTransporteCreate {
  nome: string;
  descricao?: string | null;
  ativo?: boolean;
}
export type OcorrenciaTipoTransporteUpdate =
  Partial<OcorrenciaTipoTransporteCreate>;

export interface OcorrenciaAndamento {
  id: number;
  ato: string;
  parecer: string | null;
  id_usuario: number | null;
  usuario_nome: string | null;
  criado_em: string;
}

export interface OcorrenciaTransporte {
  id: number;
  id_tipo: number;
  origem: OcorrenciaOrigem;
  data_fato: string;
  descricao: string;
  id_permissionario: number | null;
  id_empresa: number | null;
  id_veiculo: number | null;
  referencia_alvo: string | null;
  observacoes: string | null;
  situacao: OcorrenciaSituacao;
  tipo_nome: string | null;
  alvo_resumo: string | null;
  criado_em: string;
  atualizado_em: string | null;
  andamentos: OcorrenciaAndamento[];
}

export interface OcorrenciaTransporteCreate {
  id_tipo: number;
  origem: OcorrenciaOrigem;
  data_fato: string;
  descricao: string;
  id_permissionario?: number | null;
  id_empresa?: number | null;
  id_veiculo?: number | null;
  referencia_alvo?: string | null;
  observacoes?: string | null;
}

export interface OcorrenciaAnotarInput {
  parecer: string;
}

export interface OcorrenciaVincularInput {
  id_permissionario?: number | null;
  id_empresa?: number | null;
  id_veiculo?: number | null;
}

export interface OcorrenciaDecidirInput {
  resultado: "procedente" | "improcedente" | "arquivada";
  parecer: string;
}

// Schema FECHADO no backend (DenunciaCidadaoOut) — não herda de
// OcorrenciaTransporte. Exatamente as 7 chaves que o cidadão pode ver; nada
// de trilha, parecer ou alvo formal aqui.
export interface DenunciaCidadao {
  id: number;
  tipo_nome: string | null;
  descricao: string;
  referencia_alvo: string | null;
  situacao: OcorrenciaSituacao;
  data_fato: string;
  criado_em: string;
}

export interface DenunciaCidadaoCreate {
  id_tipo: number;
  descricao: string;
  referencia_alvo?: string | null;
  data_fato: string;
}

// P8 D3 (Task 6) — painel de workflow, entidade polimórfica
// (ocorrencia/alvara/convocacao). Espelha WorkflowEntidadeOut/
// WorkflowTransicaoOut do backend; NÃO é paginado.
export interface WorkflowTransicaoOut {
  estado_de: string;
  estado_para: string;
  transicao_label: string;
  executada_em: string;
  id_usuario: number | null;
}

export interface WorkflowEntidadeOut {
  estado_atual: string | null;
  ativa: boolean | null;
  dias_no_estado: number | null;
  sla_dias: number | null;
  log: WorkflowTransicaoOut[];
}

export type PermissionarioSituacao =
  | "ativo"
  | "pendente"
  | "suspenso"
  | "cassado"
  | "inativo";

export interface Permissionario {
  id: number;
  nome: string;
  cpf: string;
  rg: string | null;
  data_nascimento: string | null;
  telefone: string | null;
  email: string | null;
  cnh_numero: string | null;
  cnh_categoria: string | null;
  cnh_validade: string | null;
  tipo_servico: TipoServico;
  numero_permissao: string | null;
  data_inicio_permissao: string | null;
  data_validade_permissao: string | null;
  situacao: PermissionarioSituacao;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

// --- Transporte Regulado: Empresa -------------------------------------------
export type EmpresaSituacao =
  | "ativa"
  | "pendente"
  | "suspensa"
  | "cassada"
  | "inativa";

export interface Empresa {
  id: number;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj: string;
  inscricao_municipal: string | null;
  inscricao_estadual: string | null;
  telefone: string | null;
  email: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  municipio: string | null;
  uf: string | null;
  tipo_servico: TipoServico;
  numero_autorizacao: string | null;
  data_inicio_autorizacao: string | null;
  data_validade_autorizacao: string | null;
  id_representante_permissionario: number | null;
  situacao: EmpresaSituacao;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

// --- Transporte Regulado: Veículo regulado ----------------------------------
export type VeiculoReguladoSituacao =
  | "ativo"
  | "pendente"
  | "suspenso"
  | "cassado"
  | "inativo";
export type VeiculoCategoria =
  | "automovel"
  | "motocicleta"
  | "van"
  | "micro_onibus"
  | "onibus"
  | "utilitario"
  | "outro";
export type TipoCombustivel =
  | "gasolina"
  | "etanol"
  | "diesel"
  | "flex"
  | "gnv"
  | "eletrico"
  | "hibrido"
  | "outro";

export interface VeiculoRegulado {
  id: number;
  id_permissionario: number | null;
  id_empresa: number | null;
  placa: string;
  renavam: string | null;
  chassi: string | null;
  marca: string;
  modelo: string;
  ano_fabricacao: number | null;
  ano_modelo: number | null;
  cor: string | null;
  categoria: VeiculoCategoria | null;
  tipo_servico: TipoServico;
  capacidade_passageiros: number | null;
  tipo_combustivel: TipoCombustivel | null;
  adaptado: boolean;
  numero_autorizacao: string | null;
  data_inicio_autorizacao: string | null;
  data_validade_autorizacao: string | null;
  situacao: VeiculoReguladoSituacao;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

// --- Transporte Regulado: Documento de Veiculo --------------------------------
// Documentos de veículo do Transporte Regulado (nomes com sufixo TR para não
// colidir com os documentos de Frota, que usam os mesmos nomes-base acima).
export type TipoDocumentoTR =
  | "crlv"
  | "cnh_copia"
  | "inspecao"
  | "vistoria"
  | "seguro"
  | "autorizacao_especial"
  | "adaptacao"
  | "outro";
export type StatusDocumento =
  | "pendente"
  | "valido"
  | "vencido"
  | "rejeitado";

export interface VeiculoDocumentoTR {
  id: number;
  id_veiculo: number;
  tipo_documento: TipoDocumentoTR;
  numero_documento: string;
  data_emissao: string | null;
  data_validade: string | null;
  situacao: StatusDocumento;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoDocumentoInputTR {
  tipo_documento: TipoDocumentoTR;
  numero_documento: string;
  data_emissao?: string | null;
  data_validade?: string | null;
  observacoes?: string | null;
}

// --- Transporte Regulado: Avaliacao de Veiculo --------------------------------
export type ResultadoAvaliacao =
  | "pendente"
  | "aprovado"
  | "reprovado"
  | "condicional";

export interface VeiculoAvaliacao {
  id: number;
  id_veiculo: number;
  id_usuario_avaliador: number;
  resultado: ResultadoAvaliacao;
  parecer: string;
  observacoes: string | null;
  data_avaliacao: string;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoAvaliacaoInput {
  resultado: ResultadoAvaliacao;
  parecer: string;
  observacoes?: string | null;
  data_avaliacao: string;
}

export interface VeiculoVistoriaTR {
  id: number;
  id_veiculo: number;
  id_auditor: number;
  resultado: ResultadoAvaliacao;
  parecer: string;
  observacoes: string | null;
  data_vistoria: string;
  data_validade: string | null;
  renovada_de: number | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface VeiculoVistoriaInputTR {
  resultado: ResultadoAvaliacao;
  parecer: string;
  observacoes?: string | null;
  data_vistoria: string;
  data_validade?: string | null;
}

export interface VeiculoVistoriaRenovarInput {
  resultado: ResultadoAvaliacao;
  parecer: string;
  observacoes?: string | null;
  data_validade?: string | null;
}

// ==================== Recadastramento (Transporte P5.1) ====================
// Recadastramento nao e renovacao de alvara: renovacao trata do documento de
// operacao, recadastramento de o titular continuar elegivel.
export type CriterioEscalonamento = "final_documento" | "sem_escalonamento";
export type CicloSituacao = "rascunho" | "aberto" | "encerrado";

export interface RecadastramentoCiclo {
  id: number;
  nome: string;
  data_inicio: string;
  data_fim: string;
  criterio_escalonamento: string;
  situacao: string;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface RecadastramentoCicloInput {
  nome: string;
  data_inicio: string;
  data_fim: string;
  criterio_escalonamento?: CriterioEscalonamento;
  observacoes?: string | null;
}

export interface RecadastramentoCicloUpdateInput {
  nome?: string;
  data_inicio?: string;
  data_fim?: string;
  criterio_escalonamento?: CriterioEscalonamento;
  situacao?: CicloSituacao;
  observacoes?: string | null;
}

export interface RecadastramentoConvocacao {
  id: number;
  id_ciclo: number;
  id_permissionario: number | null;
  id_empresa: number | null;
  tipo_regulado: "permissionario" | "empresa";
  nome_regulado: string;
  prazo: string;
  prazo_original: string;
  ajustado: boolean;
  ajuste_justificativa: string | null;
  ajustado_por: number | null;
  ajustado_em: string | null;
  situacao: string;
  criado_em: string;
}

export interface RecadastramentoAjustePrazoInput {
  prazo: string;
  justificativa: string;
}

export interface RecadastramentoGeracao {
  criadas: number;
  ja_existentes: number;
}

export type AplicaA = "permissionario" | "empresa" | "ambos";

export interface RecadastramentoItem {
  id: number;
  descricao: string;
  aplica_a: string;
  obrigatorio: boolean;
  ordem: number;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string | null;
}

export interface RecadastramentoItemInput {
  descricao: string;
  aplica_a?: AplicaA;
  obrigatorio?: boolean;
  ordem?: number;
  ativo?: boolean;
}

export interface RecadastramentoItemUpdateInput {
  descricao?: string;
  aplica_a?: AplicaA;
  obrigatorio?: boolean;
  ordem?: number;
  ativo?: boolean;
}

export interface RecadastramentoChecklistItem {
  id_item: number;
  descricao: string;
  aplica_a: string;
  obrigatorio: boolean;
  ordem: number;
  /** `null` = ninguem olhou ainda. Diferente de `false`, que e a decisao
   *  registrada de que o documento NAO esta em ordem. */
  marcado: boolean | null;
  observacao: string | null;
  marcado_por: number | null;
  marcado_em: string | null;
}

export interface RecadastramentoVeiculoPendente {
  id_veiculo: number;
  placa: string;
  motivo: string;
}

export interface RecadastramentoVistorias {
  satisfeita: boolean;
  /** `satisfeita` com `total_veiculos_ativos === 0` e "nenhum veiculo
   *  cadastrado", que NAO e a mesma coisa que "todos em dia". A tela precisa
   *  distinguir os dois. */
  total_veiculos_ativos: number;
  pendentes: RecadastramentoVeiculoPendente[];
}

export interface RecadastramentoAtendimento {
  id_convocacao: number;
  situacao: string;
  prazo: string;
  /** Derivado no SERVIDOR — a tela não decide quem está em falta. */
  em_atraso: boolean;
  tipo_regulado: string;
  nome_regulado: string;
  itens: RecadastramentoChecklistItem[];
  itens_obrigatorios_pendentes: string[];
  vistorias: RecadastramentoVistorias;
  pode_deferir: boolean;
}

export interface RecadastramentoMarcarInput {
  marcado: boolean;
  observacao?: string | null;
}

export interface RecadastramentoDecisao {
  id: number;
  id_convocacao: number;
  tipo: string;
  parecer: string;
  id_usuario: number;
  criado_em: string;
}

export interface RecadastramentoParecerInput {
  parecer: string;
}

// ------------------------------- P5.3 -------------------------------

export interface RecadastramentoFaltoso {
  id: number;
  tipo_regulado: string;
  nome_regulado: string;
  documento: string;
  prazo: string;
  /** Calculado no SERVIDOR. O "hoje" do navegador pode divergir do dele. */
  dias_atraso: number;
  situacao: string;
  ultima_notificacao: string | null;
}

export interface RecadastramentoFaltososKpis {
  convocados: number;
  atendidos: number;
  em_atraso: number;
  suspensos: number;
}

/** O endpoint devolve este objeto, NÃO `Paginated<Faltoso>` — declarar array
 *  aqui deixaria o `tsc` verde e estouraria em `.map is not a function`. */
export interface RecadastramentoFaltosos {
  ciclo: { id: number; nome: string; situacao: string };
  kpis: RecadastramentoFaltososKpis;
  itens: RecadastramentoFaltoso[];
  total: number;
}

export interface RecadastramentoNotificacaoResultado {
  id_convocacao: number;
  nome_regulado: string;
  /** `enviada` | `sem_contato`. `sem_contato` não é erro: contato é anulável. */
  resultado: string;
  canais: string[];
}

// ============================ Alvara ======================================
export interface Alvara {
  id: number;
  tenant_id: number;
  id_empresa: number | null;
  id_permissionario: number | null;
  numero_alvara: string;
  data_inicio: string | null;
  data_validade: string | null;
  tipo_servico: string;
  observacoes: string | null;
  renovado_de: number | null;
  criado_em: string;
  atualizado_em: string | null;
  excluido: boolean;
}

export interface AlvaraInput {
  numero_alvara: string;
  data_inicio?: string | null;
  data_validade?: string | null;
  tipo_servico: string;
  observacoes?: string | null;
  id_empresa?: number | null;
  id_permissionario?: number | null;
}

export interface AlvaraRenovarInput {
  data_inicio?: string | null;
  data_validade?: string | null;
  observacoes?: string | null;
}

export interface AlvaraDocumento {
  id: number;
  tenant_id: number;
  id_alvara: number;
  tipo_documento: string;
  arquivo: string;
  observacoes: string | null;
  criado_em: string;
  atualizado_em: string | null;
  excluido: boolean;
}

export interface AlvaraDocumentoInput {
  tipo_documento: string;
  arquivo: string;
  observacoes?: string | null;
}

export interface AlvaraResponsavel {
  id: number;
  tenant_id: number;
  id_alvara: number;
  id_usuario: number;
  cargo_funcao: string | null;
  criado_em: string;
  atualizado_em: string | null;
  excluido: boolean;
}

export interface AlvaraResponsavelInput {
  id_usuario: number;
  cargo_funcao?: string | null;
}

export interface AlvaraRelatorioItem {
  id: number;
  numero_alvara: string;
  tipo_servico: string;
  id_permissionario: number | null;
  id_empresa: number | null;
  data_inicio: string | null;
  data_validade: string | null;
  criado_em: string;
  status: "ativo" | "vencido" | "a_renovar_30d" | "indefinido";
  dias_para_vencimento: number | null;
}

export interface AlvaraRelatorioListResponse {
  alvaras: AlvaraRelatorioItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface AlvaraKPIsResponse {
  total_alvaras: number;
  ativos: number;
  vencidos: number;
  a_renovar_30d: number;
  indefinidos: number;
}

export interface AlvaraAuditoriaItem {
  id: number;
  acao: string;
  dados_antigos: Record<string, any> | null;
  dados_novos: Record<string, any> | null;
  id_usuario: number | null;
  criado_em: string;
}

export interface AlvaraAuditoriaListResponse {
  eventos: AlvaraAuditoriaItem[];
  total?: number;
}

export interface AlvaraVeiculo {
  id: number;
  tenant_id: number;
  id_alvara: number;
  id_veiculo: number;
  data_vinculo: string;
  criado_em: string;
  atualizado_em: string | null;
}

export interface AlvaraVeiculoCreate {
  id_veiculo: number;
}

export const api = {
  login: (email: string, senha: string) =>
    request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, senha }),
    }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  // Conta por e-mail (0136): 2FA, "não lembro a senha", convite, confirmação.
  conta: {
    login2fa: (desafio: string, codigo: string, lembrar: boolean) =>
      request<LoginResponse>("/auth/login/2fa", {
        method: "POST",
        body: JSON.stringify({ desafio, codigo, lembrar }),
      }),
    reenviarCodigo: (desafio: string) =>
      request<LoginResponse>("/auth/login/2fa/reenviar", {
        method: "POST",
        body: JSON.stringify({ desafio }),
      }),
    esqueciSenha: (email: string) =>
      request<{ detail: string }>("/auth/esqueci-senha", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),
    redefinirSenha: (token: string, nova_senha: string) =>
      request<ContaConfirmada>("/auth/redefinir-senha", {
        method: "POST",
        body: JSON.stringify({ token, nova_senha }),
      }),
    conviteInfo: (token: string) =>
      request<{ nome: string; email: string }>("/auth/convite/info", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
    aceitarConvite: (token: string, nova_senha: string) =>
      request<ContaConfirmada>("/auth/convite/aceitar", {
        method: "POST",
        body: JSON.stringify({ token, nova_senha }),
      }),
    verificarEmail: (token: string) =>
      request<ContaConfirmada>("/auth/verificar-email", {
        method: "POST",
        body: JSON.stringify({ token }),
      }),
  },
  me: (token?: string) => request<MeResponse>("/auth/me", {}, token),
  // E1 (benchmark SUiTE) — "alterar setor": troca a lotação ativa da sessão.
  // O backend já devolve o MeResponse recalculado; não precisa de uma
  // segunda chamada a /auth/me.
  trocarLotacaoAtiva: (id_unidade_trabalho: number) =>
    request<MeResponse>("/auth/lotacao-ativa", {
      method: "POST",
      body: JSON.stringify({ id_unidade_trabalho }),
    }),
  /** SI-93 — foto de perfil da própria pessoa (já recortada no navegador). */
  enviarFoto: (foto: Blob) => {
    const fd = new FormData();
    fd.append("file", foto, "foto.webp");
    return request<{ foto_url: string | null }>("/auth/me/foto", { method: "PUT", body: fd });
  },
  removerFoto: () => request<void>("/auth/me/foto", { method: "DELETE" }),
  /** SI-112 — terminou ou pulou o tutorial inicial: não abre mais sozinho. */
  marcarTutorialVisto: () => request<void>("/auth/me/tutorial-visto", { method: "PUT" }),
  /** Meu perfil › "Minha tela inicial": a chave escolhida, ou `null` para seguir a do perfil. */
  escolherTelaInicial: (tela_inicial: string | null) =>
    request<void>("/auth/me/tela-inicial", { method: "PUT", body: JSON.stringify({ tela_inicial }) }),
  alterarSenha: (senha_atual: string, nova_senha: string) =>
    request<void>("/auth/alterar-senha", {
      method: "POST",
      body: JSON.stringify({ senha_atual, nova_senha }),
    }),
  // Fase 15 — branding público (não exige login)
  branding: () => request<BrandingResponse>("/branding/me"),
  permissoes: () => request<PermissaoMeResponse>("/permissoes/me"),
  modulos: () => request<ModulosMeResponse>("/modulos/me"),

  niveis: () => request<Nivel[]>("/catalogo/niveis"),
  sistemas: () => request<Sistema[]>("/catalogo/sistemas"),
  transacoes: () => request<Transacao[]>("/catalogo/transacoes"),
  tiposUnidade: () => request<TipoUnidade[]>("/catalogo/tipos-unidade"),
  prioridades: () => request<Prioridade[]>("/catalogo/prioridades"),

  /** SI-76 (RF-09) + SI-96 (RF-08) — quem acompanha o processo
   *  (corresponsáveis e cópias). Todas as escritas devolvem a lista atualizada. */
  corresponsaveis: {
    doProcesso: (processoId: number) =>
      request<Corresponsavel[]>(`/processos/${processoId}/corresponsaveis`),
    candidatos: (processoId: number, q?: string, tipo: "pessoa" | "unidade" = "pessoa") =>
      request<CorresponsavelOpcao[]>(
        `/processos/${processoId}/corresponsaveis/candidatos${qs({ q, tipo })}`,
      ),
    adicionar: (
      processoId: number,
      alvo: { id_usuario?: number; id_unidade?: number; papel?: PapelAcompanhante },
    ) =>
      request<Corresponsavel[]>(`/processos/${processoId}/corresponsaveis`, {
        method: "POST",
        body: JSON.stringify(alvo),
      }),
    trocarPapel: (processoId: number, linhaId: number, papel: PapelAcompanhante) =>
      request<Corresponsavel[]>(`/processos/${processoId}/corresponsaveis/linha/${linhaId}`, {
        method: "PATCH",
        body: JSON.stringify({ papel }),
      }),
    removerLinha: (processoId: number, linhaId: number) =>
      request<Corresponsavel[]>(`/processos/${processoId}/corresponsaveis/linha/${linhaId}`, {
        method: "DELETE",
      }),
    remover: (processoId: number, idUsuario: number) =>
      request<Corresponsavel[]>(`/processos/${processoId}/corresponsaveis/${idUsuario}`, {
        method: "DELETE",
      }),
  },

  /** SI-97 (RF-07) — ofício circular: envio a várias unidades, ciência por
   *  unidade e listas de unidades salvas pelo usuário. A resposta é um
   *  processo novo (`processos.create` com `id_circular_resposta`). */
  circular: {
    painel: (processoId: number) =>
      request<CircularPainel>(`/processos/${processoId}/circular`),
    unidades: (processoId: number) =>
      request<UnidadeDestinoOpcao[]>(`/processos/${processoId}/circular/unidades`),
    enviar: (processoId: number, idsUnidade: number[]) =>
      request<CircularPainel>(`/processos/${processoId}/circular`, {
        method: "POST",
        body: JSON.stringify({ ids_unidade: idsUnidade }),
      }),
    darCiencia: (processoId: number, linhaId: number) =>
      request<CircularPainel>(`/processos/${processoId}/circular/${linhaId}/ciencia`, {
        method: "POST",
      }),
    listas: () => request<ListaUnidades[]>("/listas-unidades"),
    criarLista: (nome: string, idsUnidade: number[]) =>
      request<ListaUnidades>("/listas-unidades", {
        method: "POST",
        body: JSON.stringify({ nome, ids_unidade: idsUnidade }),
      }),
    excluirLista: (listaId: number) =>
      request<void>(`/listas-unidades/${listaId}`, { method: "DELETE" }),
  },

  /** SI-73/SI-74 (RF-04) — pedido de avaliação e decisão por documento. */
  avaliacoes: {
    avaliadores: (processoId: number, q?: string) =>
      request<AvaliadorOpcao[]>(`/processos/${processoId}/avaliadores${qs({ q })}`),
    pedir: (processoId: number, body: AvaliacaoPedidoInput) =>
      request<AvaliacaoPedido>(`/processos/${processoId}/avaliacoes`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    doProcesso: (processoId: number) =>
      request<AvaliacaoPedido[]>(`/processos/${processoId}/avaliacoes`),
    minhas: (
      params: { papel: "avaliador" | "solicitante"; page?: number; page_size?: number } & FiltrosAvaliacao,
    ) => request<Paginated<AvaliacaoPedido>>(`/avaliacoes${qs({ ...params })}`),
    obter: (pedidoId: number) => request<AvaliacaoPedido>(`/avaliacoes/${pedidoId}`),
    decidir: (pedidoId: number, decisoes: DecisaoDocumentoInput[]) =>
      request<AvaliacaoPedido>(`/avaliacoes/${pedidoId}/decisoes`, {
        method: "POST",
        body: JSON.stringify({ decisoes }),
      }),
    reenviar: (pedidoId: number, itemId: number) =>
      request<AvaliacaoPedido>(`/avaliacoes/${pedidoId}/itens/${itemId}/reenviar`, {
        method: "POST",
      }),
  },

  assinaturas: {
    minhasPendentes: () =>
      request<PendenciaAssinatura[]>("/solicitacoes-assinatura/me/pendentes"),
    listarDoProcesso: (processoId: number) =>
      request<SolicitacaoAssinatura[]>(
        `/processos/${processoId}/solicitacoes-assinatura`,
      ),
    solicitar: (processoId: number, body: SolicitarAssinaturaInput) =>
      request<SolicitacaoAssinatura>(
        `/processos/${processoId}/solicitacoes-assinatura`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    cancelar: (solicitacaoId: number) =>
      request<SolicitacaoAssinatura>(
        `/solicitacoes-assinatura/${solicitacaoId}/cancelar`,
        { method: "POST" },
      ),
    /** `posicao` (SI-68): onde o selo aparece no PDF; sem ela, assina sem selo. */
    assinar: (assinaturaAnexoId: number, senha: string, posicao?: PosicaoSelo) =>
      request<SolicitacaoAssinatura>(
        `/assinaturas/${assinaturaAnexoId}/assinar`,
        { method: "POST", body: JSON.stringify(posicao ? { senha, posicao } : { senha }) },
      ),
    recusar: (solicitacaoId: number, motivo: string) =>
      request<SolicitacaoAssinatura>(
        `/solicitacoes-assinatura/${solicitacaoId}/recusar`,
        { method: "POST", body: JSON.stringify({ motivo }) },
      ),
    validar: (assinaturaAnexoId: number) =>
      request<ValidacaoAssinatura>(`/assinaturas/${assinaturaAnexoId}/validar`),
    evidencias: (assinaturaAnexoId: number) =>
      request<EvidenciasAssinatura>(`/assinaturas/${assinaturaAnexoId}/evidencias`),
    revogarValidacaoPublica: (assinaturaAnexoId: number, motivo?: string) =>
      request<{ id_assinatura_anexo: number; validacao_publica_revogada: boolean }>(
        `/assinaturas/${assinaturaAnexoId}/revogar-validacao-publica`,
        { method: "POST", body: JSON.stringify({ motivo: motivo || null }) },
      ),
  },

  // User-specific endpoints (current logged-in user)
  users: {
    /**
     * SI-32 — integração com o Google: `configurado` (o servidor tem client
     * ID/secret) e `connected` (este usuário autorizou). Sem `configurado`, a
     * tela explica em vez de oferecer um "Conectar" que levaria a um erro.
     * Falha de rede = não conectado, mas configurado (não esconde a opção à toa).
     */
    getGoogleCredential: async (): Promise<{ connected: boolean; configurado: boolean }> => {
      try {
        const res = await fetch(`${baseUrl()}/auth/google/status`, {
          cache: "no-store",
          credentials: "include",
        });
        if (!res.ok) throw new Error("Failed to fetch credential status");
        const s = (await res.json()) as { configurado: boolean; conectado: boolean };
        return { connected: s.conectado, configurado: s.configurado };
      } catch {
        return { connected: false, configurado: true };
      }
    },
  },

  // PR3a — admin SaaS / gestão de tenants (allowlist de plataforma).
  admin: {
    me: () => request<AdminMe>("/admin/me"),
    tenants: {
      list: (params?: { q?: string; ativo?: boolean; plano?: string }) =>
        request<AdminTenant[]>(`/admin/tenants${qs(params ?? {})}`),
      detalhe: (id: number) => request<AdminTenant>(`/admin/tenants/${id}`),
      criar: (data: AdminTenantCreateInput) =>
        request<AdminTenantCreated>("/admin/tenants", {
          method: "POST",
          body: JSON.stringify(data),
        }),
      editar: (id: number, data: AdminTenantUpdateInput) =>
        request<AdminTenant>(`/admin/tenants/${id}`, {
          method: "PUT",
          body: JSON.stringify(data),
        }),
      ativar: (id: number) =>
        request<AdminTenant>(`/admin/tenants/${id}/ativar`, { method: "POST" }),
      desativar: (id: number) =>
        request<AdminTenant>(`/admin/tenants/${id}/desativar`, { method: "POST" }),
      // F2 Task 7 — GET devolve o catálogo contratável com o estado do tenant;
      // PUT RECONCILIA (envia a lista completa do estado final, não um delta —
      // o que não vier na lista é descontratado). Ver services/modulos.py::contratar.
      modulos: (id: number) =>
        request<AdminTenantModulo[]>(`/admin/tenants/${id}/modulos`),
      definirModulos: (id: number, slugs: string[]) =>
        request<AdminTenantModulo[]>(`/admin/tenants/${id}/modulos`, {
          method: "PUT",
          body: JSON.stringify({ slugs }),
        }),
    },
  },

  usuarios: {
    list: (params?: { page?: number; page_size?: number; q?: string }) =>
      request<Paginated<Usuario>>(`/usuarios${qs(params ?? {})}`),
    get: (id: number) => request<UsuarioDetail>(`/usuarios/${id}`),
    create: (data: UsuarioInput) =>
      request<UsuarioDetail>("/usuarios", { method: "POST", body: JSON.stringify(data) }),
    update: (id: number, data: Partial<UsuarioInput>) =>
      request<UsuarioDetail>(`/usuarios/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) => request<void>(`/usuarios/${id}`, { method: "DELETE" }),
    setGrupos: (id: number, grupos: number[]) =>
      request<UsuarioDetail>(`/usuarios/${id}/grupos`, {
        method: "PUT",
        body: JSON.stringify(grupos),
      }),
    setUnidades: (id: number, unidades: number[]) =>
      request<UsuarioDetail>(`/usuarios/${id}/unidades`, {
        method: "PUT",
        body: JSON.stringify(unidades),
      }),
    // PR 3b — gera senha temporária; retornada uma única vez.
    resetarSenha: (id: number) =>
      request<ResetSenhaResponse>(`/usuarios/${id}/resetar-senha`, {
        method: "POST",
      }),
    /** SI-93 — o administrador tira a foto de outra pessoa (foto imprópria). */
    removerFoto: (id: number) => request<void>(`/usuarios/${id}/foto`, { method: "DELETE" }),
    /** Convite pendente: manda o link de novo (o anterior deixa de valer). */
    reenviarConvite: (id: number) =>
      request<void>(`/usuarios/${id}/reenviar-convite`, { method: "POST" }),
  },

  unidades: {
    list: (params?: { page?: number; page_size?: number; q?: string }) =>
      request<Paginated<UnidadeTrabalho>>(`/unidades-trabalho${qs(params ?? {})}`),
    get: (id: number) => request<UnidadeTrabalho>(`/unidades-trabalho/${id}`),
    create: (data: Omit<UnidadeTrabalho, "id">) =>
      request<UnidadeTrabalho>("/unidades-trabalho", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<UnidadeTrabalho, "id">>) =>
      request<UnidadeTrabalho>(`/unidades-trabalho/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/unidades-trabalho/${id}`, { method: "DELETE" }),
  },

  grupos: {
    list: () => request<Grupo[]>("/grupos"),
    telasIniciais: () => request<TelaInicial[]>("/grupos/telas-iniciais"),
    get: (id: number) => request<Grupo>(`/grupos/${id}`),
    create: (data: Omit<Grupo, "id">) =>
      request<Grupo>("/grupos", { method: "POST", body: JSON.stringify(data) }),
    update: (id: number, data: Partial<Omit<Grupo, "id">>) =>
      request<Grupo>(`/grupos/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    transacoes: (id: number) => request<GrupoTransacao[]>(`/grupos/${id}/transacoes`),
    setTransacoes: (id: number, transacoes: Omit<GrupoTransacao, never>[]) =>
      request<GrupoTransacao[]>(`/grupos/${id}/transacoes`, {
        method: "PUT",
        body: JSON.stringify({ transacoes }),
      }),
  },

  acessos: {
    catalogo: () => request<CatalogoAcessos>("/acessos/catalogo"),
    perfis: () => request<PerfilAcesso[]>("/acessos/perfis"),
    criarPerfil: (data: PerfilAcessoInput & { nome: string }) =>
      request<PerfilAcesso>("/acessos/perfis", { method: "POST", body: JSON.stringify(data) }),
    alterarPerfil: (id: number, data: PerfilAcessoInput) =>
      request<PerfilAcesso>(`/acessos/perfis/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    previa: (id: number, data: Pick<PerfilAcessoInput, "administrador" | "acessos">) =>
      request<PreviaPerfil>(`/acessos/perfis/${id}/previa`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** Perfil com pessoas exige `moverPara` (o servidor responde 422 sem ele). */
    excluirPerfil: (id: number, moverPara?: number) =>
      request<void>(
        `/acessos/perfis/${id}${moverPara ? `?mover_para=${moverPara}` : ""}`,
        { method: "DELETE" },
      ),
    pessoas: () => request<PessoaAcesso[]>("/acessos/pessoas"),
    definirPerfis: (usuarioId: number, perfis: number[]) =>
      request<PessoaAcesso>(`/acessos/pessoas/${usuarioId}/perfis`, {
        method: "PUT",
        body: JSON.stringify({ perfis }),
      }),
  },

  // Fase 2
  estados: () => request<Estado[]>("/estados"),
  cidades: crud<Cidade>("/cidades"),
  bairros: crud<Bairro>("/bairros"),
  enderecos: crud<Endereco>("/enderecos"),
  tiposManifestante: {
    list: () => request<TipoManifestante[]>("/tipos-manifestante"),
    create: (data: Omit<TipoManifestante, "id">) =>
      request<TipoManifestante>("/tipos-manifestante", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<TipoManifestante, "id">>) =>
      request<TipoManifestante>(`/tipos-manifestante/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/tipos-manifestante/${id}`, { method: "DELETE" }),
  },
  manifestantes: crud<Manifestante>("/manifestantes"),
  // F5 — catálogo de marcadores (tags coloridas), por tenant.
  marcadores: {
    list: () => request<MarcadorOut[]>("/marcadores"),
    create: (data: MarcadorInput) =>
      request<MarcadorOut>("/marcadores", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<MarcadorInput>) =>
      request<MarcadorOut>(`/marcadores/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) => request<void>(`/marcadores/${id}`, { method: "DELETE" }),
  },
  tiposProcesso: {
    list: () => request<TipoProcesso[]>("/tipos-processo"),
    create: (data: Omit<TipoProcesso, "id">) =>
      request<TipoProcesso>("/tipos-processo", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<TipoProcesso, "id">>) =>
      request<TipoProcesso>(`/tipos-processo/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/tipos-processo/${id}`, { method: "DELETE" }),
  },
  assuntos: crud<Assunto>("/assuntos"),
  frota: crud<Veiculo>("/frota/veiculos"),
  motoristas: {
    ...crud<Motorista>("/frota/motoristas"),
    inativar: (id: number) =>
      request<Motorista>(`/frota/motoristas/${id}/inativar`, { method: "POST" }),
    reativar: (id: number) =>
      request<Motorista>(`/frota/motoristas/${id}/reativar`, { method: "POST" }),
  },
  solicitacoes: {
    ...crud<SolicitacaoVeiculo>("/frota/solicitacoes"),
    aprovar: (id: number) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/aprovar`, { method: "POST" }),
    rejeitar: (id: number, justificativa_rejeicao: string) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/rejeitar`, {
        method: "POST",
        body: JSON.stringify({ justificativa_rejeicao }),
      }),
    cancelar: (id: number) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/cancelar`, { method: "POST" }),
    designar: (id: number, data: DesignacaoInput) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/designar`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    limparDesignacao: (id: number) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/limpar-designacao`, {
        method: "POST",
      }),
    registrarSaida: (id: number, data: RegistrarSaidaInput) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/registrar-saida`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    registrarRetorno: (id: number, data: RegistrarRetornoInput) =>
      request<SolicitacaoVeiculo>(`/frota/solicitacoes/${id}/registrar-retorno`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
  },
  documentosVeiculo: {
    listByVeiculo: (idVeiculo: number) =>
      request<VeiculoDocumento[]>(`/frota/veiculos/${idVeiculo}/documentos`),
    create: (idVeiculo: number, data: VeiculoDocumentoInput) =>
      request<VeiculoDocumento>(`/frota/veiculos/${idVeiculo}/documentos`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    get: (id: number) =>
      request<VeiculoDocumento>(`/frota/documentos-veiculo/${id}`),
    update: (id: number, data: Partial<VeiculoDocumentoInput>) =>
      request<VeiculoDocumento>(`/frota/documentos-veiculo/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/frota/documentos-veiculo/${id}`, { method: "DELETE" }),
    alertas: (dias = 30) =>
      request<VeiculoDocumentoAlertas>(
        `/frota/documentos-veiculo/alertas${qs({ dias })}`,
      ),
  },
  manutencoes: {
    list: (params?: { id_veiculo?: number; status_filtro?: string }) =>
      request<VeiculoManutencao[]>(`/frota/manutencoes${qs(params ?? {})}`),
    get: (id: number) => request<VeiculoManutencao>(`/frota/manutencoes/${id}`),
    create: (data: VeiculoManutencaoInput) =>
      request<VeiculoManutencao>("/frota/manutencoes", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<VeiculoManutencaoInput, "id_veiculo">>) =>
      request<VeiculoManutencao>(`/frota/manutencoes/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    iniciar: (id: number) =>
      request<VeiculoManutencao>(`/frota/manutencoes/${id}/iniciar`, { method: "POST" }),
    concluir: (id: number, data: ManutencaoConcluirInput) =>
      request<VeiculoManutencao>(`/frota/manutencoes/${id}/concluir`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    cancelar: (id: number) =>
      request<VeiculoManutencao>(`/frota/manutencoes/${id}/cancelar`, { method: "POST" }),
    remove: (id: number) =>
      request<void>(`/frota/manutencoes/${id}`, { method: "DELETE" }),
  },
  abastecimentos: {
    list: (params?: { id_veiculo?: number }) =>
      request<VeiculoAbastecimento[]>(`/frota/abastecimentos${qs(params ?? {})}`),
    resumo: (params?: { id_veiculo?: number }) =>
      request<AbastecimentoResumo>(`/frota/abastecimentos/resumo${qs(params ?? {})}`),
    get: (id: number) => request<VeiculoAbastecimento>(`/frota/abastecimentos/${id}`),
    create: (data: VeiculoAbastecimentoInput) =>
      request<VeiculoAbastecimento>("/frota/abastecimentos", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<VeiculoAbastecimentoInput, "id_veiculo">>) =>
      request<VeiculoAbastecimento>(`/frota/abastecimentos/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/frota/abastecimentos/${id}`, { method: "DELETE" }),
  },
  vistorias: {
    list: (params?: { id_veiculo?: number; resultado?: string }) =>
      request<VeiculoVistoria[]>(`/frota/vistorias${qs(params ?? {})}`),
    get: (id: number) => request<VeiculoVistoria>(`/frota/vistorias/${id}`),
    create: (data: VeiculoVistoriaInput) =>
      request<VeiculoVistoria>("/frota/vistorias", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<VeiculoVistoriaInput, "id_veiculo">>) =>
      request<VeiculoVistoria>(`/frota/vistorias/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/frota/vistorias/${id}`, { method: "DELETE" }),
  },
  ocorrencias: {
    list: (params?: { id_veiculo?: number; status_filtro?: string }) =>
      request<VeiculoOcorrencia[]>(`/frota/ocorrencias${qs(params ?? {})}`),
    get: (id: number) => request<VeiculoOcorrencia>(`/frota/ocorrencias/${id}`),
    create: (data: VeiculoOcorrenciaInput) =>
      request<VeiculoOcorrencia>("/frota/ocorrencias", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<VeiculoOcorrenciaInput, "id_veiculo">>) =>
      request<VeiculoOcorrencia>(`/frota/ocorrencias/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    iniciarTratamento: (id: number) =>
      request<VeiculoOcorrencia>(`/frota/ocorrencias/${id}/iniciar-tratamento`, {
        method: "POST",
      }),
    resolver: (id: number, data: OcorrenciaResolverInput) =>
      request<VeiculoOcorrencia>(`/frota/ocorrencias/${id}/resolver`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    cancelar: (id: number) =>
      request<VeiculoOcorrencia>(`/frota/ocorrencias/${id}/cancelar`, { method: "POST" }),
    remove: (id: number) =>
      request<void>(`/frota/ocorrencias/${id}`, { method: "DELETE" }),
  },
  telemetriaVeiculo: {
    // Período fechado [inicio, fim]; acima do teto do backend é 422 (não trunca).
    listPosicoes: (idVeiculo: number, params: { inicio: string; fim: string }) =>
      request<VeiculoPosicao[]>(
        `/frota/veiculos/${idVeiculo}/telemetria/posicoes${qs(params)}`,
      ),
    registrarPosicoes: (idVeiculo: number, posicoes: VeiculoPosicaoInput[]) =>
      request<VeiculoPosicoesLoteOut>(`/frota/veiculos/${idVeiculo}/telemetria/posicoes`, {
        method: "POST",
        body: JSON.stringify({ posicoes }),
      }),
  },
  permissionarios: {
    list: (params?: {
      situacao?: string;
      tipo_servico?: string;
      // Busca NO SERVIDOR (nome ou CPF). Entrou pela P6: o seletor de
      // ocupante de vaga precisa achar quem está além dos 50 primeiros.
      q?: string;
      page?: number;
      page_size?: number;
    }) =>
      request<Paginated<Permissionario>>(`/transporte-regulado/permissionarios${qs(params ?? {})}`),
    get: (id: number) =>
      request<Permissionario>(`/transporte-regulado/permissionarios/${id}`),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    create: (data: any) =>
      request<Permissionario>("/transporte-regulado/permissionarios", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    update: (id: number, data: any) =>
      request<Permissionario>(`/transporte-regulado/permissionarios/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    inativar: (id: number) =>
      request<Permissionario>(`/transporte-regulado/permissionarios/${id}/inativar`, {
        method: "POST",
      }),
    reativar: (id: number) =>
      request<Permissionario>(`/transporte-regulado/permissionarios/${id}/reativar`, {
        method: "POST",
      }),
    suspender: (id: number) =>
      request<Permissionario>(`/transporte-regulado/permissionarios/${id}/suspender`, {
        method: "POST",
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/permissionarios/${id}`, { method: "DELETE" }),
  },
  empresas: {
    list: (params?: {
      situacao?: string;
      tipo_servico?: string;
      q?: string;
      page?: number;
      page_size?: number;
    }) => request<Paginated<Empresa>>(`/transporte-regulado/empresas${qs(params ?? {})}`),
    get: (id: number) => request<Empresa>(`/transporte-regulado/empresas/${id}`),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    create: (data: any) =>
      request<Empresa>("/transporte-regulado/empresas", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    update: (id: number, data: any) =>
      request<Empresa>(`/transporte-regulado/empresas/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    inativar: (id: number) =>
      request<Empresa>(`/transporte-regulado/empresas/${id}/inativar`, {
        method: "POST",
      }),
    reativar: (id: number) =>
      request<Empresa>(`/transporte-regulado/empresas/${id}/reativar`, {
        method: "POST",
      }),
    suspender: (id: number) =>
      request<Empresa>(`/transporte-regulado/empresas/${id}/suspender`, {
        method: "POST",
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/empresas/${id}`, { method: "DELETE" }),
  },
  veiculosRegulados: {
    list: (params?: {
      situacao?: string;
      tipo_servico?: string;
      id_permissionario?: number;
      id_empresa?: number;
      q?: string;
      page?: number;
      page_size?: number;
    }) => request<Paginated<VeiculoRegulado>>(`/transporte-regulado/veiculos${qs(params ?? {})}`),
    get: (id: number) => request<VeiculoRegulado>(`/transporte-regulado/veiculos/${id}`),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    create: (data: any) =>
      request<VeiculoRegulado>("/transporte-regulado/veiculos", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    update: (id: number, data: any) =>
      request<VeiculoRegulado>(`/transporte-regulado/veiculos/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    inativar: (id: number) =>
      request<VeiculoRegulado>(`/transporte-regulado/veiculos/${id}/inativar`, {
        method: "POST",
      }),
    reativar: (id: number) =>
      request<VeiculoRegulado>(`/transporte-regulado/veiculos/${id}/reativar`, {
        method: "POST",
      }),
    suspender: (id: number) =>
      request<VeiculoRegulado>(`/transporte-regulado/veiculos/${id}/suspender`, {
        method: "POST",
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/veiculos/${id}`, { method: "DELETE" }),
    documentos: {
      list: (veiculoId: number) =>
        request<Paginated<VeiculoDocumentoTR>>(`/transporte-regulado/veiculos/${veiculoId}/documentos`),
      get: (veiculoId: number, documentoId: number) =>
        request<VeiculoDocumentoTR>(`/transporte-regulado/veiculos/${veiculoId}/documentos/${documentoId}`),
      create: (veiculoId: number, data: VeiculoDocumentoInputTR) =>
        request<VeiculoDocumentoTR>(`/transporte-regulado/veiculos/${veiculoId}/documentos`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      update: (veiculoId: number, documentoId: number, data: Partial<VeiculoDocumentoInputTR>) =>
        request<VeiculoDocumentoTR>(`/transporte-regulado/veiculos/${veiculoId}/documentos/${documentoId}`, {
          method: "PUT",
          body: JSON.stringify(data),
        }),
      remove: (veiculoId: number, documentoId: number) =>
        request<void>(`/transporte-regulado/veiculos/${veiculoId}/documentos/${documentoId}`, {
          method: "DELETE",
        }),
    },
    avaliacoes: {
      list: (veiculoId: number) =>
        request<Paginated<VeiculoAvaliacao>>(`/transporte-regulado/veiculos/${veiculoId}/avaliacoes`),
      get: (veiculoId: number, avaliacaoId: number) =>
        request<VeiculoAvaliacao>(`/transporte-regulado/veiculos/${veiculoId}/avaliacoes/${avaliacaoId}`),
      create: (veiculoId: number, data: VeiculoAvaliacaoInput) =>
        request<VeiculoAvaliacao>(`/transporte-regulado/veiculos/${veiculoId}/avaliacoes`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      update: (veiculoId: number, avaliacaoId: number, data: Partial<VeiculoAvaliacaoInput>) =>
        request<VeiculoAvaliacao>(`/transporte-regulado/veiculos/${veiculoId}/avaliacoes/${avaliacaoId}`, {
          method: "PUT",
          body: JSON.stringify(data),
        }),
      remove: (veiculoId: number, avaliacaoId: number) =>
        request<void>(`/transporte-regulado/veiculos/${veiculoId}/avaliacoes/${avaliacaoId}`, {
          method: "DELETE",
        }),
    },
    vistorias: {
      list: (veiculoId: number) =>
        request<Paginated<VeiculoVistoriaTR>>(`/transporte-regulado/veiculos/${veiculoId}/vistorias`),
      get: (veiculoId: number, vistoriaId: number) =>
        request<VeiculoVistoriaTR>(`/transporte-regulado/veiculos/${veiculoId}/vistorias/${vistoriaId}`),
      create: (veiculoId: number, data: VeiculoVistoriaInputTR) =>
        request<VeiculoVistoriaTR>(`/transporte-regulado/veiculos/${veiculoId}/vistorias`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      update: (veiculoId: number, vistoriaId: number, data: Partial<VeiculoVistoriaInputTR>) =>
        request<VeiculoVistoriaTR>(`/transporte-regulado/veiculos/${veiculoId}/vistorias/${vistoriaId}`, {
          method: "PUT",
          body: JSON.stringify(data),
        }),
      remove: (veiculoId: number, vistoriaId: number) =>
        request<void>(`/transporte-regulado/veiculos/${veiculoId}/vistorias/${vistoriaId}`, {
          method: "DELETE",
        }),
      listarVencidas: (veiculoId: number) =>
        request<Paginated<VeiculoVistoriaTR>>(`/transporte-regulado/veiculos/${veiculoId}/vistorias/vencidas`),
      renovar: (veiculoId: number, vistoriaId: number, data: VeiculoVistoriaRenovarInput) =>
        request<VeiculoVistoriaTR>(`/transporte-regulado/veiculos/${veiculoId}/vistorias/${vistoriaId}/renovar`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
    },
  },
  alvaras: {
    // `q` busca por número NO SERVIDOR. Filtrar no cliente aqui era o defeito:
    // a lista vem truncada em `page_size`, então número fora da primeira página
    // sumia e a tela dizia "nenhum registro" com o alvará no banco.
    list: (params?: {
      empresa_id?: number;
      permissionario_id?: number;
      q?: string;
      page?: number;
      page_size?: number;
    }) => request<Paginated<Alvara>>(`/transporte-regulado/alvaras${qs(params ?? {})}`),
    get: (id: number) =>
      request<Alvara>(`/transporte-regulado/alvaras/${id}`),
    create: (data: AlvaraInput) =>
      request<Alvara>("/transporte-regulado/alvaras", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<AlvaraInput>) =>
      request<Alvara>(`/transporte-regulado/alvaras/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/alvaras/${id}`, { method: "DELETE" }),
    listarVencidos: () =>
      request<Paginated<Alvara>>("/transporte-regulado/alvaras/vencidos"),
    renovar: (id: number, data: AlvaraRenovarInput) =>
      request<Alvara>(`/transporte-regulado/alvaras/${id}/renovar`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    documentos: {
      list: (alvaraId: number) =>
        request<Paginated<AlvaraDocumento>>(`/transporte-regulado/alvaras/${alvaraId}/documentos`),
      get: (alvaraId: number, docId: number) =>
        request<AlvaraDocumento>(`/transporte-regulado/alvaras/${alvaraId}/documentos/${docId}`),
      create: (alvaraId: number, data: AlvaraDocumentoInput) =>
        request<AlvaraDocumento>(`/transporte-regulado/alvaras/${alvaraId}/documentos`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      update: (alvaraId: number, docId: number, data: Partial<AlvaraDocumentoInput>) =>
        request<AlvaraDocumento>(`/transporte-regulado/alvaras/${alvaraId}/documentos/${docId}`, {
          method: "PUT",
          body: JSON.stringify(data),
        }),
      remove: (alvaraId: number, docId: number) =>
        request<void>(`/transporte-regulado/alvaras/${alvaraId}/documentos/${docId}`, {
          method: "DELETE",
        }),
    },
    responsaveis: {
      list: (alvaraId: number) =>
        request<Paginated<AlvaraResponsavel>>(`/transporte-regulado/alvaras/${alvaraId}/responsaveis`),
      get: (alvaraId: number, respId: number) =>
        request<AlvaraResponsavel>(`/transporte-regulado/alvaras/${alvaraId}/responsaveis/${respId}`),
      add: (alvaraId: number, data: AlvaraResponsavelInput) =>
        request<AlvaraResponsavel>(`/transporte-regulado/alvaras/${alvaraId}/responsaveis`, {
          method: "POST",
          body: JSON.stringify(data),
        }),
      remove: (alvaraId: number, respId: number) =>
        request<void>(`/transporte-regulado/alvaras/${alvaraId}/responsaveis/${respId}`, {
          method: "DELETE",
        }),
    },
    relatorio: {
      list: (params?: {
        tipo_servico?: string;
        id_permissionario?: number;
        status?: "ativo" | "vencido" | "a_renovar_30d" | "indefinido";
        limit?: number;
        offset?: number;
      }) =>
        request<AlvaraRelatorioListResponse>(
          `/transporte-regulado/alvaras/relatorio${qs(params ?? {})}`,
        ),
      kpis: () =>
        request<AlvaraKPIsResponse>("/transporte-regulado/alvaras/relatorio/kpis"),
      exportCsv: (params?: {
        tipo_servico?: string;
        id_permissionario?: number;
        status?: "ativo" | "vencido" | "a_renovar_30d" | "indefinido";
      }) => {
        // Sem `new URL()`: com base relativa (`/api/v2`, atrás do nginx em
        // produção) `new URL()` sem `base` lança `TypeError: Invalid URL`.
        // Mesma técnica de interpolação de template + query manual das
        // demais URLs de download deste arquivo (anexoDownloadUrl etc.).
        const partes: string[] = [];
        if (params) {
          Object.entries(params).forEach(([k, v]) => {
            if (v !== undefined && v !== null) {
              partes.push(`${k}=${encodeURIComponent(String(v))}`);
            }
          });
        }
        const query = partes.length ? `?${partes.join("&")}` : "";
        // Retorna a URL para download direto
        return `${baseUrl()}/transporte-regulado/alvaras/relatorio/export/csv${query}`;
      },
    },
    auditoria: {
      list: (alvaraId: number, params?: { limit?: number; offset?: number }) =>
        request<AlvaraAuditoriaListResponse>(
          `/transporte-regulado/alvaras/${alvaraId}/auditoria${qs(params ?? {})}`,
        ),
    },
    veiculos: {
      list: (alvaraId: number) =>
        request<Paginated<AlvaraVeiculo>>(
          `/transporte-regulado/alvaras/${alvaraId}/veiculos`,
        ),
      add: (alvaraId: number, data: AlvaraVeiculoCreate) =>
        request<AlvaraVeiculo>(
          `/transporte-regulado/alvaras/${alvaraId}/veiculos`,
          {
            method: "POST",
            body: JSON.stringify(data),
          },
        ),
      remove: (alvaraId: number, veiculoId: number) =>
        request<void>(
          `/transporte-regulado/alvaras/${alvaraId}/veiculos/${veiculoId}`,
          { method: "DELETE" },
        ),
    },
  },
  recadastramento: {
    // Busca e paginacao NO SERVIDOR, nas duas listagens. Filtrar no cliente
    // sobre pagina truncada faz a tela afirmar que um registro nao existe.
    ciclos: {
      list: (params?: {
        situacao?: string;
        q?: string;
        page?: number;
        page_size?: number;
      }) =>
        request<Paginated<RecadastramentoCiclo>>(
          `/transporte-regulado/recadastramento/ciclos${qs(params ?? {})}`,
        ),
      get: (id: number) =>
        request<RecadastramentoCiclo>(
          `/transporte-regulado/recadastramento/ciclos/${id}`,
        ),
      create: (data: RecadastramentoCicloInput) =>
        request<RecadastramentoCiclo>(
          "/transporte-regulado/recadastramento/ciclos",
          { method: "POST", body: JSON.stringify(data) },
        ),
      update: (id: number, data: RecadastramentoCicloUpdateInput) =>
        request<RecadastramentoCiclo>(
          `/transporte-regulado/recadastramento/ciclos/${id}`,
          { method: "PUT", body: JSON.stringify(data) },
        ),
      remove: (id: number) =>
        request<void>(`/transporte-regulado/recadastramento/ciclos/${id}`, {
          method: "DELETE",
        }),
      gerarConvocacoes: (id: number) =>
        request<RecadastramentoGeracao>(
          `/transporte-regulado/recadastramento/ciclos/${id}/gerar-convocacoes`,
          { method: "POST" },
        ),
    },
    itens: {
      list: (params?: {
        apenas_ativos?: boolean;
        aplica_a?: string;
        q?: string;
        page?: number;
        page_size?: number;
      }) =>
        request<Paginated<RecadastramentoItem>>(
          `/transporte-regulado/recadastramento/itens${qs(params ?? {})}`,
        ),
      get: (id: number) =>
        request<RecadastramentoItem>(
          `/transporte-regulado/recadastramento/itens/${id}`,
        ),
      create: (data: RecadastramentoItemInput) =>
        request<RecadastramentoItem>(
          "/transporte-regulado/recadastramento/itens",
          { method: "POST", body: JSON.stringify(data) },
        ),
      update: (id: number, data: RecadastramentoItemUpdateInput) =>
        request<RecadastramentoItem>(
          `/transporte-regulado/recadastramento/itens/${id}`,
          { method: "PUT", body: JSON.stringify(data) },
        ),
      remove: (id: number) =>
        request<void>(`/transporte-regulado/recadastramento/itens/${id}`, {
          method: "DELETE",
        }),
    },
    atendimento: {
      get: (convocacaoId: number) =>
        request<RecadastramentoAtendimento>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/atendimento`,
        ),
      // Devolve a ficha INTEIRA, nao a marca: depois de marcar, o que a tela
      // precisa saber e se o botao de deferir mudou de estado.
      marcar: (
        convocacaoId: number,
        itemId: number,
        data: RecadastramentoMarcarInput,
      ) =>
        request<RecadastramentoAtendimento>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/itens/${itemId}/marcar`,
          { method: "POST", body: JSON.stringify(data) },
        ),
      decisoes: (convocacaoId: number) =>
        request<RecadastramentoDecisao[]>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/decisoes`,
        ),
      deferir: (convocacaoId: number, data: RecadastramentoParecerInput) =>
        request<RecadastramentoDecisao>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/deferir`,
          { method: "POST", body: JSON.stringify(data) },
        ),
      indeferir: (convocacaoId: number, data: RecadastramentoParecerInput) =>
        request<RecadastramentoDecisao>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/indeferir`,
          { method: "POST", body: JSON.stringify(data) },
        ),
      reabrir: (convocacaoId: number, data: RecadastramentoParecerInput) =>
        request<RecadastramentoDecisao>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/reabrir`,
          { method: "POST", body: JSON.stringify(data) },
        ),
      suspender: (convocacaoId: number, data: RecadastramentoParecerInput) =>
        request<RecadastramentoDecisao>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/suspender`,
          { method: "POST", body: JSON.stringify(data) },
        ),
      reativar: (convocacaoId: number, data: RecadastramentoParecerInput) =>
        request<RecadastramentoDecisao>(
          `/transporte-regulado/recadastramento/convocacoes/${convocacaoId}/reativar`,
          { method: "POST", body: JSON.stringify(data) },
        ),
    },
    faltosos: {
      list: (cicloId: number, params?: { limit?: number; offset?: number }) =>
        request<RecadastramentoFaltosos>(
          `/transporte-regulado/recadastramento/ciclos/${cicloId}/faltosos${qs(params ?? {})}`,
        ),
      notificar: (cicloId: number, convocacaoIds: number[]) =>
        request<RecadastramentoNotificacaoResultado[]>(
          `/transporte-regulado/recadastramento/ciclos/${cicloId}/notificar`,
          {
            method: "POST",
            body: JSON.stringify({ convocacao_ids: convocacaoIds }),
          },
        ),
    },
    convocacoes: {
      list: (
        cicloId: number,
        params?: {
          tipo?: string;
          q?: string;
          page?: number;
          page_size?: number;
        },
      ) =>
        request<Paginated<RecadastramentoConvocacao>>(
          `/transporte-regulado/recadastramento/ciclos/${cicloId}/convocacoes${qs(params ?? {})}`,
        ),
      ajustarPrazo: (id: number, data: RecadastramentoAjustePrazoInput) =>
        request<RecadastramentoConvocacao>(
          `/transporte-regulado/recadastramento/convocacoes/${id}/prazo`,
          { method: "PUT", body: JSON.stringify(data) },
        ),
    },
  },
  pontos: {
    // Toda listagem aqui é `Paginated<...>`, casando com o `response_model` do
    // backend. Declarar `Ponto[]` deixaria o tsc verde e estouraria no
    // navegador com `.map is not a function` — ou pior, `data?.length` diria
    // "nenhum registro" com dado no banco. Aconteceu por 11 dias no transporte.
    list: (params?: {
      q?: string;
      tipo_servico?: string;
      situacao?: string;
      page?: number;
      page_size?: number;
    }) =>
      request<Paginated<Ponto>>(
        `/transporte-regulado/pontos${qs(params ?? {})}`,
      ),
    get: (id: number) => request<Ponto>(`/transporte-regulado/pontos/${id}`),
    create: (data: PontoCreate) =>
      request<Ponto>("/transporte-regulado/pontos", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: PontoUpdate) =>
      request<Ponto>(`/transporte-regulado/pontos/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/pontos/${id}`, { method: "DELETE" }),
    mapa: (id: number) =>
      request<PontoMapa>(`/transporte-regulado/pontos/${id}/mapa`),
    ocupacoes: (
      id: number,
      params?: { apenas_vigentes?: boolean; page?: number; page_size?: number },
    ) =>
      request<Paginated<PontoOcupacao>>(
        `/transporte-regulado/pontos/${id}/ocupacoes${qs(params ?? {})}`,
      ),
    ocupar: (id: number, data: PontoOcuparInput) =>
      request<PontoOcupacao>(`/transporte-regulado/pontos/${id}/ocupacoes`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    liberar: (id: number, ocupacaoId: number, data: PontoLiberarInput) =>
      request<PontoOcupacao>(
        `/transporte-regulado/pontos/${id}/ocupacoes/${ocupacaoId}/liberar`,
        { method: "POST", body: JSON.stringify(data) },
      ),
  },
  linhasTransporte: {
    // Paginado no backend -> Paginated<> aqui. Declarar LinhaTransporte[]
    // deixaria o tsc verde e estouraria no navegador (11 dias no transporte).
    list: (params?: {
      q?: string;
      tipo_servico?: string;
      situacao?: string;
      page?: number;
      page_size?: number;
    }) =>
      request<Paginated<LinhaTransporte>>(
        `/transporte-regulado/linhas${qs(params ?? {})}`,
      ),
    get: (id: number) =>
      request<LinhaTransporte>(`/transporte-regulado/linhas/${id}`),
    create: (data: LinhaTransporteCreate) =>
      request<LinhaTransporte>("/transporte-regulado/linhas", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: LinhaTransporteUpdate) =>
      request<LinhaTransporte>(`/transporte-regulado/linhas/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/linhas/${id}`, { method: "DELETE" }),
    addParada: (linhaId: number, data: { descricao: string; observacoes?: string | null }) =>
      request<LinhaParada>(`/transporte-regulado/linhas/${linhaId}/paradas`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    updateParada: (
      linhaId: number,
      paradaId: number,
      data: { descricao?: string; observacoes?: string | null },
    ) =>
      request<LinhaParada>(
        `/transporte-regulado/linhas/${linhaId}/paradas/${paradaId}`,
        { method: "PUT", body: JSON.stringify(data) },
      ),
    removeParada: (linhaId: number, paradaId: number) =>
      request<void>(
        `/transporte-regulado/linhas/${linhaId}/paradas/${paradaId}`,
        { method: "DELETE" },
      ),
    reordenarParadas: (linhaId: number, ids: number[]) =>
      request<LinhaParada[]>(
        `/transporte-regulado/linhas/${linhaId}/paradas/ordem`,
        { method: "PUT", body: JSON.stringify({ ids }) },
      ),
    addHorario: (linhaId: number, data: { dia_semana: number; partida: string }) =>
      request<LinhaHorario>(`/transporte-regulado/linhas/${linhaId}/horarios`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    removeHorario: (linhaId: number, horarioId: number) =>
      request<void>(
        `/transporte-regulado/linhas/${linhaId}/horarios/${horarioId}`,
        { method: "DELETE" },
      ),
  },
  ocorrenciasTransporte: {
    tipos: {
      list: () =>
        request<OcorrenciaTipoTransporte[]>(
          "/transporte-regulado/ocorrencias/tipos",
        ),
      create: (data: OcorrenciaTipoTransporteCreate) =>
        request<OcorrenciaTipoTransporte>(
          "/transporte-regulado/ocorrencias/tipos",
          { method: "POST", body: JSON.stringify(data) },
        ),
      update: (id: number, data: OcorrenciaTipoTransporteUpdate) =>
        request<OcorrenciaTipoTransporte>(
          `/transporte-regulado/ocorrencias/tipos/${id}`,
          { method: "PUT", body: JSON.stringify(data) },
        ),
      remove: (id: number) =>
        request<void>(`/transporte-regulado/ocorrencias/tipos/${id}`, {
          method: "DELETE",
        }),
    },
    // Paginado no backend -> Paginated<> aqui (mesma armadilha das linhas).
    list: (params?: {
      q?: string;
      situacao?: string;
      origem?: string;
      id_tipo?: number;
      page?: number;
      page_size?: number;
    }) =>
      request<Paginated<OcorrenciaTransporte>>(
        `/transporte-regulado/ocorrencias${qs(params ?? {})}`,
      ),
    get: (id: number) =>
      request<OcorrenciaTransporte>(`/transporte-regulado/ocorrencias/${id}`),
    registrar: (data: OcorrenciaTransporteCreate) =>
      request<OcorrenciaTransporte>("/transporte-regulado/ocorrencias", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    apurar: (id: number) =>
      request<OcorrenciaTransporte>(
        `/transporte-regulado/ocorrencias/${id}/apurar`,
        { method: "POST" },
      ),
    anotar: (id: number, data: OcorrenciaAnotarInput) =>
      request<OcorrenciaTransporte>(
        `/transporte-regulado/ocorrencias/${id}/anotar`,
        { method: "POST", body: JSON.stringify(data) },
      ),
    vincularAlvo: (id: number, data: OcorrenciaVincularInput) =>
      request<OcorrenciaTransporte>(
        `/transporte-regulado/ocorrencias/${id}/vincular-alvo`,
        { method: "POST", body: JSON.stringify(data) },
      ),
    decidir: (id: number, data: OcorrenciaDecidirInput) =>
      request<OcorrenciaTransporte>(
        `/transporte-regulado/ocorrencias/${id}/decidir`,
        { method: "POST", body: JSON.stringify(data) },
      ),
    remove: (id: number) =>
      request<void>(`/transporte-regulado/ocorrencias/${id}`, {
        method: "DELETE",
      }),
  },
  // P8 D3 (Task 6) — painel de workflow, leitura só. `entidadeTipo` é uma
  // das três entidades polimórficas comandadas pelo motor (ocorrência,
  // alvará, convocação de recadastramento).
  transporteWorkflow: {
    getWorkflow: (
      entidadeTipo: "ocorrencia" | "alvara" | "convocacao",
      entidadeId: number,
    ) =>
      request<WorkflowEntidadeOut>(
        `/transporte-regulado/workflow/${entidadeTipo}/${entidadeId}`,
      ),
  },
  /** SI-65 — documentos exigidos por assunto/tipo de processo. A lista
   *  devolve todas as regras da prefeitura (são poucas); quem consome filtra. */
  assuntoTipoAnexo: {
    list: () => request<AssuntoTipoAnexo[]>("/assunto-tipo-anexo"),
    create: (data: Omit<AssuntoTipoAnexo, "id">) =>
      request<AssuntoTipoAnexo>("/assunto-tipo-anexo", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: { obrigatorio?: boolean; opcional?: boolean }) =>
      request<AssuntoTipoAnexo>(`/assunto-tipo-anexo/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/assunto-tipo-anexo/${id}`, { method: "DELETE" }),
  },
  tiposAnexo: {
    list: () => request<TipoAnexo[]>("/tipos-anexo"),
    create: (data: Omit<TipoAnexo, "id">) =>
      request<TipoAnexo>("/tipos-anexo", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<Omit<TipoAnexo, "id">>) =>
      request<TipoAnexo>(`/tipos-anexo/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) => request<void>(`/tipos-anexo/${id}`, { method: "DELETE" }),
  },

  // Templates de documento (admin) + placeholders disponíveis
  templatesDocumento: {
    list: (params?: {
      id_especie_documental?: number;
      id_unidade_trabalho?: number;
      apenas_ativos?: boolean;
    }) =>
      request<TemplateDocumento[]>(
        `/templates-documento${qs((params ?? {}) as Record<string, QsValue>)}`,
      ),
    get: (id: number) => request<TemplateDocumento>(`/templates-documento/${id}`),
    create: (data: TemplateDocumentoInput) =>
      request<TemplateDocumento>("/templates-documento", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: Partial<TemplateDocumentoInput>) =>
      request<TemplateDocumento>(`/templates-documento/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) =>
      request<void>(`/templates-documento/${id}`, { method: "DELETE" }),
    /** F10 — clonar como ato de primeira classe (dedupe de nome no servidor). */
    clonar: (id: number) =>
      request<TemplateDocumento>(`/templates-documento/${id}/clonar`, {
        method: "POST",
      }),
    /** SI-87 — "Usar como meu padrão": só para quem pede. */
    definirMeuPadrao: (id: number) =>
      request<TemplateDocumento>(`/templates-documento/${id}/meu-padrao`, {
        method: "PUT",
      }),
    /** SI-87 — volta ao padrão da prefeitura. */
    limparMeuPadrao: () =>
      request<void>("/templates-documento/meu-padrao", { method: "DELETE" }),
    placeholders: () =>
      request<PlaceholderInfo[]>("/templates-documento/placeholders-disponiveis"),
    /** SI-30 — CSS com que o PDF final é impresso; a pré-visualização usa o mesmo.
     *  SI-53 — e o papel timbrado da prefeitura (cabeçalho com brasão, rodapé). */
    estiloImpressao: () =>
      request<EstiloImpressao>("/templates-documento/estilo-impressao"),
  },

  // Imagens embutidas no editor rico (Novo Processo, Templates, Minutas)
  editorImagens: {
    upload: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return request<{ url: string }>("/editor-imagens", { method: "POST", body: fd });
    },
  },

  // Minutas de documento (por processo)
  minutas: {
    list: (processoId: number) =>
      request<MinutaListItem[]>(`/processos/${processoId}/minutas`),
    get: (id: number) => request<Minuta>(`/minutas/${id}`),
    create: (processoId: number, data: MinutaCreateInput) =>
      request<Minuta>(`/processos/${processoId}/minutas`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: number, data: MinutaUpdateInput) =>
      request<Minuta>(`/minutas/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    remove: (id: number) => request<void>(`/minutas/${id}`, { method: "DELETE" }),
    /** SI-67 — troca o modelo do rascunho ("Modelos de documentos" no editor).
     * `id_template: null` = documento em branco. Substitui o texto atual; o
     * anterior fica no histórico da minuta. */
    aplicarModelo: (id: number, data: MinutaAplicarModeloInput) =>
      request<Minuta>(`/minutas/${id}/aplicar-modelo`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    finalizar: (id: number) =>
      request<Minuta>(`/minutas/${id}/finalizar`, { method: "POST" }),
    // Google Docs (PR-F)
    criarEmGoogle: (id: number) =>
      request<Minuta>(`/minutas/${id}/criar-em-google`, { method: "POST" }),
    getGoogleEditorUrl: (id: number) =>
      request<{ url: string }>(`/minutas/${id}/google-editor-url`),
    sincronizarGoogle: (id: number) =>
      request<Minuta>(`/minutas/${id}/sincronizar-google`, { method: "POST" }),
    arquivarGoogle: (id: number) =>
      request<void>(`/minutas/${id}/arquivar-google`, { method: "DELETE" }),
    // SI-62 — conclui o rascunho de despacho: assina com a senha e registra no
    // processo sem mudar a unidade. Anexos vão junto, no mesmo envio.
    concluirDespacho: (id: number, senha: string, arquivos: File[] = []) => {
      const fd = new FormData();
      fd.append("senha", senha);
      for (const f of arquivos) fd.append("arquivos", f);
      return request<DespachoConcluido>(`/minutas/${id}/concluir-despacho`, {
        method: "POST",
        body: fd,
      });
    },
  },

  // PAG-1 — cadastros de Pagamentos
  pagamentos: {
    cadastros: {
      fornecedores: {
        list: (q?: string) => request<Fornecedor[]>(`/pagamentos/fornecedores${qs({ q })}`),
        get: (id: number) => request<Fornecedor>(`/pagamentos/fornecedores/${id}`),
        dadosBancarios: (id: number) =>
          request<DadosBancarios>(`/pagamentos/fornecedores/${id}/dados-bancarios`),
        situacaoHistorico: (id: number) =>
          request<FornecedorSituacaoHistorico[]>(
            `/pagamentos/fornecedores/${id}/situacao-historico`,
          ),
        create: (data: unknown) =>
          request<Fornecedor>("/pagamentos/fornecedores", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<Fornecedor>(`/pagamentos/fornecedores/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/fornecedores/${id}`, { method: "DELETE" }),
      },
      naturezas: {
        list: () => request<NaturezaDespesa[]>("/pagamentos/naturezas"),
        get: (id: number) => request<NaturezaDespesa>(`/pagamentos/naturezas/${id}`),
        create: (data: unknown) =>
          request<NaturezaDespesa>("/pagamentos/naturezas", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<NaturezaDespesa>(`/pagamentos/naturezas/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/naturezas/${id}`, { method: "DELETE" }),
      },
      // RF-VAL-06: itens de checklist documental parametrizáveis.
      checklistItens: {
        list: () => request<ChecklistItemTemplate[]>("/pagamentos/checklist-itens"),
        create: (data: unknown) =>
          request<ChecklistItemTemplate>("/pagamentos/checklist-itens", {
            method: "POST", body: JSON.stringify(data) }),
        update: (id: number, data: unknown) =>
          request<ChecklistItemTemplate>(`/pagamentos/checklist-itens/${id}`, {
            method: "PUT", body: JSON.stringify(data) }),
        remove: (id: number) =>
          request<void>(`/pagamentos/checklist-itens/${id}`, { method: "DELETE" }),
      },
      fontes: {
        list: () => request<FonteRecursos[]>("/pagamentos/fontes"),
        get: (id: number) => request<FonteRecursos>(`/pagamentos/fontes/${id}`),
        create: (data: unknown) =>
          request<FonteRecursos>("/pagamentos/fontes", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<FonteRecursos>(`/pagamentos/fontes/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/fontes/${id}`, { method: "DELETE" }),
      },
      contas: {
        list: () => request<ContaBancaria[]>("/pagamentos/contas"),
        get: (id: number) => request<ContaBancaria>(`/pagamentos/contas/${id}`),
        create: (data: unknown) =>
          request<ContaBancaria>("/pagamentos/contas", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<ContaBancaria>(`/pagamentos/contas/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/contas/${id}`, { method: "DELETE" }),
      },
      contratos: {
        list: () => request<Contrato[]>("/pagamentos/contratos"),
        get: (id: number) => request<Contrato>(`/pagamentos/contratos/${id}`),
        create: (data: unknown) =>
          request<Contrato>("/pagamentos/contratos", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<Contrato>(`/pagamentos/contratos/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/contratos/${id}`, { method: "DELETE" }),
      },
      alcadas: {
        list: () => request<Alcada[]>("/pagamentos/alcadas"),
        get: (id: number) => request<Alcada>(`/pagamentos/alcadas/${id}`),
        create: (data: unknown) =>
          request<Alcada>("/pagamentos/alcadas", {
            method: "POST",
            body: JSON.stringify(data),
          }),
        update: (id: number, data: unknown) =>
          request<Alcada>(`/pagamentos/alcadas/${id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          }),
        remove: (id: number) =>
          request<void>(`/pagamentos/alcadas/${id}`, { method: "DELETE" }),
      },
      enums: () =>
        request<{ criticidade: string[]; grupo_despesa: string[] }>("/pagamentos/enums"),
    },
    caixa: {
      painel: () => request<ContaSaldoPainel[]>("/pagamentos/caixa/painel"),
      /** As parcelas por trás do "Comprometido" de uma conta (SI-85). */
      comprometido: (contaId: number) =>
        request<ItensEtapaPanorama>(`/pagamentos/contas/${contaId}/comprometido`),
      /** Exportações (Onda C, C1.3). URL em vez de fetch+blob, como
       *  `ordens.pdfUrl`: o navegador baixa com o cookie de sessão e a barra
       *  de progresso é a dele — reimplementar isso em JS só acrescenta
       *  estados de erro para manter. */
      painelCsvUrl: () => `${BROWSER_API_URL}/pagamentos/caixa/painel.csv`,
      painelPdfUrl: () => `${BROWSER_API_URL}/pagamentos/caixa/painel.pdf`,
      extratoCsvUrl: (contaId: number) =>
        `${BROWSER_API_URL}/pagamentos/contas/${contaId}/extrato.csv`,
      saldo: (contaId: number) => request<SaldoConta>(`/pagamentos/contas/${contaId}/saldo`),
      extrato: (contaId: number) =>
        request<Movimentacao[]>(`/pagamentos/contas/${contaId}/extrato`),
      lancar: (data: MovimentacaoInput) =>
        request<Movimentacao>("/pagamentos/movimentacoes", {
          method: "POST",
          body: JSON.stringify(data),
        }),
    },
    // Export contábil neutro (Onda C2, C2.1) — lotes imutáveis para sistema
    // contábil externo. Download por URL, mesmo motivo dos exports da C1.3.
    contabil: {
      gerarLote: (ate: string) =>
        request<ExportContabilLote>("/pagamentos/contabil/lotes", {
          method: "POST",
          body: JSON.stringify({ ate }),
        }),
      listarLotes: () => request<ExportContabilLote[]>("/pagamentos/contabil/lotes"),
      arquivoUrl: (loteId: number) =>
        `${BROWSER_API_URL}/pagamentos/contabil/lotes/${loteId}/arquivo`,
    },
    // Gestão de sistemas integrados M2M (Onda C2, C2.3) — realm admin, não o
    // realm da chamada M2M em si (aquele é `X-Api-Key`, sem tela). `criar`
    // devolve a chave completa UMA vez; guarde-a na hora, ela não volta.
    sistemasIntegrados: {
      listar: () => request<SistemaIntegrado[]>("/pagamentos/sistemas-integrados"),
      obter: (id: number) => request<SistemaIntegrado>(`/pagamentos/sistemas-integrados/${id}`),
      criar: (data: SistemaIntegradoInput) =>
        request<SistemaIntegradoCriado>("/pagamentos/sistemas-integrados", {
          method: "POST",
          body: JSON.stringify(data),
        }),
      revogar: (id: number) =>
        request<SistemaIntegrado>(`/pagamentos/sistemas-integrados/${id}/revogar`, {
          method: "POST",
        }),
    },
    // Conciliação bancária (Onda B). Escrita exige `pagamento_pagar`; leitura
    // aceita também autorizar/auditar/cadastro.
    conciliacao: {
      extratos: (idConta?: number) =>
        request<ExtratoBancario[]>(`/pagamentos/extratos${qs({ id_conta: idConta })}`),
      importar: (data: ImportarExtratoInput) =>
        request<ImportarExtratoResultado>("/pagamentos/extratos", {
          method: "POST",
          body: JSON.stringify({ formato: "CSV", ...data }),
        }),
      lancamentos: (extratoId: number) =>
        request<LancamentoExtrato[]>(`/pagamentos/extratos/${extratoId}/lancamentos`),
      lancamentosCsvUrl: (extratoId: number) =>
        `${BROWSER_API_URL}/pagamentos/extratos/${extratoId}/lancamentos.csv`,
      sugestoes: (extratoId: number) =>
        request<SugestaoBaixa[]>(`/pagamentos/extratos/${extratoId}/sugestoes`),
      /** Concilia de uma vez todas as correspondências EXATAS do extrato. */
      baixaAutomatica: (extratoId: number) =>
        request<{ baixas: number }>(
          `/pagamentos/extratos/${extratoId}/baixa-automatica`,
          { method: "POST" },
        ),
      conciliar: (data: { id_lancamento: number; id_movimentacao: number }) =>
        request<ConciliacaoBancaria>("/pagamentos/conciliacoes", {
          method: "POST",
          body: JSON.stringify(data),
        }),
      /** Desfaz a baixa de um lançamento; ele volta a pendente. */
      desfazer: (lancamentoId: number, justificativa: string) =>
        request<LancamentoExtrato>(
          `/pagamentos/lancamentos/${lancamentoId}/desfazer-conciliacao`,
          { method: "POST", body: JSON.stringify({ justificativa }) },
        ),
    },
    debitos: {
      /** Uma página da listagem, com busca por texto — a tela de Solicitações. */
      pagina: (params?: {
        situacao_tramitacao?: SituacaoTramitacao[]; q?: string;
        page?: number; page_size?: number;
        /** Secretaria de origem da despesa (SI-106). */
        unidade?: number;
      }) =>
        request<Paginated<DebitoOut>>(`/pagamentos/debitos/pagina${qs({
          situacao_tramitacao: params?.situacao_tramitacao, q: params?.q,
          page: params?.page, page_size: params?.page_size, unidade: params?.unidade,
        })}`),
      /** Quantas solicitações há em cada situação, na mesma busca da página
       *  (e na mesma secretaria, SI-106). */
      contagemPorSituacao: (q?: string, unidade?: number) =>
        request<Partial<Record<SituacaoTramitacao, number>>>(
          `/pagamentos/debitos/contagem-por-situacao${qs({ q, unidade })}`),
      /** A listagem INTEIRA do recorte, sem página. Para fila limitada por
       *  natureza (as de etapa); a tela de Solicitações usa `pagina`. */
      list: (params?: {
        situacao_tramitacao?: SituacaoTramitacao | SituacaoTramitacao[]; meus?: boolean;
        id_fonte?: number; id_natureza?: number;
        id_fornecedor?: number; id_contrato?: number; urgente?: boolean; competencia?: string;
      }) =>
        request<Debito[]>(`/pagamentos/debitos${qs({
          situacao_tramitacao: params?.situacao_tramitacao,
          meus: params?.meus, id_fonte: params?.id_fonte,
          id_natureza: params?.id_natureza, id_fornecedor: params?.id_fornecedor,
          id_contrato: params?.id_contrato, urgente: params?.urgente,
          competencia: params?.competencia,
        })}`),
      /** CSV no MESMO recorte da listagem (C1.1). */
      exportarCsvUrl: (params?: { situacao_tramitacao?: string }) =>
        `${BROWSER_API_URL}/pagamentos/debitos/exportar.csv${qs({
          situacao_tramitacao: params?.situacao_tramitacao,
        })}`,
      get: (id: number) => request<DebitoDetalhe>(`/pagamentos/debitos/${id}`),
      /** SI-109: 201 cria; 200 devolve o pedido que já existia (não duplica). */
      pedirPrioridade: (id: number, mensagem: string | null) =>
        request<PrioridadePedida>(`/pagamentos/debitos/${id}/prioridade`, {
          method: "POST", body: JSON.stringify({ mensagem }),
        }),
      create: (data: unknown) =>
        request<Debito>("/pagamentos/debitos", { method: "POST", body: JSON.stringify(data) }),
      update: (id: number, data: unknown) =>
        request<Debito>(`/pagamentos/debitos/${id}`, { method: "PUT", body: JSON.stringify(data) }),
      remove: (id: number) => request<void>(`/pagamentos/debitos/${id}`, { method: "DELETE" }),
      emProcessamento: (id: number) =>
        request<Debito>(`/pagamentos/debitos/${id}/em-processamento`, { method: "POST" }),
      // RF-VAL-01/06: checklist documental do débito
      checklist: (id: number) =>
        request<ChecklistItemDebito[]>(`/pagamentos/debitos/${id}/checklist`),
      marcarChecklist: (id: number, data: { id_checklist_item: number; marcado: boolean; observacao?: string | null }) =>
        request<ChecklistItemDebito[]>(`/pagamentos/debitos/${id}/checklist`, {
          method: "POST", body: JSON.stringify(data) }),
      // v2.0
      confirmarLiquidacao: (id: number, dataLiquidacao?: string | null) =>
        request<Debito>(`/pagamentos/debitos/${id}/confirmar-liquidacao`, {
          method: "POST", body: JSON.stringify({ data_liquidacao: dataLiquidacao ?? null }) }),
      // F1, Tarefa 7+ — Novo fluxo com etapas de gestor, validação e autoridade
      // Endpoints do gestor (5 total)
      enviarParaGestor: (id: number, payload: DecisaoPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/enviar-gestor`, {
          method: "POST", body: JSON.stringify(payload) }),
      gestorAutorizar: (id: number, payload: DecisaoPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/gestor-autorizar`, {
          method: "POST", body: JSON.stringify(payload) }),
      gestorRejeitar: (id: number, payload: DecisaoJustificadaPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/gestor-rejeitar`, {
          method: "POST", body: JSON.stringify(payload) }),
      solicitarAjuste: (id: number, payload: SolicitarAjustePayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/solicitar-ajuste`, {
          method: "POST", body: JSON.stringify(payload) }),
      // Reenvio: exige que todos os pedidos ABERTO da etapa tenham sido
      // respondidos/cancelados — 409 caso contrário.
      responderAjuste: (id: number, payload: DecisaoPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/responder-ajuste`, {
          method: "POST", body: JSON.stringify(payload) }),
      // Pedido de ajuste como entidade (F2, Task 3) — vários pedidos por débito.
      listarPedidosAjuste: (id: number) =>
        request<PedidoAjuste[]>(`/pagamentos/debitos/${id}/pedidos-ajuste`),
      criarPedidoAjuste: (id: number, payload: PedidoAjusteCreatePayload) =>
        request<PedidoAjuste>(`/pagamentos/debitos/${id}/pedidos-ajuste`, {
          method: "POST", body: JSON.stringify(payload) }),
      responderPedidoAjuste: (id: number, pedidoId: number, payload: PedidoAjusteResponderPayload) =>
        request<PedidoAjuste>(`/pagamentos/debitos/${id}/pedidos-ajuste/${pedidoId}/responder`, {
          method: "POST", body: JSON.stringify(payload) }),
      cancelarPedidoAjuste: (id: number, pedidoId: number) =>
        request<PedidoAjuste>(`/pagamentos/debitos/${id}/pedidos-ajuste/${pedidoId}/cancelar`, {
          method: "POST" }),
      listarVersoes: (id: number) =>
        request<DebitoVersao[]>(`/pagamentos/debitos/${id}/versoes`),

      // Documentos do débito (F2, Task 5/8) — anexos vinculados à
      // solicitação, reaproveitando o storage de anexos de protocolo.
      listarAnexos: (id: number) =>
        request<AnexoDebitoOut[]>(`/pagamentos/debitos/${id}/anexos`),
      uploadAnexo: (id: number, file: File, descricao?: string, idPedidoAjuste?: number | null) => {
        const fd = new FormData();
        fd.append("file", file);
        if (descricao) fd.append("descricao", descricao);
        if (idPedidoAjuste != null) fd.append("id_pedido_ajuste", String(idPedidoAjuste));
        return request<AnexoDebitoOut>(`/pagamentos/debitos/${id}/anexos`, {
          method: "POST", body: fd });
      },
      removerAnexo: (id: number, anexoDebitoId: number) =>
        request<void>(`/pagamentos/debitos/${id}/anexos/${anexoDebitoId}`, { method: "DELETE" }),
      anexoDownloadUrl: (anexoDebitoId: number) =>
        `${BROWSER_API_URL}/pagamentos/anexos-debito/${anexoDebitoId}/download`,

      // Endpoints de validação e autoridade (4 total)
      validar: (id: number, payload: DecisaoPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/validar`, {
          method: "POST", body: JSON.stringify(payload) }),
      autoridadeAprovar: (id: number, payload: AutoridadeAprovarPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/autoridade-aprovar`, {
          method: "POST", body: JSON.stringify(payload) }),
      autoridadeIndeferir: (id: number, payload: DecisaoJustificadaPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/autoridade-indeferir`, {
          method: "POST", body: JSON.stringify(payload) }),
      cancelar: (id: number, payload: DecisaoJustificadaPayload) =>
        request<DebitoOut>(`/pagamentos/debitos/${id}/cancelar`, {
          method: "POST", body: JSON.stringify(payload) }),

      // Ordem cronológica (F3, Tasks 3/5)
      posicaoDebito: (id: number) =>
        request<PosicaoDebitoOut>(`/pagamentos/debitos/${id}/fila`),
      listarExcecoes: (id: number) =>
        request<ExcecaoCronologicaOut[]>(`/pagamentos/debitos/${id}/excecao-cronologica`),
      registrarExcecao: (id: number, payload: ExcecaoCronologicaInput) =>
        request<ExcecaoCronologicaOut>(`/pagamentos/debitos/${id}/excecao-cronologica`, {
          method: "POST", body: JSON.stringify(payload) }),
    },
    // v2.0: bloqueios administrativos de saldo por conta.
    bloqueios: {
      list: (params?: { conta_id?: number; apenas_ativos?: boolean }) =>
        request<BloqueioSaldo[]>(`/pagamentos/bloqueios${qs({
          conta_id: params?.conta_id, apenas_ativos: params?.apenas_ativos })}`),
      create: (data: BloqueioSaldoInput) =>
        request<BloqueioSaldo>("/pagamentos/bloqueios", {
          method: "POST", body: JSON.stringify(data) }),
      update: (id: number, data: Partial<BloqueioSaldoInput> & { ativo?: boolean }) =>
        request<BloqueioSaldo>(`/pagamentos/bloqueios/${id}`, {
          method: "PUT", body: JSON.stringify(data) }),
      remove: (id: number) =>
        request<void>(`/pagamentos/bloqueios/${id}`, { method: "DELETE" }),
    },
    // v2.0: autoriza por grupo {fonte, conta pagadora, débitos}; retorna as OPs criadas.
    autorizar: (grupos: { id_fonte: number; id_conta_pagadora: number; debito_ids: number[] }[]) =>
      request<OrdemPagamento[]>("/pagamentos/autorizacoes", {
        method: "POST", body: JSON.stringify({ grupos }) }),
    relatorioExcecoes: () => request<RelatorioExcecoes>("/pagamentos/relatorios/excecoes"),
    /** Trilha de auditoria SÓ de pagamentos (o recorte é do servidor). */
    auditoria: (filtros?: {
      acao?: string; id_usuario?: number; desde?: string; ate?: string;
      page?: number; page_size?: number;
    }) =>
      request<AuditLogPage>(
        `/pagamentos/auditoria${qs((filtros ?? {}) as Record<string, QsValue>)}`),
    contasElegiveis: (fonteId: number) =>
      request<ContaElegivel[]>(`/pagamentos/fontes/${fonteId}/contas-elegiveis`),
    fichaFonte: (fonteId: number) =>
      request<FichaFonte>(`/pagamentos/fontes/${fonteId}/ficha`),
    // RF-PNL-05: simulação do impacto de um pagamento numa conta (não grava).
    simular: (data: { id_conta: number; debito_ids?: number[]; valor?: string }) =>
      request<SimulacaoAutorizacao>("/pagamentos/simular-autorizacao", {
        method: "POST", body: JSON.stringify(data) }),
    ordens: {
      list: () => request<OrdemPagamento[]>("/pagamentos/ordens-pagamento"),
      pdfUrl: (id: number) => `${BROWSER_API_URL}/pagamentos/ordens-pagamento/${id}/pdf`,
      /** A LISTA em CSV/PDF (C1.3) — não confundir com `pdfUrl`, que é o
       *  documento de UMA ordem. */
      listaCsvUrl: () => `${BROWSER_API_URL}/pagamentos/ordens-pagamento/exportar.csv`,
      listaPdfUrl: () => `${BROWSER_API_URL}/pagamentos/ordens-pagamento/exportar.pdf`,
    },
    parcelas: {
      pagar: (id: number, data: { forma_pagamento: string; data_pagamento?: string | null }) =>
        request<Parcela>(`/pagamentos/parcelas/${id}/pagar`, {
          method: "POST", body: JSON.stringify(data) }),
      estornar: (id: number, justificativa: string) =>
        request<Parcela>(`/pagamentos/parcelas/${id}/estornar`, {
          method: "POST", body: JSON.stringify({ justificativa }) }),
      liberar: (parcelaIds: number[], dataPrevista?: string | null) =>
        request<void>("/pagamentos/parcelas/liberar", {
          method: "POST",
          body: JSON.stringify({ parcela_ids: parcelaIds, data_prevista: dataPrevista ?? undefined }),
        }),
      revogarLiberacao: (id: number, justificativa: string) =>
        request<Parcela>(`/pagamentos/parcelas/${id}/revogar-liberacao`, {
          method: "POST", body: JSON.stringify({ justificativa }) }),
    },
    autorizacao: {
      /** Impacto no caixa de autorizar o que está pendente. Só leitura. */
      impacto: () =>
        request<ImpactoAutorizacoes>("/pagamentos/autorizacao/impacto"),
    },
    /** Valor parado por etapa, envelhecimento da fila e ritmo semanal.
     *  `unidade` (SI-95) recorta tudo pela secretaria de origem da despesa,
     *  e vale igual para os drills abaixo. */
    panorama: (unidade?: number) =>
      request<PanoramaVisaoGeral>(`/pagamentos/panorama${qs({ unidade })}`),
    /** Os 4 cards grandes do topo e o detalhe de cada um (SI-105). `unidade`
     *  recorta só os cards de despesa; os de saldo são da conta. */
    panoramaTopo: (unidade?: number) =>
      request<TopoVisaoGeral>(`/pagamentos/panorama/topo${qs({ unidade })}`),
    /** Índices constitucionais de Saúde (15%) e Educação (25%) — SI-114. */
    indices: (exercicio?: number) =>
      request<IndicesConstitucionais>(`/pagamentos/indices${qs({ exercicio })}`),
    /** O catálogo de receitas da base e o que já foi lançado no exercício. */
    receitasIndices: (exercicio: number) =>
      request<ReceitasIndice>(`/pagamentos/indices/receitas${qs({ exercicio })}`),
    /** Os valores BRUTOS de um mês, por tipo; `null` apaga o tipo. */
    gravarReceitasIndices: (exercicio: number, mes: number, valores: Record<string, string | null>) =>
      request<void>(`/pagamentos/indices/receitas/${exercicio}/${mes}`, {
        method: "PUT",
        body: JSON.stringify({ valores }),
      }),
    /** Por secretaria e maiores credores da Visão geral (SI-108). */
    secretariasCredores: (unidade?: number) =>
      request<SecretariasCredores>(`/pagamentos/panorama/secretarias-credores${qs({ unidade })}`),
    /** O detalhe de uma barra (`id_unidade`) ou de um credor (`id_fornecedor`). */
    detalheSecretariaCredor: (p: { unidade?: number; id_unidade?: number; id_fornecedor?: number }) =>
      request<{ itens: ItemSecretariaCredor[] }>(
        `/pagamentos/panorama/secretarias-credores/detalhe${qs(p)}`,
      ),
    /** As opções do filtro por secretaria (SI-95): unidades com despesa. */
    secretarias: () => request<SecretariaFiltro[]>("/pagamentos/panorama/secretarias"),
    /** Os itens por trás de uma barra do "Despesas por etapa" (SI-85), com o
     *  mesmo filtro da barra: a soma dos itens é o número dela. */
    itensDaEtapa: (chave: string, unidade?: number) =>
      request<ItensEtapaPanorama>(
        `/pagamentos/panorama/etapas/${encodeURIComponent(chave)}${qs({ unidade })}`,
      ),
    /** As despesas de uma faixa do envelhecimento (0 = "Até 3 dias"). */
    itensDaFaixa: (indice: number, unidade?: number) =>
      request<ItensEtapaPanorama>(`/pagamentos/panorama/envelhecimento/${indice}${qs({ unidade })}`),
    /** Uma coluna do fluxo semanal: `semana` é a segunda-feira que o
     *  panorama devolve; `entraram` = despesas criadas, `autorizadas` = atos
     *  de autorização da semana. */
    itensDaSemana: (semana: string, serie: "entraram" | "autorizadas", unidade?: number) =>
      request<ItensEtapaPanorama>(
        `/pagamentos/panorama/fluxo/${encodeURIComponent(semana)}/${serie}${qs({ unidade })}`,
      ),
    /** Projeção de SAÍDA em 7/15/30/60/90 dias. Não inclui receita. */
    previsao: () => request<PrevisaoFinanceira>("/pagamentos/previsao"),
    /** Alertas gerenciais com impacto, origem e ação. */
    alertas: () => request<Alertas>("/pagamentos/alertas"),
    /** Catálogo formal dos indicadores. Fonte única das definições. */
    catalogoIndicadores: () =>
      request<IndicadorCatalogo[]>("/pagamentos/catalogo-indicadores"),
    orcamento: {
      execucao: (exercicio?: number) =>
        request<ExecucaoOrcamentaria>(
          `/pagamentos/orcamento/execucao${qs({ exercicio })}`),
      dotacoes: (exercicio?: number) =>
        request<DotacaoOut[]>(`/pagamentos/orcamento/dotacoes${qs({ exercicio })}`),
      criarDotacao: (data: Record<string, unknown>) =>
        request<DotacaoOut>("/pagamentos/orcamento/dotacoes", {
          method: "POST", body: JSON.stringify(data) }),
      lancarCredito: (data: Record<string, unknown>) =>
        request<CreditoOut>("/pagamentos/orcamento/creditos", {
          method: "POST", body: JSON.stringify(data) }),
    },
    filas: {
      autorizacao: () =>
        request<FilaAutorizacaoFonteGrupo[]>("/pagamentos/autorizacao/fila"),
      liberacao: () =>
        request<FilaLiberacaoGrupo[]>("/pagamentos/liberacao/fila"),
      // `tesouraria` foi substituída pela Central da tesouraria (F4) —
      // GET /pagamentos/tesouraria/fila agora devolve 410. Ver `lotes`.
    },
    // F4 — retenções tributárias do débito (spec §4.3).
    retencoes: {
      listarDoDebito: (idDebito: number) =>
        request<RetencoesDebito>(`/pagamentos/debitos/${idDebito}/retencoes`),
      criar: (idDebito: number, data: RetencaoInput) =>
        request<Retencao>(`/pagamentos/debitos/${idDebito}/retencoes`, {
          method: "POST", body: JSON.stringify(data) }),
      atualizar: (id: number, data: Partial<RetencaoInput>) =>
        request<Retencao>(`/pagamentos/retencoes/${id}`, {
          method: "PUT", body: JSON.stringify(data) }),
      excluir: (id: number) =>
        request<void>(`/pagamentos/retencoes/${id}`, { method: "DELETE" }),
      recolher: (id: number, data: { data_recolhimento: string; documento_recolhimento: string }) =>
        request<Retencao>(`/pagamentos/retencoes/${id}/recolher`, {
          method: "POST", body: JSON.stringify(data) }),
      pendentes: (tipo?: TipoRetencao) =>
        request<Retencao[]>(`/pagamentos/retencoes/pendentes${qs({ tipo })}`),
    },
    // F4 — Central da tesouraria: seleção, criação, revisão, cancelamento,
    // programação, envio e retorno do lote de pagamento (spec §4.3, §7.6).
    lotes: {
      elegiveis: (idContaPagadora?: number) =>
        request<ParcelaElegivel[]>(`/pagamentos/lotes/elegiveis${qs({ id_conta_pagadora: idContaPagadora })}`),
      criar: (data: { id_conta_pagadora: number; parcela_ids: number[] }) =>
        request<LotePagamento>("/pagamentos/lotes", {
          method: "POST", body: JSON.stringify(data) }),
      listar: (situacao?: SituacaoLote) =>
        request<LotePagamento[]>(`/pagamentos/lotes${qs({ situacao })}`),
      obter: (id: number) => request<LoteDetalhe>(`/pagamentos/lotes/${id}`),
      adicionarParcela: (id: number, parcelaId: number) =>
        request<LoteDetalhe>(`/pagamentos/lotes/${id}/parcelas`, {
          method: "POST", body: JSON.stringify({ parcela_id: parcelaId }) }),
      removerParcela: (id: number, parcelaId: number) =>
        request<LoteDetalhe>(`/pagamentos/lotes/${id}/parcelas/${parcelaId}`, { method: "DELETE" }),
      cancelar: (id: number) =>
        request<LotePagamento>(`/pagamentos/lotes/${id}/cancelar`, { method: "POST" }),
      programar: (id: number, dataProgramada: string) =>
        request<LotePagamento>(`/pagamentos/lotes/${id}/programar`, {
          method: "POST", body: JSON.stringify({ data_programada: dataProgramada }) }),
      enviar: (id: number) =>
        request<LotePagamento>(`/pagamentos/lotes/${id}/enviar`, { method: "POST" }),
      processarRetorno: (id: number, retornos: RetornoParcelaInput[]) =>
        request<LoteDetalhe>(`/pagamentos/lotes/${id}/retorno`, {
          method: "POST", body: JSON.stringify({ retornos }) }),
      anexarComprovante: (id: number, file: File, descricao?: string) => {
        const fd = new FormData();
        fd.append("file", file);
        if (descricao) fd.append("descricao", descricao);
        return request<LotePagamento>(`/pagamentos/lotes/${id}/comprovante`, {
          method: "POST", body: fd });
      },
      comprovanteDownloadUrl: (id: number) =>
        `${BROWSER_API_URL}/pagamentos/lotes/${id}/comprovante/download`,
    },
    /** `unidade` (SI-95): só as despesas daquela secretaria. */
    minhaFila: (unidade?: number) => request<MinhaFila>(`/pagamentos/minha-fila${qs({ unidade })}`),
    // Ordem cronológica (F3, Task 3) — grupos por (unidade, fonte, categoria,
    // exercício), cada um com seus itens ordenados por `marco_em`.
    filaCronologica: (filtros?: {
      id_fonte?: number; id_unidade?: number; categoria?: string; exercicio?: number;
      incluir_concluidas?: boolean;
    }) =>
      request<FilaCronologicaGrupo[]>(`/pagamentos/fila-cronologica${qs({
        id_fonte: filtros?.id_fonte, id_unidade: filtros?.id_unidade,
        categoria: filtros?.categoria, exercicio: filtros?.exercicio,
        incluir_concluidas: filtros?.incluir_concluidas,
      })}`),
    dashboard: (meses = 12, filtros: FiltrosDespesa = {}) =>
      request<PagamentosDashboard>(`/pagamentos/dashboard${qs({ meses, ...filtros })}`),
    /** Drill-down dos números da aba Indicadores (SI-85): cada rota usa o
     *  mesmo filtro do número, então a lista soma o que o cartão mostra.
     *  `unidade` (SI-95) = a secretaria, nos cartões que vêm de despesa (o
     *  comprometido é da conta e a ignora). */
    dashboardDrill: {
      parcelas: (tipo: "comprometido" | "a_vencer_30d" | "vencidas", conta?: number, unidade?: number) =>
        request<ItensEtapaPanorama>(
          `/pagamentos/dashboard/drill/parcelas/${tipo}${qs({ conta, unidade })}`,
        ),
      despesas: (tipo: "aguardando_aprovacao" | "aguardando_autorizacao", unidade?: number) =>
        request<ItensEtapaPanorama>(`/pagamentos/dashboard/drill/despesas/${tipo}${qs({ unidade })}`),
      contas: () => request<{ itens: ItemConta[] }>("/pagamentos/dashboard/drill/contas"),
      pagoNoMes: (unidade?: number) =>
        request<ItensMovimentacao>(`/pagamentos/dashboard/drill/pago-no-mes${qs({ unidade })}`),
      pagoNoPeriodo: (meses = 12, filtros: FiltrosDespesa = {}) =>
        request<ItensMovimentacao>(
          `/pagamentos/dashboard/drill/pago-no-periodo${qs({ meses, ...filtros })}`,
        ),
      /** `unidade` (SI-107) recorta as saídas; as entradas seguem consolidadas. */
      fluxo: (mes: string, tipo: "ENTRADA" | "SAIDA", meses = 12, unidade?: number) =>
        request<ItensMovimentacao>(
          `/pagamentos/dashboard/drill/fluxo/${encodeURIComponent(mes)}/${tipo}${qs({ meses, unidade })}`,
        ),
    },
  },

  // Fase 3
  processos: {
    list: (params?: ProcessoListFilters) =>
      request<Paginated<ProcessoListItem>>(
        // ProcessoListFilters é uma interface fechada (sem index signature);
        // o cast widening é seguro — todos os campos cabem em QsValue.
        `/processos${qs((params ?? {}) as Record<string, QsValue>)}`,
      ),
    /** Contadores das caixas de quem consulta (mesmo gate e sigilo da lista). */
    caixas: () => request<CaixasContagem>("/processos/caixas"),
    /** A mesma ação sobre vários processos; responde um a um. */
    lote: (pedido: LoteRequest) =>
      request<LoteResultado>("/processos/lote", { method: "POST", body: JSON.stringify(pedido) }),
    /** Números do painel de controle do protocolo, no recorte das caixas. */
    painel: () => request<PainelUnidade>("/processos/painel"),
    get: (id: number) => request<ProcessoDetail>(`/processos/${id}`),
    create: (data: ProcessoCreateInput) =>
      request<ProcessoDetail>("/processos", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** SI-16 — rascunho é do autor: para os outros, estes três dão 404. */
    editarRascunho: (id: number, data: RascunhoUpdateInput) =>
      request<ProcessoDetail>(`/processos/${id}/rascunho`, {
        method: "PUT",
        body: JSON.stringify(data),
      }),
    /** Dá o número sem tramitar; o processo fica na unidade de quem abriu. */
    abrirRascunho: (id: number) =>
      request<ProcessoDetail>(`/processos/${id}/abrir`, { method: "POST" }),
    /** Exclusão lógica. Só rascunho; processo aberto dá 409. */
    excluirRascunho: (id: number) =>
      request<void>(`/processos/${id}/rascunho`, { method: "DELETE" }),
    encaminhar: (id: number, data: EncaminharInput) =>
      request<ProcessoDetail>(`/processos/${id}/encaminhamentos`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** F3 — unidades que o workflow ativo aceita como próximo destino. */
    destinosPermitidos: (id: number) =>
      request<DestinosPermitidosOut>(`/processos/${id}/destinos-permitidos`),
    receber: (id: number) =>
      request<ProcessoDetail>(`/processos/${id}/receber`, { method: "POST" }),
    /** O destino recusa o encaminhamento pendente. Motivo obrigatório. */
    recusarEncaminhamento: (id: number, motivo: string) =>
      request<ProcessoDetail>(`/processos/${id}/recusar-encaminhamento`, {
        method: "POST",
        body: JSON.stringify({ motivo }),
      }),
    /** F4 — encerra o processo. NÃO é idempotente: a segunda chamada dá 400. */
    arquivar: (id: number, data: ArquivarInput) =>
      request<ProcessoDetail>(`/processos/${id}/arquivar`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** SI-60 — reabre o processo arquivado. Exige a transação
     *  `processo_desarquivar`; o prazo do serviço volta a contar de agora. */
    desarquivar: (id: number, justificativa: string) =>
      request<ProcessoDetail>(`/processos/${id}/desarquivar`, {
        method: "POST",
        body: JSON.stringify({ justificativa }),
      }),
    /** SI-61 — desfaz um recebimento feito por engano: o processo volta a
     *  aguardar recebimento. Bloqueado (400) se algo aconteceu depois dele. */
    cancelarRecebimento: (id: number, justificativa: string) =>
      request<ProcessoDetail>(`/processos/${id}/cancelar-recebimento`, {
        method: "POST",
        body: JSON.stringify({ justificativa }),
      }),
    /** F2 — `idUsuario: null` desatribui. PUT: idempotente por desenho. */
    atribuirResponsavel: (id: number, idUsuario: number | null) =>
      request<ProcessoDetail>(`/processos/${id}/responsavel`, {
        method: "PUT",
        body: JSON.stringify({ id_usuario: idUsuario }),
      }),
    /** F5 — acompanhamento pessoal. Idempotente: favoritar 2x não erra. */
    favoritar: (id: number) =>
      request<ProcessoDetail>(`/processos/${id}/favorito`, { method: "PUT" }),
    desfavoritar: (id: number) =>
      request<ProcessoDetail>(`/processos/${id}/favorito`, { method: "DELETE" }),
    /** F5 — substitui o conjunto INTEIRO de marcadores do processo. */
    definirMarcadores: (id: number, idsMarcador: number[]) =>
      request<ProcessoDetail>(`/processos/${id}/marcadores`, {
        method: "PUT",
        body: JSON.stringify({ ids_marcador: idsMarcador }),
      }),
    classificarSigilo: (id: number, data: ClassificarSigiloInput) =>
      request<ProcessoDetail>(`/processos/${id}/classificar-sigilo`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    cancelarEncaminhamento: (encaminhamentoId: number, data: CancelarEncaminhamentoInput) =>
      request<ProcessoDetail>(`/processos/encaminhamentos/${encaminhamentoId}/cancelar`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    uploadAnexo: (processoId: number, input: AnexoUploadInput) => {
      const fd = new FormData();
      fd.append("file", input.file);
      if (input.descricao) fd.append("descricao", input.descricao);
      if (input.id_tipo_anexo) fd.append("id_tipo_anexo", String(input.id_tipo_anexo));
      fd.append("publico", String(input.publico ?? true));
      return request<AnexoNoProcesso>(`/processos/${processoId}/anexos`, {
        method: "POST",
        body: fd,
      });
    },
    deleteAnexo: (processoId: number, anexoId: number) =>
      request<void>(`/processos/${processoId}/anexos/${anexoId}`, {
        method: "DELETE",
      }),
    // SI-72 — versão nova de documento: a anterior fica no histórico.
    enviarNovaVersao: (processoId: number, anexoId: number, input: NovaVersaoInput) => {
      const fd = new FormData();
      fd.append("file", input.file);
      if (input.motivo?.trim()) fd.append("motivo", input.motivo.trim());
      return request<AnexoNoProcesso>(`/processos/${processoId}/anexos/${anexoId}/versoes`, {
        method: "POST",
        body: fd,
      });
    },
    // PR 4c — checklist documental read-only (servidor)
    checklistDocumentos: (processoId: number) =>
      request<ChecklistDocumentosResponse>(
        `/processos/${processoId}/checklist-documentos`,
      ),
    // PR 4d — Complementação documental formal (servidor)
    solicitarComplementacao: (
      processoId: number,
      body: SolicitarComplementacaoInput,
    ) =>
      request<ComplementacaoOut>(
        `/processos/${processoId}/complementacoes`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    listarComplementacoes: (processoId: number) =>
      request<ComplementacaoOut[]>(
        `/processos/${processoId}/complementacoes`,
      ),
    cancelarComplementacao: (
      processoId: number,
      complementacaoId: number,
      body: CancelarComplementacaoInput,
    ) =>
      request<ComplementacaoOut>(
        `/processos/${processoId}/complementacoes/${complementacaoId}/cancelar`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  // Fase 6 — Relatórios
  relatorios: {
    gerencial: (f: GerencialFiltroInput) =>
      request<GerencialResposta>(`/relatorios/gerencial.json${gerencialQs(f)}`),
    processos: (f: RelatorioFiltroInput) =>
      request<RelatorioResposta>(`/relatorios/processos.json${relatorioQs(f)}`),
    tramitacao: (f: RelatorioFiltroInput) =>
      request<RelatorioTramitacaoResposta>(
        `/relatorios/tramitacao.json${relatorioQs(f)}`,
      ),
    assinaturas: (f: AssinaturasFiltroInput) =>
      request<RelatorioAssinaturasResposta>(
        `/relatorios/assinaturas.json${assinaturasQs(f)}`,
      ),
    documentacao: (f: DocumentacaoFiltroInput) =>
      request<RelatorioDocumentacaoResposta>(
        `/relatorios/documentacao.json${documentacaoQs(f)}`,
      ),
    /** Opções do filtro de serviço — basta a transação `processo`. */
    servicos: () =>
      request<{ id: number; nome: string; ativo: boolean }[]>("/relatorios/servicos.json"),
    // SI-35 — relatório montado e os "meus relatórios" (só da pessoa).
    montadoCatalogo: () => request<CatalogoMontado>("/relatorios/montado/catalogo.json"),
    montado: (d: DefinicaoMontado) =>
      request<ResultadoMontado>(`/relatorios/montado.json${montadoQs(d)}`),
    salvos: {
      list: () => request<RelatorioSalvoResumo[]>("/relatorios/salvos"),
      get: (id: number) => request<RelatorioSalvoOut>(`/relatorios/salvos/${id}`),
      create: (body: { nome: string; definicao: DefinicaoMontado }) =>
        request<RelatorioSalvoOut>("/relatorios/salvos", { method: "POST", body: JSON.stringify(body) }),
      update: (id: number, body: { nome?: string; definicao?: DefinicaoMontado }) =>
        request<RelatorioSalvoOut>(`/relatorios/salvos/${id}`, { method: "PUT", body: JSON.stringify(body) }),
      remove: (id: number) => request<void>(`/relatorios/salvos/${id}`, { method: "DELETE" }),
    },
  },

  // Fase 7 — Jobs assíncronos
  jobs: {
    list: (params?: { todos?: boolean; limit?: number }) =>
      request<JobOut[]>(`/jobs${qs(params ?? {})}`),
    get: (id: number) => request<JobOut>(`/jobs/${id}`),
    processoCompleto: (idProcesso: number) =>
      request<JobOut>("/jobs/processo-completo", {
        method: "POST",
        body: JSON.stringify({ id_processo: idProcesso }),
      }),
    carimbarAnexos: (idProcesso: number) =>
      request<JobOut>("/jobs/carimbar-anexos", {
        method: "POST",
        body: JSON.stringify({ id_processo: idProcesso }),
      }),
    relatorioTramitacao: (f: RelatorioFiltroInput) =>
      request<JobOut>("/jobs/relatorio-tramitacao", {
        method: "POST",
        body: JSON.stringify({
          id_unidade: f.id_unidade,
          modo_unidade: f.id_unidade ? f.modo_unidade : undefined,
          id_assunto: f.id_assunto,
          id_tipo_processo: f.id_tipo_processo,
          id_servico: f.id_servico,
          desde: f.desde,
          ate: f.ate,
          data_base: f.data_base === "chegada" ? "chegada" : "abertura",
          com_atraso: !!f.com_atraso,
          max_processos: f.max_rows ?? 200,
        }),
      }),
    limparAntigos: (dias: number) =>
      request<JobOut>("/jobs/limpar-antigos", {
        method: "POST",
        body: JSON.stringify({ dias }),
      }),
    agenda: () => request<AgendaItem[]>("/jobs/agenda"),
  },

  // Fase 8 — Cidadão (usa cookie aprimora_cidadao_token)
  cidadao: {
    cadastrar: (data: CidadaoCadastroInput) =>
      requestCidadao<CidadaoMe>("/cidadao/cadastrar", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** Se o portal mostra "Entrar com gov.br" (backend: `auth_govbr.py`). */
    govbrDisponivel: () => requestCidadao<{ disponivel: boolean }>("/auth/govbr/disponivel"),
    login: (cpf_cnpj: string, senha: string) =>
      requestCidadao<CidadaoLoginResponse>("/cidadao/login", {
        method: "POST",
        body: JSON.stringify({ cpf_cnpj, senha }),
      }),
    /** Link de nova senha para o e-mail do cadastro (resposta igual sempre). */
    esqueciSenha: (cpf_cnpj: string) =>
      requestCidadao<{ detail: string }>("/cidadao/esqueci-senha", {
        method: "POST",
        body: JSON.stringify({ cpf_cnpj }),
      }),
    /** Login recusado com 403 = e-mail ainda não confirmado: manda o link de novo. */
    reenviarConfirmacao: (cpf_cnpj: string) =>
      requestCidadao<{ detail: string }>("/cidadao/reenviar-confirmacao", {
        method: "POST",
        body: JSON.stringify({ cpf_cnpj }),
      }),
    logout: () => requestCidadao<void>("/cidadao/logout", { method: "POST" }),
    me: (token?: string) => requestCidadao<CidadaoMe>("/cidadao/me", {}, token),
    assuntos: () => requestCidadao<CidadaoAssunto[]>("/cidadao/assuntos"),
    especies: () => requestCidadao<CidadaoEspecie[]>("/cidadao/especies"),
    listarProcessos: () =>
      requestCidadao<CidadaoProcessoListItem[]>("/cidadao/processos"),
    getProcesso: (id: number) =>
      requestCidadao<CidadaoProcessoDetail>(`/cidadao/processos/${id}`),
    abrirProcesso: (data: AbrirProcessoCidadaoInput) =>
      requestCidadao<CidadaoProcessoDetail>("/cidadao/processos", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    uploadAnexo: (
      processoId: number,
      file: File,
      descricao?: string,
      documentoExigidoKey?: string,
    ) => {
      const fd = new FormData();
      fd.append("file", file);
      if (descricao) fd.append("descricao", descricao);
      if (documentoExigidoKey) fd.append("documento_exigido_key", documentoExigidoKey);
      return requestCidadao<CidadaoAnexo>(
        `/cidadao/processos/${processoId}/anexos`,
        { method: "POST", body: fd },
      );
    },
    // PR 4c — checklist documental do próprio processo
    checklistDocumentos: (processoId: number) =>
      requestCidadao<ChecklistDocumentosResponse>(
        `/cidadao/processos/${processoId}/checklist-documentos`,
      ),
    // PR 4d — Complementação documental (cidadão)
    listarComplementacoes: (processoId: number) =>
      requestCidadao<ComplementacaoOut[]>(
        `/cidadao/processos/${processoId}/complementacoes`,
      ),
    responderComplementacao: (processoId: number, complementacaoId: number) =>
      requestCidadao<ComplementacaoOut>(
        `/cidadao/processos/${processoId}/complementacoes/${complementacaoId}/responder`,
        { method: "POST" },
      ),
  },

  // P7.2 — Denúncias do cidadão (outro realm: cookie aprimora_cidadao_token,
  // schema fechado DenunciaCidadao). Não paginado no backend — lista crua.
  cidadaoDenuncias: {
    tipos: () =>
      requestCidadao<OcorrenciaTipoTransporte[]>("/cidadao/denuncias/tipos"),
    list: () => requestCidadao<DenunciaCidadao[]>("/cidadao/denuncias"),
    create: (data: DenunciaCidadaoCreate) =>
      requestCidadao<DenunciaCidadao>("/cidadao/denuncias", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  },
};

// ===== Fase 19-21: Workflow =====

export interface PosicaoXY {
  x: number;
  y: number;
}

export interface WorkflowEstado {
  slug: string;
  nome: string;
  descricao: string | null;
  final: boolean;
  sla_dias: number | null;
  posicao?: PosicaoXY | null;
  /** Unidade responsável (UX fix workflow↔org).
   * - Auto-encaminhamento na transição quando setado e diferente do local atual.
   * - Transição só visível para usuários lotados nessa unidade (admins ven todas).
   */
  id_unidade_responsavel?: number | null;
}

export interface WorkflowTransicao {
  de: string;
  para: string;
  label: string;
  descricao: string | null;
  condicao: string | null;
  grupos_permitidos: string[];
  evento: "manual" | "abertura" | "encaminhamento" | "recebimento";
  /** SI-75 — só libera sem avaliação pendente nem devolvido sem reenvio. */
  exige_aprovacao_documental?: boolean;
}

export interface WorkflowDSL {
  version: string;
  estado_inicial: string;
  estados: WorkflowEstado[];
  transicoes: WorkflowTransicao[];
  /** Strict mode: backend bloqueia encaminhamentos/recebimentos fora do trilho. */
  strict?: boolean;
}

export interface WorkflowDefinitionListItem {
  id: number;
  slug: string;
  nome: string;
  versao: number;
  ativo: boolean;
  criado_em: string;
}

export interface WorkflowDefinition {
  id: number;
  slug: string;
  nome: string;
  descricao: string | null;
  versao: number;
  ativo: boolean;
  dsl: WorkflowDSL;
  criado_em: string;
  atualizado_em: string | null;
  id_usuario_criador: number | null;
}

export interface WorkflowTransicaoLog {
  id: number;
  estado_de: string;
  estado_para: string;
  transicao_label: string;
  id_usuario: number | null;
  executada_em: string;
  contexto_snapshot: Record<string, unknown> | null;
}

export interface TransicaoDisponivel {
  de: string;
  para: string;
  label: string;
  descricao: string | null;
  grupos_permitidos: string[];
  /** SI-75 — a transição exige aprovação documental. */
  exige_aprovacao_documental: boolean;
  /** SI-75 — travada pela aprovação documental: botão desabilitado com o motivo. */
  bloqueada: boolean;
  motivo_bloqueio: string | null;
}

export interface WorkflowInstance {
  id: number;
  id_workflow_definition: number;
  id_processo: number;
  estado_atual: string;
  ativa: boolean;
  iniciada_em: string;
  finalizada_em: string | null;
  id_usuario_inicio: number | null;
}

export interface WorkflowInstanceDetail extends WorkflowInstance {
  transicoes_disponiveis: TransicaoDisponivel[];
  log: WorkflowTransicaoLog[];
  contexto_atual: Record<string, unknown>;
}

// ===== Fase 17: Notificações =====

export interface Notificacao {
  id: number;
  canal: "in_app" | "email" | "whatsapp";
  tipo: string;
  titulo: string;
  mensagem: string;
  link_url: string | null;
  payload: Record<string, unknown> | null;
  prioridade: "baixa" | "normal" | "alta";
  criado_em: string;
  lido_em: string | null;
  enviado_em: string | null;
  erro: string | null;
}

export interface NotificacaoListResponse {
  items: Notificacao[];
  nao_lidas: number;
}

// ===== Fase 18a: Dashboard =====

export interface DashboardBreakdownItem {
  label: string;
  count: number;
}

/** PR 5a — agregados de checklist documental no período.
 * PR 5a-fix: `sem_documentos_exigidos` separado de `checklist_completo`.
 */
export interface DashboardDocumentalKpis {
  com_id_servico_periodo: number;
  sem_id_servico_periodo: number;
  checklist_pendente: number;
  checklist_parcial: number;
  checklist_completo: number;
  sem_documentos_exigidos: number;
}

/** PR 5a — agregados de complementação documental. */
export interface DashboardComplementacaoKpis {
  abertas_agora: number;
  solicitadas_periodo: number;
  respondidas_periodo: number;
  canceladas_periodo: number;
  processos_com_aberta_agora: number;
  tempo_medio_resposta_dias: number | null;
}

/** PR 5a — linha do ranking por serviço. `id_servico=null` = "(sem serviço)".
 * PR 5a-fix: `sem_documentos_exigidos` separado de `checklist_completo`.
 */
export interface DashboardServicoBreakdownItem {
  id_servico: number | null;
  nome: string;
  count: number;
  complementacoes_abertas: number;
  complementacoes_respondidas_periodo: number;
  checklist_pendente: number;
  checklist_parcial: number;
  checklist_completo: number;
  sem_documentos_exigidos: number;
  /** PR 5b — processos NÃO concluídos com status='atrasado'. */
  atrasados: number;
}

/** PR 5b — bloco prazos do dashboard. NÃO confundir com `sla` (workflow). */
export interface DashboardPrazosKpis {
  sem_prazo: number;
  dentro_do_prazo: number;
  vencendo: number;
  atrasado: number;
  concluido_no_prazo_periodo: number;
  concluido_atrasado_periodo: number;
  /** snapshot — null quando denominador zero. */
  percentual_no_prazo: number | null;
  /** média ponderada — null quando não há atrasos. */
  tempo_medio_atraso_dias: number | null;
}

export interface DashboardKpis {
  periodo_dias: number;
  id_unidade: number | null;
  volume: {
    abertos_periodo: number;
    ativos_hoje: number;
    externos_periodo: number;
    sigilosos_periodo: number;
  };
  conclusao: {
    arquivados_periodo: number;
    taxa_conclusao_pct: number | null;
    tempo_medio_dias: number | null;
  };
  sla: {
    pendentes: number;
    resolvidos_periodo: number;
  };
  /** Fase 18b — contadores do período anterior (mesma duração). UI calcula delta. */
  comparativo: {
    abertos_anterior: number;
    externos_anterior: number;
    sigilosos_anterior: number;
    arquivados_anterior: number;
    tempo_medio_dias_anterior: number | null;
    taxa_conclusao_pct_anterior: number | null;
    sla_resolvidos_anterior: number;
  };
  por_tipo: DashboardBreakdownItem[];
  por_assunto: DashboardBreakdownItem[];
  por_unidade: DashboardBreakdownItem[];
  serie_temporal: { dia: string; count: number }[];
  /** PR 5a — blocos novos. */
  documental: DashboardDocumentalKpis;
  complementacao: DashboardComplementacaoKpis;
  por_servico: DashboardServicoBreakdownItem[];
  /** PR 5b — bloco prazos end-to-end (D-NOME: NÃO é "sla", reservado p/ workflow). */
  prazos: DashboardPrazosKpis;
}

export interface DashboardKpisParams {
  periodo?: number;
  id_unidade?: number;
  id_servico?: number;
  incluir_legado?: boolean;
}

function _dashQs(params?: DashboardKpisParams): string {
  // `incluir_legado=true` é default do backend — só envia quando explicitamente
  // `false`, evitando ruído na query string.
  return qs({
    periodo: params?.periodo,
    id_unidade: params?.id_unidade,
    id_servico: params?.id_servico,
    incluir_legado:
      params?.incluir_legado === false ? "false" : undefined,
  });
}

export const dashboardApi = {
  kpis: (params?: DashboardKpisParams) =>
    request<DashboardKpis>(`/dashboard/kpis${_dashQs(params)}`),
};

export function dashboardExportCsvUrl(params?: DashboardKpisParams): string {
  return `${BROWSER_API_URL}/dashboard/export.csv${_dashQs(params)}`;
}

export function dashboardExportPdfUrl(
  params?: DashboardKpisParams,
  inline = true,
): string {
  const baseQs = _dashQs(params);
  if (inline) return `${BROWSER_API_URL}/dashboard/export.pdf${baseQs}`;
  const sep = baseQs ? "&" : "?";
  return `${BROWSER_API_URL}/dashboard/export.pdf${baseQs}${sep}inline=false`;
}

// ===== Organograma =====

export interface OrganogramaNo {
  id: number;
  id_unidade_pai: number | null;
  unidade_trabalho: string;
  sigla: string | null;
  processos_ativos: number;
  usuarios: number;
  sla_pendentes: number;
  tempo_medio_dias: number | null;
}

export const organogramaApi = {
  tree: () => request<OrganogramaNo[]>(`/organograma`),
};

// ===== Auditoria (Fase 24) =====

export interface AuditLogItem {
  id: number;
  id_usuario: number | null;
  nome_usuario: string | null;
  acao: string;
  entidade: string;
  id_entidade: number | null;
  payload: Record<string, unknown> | null;
  request_id: string | null;
  ip: string | null;
  criado_em: string;
}

export interface AuditLogPage {
  items: AuditLogItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AuditFilters {
  acao?: string;
  entidade?: string;
  id_entidade?: number;
  id_usuario?: number;
  desde?: string;
  ate?: string;
  page?: number;
  page_size?: number;
}

export const auditApi = {
  list: (filters?: AuditFilters) =>
    // AuditFilters é uma interface fechada (sem index signature); cast
    // widening seguro — todos os campos cabem em QsValue.
    request<AuditLogPage>(`/audit${qs((filters ?? {}) as Record<string, QsValue>)}`),
};

// ===== Busca global (Fase 24) =====

export interface BuscaResultado {
  q: string;
  processos: { id: number; numero: string; data_abertura: string | null }[];
  manifestantes: { id: number; nome: string; cpf_cnpj: string | null }[];
  usuarios: { id: number; nome: string; email: string }[];
}

export const buscaApi = {
  global: (q: string) => request<BuscaResultado>(`/busca${qs({ q })}`),
};

// ===== Protocolo (Fase P1) =====

export interface EspecieDocumental {
  id: number;
  flag: string;
  nome: string;
  descricao: string | null;
  ativo: boolean;
}

export interface ProtocoloBalcaoPayload {
  id_manifestante: number;
  id_assunto: number;
  id_especie_documental: number;
  id_unidade_proprietaria: number;
  observacao?: string | null;
  numero_origem?: string | null;
  publico?: boolean;
  /** SI-64 — ostensivo|interno|restrito (o mínimo do assunto é conferido no backend). */
  nivel_sigilo?: "ostensivo" | "interno" | "restrito";
  data_recepcao?: string | null;
  id_ccd_classe?: number | null;
}

export interface ProtocoloBalcaoResult {
  id: number;
  numero_processo: string;
  nup?: string | null;
  data_hora_abertura: string;
  data_recepcao: string | null;
  canal_entrada: "balcao" | "portal" | "email" | "api" | "interno";
  id_especie_documental: number | null;
  especie_documental: string | null;
  manifestante: string;
  assunto: string;
  unidade_proprietaria: string;
}

// ===== Tenant / Configurações =================================================

export interface TenantMe {
  id: number;
  slug: string;
  nome: string;
  plano: string;
  cor_primaria: string | null;
  cor_destaque: string | null;
  cor_lateral: string | null;
  /** Títulos (0132): cor `#RRGGBB` e fonte (chave de `FONTES` em tema-cores). */
  cor_titulos: string | null;
  fonte_titulos: string | null;
  logo_url: string | null;
  /** Fase P2 — código do órgão (5 dígitos) atribuído pelo SIORG/MP */
  codigo_orgao_nup: string | null;
  /** Fase P2 — se true, processos novos recebem NUP federal além do número legado */
  usar_nup_federal: boolean;
  // PR 3b — dados institucionais
  sigla: string | null;
  email_institucional: string | null;
  telefone_institucional: string | null;
  endereco: string | null;
  site_oficial: string | null;
  horario_atendimento: string | null;
  texto_boas_vindas_portal: string | null;
  id_unidade_padrao: number | null;
}

export interface NupConfigUpdate {
  codigo_orgao_nup?: string | null;
  usar_nup_federal?: boolean;
}

// PR 3b — whitelist institucional do PUT /tenants/me (campos de plataforma ignorados).
export interface TenantInstitucionalUpdate {
  nome?: string;
  sigla?: string | null;
  email_institucional?: string | null;
  telefone_institucional?: string | null;
  endereco?: string | null;
  site_oficial?: string | null;
  horario_atendimento?: string | null;
  texto_boas_vindas_portal?: string | null;
  logo_url?: string | null;
  cor_primaria?: string | null;
  cor_destaque?: string | null;
  cor_lateral?: string | null;
  cor_titulos?: string | null;
  fonte_titulos?: string | null;
  id_unidade_padrao?: number | null;
}

// PR 3b — checklist de onboarding calculado (read-only).
export interface OnboardingItem {
  chave: string;
  rotulo: string;
  /** null = não avaliado */
  concluido: boolean | null;
}
export interface OnboardingResponse {
  itens: OnboardingItem[];
  total: number;
  concluidos: number;
  pendentes: number;
}

// PR 3b — reset de senha temporária (exibida uma única vez).
export interface ResetSenhaResponse {
  id_usuario: number;
  senha_temporaria: string;
  aviso: string;
}

// ===== Assinaturas pendentes do usuário ======================================

export interface PendenciaAssinatura {
  id_assinatura_anexo: number;
  id_anexo: number;
  anexo_descricao: string | null;
  id_solicitacao: number;
  id_processo: number;
  /** E3 — null se o processo ainda é rascunho */
  numero_processo: string | null;
  nome_solicitante: string;
  dt_inicio: string;
  /** SI-68 — só PDF aceita posicionar o selo. */
  anexo_pdf?: boolean;
}

export type { PosicaoSelo };

// Solicitação de assinatura (espelha SolicitacaoOut do backend)
export interface AssinaturaAnexoStatus {
  id: number;
  id_anexo: number;
  anexo_descricao: string | null;
  assinado: boolean;
  dt_assinatura: string | null;
  status: string;
  nivel: string;
  tem_hash: boolean;
}

export interface AssinanteStatus {
  id_usuario_assinatura: number;
  id_assinante: number;
  nome_assinante: string | null;
  realizada: boolean;
  ordem: number;
  status: string;
  motivo_recusa: string | null;
  anexos: AssinaturaAnexoStatus[];
}

export interface SolicitacaoAssinatura {
  id: number;
  id_processo: number;
  numero_processo: string | null;
  id_solicitante: number;
  nome_solicitante: string | null;
  realizada: boolean;
  cancelada: boolean;
  dt_inicio: string;
  dt_fim: string | null;
  assinantes: AssinanteStatus[];
}

export interface SolicitarAssinaturaInput {
  id_assinantes: number[];
  id_anexos: number[];
  id_tipo_assinatura?: number | null;
}

export interface ValidacaoAssinatura {
  id_assinatura_anexo: number;
  legado: boolean;
  integro: boolean | null;
  nivel: string;
  status: string;
  documento_hash: string | null;
  hash_atual: string | null;
  dt_assinatura: string | null;
  detalhe: string;
}

export interface EvidenciasAssinatura {
  id_assinatura_anexo: number;
  id_anexo: number;
  id_processo: number | null;
  numero_processo: string | null;
  anexo_descricao: string | null;
  nome_assinante: string | null;
  nivel: string;
  status: string;
  metodo_autenticacao: string | null;
  documento_hash: string | null;
  hash_algoritmo: string | null;
  documento_versao: number | null;
  ip_assinatura: string | null;
  user_agent_assinatura: string | null;
  dt_assinatura: string | null;
  id_audit_log: number | null;
  evidencias: Record<string, unknown> | null;
  codigo_validacao?: string | null;
  // PR2f — URL pública + status calculado no backend (a UI só reflete).
  validacao_publica_url?: string | null;
  validacao_publica_status?: ValidacaoPublicaStatus;
}

export type ValidacaoPublicaStatus =
  | "ativa"
  | "revogada"
  | "bloqueada_sigilo"
  | "indisponivel"
  | "nao_aplicavel";

export function assinaturaComprovanteUrl(assinaturaAnexoId: number): string {
  return `${BROWSER_API_URL}/assinaturas/${assinaturaAnexoId}/comprovante.pdf`;
}

// PR2e — validação PÚBLICA por código/token. Sem autenticação (anônima):
// não envia cookies. Resposta neutra (404 {valido:false}) NÃO é erro — é o
// caso "não encontrado/indisponível", indistinguível de revogado/sigiloso.
export interface ValidacaoPublica {
  valido: boolean;
  integro: boolean | null;
  signatario: string | null;
  processo_numero: string | null;
  assinado_em: string | null;
  hash: string | null;
  algoritmo: string | null;
  versao_documento: number | null;
  status: string | null;
  detalhe: string | null;
  aviso: string | null;
}

const VALIDACAO_NEUTRA: ValidacaoPublica = {
  valido: false,
  integro: null,
  signatario: null,
  processo_numero: null,
  assinado_em: null,
  hash: null,
  algoritmo: null,
  versao_documento: null,
  status: null,
  detalhe: null,
  aviso: null,
};

export async function validarAssinaturaPublica(
  codigo: string
): Promise<ValidacaoPublica> {
  const res = await fetch(
    `${baseUrl()}/publico/validacao/${encodeURIComponent(codigo)}`,
    { cache: "no-store" } // sem credentials: requisição anônima
  );
  if (res.status === 429) {
    throw new ApiError("Muitas consultas. Tente novamente em instantes.", 429);
  }
  const data = await res.json().catch(() => ({}));
  // 200 (positivo) e 404 (neutro {valido:false}) são ambos resultados válidos.
  return { ...VALIDACAO_NEUTRA, ...(data as Partial<ValidacaoPublica>) };
}

export function validacaoPublicaComprovanteUrl(codigo: string): string {
  return `${BROWSER_API_URL}/publico/validacao/${encodeURIComponent(codigo)}/comprovante.pdf`;
}

export const assinaturasApi = {
  minhasPendentes: () =>
    request<PendenciaAssinatura[]>(`/solicitacoes-assinatura/me/pendentes`),
};

// ===== P6 — Apensamento + Desentranhamento + Volumes ========================

export interface ApensamentoDetail {
  id: number;
  id_processo_apensado: number;
  id_processo_principal: number;
  id_usuario: number;
  motivo: string;
  criado_em: string;
  desapensado_em: string | null;
  id_usuario_desapensamento: number | null;
  motivo_desapensamento: string | null;
  numero_processo_apensado: string | null;
  numero_processo_principal: string | null;
  usuario_nome: string | null;
  usuario_desapensamento_nome: string | null;
  ativo: boolean;
}

export interface ProcessoApensadoListItem {
  id_apensamento: number;
  id_processo: number;
  numero_processo: string;
  nup: string | null;
  manifestante: string | null;
  apensado_em: string;
  motivo: string;
}

export interface DesentranhamentoResult {
  id_anexo_processo: number;
  id_anexo: number;
  descricao_anexo: string | null;
  desentranhado_em: string;
  motivo: string;
  autoridade: string;
  usuario_nome: string | null;
}

export interface VolumeDetail {
  id: number;
  id_processo: number;
  numero: number;
  pagina_inicial: number | null;
  pagina_final: number | null;
  observacao: string | null;
  id_usuario: number;
  criado_em: string;
  usuario_nome: string | null;
}

export const apensamentoApi = {
  apensar: (processoId: number, payload: { id_processo_principal: number; motivo: string }) =>
    request<ApensamentoDetail>(`/processos/${processoId}/apensar`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  desapensar: (processoId: number, motivo: string) =>
    request<ApensamentoDetail>(`/processos/${processoId}/desapensar`, {
      method: "POST",
      body: JSON.stringify({ motivo }),
    }),
  listarHistorico: (processoId: number, apenasAtivos = false) =>
    request<ApensamentoDetail[]>(
      `/processos/${processoId}/apensamentos${qs({ apenas_ativos: apenasAtivos })}`,
    ),
  listarApensados: (processoId: number) =>
    request<ProcessoApensadoListItem[]>(`/processos/${processoId}/apensados`),
};

/**
 * Início do login gov.br: navegação de topo (não fetch) — o navegador precisa
 * seguir o redirect até o gov.br levando o cookie de estado. `next` volta ao
 * portal depois; o backend só aceita destino sob `/cidadao/`.
 */
export function govbrLoginUrl(next: string): string {
  return `${BROWSER_API_URL}/auth/govbr/login?next=${encodeURIComponent(next)}`;
}

/**
 * Início do login do SERVIDOR com a conta Google (SI-32): navegação de topo,
 * pelo mesmo motivo do gov.br — o navegador segue o redirect até o Google
 * levando o cookie de estado. `next` volta à tela pedida; o backend aplica a
 * mesma allowlist de `lib/destino-login.ts`.
 */
export function googleLoginUrl(next: string): string {
  return `${BROWSER_API_URL}/auth/google-login/inicio?next=${encodeURIComponent(next)}`;
}

export function termoApensamentoPdfUrl(apensamentoId: number): string {
  return `${BROWSER_API_URL}/processos/apensamentos/${apensamentoId}/termo.pdf`;
}

export const desentranhamentoApi = {
  desentranhar: (
    processoId: number,
    anexoProcessoId: number,
    payload: { motivo: string; autoridade: string },
  ) =>
    request<DesentranhamentoResult>(
      `/processos/${processoId}/anexos/${anexoProcessoId}/desentranhar`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
};

export function termoDesentranhamentoPdfUrl(
  processoId: number,
  anexoProcessoId: number,
): string {
  return `${BROWSER_API_URL}/processos/${processoId}/anexos/${anexoProcessoId}/termo-desentranhamento.pdf`;
}

export const volumesApi = {
  list: (processoId: number) =>
    request<VolumeDetail[]>(`/processos/${processoId}/volumes`),
  create: (
    processoId: number,
    payload: {
      numero: number;
      pagina_inicial?: number | null;
      pagina_final?: number | null;
      observacao?: string | null;
    },
  ) =>
    request<VolumeDetail>(`/processos/${processoId}/volumes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    volumeId: number,
    payload: {
      pagina_inicial?: number | null;
      pagina_final?: number | null;
      observacao?: string | null;
    },
  ) =>
    request<VolumeDetail>(`/processos/volumes/${volumeId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  delete: (volumeId: number) =>
    request<void>(`/processos/volumes/${volumeId}`, { method: "DELETE" }),
};

export const tenantsApi = {
  me: () => request<TenantMe>(`/tenants/me`),
  updateNupConfig: (payload: NupConfigUpdate) =>
    request<TenantMe>(`/tenants/me/nup-config`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  // PR 3b — atualiza dados institucionais (whitelist; campos de plataforma ignorados).
  updateInstitucional: (payload: TenantInstitucionalUpdate) =>
    request<TenantMe>(`/tenants/me`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  onboarding: () => request<OnboardingResponse>(`/tenants/me/onboarding`),
};

// ===== PR 4a — Catálogo de Serviços / Carta de Serviços ======================

export interface ServicoDocumento {
  /** PR 4c — chave estável do item (normalizada pelo backend a partir do `nome`). */
  key?: string | null;
  nome: string;
  obrigatorio: boolean;
  descricao?: string | null;
}

// PR 4c — Checklist documental
export type StatusDocumental =
  | "sem_documentos_exigidos"
  | "pendente"
  | "parcial"
  | "completo";

export interface ChecklistAnexo {
  id_anexo: number;
  descricao: string | null;
}

export interface ChecklistItem {
  key: string;
  nome: string;
  obrigatorio: boolean;
  descricao: string | null;
  enviado: boolean;
  anexos: ChecklistAnexo[];
}

export interface ChecklistDocumentosResponse {
  id_processo: number;
  id_servico: number | null;
  status_documental: StatusDocumental;
  obrigatorios_total: number;
  obrigatorios_enviados: number;
  itens: ChecklistItem[];
  // PR 4d — informativo apenas; não altera status_documental.
  complementacao_aberta: ComplementacaoOut | null;
}

// PR 4d — Complementação documental formal
export type StatusComplementacao = "aberta" | "respondida" | "cancelada";

export interface ComplementacaoDocSolicitado {
  key: string;
  nome: string;
  descricao: string | null;
  enviado: boolean;
}

export interface ComplementacaoOut {
  id: number;
  status: StatusComplementacao;
  mensagem: string;
  documentos_solicitados: ComplementacaoDocSolicitado[];
  id_usuario_solicitante: number;
  nome_solicitante: string | null;
  criado_em: string;
  atualizado_em: string | null;
  respondido_em: string | null;
  cancelado_em: string | null;
  motivo_cancelamento: string | null;
}

export interface SolicitarComplementacaoInput {
  mensagem: string;
  documentos_solicitados: string[];
}

export interface CancelarComplementacaoInput {
  motivo: string | null;
}

export interface Servico {
  id: number;
  nome: string;
  slug: string;
  descricao_curta: string | null;
  descricao_detalhada: string | null;
  publico_alvo: string | null;
  instrucoes_cidadao: string | null;
  documentos_exigidos: ServicoDocumento[] | null;
  prazo_estimado_dias: number | null;
  id_unidade_responsavel: number | null;
  id_tipo_processo_padrao: number | null;
  id_assunto_padrao: number | null;
  id_especie_documental_padrao: number | null;
  nivel_sigilo_padrao: string;
  canal_entrada_permitido: string;
  ativo: boolean;
  destaque: boolean;
  ordem_exibicao: number;
  categoria: string | null;
  texto_confirmacao: string | null;
  criado_em: string;
  atualizado_em: string | null;
}

export interface ServicoInput {
  nome: string;
  slug: string;
  descricao_curta?: string | null;
  descricao_detalhada?: string | null;
  publico_alvo?: string | null;
  instrucoes_cidadao?: string | null;
  documentos_exigidos?: ServicoDocumento[] | null;
  prazo_estimado_dias?: number | null;
  id_unidade_responsavel?: number | null;
  id_tipo_processo_padrao?: number | null;
  id_assunto_padrao?: number | null;
  id_especie_documental_padrao?: number | null;
  nivel_sigilo_padrao?: string;
  canal_entrada_permitido?: string;
  destaque?: boolean;
  ordem_exibicao?: number;
  categoria?: string | null;
  texto_confirmacao?: string | null;
}

/** Projeção pública segura (sem ids internos, sigilo, canal ou flags admin). */
export interface ServicoPublico {
  nome: string;
  slug: string;
  descricao_curta: string | null;
  descricao_detalhada: string | null;
  publico_alvo: string | null;
  instrucoes_cidadao: string | null;
  prazo_estimado_dias: number | null;
  unidade_responsavel: string | null;
  documentos_exigidos: ServicoDocumento[] | null;
  categoria: string | null;
  destaque: boolean;
  ordem_exibicao: number;
  texto_confirmacao: string | null;
  solicitar_habilitado: boolean;
}

export const servicosApi = {
  list: (incluirInativos = false) =>
    request<Servico[]>(
      `/servicos${qs({ incluir_inativos: incluirInativos ? "true" : undefined })}`,
    ),
  get: (id: number) => request<Servico>(`/servicos/${id}`),
  create: (data: ServicoInput) =>
    request<Servico>(`/servicos`, { method: "POST", body: JSON.stringify(data) }),
  update: (id: number, data: Partial<ServicoInput>) =>
    request<Servico>(`/servicos/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  ativar: (id: number) =>
    request<Servico>(`/servicos/${id}/ativar`, { method: "POST" }),
  desativar: (id: number) =>
    request<Servico>(`/servicos/${id}/desativar`, { method: "POST" }),
};

// Portal público — listagem/detalhe sem login (tenant pelo Host).
export const portalApi = {
  servicos: () => request<ServicoPublico[]>(`/portal/servicos`),
  servico: (slug: string) =>
    request<ServicoPublico>(`/portal/servicos/${encodeURIComponent(slug)}`),
  // PR 4b — abertura por serviço: exige cidadão logado (cookie aprimora_cidadao_token).
  abrirPorServico: (slug: string, body: { corpo: string; observacao?: string }) =>
    requestCidadao<CidadaoProcessoDetail>(
      `/cidadao/servicos/${encodeURIComponent(slug)}/abrir`,
      { method: "POST", body: JSON.stringify(body) },
    ),
};

export const protocoloApi = {
  listEspecies: (incluirInativas = false) =>
    request<EspecieDocumental[]>(
      `/protocolo/especies-documentais${qs({ incluir_inativas: incluirInativas })}`,
    ),
  createEspecie: (payload: { flag: string; nome: string; descricao?: string }) =>
    request<EspecieDocumental>(`/protocolo/especies-documentais`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  protocolarBalcao: (payload: ProtocoloBalcaoPayload) =>
    request<ProtocoloBalcaoResult>(`/protocolo/balcao`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

export function protocoloEtiquetaPdfUrl(processoId: number): string {
  return `${BROWSER_API_URL}/protocolo/${processoId}/etiqueta.pdf`;
}

export function protocoloComprovantePdfUrl(processoId: number): string {
  return `${BROWSER_API_URL}/protocolo/${processoId}/comprovante.pdf`;
}

// ===== P4 — CCD + TTD + Temporalidade ========================================

export interface CcdClasse {
  id: number;
  codigo: string;
  nome: string;
  descricao: string | null;
  id_classe_pai: number | null;
  palavras_chave: string | null;
  ativo: boolean;
}

export interface CcdClasseTreeNode {
  id: number;
  codigo: string;
  nome: string;
  descricao: string | null;
  palavras_chave: string | null;
  ativo: boolean;
  filhos: CcdClasseTreeNode[];
}

export interface CcdClasseCreatePayload {
  codigo: string;
  nome: string;
  descricao?: string | null;
  id_classe_pai?: number | null;
  palavras_chave?: string | null;
}

export interface CcdClasseUpdatePayload {
  codigo?: string;
  nome?: string;
  descricao?: string | null;
  id_classe_pai?: number | null;
  palavras_chave?: string | null;
  ativo?: boolean;
}

export type DestinoFinal = "ELIMINACAO" | "GUARDA_PERMANENTE";

export interface TtdRegra {
  id: number;
  id_ccd_classe: number;
  id_especie_documental: number | null;
  anos_corrente: number;
  anos_intermediario: number;
  destino_final: DestinoFinal;
  observacao: string | null;
  ativo: boolean;
}

export interface TtdRegraDetail extends TtdRegra {
  classe_codigo: string;
  classe_nome: string;
  especie_nome: string | null;
}

export interface TtdRegraCreatePayload {
  id_ccd_classe: number;
  id_especie_documental?: number | null;
  anos_corrente: number;
  anos_intermediario: number;
  destino_final: DestinoFinal;
  observacao?: string | null;
}

export interface TtdRegraUpdatePayload {
  id_especie_documental?: number | null;
  anos_corrente?: number;
  anos_intermediario?: number;
  destino_final?: DestinoFinal;
  observacao?: string | null;
  ativo?: boolean;
}

export interface SugestaoCcd {
  id_ccd_classe: number;
  codigo: string;
  nome: string;
  score: number;
  matched_keywords: string[];
}

export interface Temporalidade {
  id_processo: number;
  /** E3 — null se o processo ainda é rascunho */
  numero_processo: string | null;
  id_ccd_classe: number | null;
  classe_codigo: string | null;
  classe_nome: string | null;
  id_especie_documental: number | null;
  especie_nome: string | null;
  regra_aplicada: TtdRegra | null;
  data_referencia: string | null;
  fim_fase_corrente: string | null;
  fim_fase_intermediaria: string | null;
  destino_final: DestinoFinal | null;
  motivo_sem_regra: string | null;
}

export const ccdApi = {
  list: (incluirInativas = false) =>
    request<CcdClasse[]>(
      `/protocolo/ccd-classes${qs({ incluir_inativas: incluirInativas })}`,
    ),
  tree: () => request<CcdClasseTreeNode[]>(`/protocolo/ccd-classes/tree`),
  create: (payload: CcdClasseCreatePayload) =>
    request<CcdClasse>(`/protocolo/ccd-classes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: number, payload: CcdClasseUpdatePayload) =>
    request<CcdClasse>(`/protocolo/ccd-classes/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  delete: (id: number) =>
    request<void>(`/protocolo/ccd-classes/${id}`, { method: "DELETE" }),
  sugerir: (params: { id_assunto?: number; texto?: string; limit?: number }) =>
    request<SugestaoCcd[]>(`/protocolo/sugerir-ccd${qs(params)}`),
};

export const ttdApi = {
  list: (id_ccd_classe?: number) =>
    request<TtdRegraDetail[]>(
      `/protocolo/ttd-regras${qs({ id_ccd_classe })}`,
    ),
  create: (payload: TtdRegraCreatePayload) =>
    request<TtdRegra>(`/protocolo/ttd-regras`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (id: number, payload: TtdRegraUpdatePayload) =>
    request<TtdRegra>(`/protocolo/ttd-regras/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  delete: (id: number) =>
    request<void>(`/protocolo/ttd-regras/${id}`, { method: "DELETE" }),
};

export const temporalidadeApi = {
  doProcesso: (processoId: number) =>
    request<Temporalidade>(`/processos/${processoId}/temporalidade`),
  vencendoPrazo: (params?: { dias?: number; incluir_permanentes?: boolean }) =>
    request<Temporalidade[]>(`/protocolo/vencendo-prazo${qs(params ?? {})}`),
};

// ===== Trail do processo (caminho percorrido) =====

export interface TrailStep {
  ordem: number;
  id_unidade: number;
  unidade_nome: string;
  unidade_sigla: string | null;
  tipo: "abertura" | "encaminhamento";
  data: string | null;
  recebido_em: string | null;
  cancelado: boolean;
  atual: boolean;
}

export const processosApi = {
  trail: (processoId: number) =>
    request<TrailStep[]>(`/processos/${processoId}/trail`),
};

/**
 * F9 (benchmark SUiTE) — preferência por EVENTO, não mais um único bloco
 * global. `null` num canal é "não se aplica" (o evento nunca usa aquele
 * canal — backend `EVENTOS_NOTIFICACAO`), não "desligado": a tela não deve
 * oferecer toggle nesse caso.
 */
export interface NotificacaoPreferenciaEvento {
  evento: string;
  label: string;
  in_app: boolean | null;
  email: boolean | null;
  whatsapp: boolean | null;
}

export interface NotificacaoPreferenciaEventoInput {
  in_app?: boolean;
  email?: boolean;
  whatsapp?: boolean;
}

export const notificacoesApi = {
  listarMinhas: (params?: { apenas_nao_lidas?: boolean; limit?: number }) =>
    request<NotificacaoListResponse>(`/notificacoes/me${qs(params ?? {})}`),
  marcarLida: (id: number) =>
    request<Notificacao>(`/notificacoes/${id}/marcar-lida`, { method: "POST" }),
  marcarTodasLidas: () =>
    request<{ atualizadas: number }>(`/notificacoes/marcar-todas-lidas`, {
      method: "POST",
    }),
  getPreferencias: () =>
    request<NotificacaoPreferenciaEvento[]>(`/notificacoes/preferencias`),
  setPreferenciaEvento: (evento: string, p: NotificacaoPreferenciaEventoInput) =>
    request<NotificacaoPreferenciaEvento>(
      `/notificacoes/preferencias/${encodeURIComponent(evento)}`,
      { method: "PUT", body: JSON.stringify(p) },
    ),
  // Fase 16 — telefone do usuário corrente
  getTelefone: () => request<{ telefone: string | null }>(`/notificacoes/telefone`),
  setTelefone: (telefone: string | null) =>
    request<{ telefone: string | null }>(`/notificacoes/telefone`, {
      method: "PUT",
      body: JSON.stringify({ telefone }),
    }),
  // Sem destino de propósito (backlog 1.0.6): o servidor manda para o telefone
  // do perfil de quem chama. Aceitar `telefone` aqui era mandar mensagem paga
  // do tenant para número arbitrário com qualquer login. Salve o telefone com
  // `setTelefone` antes; sem ele o backend devolve 400. Limite de 3 por hora,
  // por usuário — estourou, vem 429.
  whatsappTest: (mensagem: string) =>
    request<{
      id_notificacao: number;
      enviado_em: string | null;
      erro: string | null;
      provider: string;
    }>(`/notificacoes/whatsapp-test`, {
      method: "POST",
      body: JSON.stringify({ mensagem }),
    }),
};

// ============================================================
// Assistente conversacional (IA-1) — escopo de UM processo aberto.
//
// Objeto próprio, seguindo a organização por domínio do resto do arquivo
// (`protocoloApi`, `ccdApi`, `processosApi`, `notificacoesApi`).
// ============================================================

export const iaApi = {
  /** Há chave de LLM configurada neste ambiente?
   *
   * A tela consulta isto antes de oferecer o assistente. Sem a checagem o
   * usuário descobriria a indisponibilidade só depois de digitar e esperar. */
  iaDisponivel: () => request<{ disponivel: boolean }>(`/ia/disponivel`),

  /** Pergunta sobre um processo, recebendo a resposta em pedaços (SSE).
   *
   * **Não usa `request<T>()` de propósito.** Aquele helper faz `res.json()`,
   * que aguarda o corpo inteiro — o oposto do que o streaming existe para
   * fazer. Aqui lemos o `ReadableStream` e entregamos cada pedaço via
   * callback, então a resposta aparece enquanto é gerada.
   *
   * Erros vêm ANTES do stream começar (o backend consome o primeiro pedaço
   * para poder transformar exceção em status HTTP), então um `!res.ok` aqui é
   * confiável — não é meio-caminho de uma resposta boa. */
  iaPerguntarSobreProcesso: async (
    processoId: number,
    pergunta: string,
    onPedaco: (texto: string) => void,
    sinal?: AbortSignal,
  ): Promise<void> => {
    const res = await fetch(
      `${baseUrl()}/ia/processos/${processoId}/perguntar`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pergunta }),
        credentials: "include",
        cache: "no-store",
        signal: sinal,
      },
    );
    if (!res.ok) {
      let detalhe = `Erro ${res.status}`;
      try {
        const corpo = await res.json();
        if (corpo?.detail) detalhe = String(corpo.detail);
      } catch {
        // corpo não-JSON: fica a mensagem genérica
      }
      throw new ApiError(detalhe, res.status);
    }
    if (!res.body) throw new ApiError("Resposta sem corpo.", 500);

    const leitor = res.body.getReader();
    const decodificador = new TextDecoder();
    // O buffer existe porque um chunk da rede NÃO corresponde a um evento SSE:
    // um evento pode chegar partido em dois chunks, e dois eventos podem vir
    // no mesmo. Processar chunk a chunk corta mensagens ao meio.
    let buffer = "";
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      buffer += decodificador.decode(value, { stream: true });
      const partes = buffer.split("\n\n");
      buffer = partes.pop() ?? "";
      for (const parte of partes) {
        for (const linha of parte.split("\n")) {
          if (!linha.startsWith("data: ")) continue;
          const cru = linha.slice(6);
          if (cru === "{}") continue; // evento de fim
          try {
            const { texto } = JSON.parse(cru);
            if (texto) onPedaco(texto);
          } catch {
            // pedaço malformado: ignora em vez de derrubar a resposta inteira
          }
        }
      }
    }
  },

  /** IA-2 — pergunta em linguagem natural que busca ENTRE processos (SSE).
   *
   * O backend só devolve processo que o usuário veria em `GET /processos`
   * (mesmo service, mesmos filtros de tenant/sigilo). O evento `resultados`
   * chega ANTES do texto e é montado pelo sistema, não pelo modelo: é a
   * lista que a tela pode linkar e o total em que ela pode confiar. */
  iaPerguntarGlobal: async (
    pergunta: string,
    onPedaco: (texto: string) => void,
    onResultados?: (resultados: IaResultadoBusca) => void,
    sinal?: AbortSignal,
  ): Promise<void> => {
    const res = await fetch(`${baseUrl()}/ia/perguntar-global`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pergunta }),
      credentials: "include",
      cache: "no-store",
      signal: sinal,
    });
    if (!res.ok) {
      let detalhe = `Erro ${res.status}`;
      try {
        const corpo = await res.json();
        if (corpo?.detail) detalhe = String(corpo.detail);
      } catch {
        // corpo não-JSON: fica a mensagem genérica
      }
      throw new ApiError(detalhe, res.status);
    }
    if (!res.body) throw new ApiError("Resposta sem corpo.", 500);

    const leitor = res.body.getReader();
    const decodificador = new TextDecoder();
    // Mesmo buffer da IA-1: chunk de rede não é evento SSE.
    let buffer = "";
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      buffer += decodificador.decode(value, { stream: true });
      const partes = buffer.split("\n\n");
      buffer = partes.pop() ?? "";
      for (const parte of partes) {
        let evento = "message";
        let dados = "";
        for (const linha of parte.split("\n")) {
          if (linha.startsWith("event: ")) evento = linha.slice(7);
          else if (linha.startsWith("data: ")) dados += linha.slice(6);
        }
        if (!dados || evento === "fim") continue;
        try {
          const obj = JSON.parse(dados);
          if (evento === "resultados") onResultados?.(obj as IaResultadoBusca);
          else if (obj.texto) onPedaco(obj.texto);
        } catch {
          // pedaço malformado: ignora em vez de derrubar a resposta inteira
        }
      }
    }
  },
};

/** Espelha o evento `resultados` de `POST /ia/perguntar-global`
 * (`backend/app/routers/ia.py::perguntar_global`). */
export interface IaProcessoEncontrado {
  id: number;
  numero_processo: string | null;
  assunto: string | null;
  local_atual: string | null;
  ativo: boolean;
  nivel_sigilo: string;
  data_hora_abertura: string;
}

/** Filtros que o sistema ACEITOU da interpretação da pergunta — a whitelist
 * de `ParametrosBusca`. Mostrá-los deixa o usuário ver o que foi buscado. */
export interface IaFiltrosBusca {
  busca: string | null;
  apenas_ativos: boolean;
  escopo: "meus" | "unidade" | "unidade_e_subordinadas" | null;
  favoritos: boolean;
  desde: string | null;
  ate: string | null;
}

export interface IaResultadoBusca {
  /** Total calculado pelo sistema (COUNT da listagem), não pelo modelo. */
  total: number;
  /** Quantos vieram em `processos` (teto fixo no backend). */
  exibidos: number;
  filtros: IaFiltrosBusca;
  processos: IaProcessoEncontrado[];
}

export interface WorkflowSlaAlerta {
  id: number;
  id_workflow_instance: number;
  estado: string;
  sla_dias: number;
  dias_no_estado: number;
  criado_em: string;
  resolvido_em: string | null;
  resolucao: string | null;
  notificado_em: string | null;
  id_processo: number;
  numero_processo: string | null;
  estado_atual: string;
  instance_ativa: boolean;
}

export interface WorkflowDefinitionCreateInput {
  slug: string;
  nome: string;
  descricao?: string | null;
  dsl: WorkflowDSL;
}

export interface WorkflowDefinitionUpdateInput {
  nome?: string;
  descricao?: string | null;
  dsl?: WorkflowDSL;
  ativo?: boolean;
}

export interface TestExprResult {
  resultado: boolean | number | string | null;
  truthy: boolean;
  erro: string | null;
}

export interface TipoProcessoWorkflow {
  id: number;
  id_tipo_processo: number;
  slug_workflow: string;
  criado_em: string;
  atualizado_em: string | null;
}

export const workflowApi = {
  listDefinitions: (apenasAtivos = true) =>
    request<WorkflowDefinitionListItem[]>(
      `/workflow-definitions${qs({ apenas_ativos: apenasAtivos })}`,
    ),
  getDefinition: (id: number) =>
    request<WorkflowDefinition>(`/workflow-definitions/${id}`),
  createDefinition: (data: WorkflowDefinitionCreateInput) =>
    request<WorkflowDefinition>("/workflow-definitions", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateDefinition: (id: number, data: WorkflowDefinitionUpdateInput) =>
    request<WorkflowDefinition>(`/workflow-definitions/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  testExpr: (expressao: string, contexto: Record<string, unknown>) =>
    request<TestExprResult>("/workflow-definitions/test-expr", {
      method: "POST",
      body: JSON.stringify({ expressao, contexto }),
    }),
  getProcessoWorkflow: (processoId: number) =>
    request<WorkflowInstanceDetail | null>(`/processos/${processoId}/workflow`),
  transicionar: (instanceId: number, para: string) =>
    request<WorkflowInstanceDetail>(
      `/workflow-instances/${instanceId}/transicao`,
      { method: "POST", body: JSON.stringify({ para, contexto_extra: {} }) },
    ),
  listAlertas: (params?: { apenas_pendentes?: boolean; id_processo?: number }) =>
    request<WorkflowSlaAlerta[]>(`/workflow-alertas${qs(params ?? {})}`),
  resolverAlerta: (alertaId: number, resolucao: string) =>
    request<WorkflowSlaAlerta>(`/workflow-alertas/${alertaId}/resolver`, {
      method: "POST",
      body: JSON.stringify({ resolucao }),
    }),
  verificarAgora: () =>
    request<{ task_id: string; tenant_id: number }>(
      `/workflow-alertas/verificar-agora`,
      { method: "POST" },
    ),
  // Mapeamento tipo_processo → workflow (Fase 20b + UX fix)
  listMapeamentos: () =>
    request<TipoProcessoWorkflow[]>(`/tipo-processo-workflow`),
  setMapeamento: (idTipoProcesso: number, slugWorkflow: string | null) =>
    request<TipoProcessoWorkflow | null>(
      `/tipo-processo-workflow/${idTipoProcesso}`,
      { method: "PUT", body: JSON.stringify({ slug_workflow: slugWorkflow }) },
    ),
  // Instância manual (sem mapeamento)
  iniciarInstance: (idWorkflowDefinition: number, idProcesso: number) =>
    request<WorkflowInstance>(`/workflow-instances`, {
      method: "POST",
      body: JSON.stringify({
        id_workflow_definition: idWorkflowDefinition,
        id_processo: idProcesso,
      }),
    }),
  // Fase 22c — versões + migração
  listVersoes: (wfId: number) =>
    request<
      {
        id: number;
        slug: string;
        nome: string;
        versao: number;
        ativo: boolean;
        criado_em: string;
        instances_ativas: number;
      }[]
    >(`/workflow-definitions/${wfId}/versoes`),
  migrarInstance: (
    instanceId: number,
    idDestino: number,
    mapaEstados?: Record<string, string>,
  ) =>
    request<WorkflowInstance>(`/workflow-instances/${instanceId}/migrar`, {
      method: "POST",
      body: JSON.stringify({
        id_workflow_definition_destino: idDestino,
        mapa_estados: mapaEstados ?? null,
      }),
    }),
  listInstances: (params?: { id_workflow_definition?: number; apenas_ativas?: boolean }) =>
    request<WorkflowInstance[]>(`/workflow-instances${qs(params ?? {})}`),
};

// Backward-compat exports
export const apiLogin = api.login;
export const apiMe = api.me;

// ── Atendimento: chamados de suporte (backend `routers/suporte.py`, 0167) ──

export type SuporteTipo = "duvida" | "erro" | "acesso" | "melhoria";
export type SuporteStatus = "aberto" | "em_atendimento" | "resolvido";
export type SuporteEscopo = "meus" | "fila" | "comigo" | "todos";

export interface SuporteContexto {
  equipe: boolean;
  badge: number;
}

export interface SuporteAnexo {
  id: number;
  nome: string;
  mime: string;
  bytes: number;
}

export interface SuporteMensagem {
  id: number;
  lado: "usuario" | "equipe";
  tipo: "mensagem" | "evento";
  corpo: string;
  interna: boolean;
  autor_nome: string | null;
  minha: boolean;
  criado_em: string;
  anexos: SuporteAnexo[];
}

export interface SuporteChamadoLinha {
  id: number;
  assunto: string;
  tipo: SuporteTipo;
  status: SuporteStatus;
  solicitante_nome: string | null;
  responsavel_nome: string | null;
  tela_rotulo: string | null;
  ultima_msg_em: string;
  ultima_msg_lado: "usuario" | "equipe";
  criado_em: string;
  sua_vez: boolean;
}

export interface SuporteChamadoDetalhe extends SuporteChamadoLinha {
  tela_rota: string | null;
  contexto: Record<string, string> | null;
  resolvido_em: string | null;
  equipe: boolean;
  acoes: {
    responder: boolean;
    mudar_status: boolean;
    assumir: boolean;
    excluir: boolean;
    nota_interna: boolean;
    pacote_claude: boolean;
  };
  mensagens: SuporteMensagem[];
}

export interface SuporteNovoChamado {
  assunto: string;
  descricao: string;
  tipo: SuporteTipo;
  tela_rotulo?: string | null;
  tela_rota?: string | null;
  contexto?: Record<string, string>;
  arquivos?: File[];
}

function _formSuporte(campos: Record<string, string | null | undefined>, arquivos?: File[]): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v != null && v !== "") fd.append(k, v);
  for (const f of arquivos ?? []) fd.append("arquivos", f);
  return fd;
}

export const suporteApi = {
  contexto: () => request<SuporteContexto>(`/suporte/contexto`),
  listar: (params: { escopo?: SuporteEscopo; status?: SuporteStatus; q?: string; page?: number; page_size?: number } = {}) =>
    request<Paginated<SuporteChamadoLinha>>(`/suporte/chamados${qs(params)}`),
  detalhe: (id: number) => request<SuporteChamadoDetalhe>(`/suporte/chamados/${id}`),
  abrir: (d: SuporteNovoChamado) =>
    request<SuporteChamadoDetalhe>(`/suporte/chamados`, {
      method: "POST",
      body: _formSuporte(
        {
          assunto: d.assunto,
          descricao: d.descricao,
          tipo: d.tipo,
          tela_rotulo: d.tela_rotulo,
          tela_rota: d.tela_rota,
          contexto: d.contexto ? JSON.stringify(d.contexto) : null,
        },
        d.arquivos,
      ),
    }),
  responder: (id: number, d: { corpo: string; interna?: boolean; arquivos?: File[] }) =>
    request<SuporteChamadoDetalhe>(`/suporte/chamados/${id}/mensagens`, {
      method: "POST",
      body: _formSuporte({ corpo: d.corpo, interna: d.interna ? "true" : null }, d.arquivos),
    }),
  alterar: (id: number, d: { status?: SuporteStatus; assumir?: boolean; excluir?: boolean }) =>
    request<SuporteChamadoDetalhe | null>(`/suporte/chamados/${id}`, {
      method: "PATCH",
      body: JSON.stringify(d),
    }),
  /** Markdown do pacote do Claude (só a equipe). Texto, não JSON. */
  pacoteMarkdown: async (id: number): Promise<string> => {
    const res = await fetch(`${baseUrl()}/suporte/chamados/${id}/pacote.md`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!res.ok) throw new ApiError(`Erro ${res.status}`, res.status);
    return res.text();
  },
  // Auth pelo cookie `aprimora_token`, como `anexoDownloadUrl`.
  pacoteZipUrl: (id: number) => `${BROWSER_API_URL}/suporte/chamados/${id}/pacote.zip`,
  anexoUrl: (id: number) => `${BROWSER_API_URL}/suporte/anexos/${id}`,
};
