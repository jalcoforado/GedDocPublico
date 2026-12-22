"use client";

/**
 * Peças pequenas de gráfico do Início. Ficam aqui, e não em components/ui,
 * enquanto só o Início as usa; a primeira tela que precisar de uma delas a
 * promove para ui/ (e para a seção "Padrão de tela" do design system).
 *
 * Cor vem sempre de lib/chart-theme ou de token semântico — nada de hex.
 */
import { ArrowDownRight, ArrowRight, ArrowUpRight, Inbox, Minus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { SetaClique, SinalClique } from "@/components/ui/sinal-clique";
import { GRAFICO } from "@/lib/chart-theme";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------- formatos -- */

export function fmtNum(n: number): string {
  return n.toLocaleString("pt-BR");
}

/** R$ curto para eixo e cartão: "R$ 1,2 mi", "R$ 850 mil", "R$ 420". */
export function fmtBRLCurto(v: number): string {
  const abs = Math.abs(v);
  const sinal = v < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sinal}R$ ${(abs / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${sinal}R$ ${(abs / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return `${sinal}R$ ${abs.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}

export function fmtBRL(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/* ------------------------------------------------------- seletor período -- */

export function SeletorPeriodo<T extends number>({
  valor,
  opcoes,
  onChange,
  rotulo,
}: {
  valor: T;
  opcoes: { value: T; label: string }[];
  onChange: (v: T) => void;
  /** Nome do grupo para leitor de tela ("Período do panorama"). */
  rotulo: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className="inline-flex rounded-md border border-border bg-surface-1 p-0.5 shadow-xs"
    >
      {opcoes.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={valor === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-8 rounded px-3 text-xs font-medium transition-colors duration-fast",
            valor === o.value
              ? "bg-brand text-primary-foreground shadow-sm"
              : "text-foreground-muted hover:bg-muted hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ sparkline -- */

/**
 * Linha mínima com área em degradê — o "desenho da tendência" ao lado do
 * número, como nos cartões do IAnalisys. SVG puro: não precisa de eixo nem
 * de tooltip, e recharts para 30 pontos num cartão é peso à toa.
 */
export function Sparkline({
  valores,
  cor = GRAFICO.principal,
  className,
}: {
  valores: number[];
  cor?: string;
  className?: string;
}) {
  const id = React.useId();
  if (valores.length < 2) return null;
  const W = 120;
  const H = 36;
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const faixa = max - min || 1;
  const pts = valores.map((v, i) => [
    (i / (valores.length - 1)) * W,
    H - 3 - ((v - min) / faixa) * (H - 6),
  ]);
  const linha = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${linha} L${W},${H} L0,${H} Z`;
  const [ux, uy] = pts[pts.length - 1];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className={cn("h-9 w-full overflow-visible", className)}
      style={{ color: cor }}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={linha} fill="none" stroke="currentColor" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
      <circle cx={ux} cy={uy} r={2.5} fill="currentColor" />
    </svg>
  );
}

/* --------------------------------------------------- cartão de tendência -- */

export interface Variacao {
  atual: number | null | undefined;
  anterior: number | null | undefined;
  /** Cair é bom (tempo médio, atrasos). */
  menorMelhor?: boolean;
}

function VariacaoPill({ atual, anterior, menorMelhor }: Variacao) {
  if (atual == null || anterior == null) return null;
  if (atual === anterior) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-foreground-subtle">
        <Minus className="h-3 w-3" aria-hidden="true" />
        igual ao período anterior
      </span>
    );
  }
  const subiu = atual > anterior;
  const bom = subiu !== !!menorMelhor;
  const pct = anterior === 0 ? null : Math.round(((atual - anterior) / Math.abs(anterior)) * 100);
  const Icone = subiu ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-medium tabular-nums",
        bom ? "bg-success-soft text-success-soft-foreground" : "bg-danger-soft text-danger-soft-foreground",
      )}
      title={`Período anterior: ${fmtNum(anterior)}`}
    >
      <Icone className="h-3 w-3" aria-hidden="true" />
      {pct === null ? "novo" : `${pct > 0 ? "+" : ""}${pct}%`}
    </span>
  );
}

/**
 * O número, para onde ele vai e como chegou até aqui: rótulo, valor grande,
 * variação contra o período anterior e um desenho (sparkline, barra ou
 * faixa). O cartão inteiro é o link para a tela que prova o número.
 *
 * Sem `href` (SI-82: etapa do pagamento a que a pessoa não tem acesso) ele
 * vira uma caixa estática, sem o "Ver detalhe" — prometer detalhe que leva a
 * um 403 é pior que não oferecer.
 */
export function CartaoTendencia({
  rotulo,
  valor,
  icone: Icone,
  href,
  variacao,
  dica,
  desenho,
  carregando,
  aoAbrir,
  alinhar,
  rotuloAcao = "Ver detalhe",
  grande = false,
}: {
  rotulo: string;
  valor: React.ReactNode;
  icone: LucideIcon;
  href?: string;
  /** SI-84: abre o drill-down (os itens por trás do número) em vez de
   *  navegar. Tem precedência sobre `href`. */
  aoAbrir?: () => void;
  variacao?: Variacao;
  dica?: React.ReactNode;
  desenho?: React.ReactNode;
  carregando?: boolean;
  /** Dentro de uma grade: rótulo, número e rodapé ficam na mesma altura em
   *  todos os cartões da linha (subgrid), mesmo com rótulo de duas linhas. */
  alinhar?: boolean;
  /** O texto do convite ao detalhe (SI-105: "Ver detalhes"). */
  rotuloAcao?: string;
  /** SI-105: os cards do topo da Visão geral da Despesa — número maior,
   *  mais respiro e o convite escrito por extenso (o Ramom pediu o "Ver
   *  detalhes" à mostra), no mesmo desenho do SI-110. */
  grande?: boolean;
}) {
  const conteudo = (
    <>
      {/* Mesma anatomia do KpiCard (a do IAnalisys): ícone sem caixa na linha
          do rótulo, número embaixo e rodapé com `mt-auto`, alinhado entre os
          cards da linha. */}
      <div className="flex items-start gap-2">
        <Icone className="h-5 w-5 shrink-0 text-brand dark:text-brand-light" strokeWidth={1.75} aria-hidden="true" />
        <span className={cn(
            "min-w-0 flex-1 pt-0.5 font-semibold uppercase leading-tight tracking-wider text-foreground-muted",
            grande ? "text-xs" : "text-[11px]",
          )}>
          {rotulo}
        </span>
      </div>
      {carregando ? (
        <div className="mt-3 h-[4.5rem] animate-pulse rounded bg-muted motion-reduce:animate-none" aria-hidden="true" />
      ) : (
        <div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span
              className={cn(
                "font-display font-bold leading-none tabular-nums tracking-tight text-foreground",
                grande ? "text-[34px]" : "text-[28px]",
              )}
            >
              {valor}
            </span>
            {variacao && <VariacaoPill {...variacao} />}
          </div>
          {desenho && <div className="mt-3">{desenho}</div>}
        </div>
      )}
      {((dica && !carregando) || href || aoAbrir) && (
        <div className={cn("mt-auto pt-4", alinhar && "mt-0")}>
          <div className="flex items-end gap-2 border-t border-border pt-2.5">
            <span className="min-w-0 flex-1 text-xs leading-snug text-foreground-muted">{!carregando && dica}</span>
            {(href || aoAbrir) &&
              (grande ? <SinalClique>{rotuloAcao}</SinalClique> : <SinalClique soIcone>{rotuloAcao}</SinalClique>)}
          </div>
        </div>
      )}
    </>
  );
  const caixa = cn(
    "flex h-full min-w-0 flex-col rounded-card border border-border bg-surface-1 shadow-card",
    grande ? "p-5" : "p-4",
    alinhar && "row-span-3 grid grid-cols-[minmax(0,1fr)] grid-rows-subgrid gap-y-0",
  );
  const clicavel = cn(
    "group",
    caixa,
    "transition-[box-shadow,border-color,transform] duration-fast ease-out",
    "hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-card-hover",
    "motion-reduce:transition-none motion-reduce:hover:translate-y-0",
  );
  if (aoAbrir) {
    return (
      <button
        type="button"
        onClick={aoAbrir}
        aria-haspopup="dialog"
        className={cn(
          clicavel,
          "text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        {conteudo}
      </button>
    );
  }
  if (!href) return <div className={caixa}>{conteudo}</div>;
  return (
    <Link href={href} className={clicavel}>
      {conteudo}
    </Link>
  );
}

/* ----------------------------------------------------- moldura de gráfico -- */

/** O "nada no período" de todo quadro: centrado no espaço que o gráfico
 *  ocuparia, para quadros vazios lado a lado ficarem na mesma altura. */
export function Vazio({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
      <Inbox className="h-6 w-6 text-foreground-subtle" strokeWidth={1.5} aria-hidden="true" />
      <p className="max-w-[16rem] text-sm text-foreground-muted">{children}</p>
    </div>
  );
}

/**
 * O cartão de cada gráfico. O título é a PERGUNTA que o gráfico responde
 * ("Quantos processos entraram?") — o padrão das telas que o Heitor gostou no
 * IAnalisys —, e a resposta curta vem na linha de baixo.
 */
export function QuadroGrafico({
  pergunta,
  resposta,
  acao,
  sinal,
  alinhar,
  children,
  className,
}: {
  pergunta: string;
  resposta?: React.ReactNode;
  acao?: { href: string; label: string };
  /** `<SinalClique discreto>` dizendo o que o clique no gráfico faz (SI-110). Só em gráfico clicável. */
  sinal?: React.ReactNode;
  /** Dentro de uma grade: o cabeçalho tem a mesma altura em todos os quadros
   *  da linha (subgrid), e as divisórias ficam alinhadas mesmo quando uma
   *  resposta é mais longa. Só use com a grade como pai direto. */
  alinhar?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={pergunta}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface-1 shadow-card",
        alinhar && "row-span-2 grid grid-cols-[minmax(0,1fr)] grid-rows-subgrid gap-y-0",
        className,
      )}
    >
      {/* Cabeçalho do SectionCard do IAnalisys: pergunta e ação dividem só a
          primeira linha; a resposta usa a largura inteira embaixo (ao lado da
          ação ela virava uma coluna estreita de cinco linhas). */}
      <header className="border-b border-border px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-display text-sm font-semibold leading-snug text-foreground">{pergunta}</h3>
          {acao && (
            <Link
              href={acao.href}
              className="-mr-1.5 -mt-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground"
            >
              {acao.label}
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
        {resposta && <p className="mt-1 text-xs leading-relaxed text-foreground-muted">{resposta}</p>}
        {sinal && <div className="mt-1.5 flex">{sinal}</div>}
      </header>
      <div className="flex flex-1 flex-col px-5 py-4">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------- lista de barras -- */

/**
 * Ranking em barras horizontais: rótulo, barra proporcional ao maior e o
 * valor à direita. Lê-se de cima para baixo como uma lista — mais fácil que
 * pizza com seis fatias. Passar o mouse destaca a linha e mostra a fatia do
 * total.
 */
export function ListaDeBarras({
  itens,
  formato = fmtNum,
  cor = GRAFICO.principal,
  vazio = "Nada no período.",
}: {
  itens: { rotulo: string; valor: number; href?: string }[];
  formato?: (v: number) => string;
  cor?: string;
  vazio?: string;
}) {
  if (itens.length === 0) return <Vazio>{vazio}</Vazio>;
  const max = Math.max(...itens.map((i) => i.valor)) || 1;
  const total = itens.reduce((s, i) => s + i.valor, 0) || 1;
  return (
    <ol className="space-y-1">
      {itens.map((i) => {
        const pct = Math.round((i.valor / total) * 100);
        const conteudo = (
          <>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-foreground" title={i.rotulo}>
                {i.rotulo}
              </span>
              <span className="shrink-0 tabular-nums text-foreground">
                {formato(i.valor)}
                <span className="ml-1.5 text-xs text-foreground-subtle">{pct}%</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-[width] duration-slow ease-out-expo motion-reduce:transition-none"
                style={{ width: `${Math.max(2, (i.valor / max) * 100)}%`, backgroundColor: cor }}
              />
            </div>
          </>
        );
        return (
          <li key={i.rotulo}>
            {i.href ? (
              <Link href={i.href} className="-mx-2 block rounded-md px-2 py-1.5 transition-colors duration-fast hover:bg-muted">
                {conteudo}
              </Link>
            ) : (
              <div className="-mx-2 rounded-md px-2 py-1.5 transition-colors duration-fast hover:bg-muted">{conteudo}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------- barra em faixa -- */

export interface Segmento {
  rotulo: string;
  valor: number;
  /** `hsl(var(--token))` — status semântico ou série do chart-theme. */
  cor: string;
  href?: string;
}

/**
 * Uma faixa dividida pelo peso de cada parte (a frota agora: disponível, em
 * uso, em manutenção…), com a legenda embaixo. Passar o mouse numa parte —
 * na faixa ou na legenda — destaca as duas.
 */
export function BarraSegmentada({ segmentos, unidade }: { segmentos: Segmento[]; unidade: [string, string] }) {
  const [ativo, setAtivo] = React.useState<string | null>(null);
  const total = segmentos.reduce((s, x) => s + x.valor, 0);
  if (total === 0) return <p className="py-4 text-center text-sm text-foreground-muted">Nada cadastrado ainda.</p>;
  const nome = (n: number) => (n === 1 ? unidade[0] : unidade[1]);
  return (
    <div className="space-y-3">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" onMouseLeave={() => setAtivo(null)}>
        {segmentos
          .filter((s) => s.valor > 0)
          .map((s) => (
            <div
              key={s.rotulo}
              title={`${s.rotulo}: ${s.valor} ${nome(s.valor)}`}
              onMouseEnter={() => setAtivo(s.rotulo)}
              className={cn(
                "h-full transition-opacity duration-fast first:rounded-l-full last:rounded-r-full",
                ativo && ativo !== s.rotulo && "opacity-30",
              )}
              style={{ flexGrow: s.valor, backgroundColor: s.cor }}
            />
          ))}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-x-4 gap-y-1">
        {segmentos.map((s) => {
          const linha = (
            <>
              <span className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.cor }} aria-hidden="true" />
                <span className="truncate">{s.rotulo}</span>
              </span>
              <span className="flex items-center gap-1.5 text-sm font-semibold tabular-nums text-foreground">
                {s.valor}
                {s.href && s.valor > 0 && <SetaClique />}
              </span>
            </>
          );
          const classe = cn(
            "-mx-1.5 flex items-center justify-between gap-2 rounded px-1.5 py-1 transition-[background-color,opacity] duration-fast",
            ativo && ativo !== s.rotulo && "opacity-40",
            ativo === s.rotulo && "bg-muted",
          );
          return (
            <li key={s.rotulo} onMouseEnter={() => setAtivo(s.rotulo)} onMouseLeave={() => setAtivo(null)}>
              {s.href && s.valor > 0 ? (
                <Link href={s.href} className={cn(classe, "group hover:bg-muted")}>
                  {linha}
                </Link>
              ) : (
                <div className={classe}>{linha}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* --------------------------------------------------------- tooltip tema -- */

/** Caixa do tooltip do recharts nas cores do tema (a padrão é branca fixa). */
export function DicaGrafico({
  titulo,
  linhas,
}: {
  titulo: string;
  linhas: { rotulo: string; valor: string; cor?: string }[];
}) {
  return (
    <div className="rounded-md border border-border bg-surface-3 px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-semibold text-foreground">{titulo}</p>
      {linhas.map((l) => (
        <p key={l.rotulo} className="flex items-center justify-between gap-4 text-foreground-muted">
          <span className="inline-flex items-center gap-1.5">
            {l.cor && <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: l.cor }} aria-hidden="true" />}
            {l.rotulo}
          </span>
          <span className="font-medium tabular-nums text-foreground">{l.valor}</span>
        </p>
      ))}
    </div>
  );
}
