import { afterEach, describe, expect, it } from "vitest";

import { nomeDoModulo } from "@/lib/modulos";
import { capturarTela } from "@/lib/suporte";

/**
 * Atendimento: o chamado nasce sabendo de que tela veio, sem o servidor
 * digitar nada — é o que deixa a equipe (e o Claude) achar a tela.
 */
describe("capturarTela", () => {
  afterEach(() => {
    document.title = "";
  });

  it("junta o módulo e o título da tela, sem o sufixo do produto", () => {
    document.title = "Caixas de trabalho — Aprimora";
    const t = capturarTela("/m/protocolo/caixas");
    expect(t?.rotulo).toBe(`${nomeDoModulo("protocolo")} › Caixas de trabalho`);
    expect(t?.rota).toBe("/m/protocolo/caixas");
    expect(t?.contexto).toMatchObject({ rota: "/m/protocolo/caixas", modulo: "protocolo", titulo: "Caixas de trabalho" });
  });

  it("tela transversal fica só com o título", () => {
    document.title = "Início | Aprimora";
    expect(capturarTela("/home")?.rotulo).toBe("Início");
  });

  it("aberto de dentro do Atendimento não aponta tela nenhuma", () => {
    document.title = "Atendimento";
    expect(capturarTela("/suporte/12")).toBeNull();
  });
});
