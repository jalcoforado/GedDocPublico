import type { SecretariasCredores, TopoVisaoGeral } from "@/lib/api";

/** Os 4 cards do topo da Visão geral (SI-105) sem nada: para os testes da
 *  página que não tratam deles não dependerem de rede. */
export const TOPO_VAZIO: TopoVisaoGeral = {
  saldo_total: "0", autorizado_nao_pago_total: "0", autorizado_nao_pago_qtd: 0,
  nao_comprometido_total: "0", aguardando_total: "0", aguardando_qtd: 0, fontes_excedidas: 0,
  contas: [], fontes: [], autorizado_nao_pago: [], aguardando_autorizacao: [],
  apurado_em: "2026-12-19T15:00:00",
};

/** Secretarias e credores da Visão geral (SI-108) sem nada. */
export const SECRETARIAS_CREDORES_VAZIO: SecretariasCredores = {
  secretarias: [], credores: [], total_em_tramitacao: "0", total_autorizado_nao_pago: "0",
  total_pago_no_mes: "0", total_credores: "0", fora_dos_credores: "0",
  apurado_em: "2026-12-20T15:00:00",
};
