/**
 * Data e hora na tela — a regra única do sistema (SI-41).
 *
 * O banco grava instantes em UTC, em colunas `timestamp without time zone`, e
 * a API devolve esses valores SEM fuso (`2026-12-16T16:19:00`). Lido com
 * `new Date(v)`, o navegador entende hora local e mostra 3 horas a mais — e,
 * perto da meia-noite, o dia seguinte. Por isso nenhuma tela formata data da
 * API por conta própria: tudo passa por aqui.
 *
 * Três tipos de valor chegam da API, e a função certa depende deles:
 *
 * - **Instante** (`2026-12-16T16:19:00`, com ou sem fração): está em UTC. Sem
 *   sufixo de fuso, é tratado como UTC; com `Z` ou `±hh:mm`, vale o que diz.
 *   Mostrado sempre em hora de Brasília (`FUSO`), seja qual for o relógio de
 *   quem abre a tela.
 * - **Data civil** (`2026-12-16`): vencimento, prazo, data de referência. Não
 *   tem fuso nem hora; é mostrada como está, sem passar por conversão.
 * - **Hora local já convertida**: os Relatórios (SI-34) devolvem a hora de
 *   Brasília pronta, sem fuso. Esses valores NÃO passam por aqui — usam
 *   `fmtDataHora` de `lib/relatorios.ts`, que só reordena o texto. Converter de
 *   novo tiraria 3 horas.
 *
 * O caminho inverso também é daqui: o que a pessoa digita num
 * `<input type="datetime-local">` é hora de Brasília e vai para a API como
 * instante UTC (`paraApi`), senão o desvio aparece ao contrário.
 *
 * O fuso é fixo, como nos Relatórios (`relatorios_comum.FUSO_RELATORIO`):
 * todos os municípios atendidos hoje estão em America/Fortaleza.
 */

export const FUSO = "America/Fortaleza";

const SO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const TEM_FUSO = /(Z|[+-]\d{2}:?\d{2})$/i;

type Valor = string | Date | null | undefined;

/** Instante de um valor da API: sem fuso = UTC. Data civil vira meia-noite UTC
 * (use `fmtData`, que não converte, para mostrá-la). */
export function instanteDaApi(v: Valor): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const s = v.trim().replace(" ", "T");
  const iso = SO_DATA.test(s) ? `${s}T00:00:00Z` : TEM_FUSO.test(s) ? s : `${s}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

interface Partes {
  ano: string;
  mes: string;
  dia: string;
  hora: string;
  minuto: string;
  segundo: string;
}

const FORMATO_PARTES = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** Ano, mês, dia, hora… de um instante, no relógio de Brasília. */
export function partesEmBrasilia(d: Date): Partes {
  const p: Record<string, string> = {};
  for (const { type, value } of FORMATO_PARTES.formatToParts(d)) p[type] = value;
  return { ano: p.year, mes: p.month, dia: p.day, hora: p.hour, minuto: p.minute, segundo: p.second };
}

/** `YYYY-MM-DD` do dia em Brasília — para agrupar e comparar por dia. Data
 * civil volta como está. */
export function diaEmBrasilia(v: Valor): string | null {
  if (typeof v === "string" && SO_DATA.test(v.trim())) return v.trim();
  const d = instanteDaApi(v);
  if (!d) return null;
  const p = partesEmBrasilia(d);
  return `${p.ano}-${p.mes}-${p.dia}`;
}

/** Hoje, em Brasília (`YYYY-MM-DD`). */
export function hojeEmBrasilia(agora: Date = new Date()): string {
  return diaEmBrasilia(agora) as string;
}

/** `16/12/2026`. Data civil não é convertida; instante, sim. */
export function fmtData(v: Valor, vazio = "—"): string {
  const dia = diaEmBrasilia(v);
  if (!dia) return vazio;
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
}

/** `16/12/26`. */
export function fmtDataCurta(v: Valor, vazio = "—"): string {
  const dia = diaEmBrasilia(v);
  if (!dia) return vazio;
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a.slice(2)}`;
}

/** `13:19` (ou `13:19:05` com `segundos`). */
export function fmtHora(v: Valor, opts: { segundos?: boolean } = {}, vazio = "—"): string {
  const d = instanteDaApi(v);
  if (!d) return vazio;
  const p = partesEmBrasilia(d);
  return opts.segundos ? `${p.hora}:${p.minuto}:${p.segundo}` : `${p.hora}:${p.minuto}`;
}

/**
 * `16/12/2026 13:19`. Opções: `segundos`, `anoCurto` (`16/12/26 13:19`) e
 * `separador` (ex.: `" às "`).
 */
export function fmtDataHora(
  v: Valor,
  opts: { segundos?: boolean; anoCurto?: boolean; separador?: string } = {},
  vazio = "—",
): string {
  const d = instanteDaApi(v);
  if (!d) return vazio;
  const p = partesEmBrasilia(d);
  const ano = opts.anoCurto ? p.ano.slice(2) : p.ano;
  const hora = opts.segundos ? `${p.hora}:${p.minuto}:${p.segundo}` : `${p.hora}:${p.minuto}`;
  return `${p.dia}/${p.mes}/${ano}${opts.separador ?? " "}${hora}`;
}

/** Data por extenso no relógio de Brasília (ex.: `16 de dez.`), com as opções
 * do `Intl`. Para rótulos de gráfico e cabeçalhos de grupo. */
export function fmtDataIntl(v: Valor, opts: Intl.DateTimeFormatOptions, vazio = "—"): string {
  if (typeof v === "string" && SO_DATA.test(v.trim())) {
    // Data civil: formata o próprio dia, sem deixar o fuso mudá-lo.
    return new Date(`${v.trim()}T12:00:00Z`).toLocaleDateString("pt-BR", { ...opts, timeZone: "UTC" });
  }
  const d = instanteDaApi(v);
  if (!d) return vazio;
  return d.toLocaleString("pt-BR", { ...opts, timeZone: FUSO });
}

/**
 * Valor de `<input type="datetime-local">` (hora de Brasília, `2026-12-16T10:00`)
 * → instante para a API, em UTC e no formato que as colunas guardam
 * (`2026-12-16T13:00:00`, sem fuso).
 */
export function paraApi(local: string | null | undefined): string | null {
  if (!local) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(local.trim());
  if (!m) return null;
  const [, a, mes, d, h, min, s = "00"] = m;
  // Primeiro palpite: a hora digitada lida como UTC; a diferença para o que
  // Brasília mostra nesse instante é o fuso (sem horário de verão hoje, mas a
  // conta não depende disso).
  const palpite = Date.UTC(+a, +mes - 1, +d, +h, +min, +s);
  const p = partesEmBrasilia(new Date(palpite));
  const comoBrasilia = Date.UTC(+p.ano, +p.mes - 1, +p.dia, +p.hora, +p.minuto, +p.segundo);
  const utc = new Date(palpite + (palpite - comoBrasilia));
  return utc.toISOString().slice(0, 19);
}

/** Instante da API → valor para `<input type="datetime-local">`, em Brasília. */
export function paraInput(v: Valor): string {
  const d = instanteDaApi(v);
  if (!d) return "";
  const p = partesEmBrasilia(d);
  return `${p.ano}-${p.mes}-${p.dia}T${p.hora}:${p.minuto}`;
}
