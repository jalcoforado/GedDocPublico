"use client";

import { AlertTriangle, Landmark, TrendingDown } from "lucide-react";

import { fmtMoeda } from "@/components/pagamentos/format";
import {
  type ColunaDrillDown,
  type ConferenciaDrillDown,
  DrillDown,
  type DrillIndicador,
} from "@/components/ui/drill-down";
import type { ItemConta } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Drill-down de CONTAS (SI-85): as contas ativas por trás de "Saldo total" e
 * "Disponível". Mostra as quatro colunas da conta lado a lado — é o que
 * explica por que o disponível é menor que o saldo —, e o Total soma a coluna
 * do cartão que foi clicado (`medida`).
 */

const COLUNAS: ColunaDrillDown<ItemConta>[] = [
  {
    titulo: "Conta",
    celula: (c) => (
      <>
        <span className="block font-medium text-foreground">{c.nome}</span>
        <span className="block text-xs text-foreground-muted">{c.banco}</span>
      </>
    ),
  },
  { titulo: "Saldo", celula: (c) => fmtMoeda(c.saldo_atual), alinhar: "direita", className: "whitespace-nowrap" },
  { titulo: "Comprometido", celula: (c) => fmtMoeda(c.comprometido), alinhar: "direita", className: "whitespace-nowrap" },
  { titulo: "Bloqueado", celula: (c) => fmtMoeda(c.bloqueado), alinhar: "direita", className: "whitespace-nowrap" },
  {
    titulo: "Disponível",
    celula: (c) => (
      <span className={cn(Number(c.disponivel) < 0 && "font-semibold text-danger-soft-foreground")}>
        {fmtMoeda(c.disponivel)}
      </span>
    ),
    alinhar: "direita",
    className: "whitespace-nowrap",
  },
];

/** Quantas contas, qual está mais apertada e quantas estão sem lastro. */
export function indicadoresContas(cs: ItemConta[]): DrillIndicador[] {
  if (!cs.length) return [];
  const menor = cs.reduce((a, b) => (Number(b.disponivel) < Number(a.disponivel) ? b : a));
  const semLastro = cs.filter((c) => Number(c.disponivel) < 0);
  return [
    { rotulo: "Contas ativas", valor: cs.length, icone: Landmark },
    { rotulo: "Menor disponível", valor: fmtMoeda(menor.disponivel), detalhe: menor.nome, icone: TrendingDown },
    {
      rotulo: "Sem lastro",
      valor: semLastro.length,
      detalhe: semLastro.length ? "compromissos acima do saldo" : "nenhuma",
      icone: AlertTriangle,
      intent: semLastro.length ? "danger" : "neutral",
    },
  ];
}

export function DrillContas({
  medida,
  podeAbrirConta,
  ...props
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  descricao?: string;
  itens: ItemConta[] | undefined;
  carregando?: boolean;
  erro?: string | null;
  conferencia?: ConferenciaDrillDown;
  /** Qual coluna o Total soma: a do cartão clicado. */
  medida: "saldo" | "disponivel";
  /** O caixa da conta pede `pagamento_cadastro`; sem ela, a linha não é link. */
  podeAbrirConta: boolean;
}) {
  return (
    <DrillDown<ItemConta>
      {...props}
      chave={(c) => c.id_conta}
      hrefItem={(c) => (podeAbrirConta ? `/m/pagamentos/caixa?conta=${c.id_conta}` : null)}
      colunas={COLUNAS}
      valorItem={(c) => Number(medida === "saldo" ? c.saldo_atual : c.disponivel)}
      unidade={["conta", "contas"]}
      indicadores={indicadoresContas}
      tamanho="xl"
    />
  );
}
