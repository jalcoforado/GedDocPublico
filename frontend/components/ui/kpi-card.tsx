"use client";

import { Info, LucideIcon, Minus, TrendingDown, TrendingUp } from "lucide-react";
import * as React from "react";

import { SinalClique } from "@/components/ui/sinal-clique";
import { cn } from "@/lib/utils";

type Intent = "default" | "success" | "warning" | "danger" | "info";

const INTENT_CLASSES: Record<
  Intent,
  { iconBg: string; iconColor: string; valueColor: string }
> = {
  default: {
    iconBg: "bg-brand/10 dark:bg-brand/20",
    iconColor: "text-brand dark:text-brand-light",
    valueColor: "text-foreground",
  },
  success: {
    iconBg: "bg-success/10",
    iconColor: "text-success-soft-foreground",
    valueColor: "text-foreground",
  },
  warning: {
    iconBg: "bg-warning/15",
    iconColor: "text-warning-soft-foreground",
    valueColor: "text-foreground",
  },
  danger: {
    iconBg: "bg-danger/10",
    iconColor: "text-danger-soft-foreground",
    valueColor: "text-foreground",
  },
  info: {
    iconBg: "bg-info-soft",
    iconColor: "text-info-soft-foreground",
    valueColor: "text-foreground",
  },
};

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /**
   * O que este número significa e de onde ele vem. Opcional: nenhum card
   * existente muda de aparência por causa disto.
   *
   * Existe porque um painel executivo sem definição vira discussão — dois
   * gestores leem "comprometido" de dois jeitos e a reunião trava no que o
   * número quer dizer, em vez do que fazer com ele. O texto também vai para
   * leitor de tela, não só para o `title` do mouse.
   */
  definicao?: string;
  icon?: LucideIcon;
  intent?: Intent;
  /** Para tendência: valor atual e anterior, e flag se queda é boa. */
  current?: number | null;
  previous?: number | null;
  lowerIsBetter?: boolean;
  className?: string;
  /** Abre o drill-down do número (SI-85): o card vira botão e ganha "Ver detalhe". */
  aoAbrir?: () => void;
  /** Texto do sinal de clique quando o card está dentro de um link (SI-110).
   *  Com `aoAbrir` o sinal já aparece sozinho. */
  sinal?: string;
}

interface DeltaInfo {
  kind: "up" | "down" | "flat" | "n/a";
  pct: number | null;
}

function computeDelta(
  current: number | null | undefined,
  previous: number | null | undefined,
): DeltaInfo {
  if (current == null || previous == null) return { kind: "n/a", pct: null };
  const diff = current - previous;
  if (Math.abs(diff) < 1e-9) return { kind: "flat", pct: 0 };
  if (previous === 0)
    return { kind: current > 0 ? "up" : "down", pct: null };
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return { kind: current > previous ? "up" : "down", pct: Math.round(pct * 10) / 10 };
}

function TrendBadge({
  delta,
  lowerIsBetter,
}: {
  delta: DeltaInfo;
  lowerIsBetter: boolean;
}) {
  if (delta.kind === "n/a") return null;
  if (delta.kind === "flat") {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-medium text-foreground-subtle">
        <Minus className="h-3 w-3" aria-hidden="true" />
        sem alteração
      </span>
    );
  }
  const isGood =
    (delta.kind === "up" && !lowerIsBetter) ||
    (delta.kind === "down" && lowerIsBetter);
  const color = isGood
    ? "text-success-soft-foreground bg-success-soft/60"
    : "text-danger-soft-foreground bg-danger-soft/60";
  const Icon = delta.kind === "up" ? TrendingUp : TrendingDown;
  const label =
    delta.pct != null
      ? `${delta.pct > 0 ? "+" : ""}${delta.pct.toFixed(1)}%`
      : "novo";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-badge px-1.5 py-0.5 text-xs font-semibold tabular-nums",
        color,
      )}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * Card de KPI premium pra dashboards. Diferenças vs antigo:
 * - Borda gradient sutil ao hover (brand→accent), só no card clicável
 * - Número grande na fonte dos títulos (`font-display`), que é a do tema do
 *   município: padrão Montserrat, a do protótipo, e trocável em Aparência.
 *   Era `font-mono`: destoava do resto da tela e, por ser mais larga, cortava
 *   valores em reais ao lado do ícone. Os algarismos seguem alinhados entre
 *   cards por `tabular-nums`.
 * - Ícone num quadrado tinto identitário (mesmo do PageHeader)
 * - Trend badge em pill colorida com background sutil
 */
export function KpiCard({
  label,
  value,
  hint,
  definicao,
  icon: Icon,
  intent = "default",
  current,
  previous,
  lowerIsBetter = false,
  className,
  aoAbrir,
  sinal = aoAbrir && "Ver detalhe",
}: KpiCardProps) {
  const i = INTENT_CLASSES[intent];
  const delta = computeDelta(current, previous);
  // Com `aoAbrir` (SI-85) o card inteiro abre o drill-down do número.
  const Raiz = aoAbrir ? "button" : "div";

  return (
    <Raiz
      {...(aoAbrir
        ? { type: "button" as const, onClick: aoAbrir, "aria-haspopup": "dialog" as const }
        : {})}
      className={cn(
        // Coluna: botão esticado pela grade centraliza o conteúdo, e o card mais
        // curto da linha ficava com rótulo e número fora de alinhamento.
        "group relative flex flex-col overflow-hidden rounded-card border border-border bg-surface-1 p-4 shadow-card",
        aoAbrir &&
          "w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // Só o card clicável reage ao mouse: card parado que levanta parece botão (SI-110).
        sinal && [
          "transition-all duration-base hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-card-hover",
          "before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-gradient-to-r",
          "before:from-transparent before:via-brand/40 before:to-accent/40 before:opacity-0",
          "hover:before:opacity-100 before:transition-opacity before:duration-base",
        ],
        className,
      )}
    >
      {/* O ícone divide a linha só com o rótulo. O valor fica abaixo, com a
          largura inteira do card: ao lado do ícone, um valor em reais de sete
          dígitos não cabia e era cortado. */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 pt-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-foreground-muted">
            {label}
          </span>
          {definicao && (
            <>
              {/* Ícone não-focável (não cria parada de Tab numa grade de 8
                  cards); quem usa leitor de tela recebe o texto pelo
                  `sr-only` logo abaixo, que é lido junto com o rótulo. */}
              <span title={definicao} className="inline-flex">
                <Info
                  className="h-3.5 w-3.5 shrink-0 text-foreground-subtle"
                  aria-hidden="true"
                />
              </span>
              <span className="sr-only">{definicao}</span>
            </>
          )}
          <TrendBadge delta={delta} lowerIsBetter={lowerIsBetter} />
        </div>
        {Icon && (
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
              i.iconBg,
            )}
          >
            <Icon className={cn("h-5 w-5", i.iconColor)} aria-hidden="true" />
          </div>
        )}
      </div>
      <div
        data-testid="kpi-valor"
        className={cn(
          "mt-1 font-display text-[26px] font-bold leading-tight tabular-nums tracking-tight",
          "[overflow-wrap:anywhere]",
          i.valueColor,
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-2 text-xs text-foreground-subtle">{hint}</div>}
      {sinal && (
        <span className="mt-auto flex justify-end pt-2">
          <SinalClique soIcone>{sinal}</SinalClique>
        </span>
      )}
    </Raiz>
  );
}
