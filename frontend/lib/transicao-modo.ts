import { flushSync } from "react-dom";

import type { Theme } from "@/lib/theme";

type ComTransicao = Document & {
  startViewTransition?: (atualizar: () => void) => unknown;
};

/** Aplica o modo no `<html>` na hora — o efeito do ThemeProvider chegaria
 * depois da captura da transição, e o "depois" sairia com o modo velho. */
function aplicarNoHtml(modo: Theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", modo === "dark");
  root.dataset.theme = modo;
  root.style.colorScheme = modo;
}

/**
 * Troca claro ↔ escuro com a tela nova entrando num fade (View Transitions
 * API; a animação mora em `globals.css`, `::view-transition-new(root)`).
 * Usada pelos botões de Modo da aba Aparência do modal Meu perfil, a única
 * escolha de claro/escuro desde que a chave do cabeçalho saiu (2026-12-02).
 *
 * Sem a API, ou para quem pediu menos movimento, ou quando o modo resolvido
 * não muda (ex.: "Sistema" que já era o atual), troca na hora.
 */
export function trocarModoComFade({
  atual,
  proximo,
  aplicar,
}: {
  /** Modo resolvido de agora (claro/escuro). */
  atual: Theme;
  /** Modo resolvido depois da escolha. */
  proximo: Theme;
  /** Grava a escolha (preferência) — chamado dentro da transição. */
  aplicar: () => void;
}) {
  const doc = document as ComTransicao;
  const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || calmo || atual === proximo) {
    aplicar();
    return;
  }
  doc.startViewTransition(() => {
    aplicarNoHtml(proximo);
    flushSync(aplicar);
  });
}
