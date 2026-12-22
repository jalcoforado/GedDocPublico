/**
 * SI-112 — guarda dos textos do tutorial guiado. Passo cujo alvo sumiu do
 * código não quebra nada: o motor o pula e a explicação some em silêncio. O
 * mesmo com a rota que mudou de lugar — o botão "Como usar esta tela" só
 * deixaria de aparecer.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { TUTORIAIS, TUTORIAL_INICIAL, tutorialDaRota } from "@/lib/tutoriais";

const RAIZ = process.cwd();
const fontes = ["app", "components"]
  .flatMap((dir) =>
    readdirSync(join(RAIZ, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx") && !f.includes("__tests__"))
      .map((f) => readFileSync(join(RAIZ, dir, f), "utf8")),
  )
  .join("\n");
const marcados = new Set(Array.from(fontes.matchAll(/data-tutorial="([\w-]+)"/g), (m) => m[1]));

describe("tutoriais", () => {
  it.each(TUTORIAIS.map((t) => [t.rota, t] as const))("%s: a tela existe e os alvos também", (rota, t) => {
    expect(existsSync(join(RAIZ, "app/(app)", rota, "page.tsx"))).toBe(true);
    expect(t.passos.length).toBeGreaterThan(0);
    expect(t.passos.map((p) => p.alvo).filter((a) => a && !marcados.has(a))).toEqual([]);
  });

  it("uma rota, um tutorial", () => {
    const rotas = TUTORIAIS.map((t) => t.rota);
    expect(new Set(rotas).size).toBe(rotas.length);
  });

  it("acha o tutorial da tela, e a rota exata vence a com id", () => {
    expect(tutorialDaRota("/home")).toBe(TUTORIAL_INICIAL);
    expect(tutorialDaRota("/m/protocolo/processos/42")?.rota).toBe("/m/protocolo/processos/[id]");
    expect(tutorialDaRota("/m/protocolo/processos/novo")?.rota).toBe("/m/protocolo/processos/novo");
    expect(tutorialDaRota("/m/protocolo/processos/42/editar")).toBeNull();
    expect(tutorialDaRota("/m/protocolo/cidades")).toBeNull();
  });
});
