/**
 * Atendimento (chamados de suporte) — rótulos e a captura da tela de onde o
 * chamado foi aberto. Regras no backend (`services/suporte.py`).
 */
import type { SuporteChamadoDetalhe, SuporteStatus, SuporteTipo } from "@/lib/api";
import { diaEmBrasilia, fmtData, hojeEmBrasilia, instanteDaApi } from "@/lib/datas";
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

/** Junta arquivos novos aos que já estão no envio, recusando os que o backend
 *  recusaria (extensão, tamanho, quantidade). Devolve o erro do primeiro. */
export function juntarArquivos(atuais: File[], novos: File[]): { arquivos: File[]; erro: string | null } {
  const aceitas = ACEITA_ANEXO.split(",");
  let erro: string | null = null;
  const ok = novos.filter((f) => {
    const ext = `.${(f.name.split(".").pop() ?? "").toLowerCase()}`;
    if (!aceitas.includes(ext)) {
      erro ??= `Tipo de arquivo não aceito: ${f.name}`;
      return false;
    }
    if (f.size > MAX_ANEXO_MB * 1024 * 1024) {
      erro ??= `${f.name} passa de ${MAX_ANEXO_MB} MB.`;
      return false;
    }
    return true;
  });
  const juntos = [...atuais, ...ok];
  if (juntos.length > MAX_ANEXOS) erro ??= `No máximo ${MAX_ANEXOS} arquivos por envio.`;
  return { arquivos: juntos.slice(0, MAX_ANEXOS), erro };
}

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

// ── conversa do chamado (gaveta) ─────────────────────────────────────────────

/** "Hoje", "Ontem" ou a data — o separador de dia da conversa. */
export function rotuloDia(v: string | null | undefined, agora: Date = new Date()): string {
  const dia = diaEmBrasilia(v);
  if (!dia) return "";
  const hoje = hojeEmBrasilia(agora);
  const ontem = hojeEmBrasilia(new Date(agora.getTime() - 86_400_000));
  if (dia === hoje) return "Hoje";
  if (dia === ontem) return "Ontem";
  return fmtData(v);
}

export function tempoDesde(v: string | null | undefined, agora: Date = new Date()): string {
  const d = instanteDaApi(v);
  if (!d) return "—";
  const min = Math.max(0, Math.floor((agora.getTime() - d.getTime()) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const dias = Math.floor(h / 24);
  return `há ${dias} dia${dias > 1 ? "s" : ""}`;
}

/** Enter envia; Shift+Enter quebra a linha; nada durante composição (acento). */
export function enterEnvia(e: { key: string; shiftKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing;
}

export function iniciais(nome: string | null | undefined): string {
  const partes = (nome ?? "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "?";
  const primeira = partes[0][0];
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : "";
  return (primeira + ultima).toUpperCase();
}

/** As três etapas da barra de andamento, na ordem. */
export const ETAPAS: SuporteStatus[] = ["aberto", "em_atendimento", "resolvido"];

/** De quem é a vez, dito para quem lê. */
export function resumoDaVez(c: Pick<SuporteChamadoDetalhe, "status" | "ultima_msg_lado" | "equipe" | "responsavel_nome">): string {
  if (c.status === "resolvido") return c.equipe ? "Resolvido" : "Resolvido — se não deu certo, responda";
  if (c.equipe) return c.ultima_msg_lado === "usuario" ? "Vez da equipe responder" : "Esperando o servidor";
  if (c.ultima_msg_lado === "equipe") return "A equipe respondeu — sua vez";
  return c.responsavel_nome ? `Com ${c.responsavel_nome}` : "Na fila da equipe";
}

/** Prints colados com Ctrl+V chegam sem nome: dá um. */
export function printsColados(itens: DataTransferItemList): File[] {
  return Array.from(itens)
    .filter((i) => i.type.startsWith("image/"))
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f)
    .map((f, i) => new File([f], `print-${i + 1}.${f.type.split("/")[1] || "png"}`, { type: f.type }));
}
