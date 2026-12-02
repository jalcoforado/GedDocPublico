import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { describe, expect, it } from "vitest";

import { EXCECOES, MINIMO_AAA, TEMA_AAA, contraste, hslParaRgb, medir, medirTemas } from "../scripts/contrast-check.mjs";

/**
 * Guarda de contraste (UX-01, fatia 1.4).
 *
 * O validador descobre os pares sozinho — todo `--X-foreground` é medido
 * contra o `--X` correspondente, nos dois temas. Par novo nasce coberto, sem
 * depender de alguém lembrar de inscrevê-lo numa lista.
 *
 * A spec apontava `--accent-foreground` e `--info` no dark. A medição achou
 * cinco pares reprovados e o `info` não era um deles: accent e success
 * falhavam nos DOIS temas, e danger só no dark. Vale como lembrete de que
 * inventário escrito à mão envelhece — o validador é que sabe.
 */
describe("contraste dos pares de token (WCAG AA)", () => {
  it("todo par foreground/fundo alcança o mínimo nos dois temas", () => {
    const ruins = medir()
      .filter((l) => !l.ok)
      .map((l) => `[${l.tema}] ${l.par}: ${l.razao}:1 (min ${l.min})`);
    expect(ruins).toEqual([]);
  });

  it("mede os dois temas e um número razoável de pares", () => {
    const linhas = medir();
    expect(linhas.filter((l) => l.tema === "light").length).toBeGreaterThan(8);
    expect(linhas.filter((l) => l.tema === "dark").length).toBeGreaterThan(8);
  });

  it("reprova par abaixo do mínimo (inversão da guarda)", () => {
    const dir = mkdtempSync(join(tmpdir(), "ct-"));
    try {
      const css = join(dir, "globals.css");
      writeFileSync(
        css,
        `:root {\n  --tudo-ok: 0 0% 0%;\n  --tudo-ok-foreground: 0 0% 100%;\n` +
          `  --ilegivel: 60 100% 80%;\n  --ilegivel-foreground: 0 0% 100%;\n}\n`,
        "utf-8",
      );
      const linhas = medir(css);
      const ruins = linhas.filter((l) => !l.ok).map((l) => l.par);
      expect(ruins).toContain("ilegivel/ilegivel-foreground");
      expect(ruins).not.toContain("tudo-ok/tudo-ok-foreground");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a matemática bate com valores conhecidos do WCAG", () => {
    const branco = hslParaRgb("0 0% 100%");
    const preto = hslParaRgb("0 0% 0%");
    expect(contraste(branco, preto)).toBeCloseTo(21, 1);
    expect(contraste(branco, branco)).toBeCloseTo(1, 5);
  });

  it("cada exceção ao mínimo declara a razão", () => {
    for (const [par, { min, razao }] of Object.entries(EXCECOES)) {
      expect(min, `${par}: exceção não pode ficar abaixo de 3:1`).toBeGreaterThanOrEqual(3);
      expect(razao.length, `${par} sem razão registrada`).toBeGreaterThan(30);
    }
  });
});

/**
 * SI-91 — temas (skins). Cada tema troca superfícies, textos e a lateral nos
 * dois modos; todos precisam ler em AA, e o Alto contraste em AAA nos pares
 * de texto do próprio tema. Tema novo entra coberto: os ids saem do CSS.
 */
describe("contraste dos temas (SI-91)", () => {
  const { ids, linhas } = medirTemas();

  it("acha os dez temas no CSS", () => {
    expect(ids).toEqual([
      "padrao", "dusk", "noir", "onyx", "abyss", "glacial", "musgo", "sakura", "papel", "contraste",
    ]);
  });

  it("todo tema passa nos dois modos", () => {
    const ruins = linhas
      .filter((l) => !l.ok)
      .map((l) => `[${l.tema}] ${l.par}: ${l.razao}:1 (min ${l.min})`);
    expect(ruins).toEqual([]);
  });

  it("mede cada tema nos dois modos, inclusive o marcador da lateral", () => {
    for (const id of ids) {
      for (const modo of ["light", "dark"]) {
        const doTema = linhas.filter((l) => l.tema === `${id}/${modo}`);
        expect(doTema.length, `${id}/${modo}`).toBeGreaterThan(10);
        expect(doTema.some((l) => l.par === "sidebar-active/accent" && l.min === 3)).toBe(true);
      }
    }
  });

  it("o Alto contraste exige AAA no texto do tema", () => {
    const texto = linhas.filter((l) => l.tema.startsWith(`${TEMA_AAA}/`) && l.par === "background/foreground");
    expect(texto).toHaveLength(2);
    for (const l of texto) expect(l.min).toBe(MINIMO_AAA);
  });

  it("reprova tema com lateral ilegível (inversão da guarda)", () => {
    const dir = mkdtempSync(join(tmpdir(), "ct-tema-"));
    try {
      const css = join(dir, "globals.css");
      writeFileSync(
        css,
        `:root {\n  --bg: 0 0% 100%;\n  --background: var(--bg);\n  --foreground: 0 0% 0%;\n}\n` +
          `:root.dark {\n  --bg: 0 0% 0%;\n  --foreground: 0 0% 100%;\n}\n` +
          `:root:not(.dark) [data-skin-previa="ruim"] {\n  --sidebar: 0 0% 50% !important;\n` +
          `  --sidebar-foreground: 0 0% 55% !important;\n}\n`,
        "utf-8",
      );
      const { ids: achados, linhas: medidas } = medirTemas(css);
      expect(achados).toEqual(["ruim"]);
      const ruins = medidas.filter((l) => !l.ok).map((l) => `${l.tema} ${l.par}`);
      expect(ruins).toContain("ruim/light sidebar/sidebar-foreground");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
