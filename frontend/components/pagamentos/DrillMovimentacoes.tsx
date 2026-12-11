"use client";

import { Landmark, TrendingUp, Users } from "lucide-react";

import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import {
  type ColunaDrillDown,
  type ConferenciaDrillDown,
  DrillDown,
  type DrillIndicador,
} from "@/components/ui/drill-down";
import type { ItemMovimentacao } from "@/lib/api";

/**
 * Drill-down de MOVIMENTAÇÕES DE CAIXA (SI-85) — a terceira visão do módulo
 * Despesa, ao lado de `DrillDespesas` e `DrillParcelas`: uma linha por
 * movimentação, que é o que "Pago no mês", o total do recorte e as barras do
 * fluxo de caixa somam. Pagamento leva à despesa; aporte, receita e ajuste
 * não têm despesa, e a linha não é link.
 */

const ORIGEM: Record<string, string> = {
  PAGAMENTO: "Pagamento",
  ESTORNO: "Estorno",
  APORTE: "Aporte",
  RECEITA: "Receita",
  AJUSTE: "Ajuste",
};

export const COLUNAS_MOVIMENTACAO: ColunaDrillDown<ItemMovimentacao>[] = [
  {
    titulo: "Credor e objeto",
    celula: (m) =>
      m.id_debito ? (
        <>
          <span className="block font-medium text-foreground">{m.nome_fornecedor ?? "—"}</span>
          <span className="block text-xs text-foreground-muted">{m.descricao_debito ?? m.descricao}</span>
        </>
      ) : (
        <>
          <span className="block font-medium text-foreground">{ORIGEM[m.origem] ?? m.origem}</span>
          <span className="block text-xs text-foreground-muted">{m.descricao ?? "—"}</span>
        </>
      ),
  },
  { titulo: "Data", celula: (m) => fmtData(m.data), className: "whitespace-nowrap tabular-nums" },
  { titulo: "Conta", celula: (m) => m.nome_conta, className: "whitespace-nowrap" },
  { titulo: "Valor", celula: (m) => fmtMoeda(m.valor), alinhar: "direita", className: "whitespace-nowrap" },
];

/** Para quem quer saber para onde o dinheiro foi: quantos credores, qual
 *  pesou mais e de quantas contas saiu. */
export function indicadoresMovimentacoes(ms: ItemMovimentacao[]): DrillIndicador[] {
  if (!ms.length) return [];
  const porCredor = new Map<string, number>();
  for (const m of ms) {
    const nome = m.nome_fornecedor ?? ORIGEM[m.origem] ?? m.origem;
    porCredor.set(nome, (porCredor.get(nome) ?? 0) + Number(m.valor));
  }
  const [maiorNome, maiorValor] = [...porCredor.entries()].reduce((a, b) => (b[1] > a[1] ? b : a));
  const contas = new Set(ms.map((m) => m.id_conta));
  return [
    {
      rotulo: "Credores",
      valor: porCredor.size,
      detalhe: porCredor.size === 1 ? "um só" : "distintos",
      icone: Users,
    },
    { rotulo: "Quem mais recebeu", valor: fmtMoeda(maiorValor), detalhe: maiorNome, icone: TrendingUp },
    {
      rotulo: "Contas",
      valor: contas.size,
      detalhe: contas.size === 1 ? ms[0].nome_conta : "contas de origem",
      icone: Landmark,
    },
  ];
}

export function DrillMovimentacoes({
  unidade = ["pagamento", "pagamentos"],
  ...props
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  descricao?: string;
  itens: ItemMovimentacao[] | undefined;
  carregando?: boolean;
  erro?: string | null;
  conferencia?: ConferenciaDrillDown;
  verTudo?: { href: string; rotulo: string };
  /** "pagamentos" (padrão) ou "movimentações" (fluxo de caixa, que inclui aportes). */
  unidade?: [string, string];
}) {
  return (
    <DrillDown<ItemMovimentacao>
      {...props}
      chave={(m) => m.id}
      hrefItem={(m) => (m.id_debito ? `/m/pagamentos/solicitacoes/${m.id_debito}` : null)}
      colunas={COLUNAS_MOVIMENTACAO}
      valorItem={(m) => Number(m.valor)}
      unidade={unidade}
      indicadores={indicadoresMovimentacoes}
    />
  );
}
