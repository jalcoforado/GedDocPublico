/**
 * A troca de claro/escuro com fade (botões de Modo do modal; a chave de sol
 * e lua do cabeçalho saiu). Sem View Transitions, com menos
 * movimento pedido ou sem mudança real de modo, troca na hora; com a API,
 * troca dentro da transição. E os botões de Modo trocam o modo de verdade.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PreferenciasAparencia } from "@/components/PreferenciasAparencia";
import { ThemeProvider } from "@/lib/theme";
import { trocarModoComFade } from "@/lib/transicao-modo";

/** Põe (ou tira) a View Transitions API no `document` do jsdom, que não a tem. */
const definirApi = (v: unknown) =>
  v === undefined
    ? Reflect.deleteProperty(document, "startViewTransition")
    : Object.defineProperty(document, "startViewTransition", { value: v, configurable: true });

afterEach(() => {
  definirApi(undefined);
  document.documentElement.classList.remove("dark");
  localStorage.clear();
});


describe("trocarModoComFade", () => {
  it("sem a API, aplica na hora", () => {
    const aplicar = vi.fn();
    trocarModoComFade({ atual: "light", proximo: "dark", aplicar });
    expect(aplicar).toHaveBeenCalledOnce();
  });

  it("com a API, aplica dentro da transição e já marca o <html>", () => {
    const aplicar = vi.fn();
    const start = vi.fn((cb: () => void) => {
      cb();
      return { ready: new Promise<void>(() => {}) };
    });
    definirApi(start);
    trocarModoComFade({ atual: "light", proximo: "dark", aplicar });
    expect(start).toHaveBeenCalledOnce();
    expect(aplicar).toHaveBeenCalledOnce();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("sem mudança de modo resolvido, não anima", () => {
    const start = vi.fn();
    definirApi(start);
    const aplicar = vi.fn();
    trocarModoComFade({ atual: "dark", proximo: "dark", aplicar });
    expect(start).not.toHaveBeenCalled();
    expect(aplicar).toHaveBeenCalledOnce();
  });
});

describe("botões de Modo", () => {
  it("Escuro e Claro trocam o modo e a escolha marcada", () => {
    render(
      <ThemeProvider>
        <PreferenciasAparencia />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("radio", { name: /escuro/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("radio", { name: /escuro/i })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /claro/i }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
