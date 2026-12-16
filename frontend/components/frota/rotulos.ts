// Rótulos, cores de situação e formatação compartilhados pelas telas da Frota.
// A mesma situação tem a mesma cor em todas as telas do módulo: aguardando
// alguém agir = warning; em andamento = info; concluída/ok = success;
// negada/reprovada = danger; cancelada/inativa = neutral.

import type { VeiculoSituacao } from "@/lib/api";
import { fmtDataHora as fmtDataHoraApi } from "@/lib/datas";

export type IntentStatus = "neutral" | "success" | "danger" | "warning" | "info";

/** O backend guarda o combustível em minúsculas sem acento; a tela mostra o nome. */
export const COMBUSTIVEIS: { value: string; label: string }[] = [
  { value: "gasolina", label: "Gasolina" },
  { value: "etanol", label: "Etanol" },
  { value: "flex", label: "Flex" },
  { value: "diesel", label: "Diesel" },
  { value: "gnv", label: "GNV" },
  { value: "eletrico", label: "Elétrico" },
  { value: "hibrido", label: "Híbrido" },
];

export const SITUACOES_VEICULO: { value: VeiculoSituacao; label: string; intent: IntentStatus }[] = [
  { value: "disponivel", label: "Disponível", intent: "success" },
  { value: "em_uso", label: "Em uso", intent: "info" },
  { value: "manutencao", label: "Manutenção", intent: "warning" },
  { value: "inativo", label: "Inativo", intent: "neutral" },
  { value: "baixado", label: "Baixado", intent: "neutral" },
];

/**
 * dd/mm/aaaa hh:mm em hora de Brasília — sem os segundos, que o
 * `toLocaleString` puro mostrava e só esticavam a coluna. O valor é instante
 * da API (UTC sem fuso); a conversão é a de `lib/datas.ts` (SI-41).
 */
export function fmtDataHora(v: string | null | undefined): string {
  if (!v) return "—";
  return fmtDataHoraApi(v, {}, "") || v;
}

/** Litros com até duas casas: "1.234,5 L". */
export function fmtLitros(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} L`;
}
