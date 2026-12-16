import type { Corresponsavel } from "@/lib/api";
import { instanteDaApi } from "@/lib/datas";

/**
 * SI-96 (RF-08) — eventos de cópia para a aba Movimentações.
 *
 * Decisão de 2026-12-13: a cópia NÃO grava linha em `protocolos.movimentacao`
 * (ela alimenta permanência, dashboard, relatórios de tramitação e a timeline
 * do cidadão, e uma cópia no meio de um trânsito viraria "tempo de análise").
 * A timeline do servidor intercala estes eventos, lidos do histórico de quem
 * acompanha (`GET /processos/{id}/corresponsaveis`), na ordem cronológica.
 */
export interface EventoCopia {
  chave: string;
  tipo: "enviada" | "retirada";
  em: string;
  alvo: string;
  tipoAlvo: "pessoa" | "unidade";
  por: string | null;
}

export function eventosDeCopia(linhas: Corresponsavel[]): EventoCopia[] {
  const eventos: EventoCopia[] = [];
  for (const l of linhas) {
    if (l.papel !== "copia") continue;
    const alvo = l.nome ?? (l.tipo_alvo === "unidade" ? `Unidade #${l.id_unidade}` : `#${l.id_usuario}`);
    eventos.push({
      chave: `copia-${l.id}-enviada`,
      tipo: "enviada",
      em: l.adicionado_em,
      alvo,
      tipoAlvo: l.tipo_alvo,
      por: l.nome_adicionou,
    });
    if (l.removido_em) {
      eventos.push({
        chave: `copia-${l.id}-retirada`,
        tipo: "retirada",
        em: l.removido_em,
        alvo,
        tipoAlvo: l.tipo_alvo,
        por: l.nome_removeu,
      });
    }
  }
  return eventos;
}

/** Intercala itens com data (movimentações e eventos de cópia), do mais
 *  recente para o mais antigo — a ordem da timeline do detalhe. */
export function intercalarPorData<A, B>(
  a: A[],
  dataDeA: (x: A) => string,
  b: B[],
  dataDeB: (x: B) => string,
): ({ tipo: "a"; item: A } | { tipo: "b"; item: B })[] {
  const t = (s: string) => {
    // Sem fuso = UTC (SI-41). Só ordena, mas misturar `new Date` com valor
    // que traga fuso deixaria a ordem errada por 3 h.
    return instanteDaApi(s)?.getTime() ?? 0;
  };
  return [
    ...a.map((item) => ({ tipo: "a" as const, item, t: t(dataDeA(item)) })),
    ...b.map((item) => ({ tipo: "b" as const, item, t: t(dataDeB(item)) })),
  ]
    .sort((x, y) => y.t - x.t)
    .map(({ tipo, item }) => (tipo === "a" ? { tipo, item: item as A } : { tipo, item: item as B }));
}
