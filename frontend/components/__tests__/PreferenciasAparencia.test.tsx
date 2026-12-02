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
  it("mostra o modo e os dez temas, com o Padrão marcado", () => {
    montar();
    expect(screen.getByRole("radiogroup", { name: "Modo" })).toBeTruthy();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    expect(within(temas).getAllByRole("radio")).toHaveLength(10);
    expect(within(temas).getByRole("radio", { name: "Padrão" })).toHaveAttribute("aria-checked", "true");
  });

  it("escolher um tema grava no <html> e guarda; o Padrão tira o atributo", () => {
    montar();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    fireEvent.click(within(temas).getByRole("radio", { name: "Dusk" }));
    expect(document.documentElement.dataset.skin).toBe("dusk");
    expect(localStorage.getItem(STORAGE_SKIN)).toBe("dusk");
    expect(within(temas).getByRole("radio", { name: "Dusk" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(within(temas).getByRole("radio", { name: "Padrão" }));
    expect(document.documentElement.dataset.skin).toBeUndefined();
    expect(localStorage.getItem(STORAGE_SKIN)).toBeNull();
  });

  it("setas escolhem o tema vizinho e levam o foco junto", () => {
    montar();
    const temas = screen.getByRole("radiogroup", { name: "Tema" });
    const padrao = within(temas).getByRole("radio", { name: "Padrão" });
    fireEvent.keyDown(padrao, { key: "ArrowRight" });
    const dusk = within(temas).getByRole("radio", { name: "Dusk" });
    expect(dusk).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(dusk);
    fireEvent.keyDown(dusk, { key: "End" });
    expect(document.documentElement.dataset.skin).toBe("contraste");
  });

  it("cada cartão pinta a prévia com o CSS do próprio tema", () => {
    const { container } = montar();
    const previas = Array.from(container.querySelectorAll("[data-skin-previa]")).map(
      (el) => (el as HTMLElement).dataset.skinPrevia,
    );
    expect(previas).toEqual([
      "padrao", "dusk", "noir", "onyx", "abyss", "glacial", "musgo", "sakura", "papel", "contraste",
    ]);
  });
});

describe("THEME_INIT_SCRIPT — tema antes da 1ª pintura", () => {
  const rodar = () => new Function(THEME_INIT_SCRIPT)();

  it("aplica o tema guardado", () => {
    localStorage.setItem(STORAGE_SKIN, "onyx");
    rodar();
    expect(document.documentElement.dataset.skin).toBe("onyx");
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
    localStorage.setItem(STORAGE_SKIN, "noir");
    rodar();
    montar();
    expect(document.documentElement.dataset.skin).toBe("noir");
    expect(screen.getByRole("radio", { name: "Noir" })).toHaveAttribute("aria-checked", "true");
  });
});
