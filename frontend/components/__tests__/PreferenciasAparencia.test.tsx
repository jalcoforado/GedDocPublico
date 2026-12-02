/**
 * SI-91 — escolha de tema (skin) na aba Aparência: grava `data-skin` no
 * <html> e guarda a escolha; o Padrão tira o atributo; setas andam entre os
 * temas. O script de <head> aplica o tema guardado antes da 1ª pintura e
 * ignora valor desconhecido no localStorage.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PreferenciasAparencia } from "@/components/PreferenciasAparencia";
import { STORAGE_SKIN } from "@/lib/skins";
import { THEME_INIT_SCRIPT, ThemeProvider } from "@/lib/theme";

function montar() {
  return render(
    <ThemeProvider>
      <PreferenciasAparencia />
    </ThemeProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.skin;
});

describe("PreferenciasAparencia — tema (SI-91)", () => {
  it("mostra o modo e os oito temas, com o Padrão marcado", () => {
    montar();
    expect(screen.getByRole("radiogroup", { name: "Modo" })).toBeTruthy();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    expect(within(temas).getAllByRole("radio")).toHaveLength(8);
    expect(within(temas).getByRole("radio", { name: "Padrão" })).toHaveAttribute("aria-checked", "true");
  });

  it("escolher um tema grava no <html> e guarda; o Padrão tira o atributo", () => {
    montar();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    fireEvent.click(within(temas).getByRole("radio", { name: "Crepúsculo" }));
    expect(document.documentElement.dataset.skin).toBe("crepusculo");
    expect(localStorage.getItem(STORAGE_SKIN)).toBe("crepusculo");
    expect(within(temas).getByRole("radio", { name: "Crepúsculo" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(within(temas).getByRole("radio", { name: "Padrão" }));
    expect(document.documentElement.dataset.skin).toBeUndefined();
    expect(localStorage.getItem(STORAGE_SKIN)).toBeNull();
  });

  it("setas escolhem o tema vizinho e levam o foco junto", () => {
    montar();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    const padrao = within(temas).getByRole("radio", { name: "Padrão" });
    fireEvent.keyDown(padrao, { key: "ArrowRight" });
    const crepusculo = within(temas).getByRole("radio", { name: "Crepúsculo" });
    expect(crepusculo).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(crepusculo);
    fireEvent.keyDown(crepusculo, { key: "End" });
    expect(document.documentElement.dataset.skin).toBe("cerejeira");
  });

  it("cada cartão pinta a prévia com o CSS do próprio tema", () => {
    const { container } = montar();
    const previas = Array.from(container.querySelectorAll("[data-skin-previa]")).map(
      (el) => (el as HTMLElement).dataset.skinPrevia,
    );
    expect(previas).toEqual([
      "padrao", "crepusculo", "nanquim", "onix", "oceano", "glacial", "musgo", "cerejeira",
    ]);
  });
});

describe("THEME_INIT_SCRIPT — tema antes da 1ª pintura", () => {
  const rodar = () => new Function(THEME_INIT_SCRIPT)();

  it("aplica o tema guardado", () => {
    localStorage.setItem(STORAGE_SKIN, "onix");
    rodar();
    expect(document.documentElement.dataset.skin).toBe("onix");
  });

  it("ignora valor desconhecido e o Padrão", () => {
    localStorage.setItem(STORAGE_SKIN, '"><script>');
    rodar();
    expect(document.documentElement.dataset.skin).toBeUndefined();
    localStorage.setItem(STORAGE_SKIN, "padrao");
    rodar();
    expect(document.documentElement.dataset.skin).toBeUndefined();
  });

  it("o provider nasce com o tema que o script gravou, sem apagá-lo", () => {
    localStorage.setItem(STORAGE_SKIN, "nanquim");
    rodar();
    montar();
    expect(document.documentElement.dataset.skin).toBe("nanquim");
    expect(screen.getByRole("radio", { name: "Nanquim" })).toHaveAttribute("aria-checked", "true");
  });
});
