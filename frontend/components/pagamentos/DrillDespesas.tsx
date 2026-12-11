"use client";

import { AlarmClock, Siren, TrendingUp } from "lucide-react";

import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { Badge } from "@/components/ui/badge";
import {
  type ColunaDrillDown,
  type ConferenciaDrillDown,
  DrillDown,
  type DrillIndicador,
} from "@/components/ui/drill-down";
import type { Debito } from "@/lib/api";

/**
 * Drill-down de DESPESAS (SI-84) — a camada do módulo Despesa sobre o
 * `DrillDown` genérico. Aqui mora o que é próprio de despesa: as colunas, os
 * indicadores e para onde cada item leva. A tela só diz qual número foi
 * clicado (título, itens, número do cartão).
 *
 * É o molde para os outros módulos: Protocolo terá o seu `DrillProcessos`,
 * Frota o seu `DrillVeiculos`, cada um com as colunas e os indicadores que
 * importam lá, todos com a mesma linha de raciocínio (ver
 * `components/ui/drill-down.tsx`).
 */

const DIA_MS = 86_400_000;

/** Dias desde a data, contados por dia de calendário. */
function diasDesde(iso: string, hoje = new Date()): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  return Math.max(0, Math.floor((hoje.getTime() - d.getTime()) / DIA_MS));
}

/** Quem recebe e o quê, quando foi pedida, se é urgente e o valor — o
 *  esqueleto da lista do rascunho do Ramom. */
export const COLUNAS_DESPESA: ColunaDrillDown<Debito>[] = [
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
  { titulo: "Valor", celula: (d) => fmtMoeda(d.valor_total), alinhar: "direita", className: "whitespace-nowrap" },
];

/** O que o gestor quer saber de uma lista de despesas antes de abrir item
 *  por item: quanto é urgente, qual a mais antiga, qual pesa mais. */
export function indicadoresDespesas(ds: Debito[], hoje = new Date()): DrillIndicador[] {
  if (!ds.length) return [];
  const urgentes = ds.filter((d) => d.urgente);
  const valorUrgente = urgentes.reduce((s, d) => s + Number(d.valor_total), 0);
  const maisAntiga = ds.reduce((a, b) => (a.criado_em <= b.criado_em ? a : b));
  const maior = ds.reduce((a, b) => (Number(a.valor_total) >= Number(b.valor_total) ? a : b));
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
      valor: fmtMoeda(maior.valor_total),
      detalhe: maior.nome_fornecedor,
      icone: TrendingUp,
    },
  ];
}

export function DrillDespesas({
  aberto,
  onFechar,
  titulo,
  descricao,
  itens,
  carregando,
  erro,
  conferencia,
  verTudo,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  descricao?: string;
  itens: Debito[] | undefined;
  carregando?: boolean;
  erro?: string | null;
  conferencia?: ConferenciaDrillDown;
  verTudo?: { href: string; rotulo: string };
}) {
  return (
    <DrillDown<Debito>
      aberto={aberto}
      onFechar={onFechar}
      titulo={titulo}
      descricao={descricao}
      itens={itens}
      carregando={carregando}
      erro={erro}
      chave={(d) => d.id}
      hrefItem={(d) => `/m/pagamentos/solicitacoes/${d.id}`}
      colunas={COLUNAS_DESPESA}
      valorItem={(d) => Number(d.valor_total)}
      unidade={["despesa", "despesas"]}
      indicadores={(ds) => indicadoresDespesas(ds)}
      conferencia={conferencia}
      verTudo={verTudo}
    />
  );
}
