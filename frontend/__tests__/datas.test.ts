import { describe, expect, it } from "vitest";

import {
  diaEmBrasilia,
  fmtData,
  fmtDataCurta,
  fmtDataHora,
  fmtHora,
  hojeEmBrasilia,
  instanteDaApi,
  paraApi,
  paraInput,
} from "@/lib/datas";

// SI-41: a API devolve instantes em UTC sem fuso. A tela mostra hora de Brasília.
describe("lib/datas — hora de Brasília (SI-41)", () => {
  it("instante sem fuso é UTC: 16:19 UTC aparece como 13:19", () => {
    expect(fmtDataHora("2026-12-16T16:19:00")).toBe("16/12/2026 13:19");
    expect(fmtHora("2026-12-16T16:19:00.123456")).toBe("13:19");
  });

  it("23:30 em Brasília continua no mesmo dia (02:30 UTC do dia seguinte)", () => {
    const v = "2026-12-11T02:30:00";
    expect(fmtData(v)).toBe("10/12/2026");
    expect(fmtDataHora(v)).toBe("10/12/2026 23:30");
    expect(diaEmBrasilia(v)).toBe("2026-12-10");
  });

  it("valor com fuso explícito vale o que diz", () => {
    expect(fmtDataHora("2026-12-16T16:19:00Z")).toBe("16/12/2026 13:19");
    expect(fmtDataHora("2026-12-16T16:19:00+00:00")).toBe("16/12/2026 13:19");
    expect(fmtDataHora("2026-12-16T13:19:00-03:00")).toBe("16/12/2026 13:19");
  });

  it("data civil não é convertida (vencimento continua no dia certo)", () => {
    expect(fmtData("2026-12-16")).toBe("16/12/2026");
    expect(fmtDataCurta("2026-12-16")).toBe("16/12/26");
    expect(diaEmBrasilia("2026-12-01")).toBe("2026-12-01");
  });

  it("vazio e inválido", () => {
    expect(fmtData(null)).toBe("—");
    expect(fmtDataHora(undefined)).toBe("—");
    expect(fmtDataHora("", {}, "")).toBe("");
    expect(instanteDaApi("lixo")).toBeNull();
  });

  it("opções de formato", () => {
    const v = "2026-12-16T16:19:05";
    expect(fmtDataHora(v, { segundos: true })).toBe("16/12/2026 13:19:05");
    expect(fmtDataHora(v, { anoCurto: true })).toBe("16/12/26 13:19");
    expect(fmtDataHora(v, { separador: " às " })).toBe("16/12/2026 às 13:19");
  });

  it("o que a pessoa digita vai para a API em UTC, e volta igual", () => {
    expect(paraApi("2026-12-16T10:00")).toBe("2026-12-16T13:00:00");
    expect(paraApi("2026-12-10T23:30")).toBe("2026-12-11T02:30:00");
    expect(paraInput("2026-12-11T02:30:00")).toBe("2026-12-10T23:30");
    expect(paraInput(paraApi("2026-12-16T10:00"))).toBe("2026-12-16T10:00");
    expect(paraApi("")).toBeNull();
  });

  it("hoje é o dia de Brasília, não o de Londres", () => {
    // 01:00 UTC de 17/12 = 22:00 de 16/12 em Brasília.
    expect(hojeEmBrasilia(new Date("2026-12-17T01:00:00Z"))).toBe("2026-12-16");
  });
});
