import type { CircularPainel, UnidadeDestinoOpcao } from "@/lib/api";

/**
 * SI-97 (RF-07) — ofício circular: lógica pura da tela (atalhos do
 * organograma e eventos da timeline). Regras do servidor em
 * `docs/oficio-circular.md`.
 */

/** Grupos "todas do tipo X", só os tipos que têm unidade disponível. */
export function gruposPorTipo(
  unidades: UnidadeDestinoOpcao[],
): { id: number; tipo: string; ids: number[] }[] {
  const grupos = new Map<number, { id: number; tipo: string; ids: number[] }>();
  for (const u of unidades) {
    if (u.id_tipo === null || !u.tipo || u.indisponivel) continue;
    const g = grupos.get(u.id_tipo) ?? { id: u.id_tipo, tipo: u.tipo, ids: [] };
    g.ids.push(u.id);
    grupos.set(u.id_tipo, g);
  }
  return [...grupos.values()].sort((a, b) => a.tipo.localeCompare(b.tipo, "pt-BR"));
}

/** A unidade `raiz` e toda a descendência dela (só as disponíveis). Tolera
 *  ciclo no organograma (o backend também tolera, ver `processos.py`). */
export function comDescendentes(unidades: UnidadeDestinoOpcao[], raiz: number): number[] {
  const filhos = new Map<number, number[]>();
  for (const u of unidades) {
    if (u.id_unidade_pai === null) continue;
    filhos.set(u.id_unidade_pai, [...(filhos.get(u.id_unidade_pai) ?? []), u.id]);
  }
  const disponiveis = new Set(unidades.filter((u) => !u.indisponivel).map((u) => u.id));
  const vistos = new Set<number>();
  const fila = [raiz];
  while (fila.length) {
    const atual = fila.shift() as number;
    if (vistos.has(atual)) continue;
    vistos.add(atual);
    fila.push(...(filhos.get(atual) ?? []));
  }
  return [...vistos].filter((id) => disponiveis.has(id));
}

/** Só os ids que ainda podem receber (lista salva antiga, atalho). */
export function soDisponiveis(unidades: UnidadeDestinoOpcao[], ids: number[]): number[] {
  const ok = new Set(unidades.filter((u) => !u.indisponivel).map((u) => u.id));
  return ids.filter((id) => ok.has(id));
}

export interface EventoCircular {
  chave: string;
  tipo: "ciencia" | "resposta";
  em: string;
  unidade: string;
  por: string | null;
  numeroResposta: string | null;
  idResposta: number | null;
}

/** Ciência e resposta de cada unidade, para a aba Movimentações. O envio já
 *  aparece pelos eventos de cópia (`lib/eventos-copia.ts`). Responder sem
 *  ciência prévia registra a ciência junto: aí sai só o evento da resposta. */
export function eventosDeCircular(painel: CircularPainel | undefined): EventoCircular[] {
  const eventos: EventoCircular[] = [];
  for (const d of painel?.destinos ?? []) {
    const unidade = d.unidade ?? `Unidade #${d.id_unidade}`;
    const respondeu = d.id_processo_resposta !== null && d.respondido_em !== null;
    const cienciaJunto = respondeu && d.ciencia_em !== null && d.ciencia_em >= (d.respondido_em as string);
    if (d.ciencia_em && !cienciaJunto) {
      eventos.push({
        chave: `circular-${d.id}-ciencia`,
        tipo: "ciencia",
        em: d.ciencia_em,
        unidade,
        por: d.nome_ciencia,
        numeroResposta: null,
        idResposta: null,
      });
    }
    if (respondeu) {
      eventos.push({
        chave: `circular-${d.id}-resposta`,
        tipo: "resposta",
        em: d.respondido_em as string,
        unidade,
        por: cienciaJunto ? d.nome_ciencia : null,
        numeroResposta: d.numero_resposta,
        idResposta: d.id_processo_resposta,
      });
    }
  }
  return eventos;
}
