/**
 * Atendimento (chamados de suporte) — rótulos e a captura da tela de onde o
 * chamado foi aberto. Regras no backend (`services/suporte.py`).
 */
import type { SuporteStatus, SuporteTipo } from "@/lib/api";
import { moduloDoPathname, nomeDoModulo } from "@/lib/modulos";

export const TIPO_ROTULO: Record<SuporteTipo, string> = {
  erro: "Erro / tela não funciona",
  duvida: "Dúvida",
  acesso: "Acesso e usuários",
  melhoria: "Sugestão de melhoria",
};

export const STATUS_ROTULO: Record<SuporteStatus, string> = {
  aberto: "Aberto",
  em_atendimento: "Em atendimento",
  resolvido: "Resolvido",
};

export const STATUS_INTENT: Record<SuporteStatus, "info" | "warning" | "success"> = {
  aberto: "info",
  em_atendimento: "warning",
  resolvido: "success",
};

/** Arquivos aceitos (o backend confere de novo pela extensão). */
export const ACEITA_ANEXO = ".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv,.xlsx";
export const MAX_ANEXOS = 5;
export const MAX_ANEXO_MB = 10;

export interface TelaCapturada {
  rotulo: string | null;
  rota: string | null;
  contexto: Record<string, string>;
}

/**
 * O que a tela sabe sozinha: módulo, título e endereço. Ninguém digita isso —
 * é o que deixa a equipe (e o Claude) achar a tela sem perguntar.
 */
export function capturarTela(pathname: string): TelaCapturada | null {
  if (typeof window === "undefined" || !pathname || pathname.startsWith("/suporte")) return null;
  const modulo = moduloDoPathname(pathname);
  // "Caixas de trabalho — Aprimora" → "Caixas de trabalho": o sufixo é o produto.
  const titulo = (document.title || "").split(/\s[|—–-]\s/)[0].trim();
  const partes = [modulo ? nomeDoModulo(modulo) : null, titulo || null].filter(Boolean);
  const contexto: Record<string, string> = {
    url: window.location.href,
    rota: pathname,
    navegador: navigator.userAgent.slice(0, 300),
  };
  if (titulo) contexto.titulo = titulo;
  if (modulo) contexto.modulo = modulo;
  const build = process.env.NEXT_PUBLIC_BUILD_ID;
  if (build) contexto.build = build;
  return { rotulo: partes.length ? partes.join(" › ") : null, rota: pathname, contexto };
}

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
