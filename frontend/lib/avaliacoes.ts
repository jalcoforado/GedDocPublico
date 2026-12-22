/**
 * SI-74 (RF-04 V3) — leitura dos pedidos de avaliação para a lista de
 * documentos do processo. Funções puras: a regra mora no backend
 * (`services/avaliacoes.py`); aqui só se cruza o que ele devolve com a lista
 * de anexos, para mostrar o selo e o botão certos em cada linha.
 */
import type { AnexoNoProcesso, AvaliacaoItem, AvaliacaoPedido, SituacaoAvaliacao } from "@/lib/api";
import { fmtData, hojeEmBrasilia } from "@/lib/datas";

export interface AvaliacaoDoAnexo {
  pedido: AvaliacaoPedido;
  item: AvaliacaoItem;
}

/** A avaliação mais recente de cada versão (o item de maior id vence, como em
 *  `_load_anexos` no backend). Chave: id do anexo. */
export function avaliacaoPorAnexo(pedidos: AvaliacaoPedido[]): Map<number, AvaliacaoDoAnexo> {
  const m = new Map<number, AvaliacaoDoAnexo>();
  for (const pedido of pedidos) {
    for (const item of pedido.itens) {
      const atual = m.get(item.id_anexo);
      if (!atual || item.id > atual.item.id) m.set(item.id_anexo, { pedido, item });
    }
  }
  return m;
}

/** A versão vigente da cadeia que começa em `anexoId`. */
export function vigenteDe(anexoId: number, porId: Map<number, AnexoNoProcesso>): number {
  let atual = anexoId;
  for (let i = 0; i < 100; i++) {
    const prox = porId.get(atual)?.id_anexo_substituto;
    if (prox == null) return atual;
    atual = prox;
  }
  return atual;
}

/**
 * Devolvidos prontos para reenvio, pela versão vigente que os corrige: o
 * documento foi devolvido, ganhou versão nova (que é a linha visível) e ainda
 * não voltou ao avaliador. Chave: id do anexo VIGENTE.
 */
export function reenviosPendentes(
  pedidos: AvaliacaoPedido[],
  porId: Map<number, AnexoNoProcesso>,
): Map<number, AvaliacaoDoAnexo> {
  const m = new Map<number, AvaliacaoDoAnexo>();
  for (const pedido of pedidos) {
    for (const item of pedido.itens) {
      if (!item.pode_reenviar) continue;
      m.set(vigenteDe(item.id_anexo, porId), { pedido, item });
    }
  }
  return m;
}

export const ROTULO_SITUACAO: Record<SituacaoAvaliacao, string> = {
  aguardando: "aguardando avaliação",
  aprovado: "aprovado",
  devolvido: "devolvido",
};

export const INTENT_SITUACAO: Record<SituacaoAvaliacao, "warning" | "success" | "danger"> = {
  aguardando: "warning",
  aprovado: "success",
  devolvido: "danger",
};

export function rotaDoPedido(pedidoId: number): string {
  return `/m/protocolo/avaliacoes/${pedidoId}`;
}

/** Prazo vencido: a data (AAAA-MM-DD) é anterior a hoje em Brasília. */
export function prazoVencido(prazo: string | null, hoje: Date = new Date()): boolean {
  if (!prazo) return false;
  return prazo < hojeEmBrasilia(hoje);
}

/** "28/11/2026". Prazo (data civil) sai como está; `criado_em`/`concluido_em`
 *  são instantes em UTC e saem no dia de Brasília (SI-41) — fatiar o texto
 *  mostrava o dia seguinte para o que foi feito depois das 21h. */
export function dataCurta(iso: string | null): string {
  return fmtData(iso);
}

export interface ContagemDocumentos {
  aguardando: number;
  aprovado: number;
  /** Devolvido que ainda não voltou ao avaliador: pede ação. */
  devolvido: number;
  /** Devolvido que já voltou (reenvio aqui ou num pedido novo): histórico. */
  corrigido: number;
}

/** Todas as decisões do pedido, sem esconder nenhuma: a devolução continua
 *  no histórico depois de corrigida, separada da que ainda pede correção.
 *  (Até 2026-11-28 o devolvido reenviado sumia daqui, e o pedido cujo único
 *  documento foi corrigido num pedido novo ficava com a coluna vazia.) */
export function contagemDosDocumentos(p: AvaliacaoPedido): ContagemDocumentos {
  const c: ContagemDocumentos = { aguardando: 0, aprovado: 0, devolvido: 0, corrigido: 0 };
  for (const i of p.itens) {
    if (i.situacao === "devolvido" && i.id_avaliacao_reenvio != null) c.corrigido += 1;
    else c[i.situacao] += 1;
  }
  return c;
}

const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

/** Rótulos dos selos/resumo, na ordem em que aparecem. */
export function rotulosDaContagem(c: ContagemDocumentos): { chave: keyof ContagemDocumentos; rotulo: string }[] {
  const r: { chave: keyof ContagemDocumentos; rotulo: string }[] = [];
  if (c.aguardando) r.push({ chave: "aguardando", rotulo: `${c.aguardando} aguardando` });
  if (c.aprovado) r.push({ chave: "aprovado", rotulo: plural(c.aprovado, "aprovado", "aprovados") });
  if (c.devolvido) r.push({ chave: "devolvido", rotulo: plural(c.devolvido, "devolvido", "devolvidos") });
  if (c.corrigido)
    r.push({
      chave: "corrigido",
      rotulo: plural(c.corrigido, "devolvido e corrigido", "devolvidos e corrigidos"),
    });
  return r;
}

/** "1 aguardando · 2 aprovados · 1 devolvido e corrigido" — só o que houver. */
export function resumoDosDocumentos(p: AvaliacaoPedido): string {
  return rotulosDaContagem(contagemDosDocumentos(p)).map((x) => x.rotulo).join(" · ") || "—";
}
