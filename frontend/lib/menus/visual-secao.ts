import {
  Bus,
  Cog,
  FileText,
  Inbox,
  Landmark,
  LayoutGrid,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type React from "react";

/**
 * Ícone e tom de cada SEÇÃO do menu lateral (o "azulejo" do menu novo do
 * IAnalisys): um ícone num quadradinho de cor, para a seção ser reconhecida de
 * relance — no acordeão e na trilha de ícones. Só apresentação: quais seções
 * existem continua com `lib/menus/areas.ts`.
 */

export type TomSecao = "teal" | "blue" | "orange" | "slate" | "amber" | "violet";

/** [fundo, ícone] do azulejo sobre a barra escura (todos os temas têm barra escura). */
export const TONS_SECAO: Record<TomSecao, [string, string]> = {
  teal: ["rgba(94, 234, 212, 0.16)", "rgb(126, 234, 219)"],
  blue: ["rgba(147, 197, 253, 0.16)", "rgb(169, 205, 253)"],
  orange: ["rgba(253, 186, 116, 0.16)", "rgb(253, 192, 138)"],
  slate: ["rgba(255, 255, 255, 0.12)", "rgb(213, 220, 229)"],
  amber: ["rgba(252, 211, 77, 0.16)", "rgb(252, 215, 114)"],
  violet: ["rgba(196, 181, 253, 0.18)", "rgb(207, 195, 254)"],
};

/** [fundo, ícone] do azulejo sobre barra CLARA (Glacial no modo claro): o ícone
 *  claro de cima sumia; aqui o tom é escuro (Tailwind 700) sobre véu do mesmo tom. */
export const TONS_SECAO_CLARA: Record<TomSecao, [string, string]> = {
  teal: ["rgba(13, 148, 136, 0.14)", "rgb(15, 118, 110)"],
  blue: ["rgba(37, 99, 235, 0.12)", "rgb(29, 78, 216)"],
  orange: ["rgba(234, 88, 12, 0.12)", "rgb(194, 65, 12)"],
  slate: ["rgba(15, 23, 42, 0.08)", "rgb(51, 65, 85)"],
  amber: ["rgba(217, 119, 6, 0.14)", "rgb(180, 83, 9)"],
  violet: ["rgba(124, 58, 237, 0.12)", "rgb(109, 40, 217)"],
};

/** Âmbar da estrela de favoritos. */
export const AMBAR = "rgb(251, 191, 36)";

const POR_TITULO: Record<string, [LucideIcon, TomSecao]> = {
  Atendimento: [Inbox, "teal"],
  Financeiro: [Landmark, "amber"],
  Mobilidade: [Bus, "blue"],
  // Seção própria de um módulo que nenhuma área cita (menu por módulo).
  Protocolo: [FileText, "teal"],
  "Processo Digital": [FileText, "teal"],
  Pagamentos: [Wallet, "amber"],
  Despesa: [Wallet, "amber"],
  Frota: [Truck, "blue"],
  "Transporte Regulado": [Bus, "orange"],
  "Transporte regulado": [Bus, "orange"],
  Administração: [Cog, "slate"],
};

const TONS_ROTATIVOS: TomSecao[] = ["teal", "blue", "orange", "amber", "violet"];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function visualDaSecao(
  titulo: string,
  primeiroIcone?: LucideIcon | React.ComponentType<{ className?: string }>,
): { Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; tom: TomSecao } {
  const hit = POR_TITULO[titulo];
  if (hit) return { Icon: hit[0], tom: hit[1] };
  // Seção fora do mapa: cor estável pelo nome (todas no cinza pareciam desativadas).
  return {
    Icon: (primeiroIcone as LucideIcon | undefined) ?? LayoutGrid,
    tom: TONS_ROTATIVOS[hash(titulo) % TONS_ROTATIVOS.length],
  };
}
