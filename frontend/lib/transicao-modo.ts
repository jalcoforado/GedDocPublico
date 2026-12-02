import { flushSync } from "react-dom";

import type { Theme } from "@/lib/theme";

type ComTransicao = Document & {
  startViewTransition?: (atualizar: () => void) => { ready: Promise<void> };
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
 * Troca claro ↔ escuro com o modo novo se espalhando pela tela num círculo
 * que nasce do botão clicado (View Transitions API). Era a animação da chave
 * de sol e lua do cabeçalho; desde 2026-12-02 a chave saiu e a escolha mora
 * só na aba Aparência do modal Meu perfil, que usa esta mesma transição.
 *
 * Sem a API, ou para quem pediu menos movimento, ou quando o modo resolvido
 * não muda (ex.: "Sistema" que já era o atual), troca na hora.
 */
export function trocarModoComCirculo({
  origem,
  atual,
  proximo,
  aplicar,
}: {
  origem: HTMLElement | null;
  /** Modo resolvido de agora (claro/escuro). */
  atual: Theme;
  /** Modo resolvido depois da escolha. */
  proximo: Theme;
  /** Grava a escolha (preferência) — chamado dentro da transição. */
  aplicar: () => void;
}) {
  const doc = document as ComTransicao;
  const calmo = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || calmo || !origem || atual === proximo) {
    aplicar();
    return;
  }
  const r = origem.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const raio = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const t = doc.startViewTransition(() => {
    aplicarNoHtml(proximo);
    flushSync(aplicar);
  });
  t.ready
    .then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${raio}px at ${x}px ${y}px)`] },
        {
          duration: 480,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      ),
    )
    .catch(() => {});
}
