import { afterEach, describe, expect, it } from "vitest";

import { nomeDoModulo } from "@/lib/modulos";
import { capturarTela, juntarArquivos, resumoDaVez, rotuloDia } from "@/lib/suporte";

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

describe("conversa do chamado", () => {
  const agora = new Date("2026-12-18T15:00:00Z");

  it("separa a conversa por dia, no fuso do município", () => {
    expect(rotuloDia("2026-12-18 13:10:00", agora)).toBe("Hoje");
    expect(rotuloDia("2026-12-17 20:00:00", agora)).toBe("Ontem");
    expect(rotuloDia("2026-12-10 12:00:00", agora)).toBe("10/12/2026");
  });

  it("recusa o arquivo que o backend recusaria e para em cinco", () => {
    const f = (nome: string, bytes = 10) => new File([new Uint8Array(bytes)], nome);
    expect(juntarArquivos([], [f("virus.exe")]).erro).toMatch(/não aceito/);
    const seis = Array.from({ length: 6 }, (_, i) => f(`p${i}.png`));
    const r = juntarArquivos([], seis);
    expect(r.arquivos).toHaveLength(5);
    expect(r.erro).toMatch(/No máximo/);
  });

  it("diz de quem é a vez para quem lê", () => {
    const base = { status: "em_atendimento" as const, responsavel_nome: "Caio" };
    expect(resumoDaVez({ ...base, equipe: true, ultima_msg_lado: "usuario" })).toBe("Vez da equipe responder");
    expect(resumoDaVez({ ...base, equipe: false, ultima_msg_lado: "equipe" })).toBe("A equipe respondeu — sua vez");
    expect(resumoDaVez({ ...base, equipe: false, ultima_msg_lado: "usuario" })).toBe("Com Caio");
  });
});
