/**
 * Formatação e regras de arquivo do portal do cidadão. Ficam juntas porque
 * só o portal as usa e porque as telas de abrir pedido e de responder
 * complementação precisam anunciar o MESMO limite.
 */

import { fmtData, fmtDataHora } from "@/lib/datas";

/** Data `dd/mm/aaaa`. Data pura (`2026-05-01`) sai como está; instante da
 *  API (UTC, sem fuso) sai no dia de Brasília (SI-41, `lib/datas.ts`). Valor
 *  que não é data volta como veio. */
export function fmtDia(v: string | null | undefined): string {
  if (!v) return "—";
  return fmtData(v, "") || v;
}

/** Data e hora `dd/mm/aaaa às 14:30`, sem segundos, em hora de Brasília. */
export function fmtDiaHora(v: string | null | undefined): string {
  if (!v) return "—";
  return fmtDataHora(v, { separador: " às " }, "") || v;
}

// Tem de espelhar `max_upload_size_mb` do backend (app/config.py, hoje 20 e
// também no MAX_UPLOAD_SIZE_MB do compose). Anunciava 25: o portal aceitava um
// arquivo de 22 MB, subia tudo e só então o servidor recusava com "Arquivo
// excede 20 MB". Ao mudar o limite no backend, mudar aqui junto.
export const MAX_UPLOAD_MB = 20;
export const EXTENSOES_PERMITIDAS = [
  "pdf", "png", "jpg", "jpeg", "gif", "webp",
  "doc", "docx", "xls", "xlsx", "odt", "ods",
];
/** O mesmo, em palavras de quem não sabe o que é extensão. */
export const FORMATOS_EM_PALAVRAS = "PDF, foto (JPG ou PNG) ou documento do Word/Excel";

export function extensaoDe(nome: string): string {
  const i = nome.lastIndexOf(".");
  return i >= 0 ? nome.slice(i + 1).toLowerCase() : "";
}

/** Motivo pelo qual o arquivo não pode subir, ou `null` se pode. */
export function problemaDoArquivo(f: File): string | null {
  const ext = extensaoDe(f.name);
  if (!EXTENSOES_PERMITIDAS.includes(ext)) {
    return `Arquivos .${ext || "sem extensão"} não são aceitos. Envie ${FORMATOS_EM_PALAVRAS}.`;
  }
  if (f.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `O arquivo excede ${MAX_UPLOAD_MB} MB, o limite. Escolha um arquivo menor ou tire a foto com menos qualidade.`;
  }
  return null;
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}
