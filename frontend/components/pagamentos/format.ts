// Helpers de formatação compartilhados pelas telas de Pagamentos (BRL/pt-BR).
// Datas passam por `lib/datas.ts` (SI-41): a API devolve instantes em UTC sem fuso.

import * as datas from "@/lib/datas";

export function fmtMoeda(v: string | number): string {
  const n = typeof v === "string" ? Number(v) : v;
  if (Number.isNaN(n)) return String(v);
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/**
 * dd/mm/yyyy — usado em vencimentos e datas de referência. Recebe tanto data
 * civil (`2026-12-16`, mostrada como está) quanto instante da API (UTC, sem
 * fuso: mostrado no dia de Brasília). Ver `lib/datas.ts` (SI-41).
 */
export function fmtData(v: string | null | undefined): string {
  if (!v) return "—";
  const s = datas.fmtData(v, "");
  return s || v;
}

/** dd/mm/aa — usado em metadados discretos (ex.: "aprovado por X em dd/mm/aa"). */
export function fmtDataCurta(v: string | null | undefined): string {
  if (!v) return "—";
  const s = datas.fmtDataCurta(v, "");
  return s || v;
}

/** dd/mm/aa hh:mm de um instante da API, em hora de Brasília. */
export function fmtDataHora(iso: string): string {
  return datas.fmtDataHora(iso, { anoCurto: true }, "") || iso;
}

/** Meia-noite local do dia de hoje em Brasília — base para os agrupamentos de
 *  urgência da Tesouraria. Compare com `parseDataLocal`, que usa a mesma base. */
export function hojeSemHora(): Date {
  return new Date(`${datas.hojeEmBrasilia()}T00:00:00`);
}

/** Data civil → meia-noite local (mesma base de `hojeSemHora`); instante da
 *  API → o instante certo (sem fuso = UTC). */
export function parseDataLocal(v: string): Date {
  if (v.length <= 10) return new Date(`${v}T00:00:00`);
  return datas.instanteDaApi(v) ?? new Date(Number.NaN);
}

/** Tamanho de arquivo legível (KB/MB) — usado na lista de documentos do débito (F2). */
export function fmtTamanho(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** Competência "aaaa-mm" como "mm/aaaa" — o formato que o servidor público lê. */
export function fmtCompetencia(v: string | null | undefined): string {
  if (!v) return "—";
  const m = /^(\d{4})-(\d{2})/.exec(v);
  return m ? `${m[2]}/${m[1]}` : v;
}
