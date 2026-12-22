"use client";

import { AlarmClock, CalendarClock, CalendarX2, Siren, TrendingUp } from "lucide-react";

import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { Badge } from "@/components/ui/badge";
import {
  type ColunaDrillDown,
  type ConferenciaDrillDown,
  DrillDown,
  type DrillIndicador,
} from "@/components/ui/drill-down";
import type { ItemEtapaPanorama } from "@/lib/api";
import { instanteDaApi } from "@/lib/datas";

/**
 * Drill-down de DESPESAS (SI-84) — a camada do módulo Despesa sobre o
 * `DrillDown` genérico. Aqui mora o que é próprio de despesa: as colunas, os
 * indicadores e para onde cada item leva. A tela só diz qual número foi
 * clicado (título, itens, número do cartão).
 *
 * São duas visões, porque a Despesa conta duas coisas (SI-85):
 * - `DrillDespesas` — uma linha por DESPESA (etapas até a autorização);
 * - `DrillParcelas` — uma linha por PARCELA (liberar e pagar: depois de
 *   autorizada, o que anda é a parcela, e é ela que o número soma).
 *
 * Os dois recebem um tipo MÍNIMO de linha (`DespesaLinha`, `ParcelaLinha`),
 * e não um tipo da API: a fila do usuário (`Debito`, `ParcelaFila`) e o
 * panorama do tenant (`ItemEtapaPanorama`) cabem nele sem conversão de campo.
 *
 * É o molde para os outros módulos: Protocolo terá o seu `DrillProcessos`,
 * Frota o seu `DrillVeiculos` (ver `components/ui/drill-down.tsx`).
 */

const DIA_MS = 86_400_000;

/** Dias desde o instante da API (UTC sem fuso — `instanteDaApi`, SI-41). */
function diasDesde(iso: string, hoje = new Date()): number {
  const d = instanteDaApi(iso);
  if (!d) return 0;
  return Math.max(0, Math.floor((hoje.getTime() - d.getTime()) / DIA_MS));
}

const hrefDespesa = (id: number) => `/m/pagamentos/solicitacoes/${id}`;

/* ------------------------------------------------------------- despesas -- */

/** O que uma linha de despesa precisa ter. `Debito` e `ItemEtapaPanorama`
 *  (tipo débito) cabem aqui. */
export interface DespesaLinha {
  /** A chave da linha. Numa lista de autorizações é o ato, não a despesa. */
  id: number;
  /** Para onde a linha leva, quando difere de `id`. */
  id_debito?: number;
  /** Última movimentação, para a coluna "Parada há". */
  parado_desde?: string | null;
  nome_fornecedor: string;
  descricao: string;
  criado_em: string;
  urgente: boolean;
  valor_total?: string | number;
  valor?: string | number;
}

/** Débito traz `valor_total`; o item do panorama, `valor`. */
const valorDespesa = (d: DespesaLinha) => Number(d.valor_total ?? d.valor ?? 0);

/** Quem recebe e o quê, quando foi pedida, se é urgente e o valor — o
 *  esqueleto da lista do rascunho do Ramom. */
export const COLUNAS_DESPESA: ColunaDrillDown<DespesaLinha>[] = [
  {
    titulo: "Credor e objeto",
    celula: (d) => (
      <>
        <span className="block font-medium text-foreground">{d.nome_fornecedor}</span>
        <span className="block text-xs text-foreground-muted">{d.descricao}</span>
      </>
    ),
  },
  { titulo: "Pedida em", celula: (d) => fmtData(d.criado_em), className: "whitespace-nowrap tabular-nums" },
  {
    titulo: "Urgência",
    celula: (d) =>
      d.urgente ? <Badge intent="danger">Urgente</Badge> : <span className="text-foreground-subtle">—</span>,
  },
  { titulo: "Valor", celula: (d) => fmtMoeda(valorDespesa(d)), alinhar: "direita", className: "whitespace-nowrap" },
];

/** O que o gestor quer saber de uma lista de despesas antes de abrir item
 *  por item: quanto é urgente, qual a mais antiga, qual pesa mais. */
export function indicadoresDespesas(ds: DespesaLinha[], hoje = new Date()): DrillIndicador[] {
  if (!ds.length) return [];
  const urgentes = ds.filter((d) => d.urgente);
  const valorUrgente = urgentes.reduce((s, d) => s + valorDespesa(d), 0);
  const maisAntiga = ds.reduce((a, b) => (a.criado_em <= b.criado_em ? a : b));
  const maior = ds.reduce((a, b) => (valorDespesa(a) >= valorDespesa(b) ? a : b));
  const dias = diasDesde(maisAntiga.criado_em, hoje);
  return [
    {
      rotulo: "Urgentes",
      valor: urgentes.length,
      detalhe: urgentes.length ? fmtMoeda(valorUrgente) : "nenhuma",
      icone: Siren,
      intent: urgentes.length ? "danger" : "neutral",
    },
    {
      rotulo: "Mais antiga",
      valor: dias === 1 ? "1 dia" : `${dias} dias`,
      detalhe: maisAntiga.nome_fornecedor,
      icone: AlarmClock,
      intent: dias > 15 ? "warning" : "neutral",
    },
    {
      rotulo: "Maior valor",
      valor: fmtMoeda(valorDespesa(maior)),
      detalhe: maior.nome_fornecedor,
      icone: TrendingUp,
    },
  ];
}

/** O que a tela passa a qualquer um dos dois drills. */
interface PropsDrillModulo<T> {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  descricao?: string;
  itens: T[] | undefined;
  carregando?: boolean;
  erro?: string | null;
  conferencia?: ConferenciaDrillDown;
  verTudo?: { href: string; rotulo: string };
}

/** A data que a lista mostra. Padrão: quando a despesa foi pedida. */
export interface DataDaDespesa<T> {
  titulo: string;
  de: (d: T) => string | null | undefined;
}

/** "Parada há N dias", desde a última movimentação — o que importa quando o
 *  número clicado é sobre espera (envelhecimento, etapas do panorama). */
function colunaParada(hoje = new Date()): ColunaDrillDown<DespesaLinha> {
  return {
    titulo: "Parada há",
    celula: (d) => {
      if (!d.parado_desde) return <span className="text-foreground-subtle">—</span>;
      const dias = diasDesde(d.parado_desde, hoje);
      return dias === 1 ? "1 dia" : `${dias} dias`;
    },
    className: "whitespace-nowrap tabular-nums",
  };
}

export function DrillDespesas<T extends DespesaLinha>({
  data,
  comParada = false,
  ...props
}: PropsDrillModulo<T> & {
  /** Troca a coluna "Pedida em" (ex.: "Autorizada em" no gráfico de fluxo). */
  data?: DataDaDespesa<T>;
  /** Acrescenta a coluna "Parada há" (precisa de `parado_desde`). */
  comParada?: boolean;
}) {
  let colunas = COLUNAS_DESPESA;
  if (data) {
    colunas = colunas.map((c, i) =>
      i === 1 ? { ...c, titulo: data.titulo, celula: (d) => fmtData(data.de(d as T)) } : c,
    );
  }
  if (comParada) colunas = [colunas[0], colunas[1], colunaParada(), ...colunas.slice(2)];
  return (
    <DrillDown<DespesaLinha>
      {...props}
      chave={(d) => d.id}
      hrefItem={(d) => hrefDespesa(d.id_debito ?? d.id)}
      colunas={colunas}
      valorItem={valorDespesa}
      unidade={["despesa", "despesas"]}
      indicadores={(ds) => indicadoresDespesas(ds)}
    />
  );
}

/* ------------------------------------------------------------- parcelas -- */

/** O que uma linha de parcela precisa ter. `ParcelaFila` cabe direto; o item
 *  do panorama entra pelo `parcelaDoPanorama`. */
export interface ParcelaLinha {
  id: number;
  id_debito: number;
  numero: number;
  /** Quantas parcelas a despesa tem, quando se sabe ("parcela 2 de 3"). */
  qtd_parcelas?: number | null;
  valor: string | number;
  vencimento: string;
  vencida: boolean;
  nome_fornecedor: string;
  descricao_debito: string;
}

export const COLUNAS_PARCELA: ColunaDrillDown<ParcelaLinha>[] = [
  {
    titulo: "Credor e objeto",
    celula: (p) => (
      <>
        <span className="block font-medium text-foreground">{p.nome_fornecedor}</span>
        <span className="block text-xs text-foreground-muted">{p.descricao_debito}</span>
      </>
    ),
  },
  {
    titulo: "Parcela",
    celula: (p) => (p.qtd_parcelas ? `${p.numero} de ${p.qtd_parcelas}` : p.numero),
    className: "whitespace-nowrap tabular-nums",
  },
  {
    titulo: "Vencimento",
    celula: (p) =>
      p.vencida ? (
        <Badge intent="danger">venceu {fmtData(p.vencimento)}</Badge>
      ) : (
        <span className="tabular-nums">{fmtData(p.vencimento)}</span>
      ),
    className: "whitespace-nowrap",
  },
  { titulo: "Valor", celula: (p) => fmtMoeda(p.valor), alinhar: "direita", className: "whitespace-nowrap" },
];

/** Para quem vai pagar: o que já venceu, o que vence primeiro, o que pesa mais. */
export function indicadoresParcelas(ps: ParcelaLinha[]): DrillIndicador[] {
  if (!ps.length) return [];
  const vencidas = ps.filter((p) => p.vencida);
  const valorVencido = vencidas.reduce((s, p) => s + Number(p.valor), 0);
  const aVencer = ps.filter((p) => !p.vencida);
  const proxima = aVencer.length
    ? aVencer.reduce((a, b) => (a.vencimento <= b.vencimento ? a : b))
    : null;
  const maior = ps.reduce((a, b) => (Number(a.valor) >= Number(b.valor) ? a : b));
  return [
    {
      rotulo: "Vencidas",
      valor: vencidas.length,
      detalhe: vencidas.length ? fmtMoeda(valorVencido) : "nenhuma",
      icone: CalendarX2,
      intent: vencidas.length ? "danger" : "neutral",
    },
    {
      rotulo: "Próximo vencimento",
      valor: proxima ? fmtData(proxima.vencimento) : "—",
      detalhe: proxima ? proxima.nome_fornecedor : "todas vencidas",
      icone: CalendarClock,
    },
    {
      rotulo: "Maior valor",
      valor: fmtMoeda(maior.valor),
      detalhe: maior.nome_fornecedor,
      icone: TrendingUp,
    },
  ];
}

export function DrillParcelas<T extends ParcelaLinha>(props: PropsDrillModulo<T>) {
  return (
    <DrillDown<ParcelaLinha>
      {...props}
      chave={(p) => p.id}
      hrefItem={(p) => hrefDespesa(p.id_debito)}
      colunas={COLUNAS_PARCELA}
      valorItem={(p) => Number(p.valor)}
      unidade={["parcela", "parcelas"]}
      indicadores={indicadoresParcelas}
    />
  );
}

/** Item de drill vindo do backend (panorama, comprometido da conta) no
 *  formato da linha de parcela. */
export function parcelaDoItem(i: ItemEtapaPanorama): ParcelaLinha {
  return {
    id: i.id,
    id_debito: i.id_debito,
    numero: i.parcela_numero ?? 0,
    qtd_parcelas: i.qtd_parcelas,
    valor: i.valor,
    vencimento: i.vencimento ?? "",
    vencida: i.vencida,
    nome_fornecedor: i.nome_fornecedor,
    descricao_debito: i.descricao,
  };
}
