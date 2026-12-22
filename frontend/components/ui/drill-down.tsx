"use client";

import { AlertTriangle, ArrowRight, CheckCircle2, ListX, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonRow, TBody, TD, TH, THead, TR, TRLink, Table } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/**
 * Drill-down — o que está por trás de um número (SI-84).
 *
 * Clicar num valor consolidado de cartão ou gráfico ("R$ 206 mil para
 * autorizar — 4 despesas") abre um modal com cada item que forma o número, e
 * cada item leva à própria tela. Serve a todos os módulos: Despesa, Protocolo,
 * Frota, Transporte. O que é fixo é a LINHA DE RACIOCÍNIO, sempre nesta ordem:
 *
 *   1. Título        — o que é a lista ("Despesas a autorizar").
 *   2. Resumo        — o número que a pessoa clicou e a quantidade de itens.
 *   3. Conferência   — o número do cartão × o que a lista soma (Confere / Não
 *                      confere). Se não bate, é defeito, e aparece em vermelho.
 *   4. Indicadores   — opcional: 2 a 4 números de contexto (urgentes, mais
 *                      antigo, média…), cada módulo escolhe os seus.
 *   5. Corpo         — a tabela padrão (item → link, valor à direita, Total)
 *                      ou um corpo próprio do módulo (linha do tempo, mapa…).
 *   6. Rodapé        — o caminho para a tela completa e Fechar.
 *
 * Como usar: o `DrillDown` monta tudo com as props; o que um módulo precisar
 * diferente entra pelos encaixes (`indicadores`, `antesDoCorpo`, `corpo`,
 * `acoes`) sem copiar o componente. Quem precisar de um arranjo que o
 * `DrillDown` não prevê monta o seu com as peças exportadas
 * (`DrillConferencia`, `DrillIndicadores`, `DrillTabela`) dentro de um
 * `Dialog`, e a linha de raciocínio continua a mesma. O estado de "qual número
 * foi clicado" fica em `useDrillDown`. Regras em `docs/design-system.md`
 * (§Drill-down).
 *
 * Referências: esqueleto do rascunho do Ramom (tabela "X, por Y", nome em
 * cima e detalhe embaixo, valor à direita, linha de Total) e o drill da
 * IAnalisys (barra "card de origem × somado no detalhe", mini-indicadores).
 *
 * Fecha com Esc, com o X e com clique fora; o foco fica preso no modal e
 * volta ao cartão ao fechar (tudo do `Dialog`).
 */

/* ------------------------------------------------------------- formatos -- */

/** Formatos prontos para valores de drill-down. O formato tem de ser o MESMO
 *  em que o cartão mostrou o número, senão a conferência fala outra língua. */
export const FORMATOS_DRILL = {
  moeda: (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
  numero: (v: number) => v.toLocaleString("pt-BR"),
  dias: (v: number) => `${v.toLocaleString("pt-BR")} ${Math.abs(v) === 1 ? "dia" : "dias"}`,
  km: (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`,
} satisfies Record<string, (v: number) => string>;

/** Diferença abaixo de meio centavo é arredondamento, não divergência. */
const TOLERANCIA_VALOR = 0.005;

export type Unidade = [singular: string, plural: string];

export function contarItens(n: number, [um, varios]: Unidade) {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;
}

/* -------------------------------------------------------------- estado -- */

/**
 * Qual número foi clicado. Um modal só atende vários números da mesma tela:
 * cada barra do gráfico chama `abrir({ etapa })` e o modal lê `pedido`.
 *
 *   const drill = useDrillDown<{ etapa: string }>();
 *   <Bar className="barra-clicavel" onClick={(b) => drill.abrir({ etapa: b.chave })} />
 *   <DrillDown aberto={drill.aberto} onFechar={drill.fechar} … />
 */
export function useDrillDown<P = true>() {
  const [pedido, setPedido] = useState<P | null>(null);
  const abrir = useCallback((p: P) => setPedido(() => p), []);
  const fechar = useCallback(() => setPedido(null), []);
  return { aberto: pedido !== null, pedido, abrir, fechar };
}

/* ---------------------------------------------------------- conferência -- */

export interface ConferenciaDrillDown {
  /** O número que a pessoa clicou, como o cartão mostrou. */
  valorNoCartao: number;
  /** O que o cartão conta: a quantidade de itens ou a soma dos valores. */
  medida: "quantidade" | "valor";
  /** De onde veio o número, para a frase da conferência ("o cartão", "o
   *  gráfico"). Padrão: "o cartão". */
  origem?: string;
}

export function DrillConferencia({
  conferencia,
  quantidade,
  soma,
  unidade,
  formatarValor = FORMATOS_DRILL.moeda,
}: {
  conferencia: ConferenciaDrillDown;
  quantidade: number;
  /** Soma dos valores da lista (só conta com `medida: "valor"`). */
  soma: number;
  unidade: Unidade;
  formatarValor?: (v: number) => string;
}) {
  const porValor = conferencia.medida === "valor";
  const origem = conferencia.origem ?? "o cartão";
  const naLista = porValor ? soma : quantidade;
  const confere = porValor
    ? Math.abs(naLista - conferencia.valorNoCartao) < TOLERANCIA_VALOR
    : naLista === conferencia.valorNoCartao;
  const fmt = (v: number) => (porValor ? formatarValor(v) : contarItens(v, unidade));
  return (
    <p
      role="status"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        confere
          ? "bg-success-soft text-success-soft-foreground"
          : "bg-danger-soft text-danger-soft-foreground",
      )}
    >
      {confere ? (
        <>
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Confere com {origem}
        </>
      ) : (
        <>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Não confere: {origem} mostra {fmt(conferencia.valorNoCartao)}, a lista soma {fmt(naLista)}
        </>
      )}
    </p>
  );
}

/* ---------------------------------------------------------- indicadores -- */

export interface DrillIndicador {
  rotulo: string;
  valor: ReactNode;
  /** Uma linha de explicação embaixo do valor. */
  detalhe?: ReactNode;
  icone?: LucideIcon;
  /** Cor do ícone. Vermelho/âmbar só para alerta, como nos Badges. */
  intent?: "neutral" | "success" | "warning" | "danger";
}

const TOM: Record<NonNullable<DrillIndicador["intent"]>, string> = {
  neutral: "bg-muted text-muted-foreground",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  danger: "bg-danger-soft text-danger-soft-foreground",
};

/** 2 a 4 números de contexto entre o resumo e o corpo (o `DrillStats` da
 *  IAnalisys). Mais que 4 vira tabela, não faixa. */
export function DrillIndicadores({ indicadores }: { indicadores: DrillIndicador[] }) {
  if (!indicadores.length) return null;
  return (
    <ul
      aria-label="Indicadores"
      className={cn(
        "grid grid-cols-2 gap-2",
        indicadores.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2",
        indicadores.length >= 4 && "lg:grid-cols-4",
      )}
    >
      {indicadores.map(({ rotulo, valor, detalhe, icone: Icone, intent = "neutral" }) => (
        <li key={rotulo} className="flex items-start gap-2.5 rounded-card border border-border bg-surface-1 px-3 py-2.5">
          {Icone && (
            <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md", TOM[intent])}>
              <Icone className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          )}
          <span className="min-w-0">
            <span className="block text-xs font-medium uppercase tracking-wide text-foreground-subtle">{rotulo}</span>
            <span className="block truncate text-lg font-semibold tabular-nums text-foreground">{valor}</span>
            {detalhe && <span className="block truncate text-xs text-foreground-muted">{detalhe}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------------------------------------- tabela -- */

export interface ColunaDrillDown<T> {
  titulo: string;
  celula: (item: T) => ReactNode;
  alinhar?: "esquerda" | "direita";
  className?: string;
}

export interface DrillTabelaProps<T> {
  /** `undefined` = carregando (linhas-esqueleto). */
  itens: T[] | undefined;
  colunas: ColunaDrillDown<T>[];
  chave: (item: T) => string | number;
  /** Para onde cada item leva. A linha inteira vira link e a 1ª coluna é o
   *  `<a>` (Ctrl+clique abre em outra aba). */
  hrefItem?: (item: T) => string | null | undefined;
  /** Alternativa ao link: o item abre outra coisa (um drill mais fundo, um
   *  painel). A linha fica clicável por mouse e teclado. */
  aoAbrirItem?: (item: T) => void;
  /** Valor de cada item, somado na linha de Total. */
  valorItem?: (item: T) => number;
  unidade: Unidade;
  formatarValor?: (v: number) => string;
  /** Sem a linha de Total (lista que não soma, ex.: ocorrências). */
  semTotal?: boolean;
}

export function DrillTabela<T>({
  itens,
  colunas,
  chave,
  hrefItem,
  aoAbrirItem,
  valorItem,
  unidade,
  formatarValor = FORMATOS_DRILL.moeda,
  semTotal = false,
}: DrillTabelaProps<T>) {
  const esperando = itens === undefined;
  const lista = itens ?? [];
  const soma = valorItem ? lista.reduce((s, i) => s + valorItem(i), 0) : 0;
  const nCols = colunas.length;

  const celulas = (item: T, href?: string) =>
    colunas.map((c, i) => (
      <TD key={c.titulo} className={cn(c.alinhar === "direita" && "text-right tabular-nums", c.className)}>
        {i === 0 && href ? (
          <Link
            href={href}
            className="block rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {c.celula(item)}
          </Link>
        ) : (
          c.celula(item)
        )}
      </TD>
    ));

  return (
    <Table variant="flat">
      <THead>
        <tr>
          {colunas.map((c) => (
            <TH key={c.titulo} className={cn(c.alinhar === "direita" && "text-right")}>
              {c.titulo}
            </TH>
          ))}
        </tr>
      </THead>
      <TBody>
        {esperando
          ? Array.from({ length: 3 }, (_, i) => <SkeletonRow key={i} cols={nCols} />)
          : lista.map((item) => {
              // Sem href (ex.: aporte, que não tem despesa), a linha não é link.
              const href = hrefItem?.(item);
              if (href) {
                return (
                  <TRLink key={chave(item)} href={href}>
                    {celulas(item, href)}
                  </TRLink>
                );
              }
              return (
                <TR key={chave(item)} onClickRow={aoAbrirItem ? () => aoAbrirItem(item) : undefined}>
                  {celulas(item)}
                </TR>
              );
            })}
      </TBody>
      {!esperando && !semTotal && (
        <tfoot className="border-t-2 border-border font-semibold">
          <tr>
            <TD colSpan={valorItem && nCols > 1 ? nCols - 1 : nCols}>Total · {contarItens(lista.length, unidade)}</TD>
            {valorItem && nCols > 1 && (
              <TD className="text-right tabular-nums" data-testid="drill-total">
                {formatarValor(soma)}
              </TD>
            )}
          </tr>
        </tfoot>
      )}
    </Table>
  );
}

/* --------------------------------------------------------------- padrão -- */

export interface DrillDownProps<T> {
  aberto: boolean;
  onFechar: () => void;
  /** 1. O que a lista é: "Despesas a autorizar". */
  titulo: string;
  /** De onde vêm os itens, em uma frase. */
  descricao?: string;
  /** `undefined` enquanto carrega. */
  itens: T[] | undefined;
  carregando?: boolean;
  /** Mensagem de erro ao carregar; troca o corpo pela mensagem. */
  erro?: string | null;
  chave: (item: T) => string | number;
  /** Para onde cada item leva (ver `DrillTabela`). */
  hrefItem?: (item: T) => string | null | undefined;
  aoAbrirItem?: (item: T) => void;
  colunas: ColunaDrillDown<T>[];
  /** Valor de cada item: dá o valor grande do resumo e o Total. */
  valorItem?: (item: T) => number;
  /** ["despesa", "despesas"] */
  unidade: Unidade;
  /** 2. Complemento do resumo ("2 urgentes"); `null` = nada. */
  destaque?: (itens: T[]) => string | null;
  /** 3. O número do cartão, para conferir com a lista. */
  conferencia?: ConferenciaDrillDown;
  /** 4. Números de contexto do módulo, calculados sobre a lista. */
  indicadores?: (itens: T[]) => DrillIndicador[];
  /** Entre o resumo e o corpo: filtros, abas, um gráfico pequeno. */
  antesDoCorpo?: ReactNode;
  /** 5. Corpo próprio no lugar da tabela padrão (linha do tempo, mapa…). */
  corpo?: (itens: T[]) => ReactNode;
  /** 6. A tela com a lista completa (filtros, ações em lote). */
  verTudo?: { href: string; rotulo: string };
  /** Ações extras do rodapé (exportar, enviar), antes de Fechar. */
  acoes?: ReactNode;
  formatarValor?: (v: number) => string;
  tamanho?: "md" | "lg" | "xl";
  semTotal?: boolean;
}

export function DrillDown<T>({
  aberto,
  onFechar,
  titulo,
  descricao,
  itens,
  carregando = false,
  erro = null,
  chave,
  hrefItem,
  aoAbrirItem,
  colunas,
  valorItem,
  unidade,
  destaque,
  conferencia,
  indicadores,
  antesDoCorpo,
  corpo,
  verTudo,
  acoes,
  formatarValor = FORMATOS_DRILL.moeda,
  tamanho = "lg",
  semTotal,
}: DrillDownProps<T>) {
  const esperando = carregando || itens === undefined;
  const lista = itens ?? [];
  const quantidade = lista.length;
  const soma = valorItem ? lista.reduce((s, i) => s + valorItem(i), 0) : 0;
  const extra = !esperando && destaque ? destaque(lista) : null;
  const contexto = !esperando && indicadores ? indicadores(lista) : [];

  return (
    <Dialog
      open={aberto}
      onClose={onFechar}
      title={titulo}
      description={descricao}
      size={tamanho}
      footer={
        <>
          {verTudo && (
            <Button asChild variant="secondary" className="mr-auto">
              <Link href={verTudo.href}>
                {verTudo.rotulo}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          )}
          {acoes}
          <Button variant="ghost" onClick={onFechar}>
            Fechar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!erro && (
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            {esperando ? (
              <div className="h-12 w-56 animate-pulse rounded bg-surface-3" aria-hidden="true" />
            ) : (
              <div className="min-w-0">
                {valorItem && (
                  <p
                    className="font-display text-3xl font-semibold tabular-nums text-foreground"
                    data-testid="drill-valor"
                  >
                    {formatarValor(soma)}
                  </p>
                )}
                <p className="text-sm text-foreground-muted" data-testid="drill-quantidade">
                  {contarItens(quantidade, unidade)}
                  {extra ? ` · ${extra}` : ""}
                </p>
              </div>
            )}
            {conferencia && !esperando && (
              <DrillConferencia
                conferencia={conferencia}
                quantidade={quantidade}
                soma={soma}
                unidade={unidade}
                formatarValor={formatarValor}
              />
            )}
          </div>
        )}

        {!erro && <DrillIndicadores indicadores={contexto} />}
        {!erro && antesDoCorpo}

        {erro ? (
          <EmptyState icon={AlertTriangle} title="Não deu para carregar a lista" description={erro} />
        ) : !esperando && quantidade === 0 ? (
          <EmptyState icon={ListX} title="Nenhum item por trás deste número" />
        ) : corpo && !esperando ? (
          corpo(lista)
        ) : (
          <DrillTabela
            itens={esperando ? undefined : lista}
            colunas={colunas}
            chave={chave}
            hrefItem={hrefItem}
            aoAbrirItem={aoAbrirItem}
            valorItem={valorItem}
            unidade={unidade}
            formatarValor={formatarValor}
            semTotal={semTotal}
          />
        )}
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------ gatilhos -- */

/**
 * Qual item dos DADOS a barra clicada representa. O segundo argumento do
 * `onClick` do recharts é a posição entre as barras DESENHADAS, e barra de
 * valor zero não é desenhada: com só "8 a 15 dias" preenchida, ela chegava
 * como 0 e abria "Até 3 dias" (SI-85). O `payload` é o próprio item dos dados.
 */
export function indiceDaBarra<T>(dados: T[], barra: { payload?: unknown; originalDataIndex?: number }): number {
  const i = dados.indexOf(barra.payload as T);
  return i >= 0 ? i : (barra.originalDataIndex ?? -1);
}

/** Trecho de frase que abre o drill-down do número que ele cita (SI-85):
 *  "7 despesas aguardam há mais de 7 dias" abre essas 7. Mesmo peso do
 *  `<strong>` que substitui, sublinhado para dizer que é clicável. */
export function DrillBotaoNaFrase({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className="rounded font-semibold text-foreground underline decoration-brand decoration-dotted decoration-2 underline-offset-2 hover:decoration-solid dark:decoration-brand-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** Botões escondidos até receberem foco: a barra do recharts não recebe foco,
 *  e é por eles que o drill-down de um gráfico abre pelo teclado. Ficam fora
 *  da vista para não repetir o gráfico em texto. */
export function DrillAtalhos({ rotulo, itens }: { rotulo: string; itens: { nome: string; abrir: () => void }[] }) {
  return (
    <ul aria-label={rotulo} className="sr-only focus-within:not-sr-only focus-within:mt-2 focus-within:flex focus-within:flex-wrap focus-within:gap-1">
      {itens.map((i) => (
        <li key={i.nome}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={i.abrir}
            className="rounded border border-border px-2 py-0.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {i.nome}
          </button>
        </li>
      ))}
    </ul>
  );
}

