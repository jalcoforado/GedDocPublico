import type { TemplateDocumento } from "@/lib/api";

/**
 * SI-87 — o modelo que já vem selecionado ao redigir, para QUEM ESTÁ LOGADO:
 * o que a pessoa escolheu ("Usar como meu padrão") e, se ela não escolheu
 * nenhum (ou o dela não está na lista, por estar inativo), o padrão da
 * prefeitura (SI-53).
 */
export function padraoEfetivo<T extends Pick<TemplateDocumento, "meu_padrao" | "padrao">>(
  modelos: readonly T[],
): T | undefined {
  return modelos.find((m) => m.meu_padrao) ?? modelos.find((m) => m.padrao);
}

/** Rótulo curto do padrão, para lista e seletor: só no padrão efetivo. */
export function rotuloDoPadrao(
  modelo: Pick<TemplateDocumento, "id" | "meu_padrao">,
  efetivo: Pick<TemplateDocumento, "id"> | undefined,
): string | null {
  if (!efetivo || efetivo.id !== modelo.id) return null;
  return modelo.meu_padrao ? "Meu padrão" : "Padrão";
}
