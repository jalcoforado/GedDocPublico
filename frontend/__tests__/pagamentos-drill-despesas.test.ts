/**
 * SI-84 — indicadores do drill-down de despesas (camada do módulo Despesa).
 */
import { describe, expect, it } from "vitest";

import { indicadoresDespesas, indicadoresParcelas } from "@/components/pagamentos/DrillDespesas";
import type { Debito } from "@/lib/api";

const d = (id: number, valor: string, criado: string, urgente = false, nome = `Credor ${id}`) =>
  ({ id, valor_total: valor, criado_em: criado, urgente, nome_fornecedor: nome }) as Debito;

const HOJE = new Date("2026-12-10T12:00:00");

describe("indicadoresDespesas", () => {
  it("urgentes (quantidade e valor), a mais antiga em dias e a de maior valor", () => {
    const ind = indicadoresDespesas(
      [
        d(1, "100.00", "2026-12-08T09:00:00", true),
        d(2, "5000.00", "2026-11-20T09:00:00", false, "Clínica Imagem"),
        d(3, "250.50", "2026-12-09T09:00:00", true),
      ],
      HOJE,
    );
    const [urgentes, antiga, maior] = ind;
    expect(urgentes).toMatchObject({ rotulo: "Urgentes", valor: 2, intent: "danger" });
    expect(String(urgentes.detalhe).replace(/\s/g, " ")).toBe("R$ 350,50");
    expect(antiga).toMatchObject({ rotulo: "Mais antiga", valor: "20 dias", detalhe: "Clínica Imagem", intent: "warning" });
    expect(maior).toMatchObject({ rotulo: "Maior valor", detalhe: "Clínica Imagem" });
  });

  it("sem urgente o indicador fica neutro; lista vazia não tem indicador", () => {
    const [urgentes, antiga] = indicadoresDespesas([d(1, "10.00", "2026-12-09T09:00:00")], HOJE);
    expect(urgentes).toMatchObject({ valor: 0, detalhe: "nenhuma", intent: "neutral" });
    expect(antiga).toMatchObject({ valor: "1 dia", intent: "neutral" });
    expect(indicadoresDespesas([], HOJE)).toEqual([]);
  });
});

describe("indicadoresParcelas (SI-85)", () => {
  const p = (id: number, valor: string, venc: string, vencida = false, nome = `Credor ${id}`) =>
    ({ id, id_debito: id, numero: 1, valor, vencimento: venc, vencida, nome_fornecedor: nome,
       descricao_debito: "x" });

  it("vencidas (quantidade e valor), o próximo vencimento e a de maior valor", () => {
    const [vencidas, proxima, maior] = indicadoresParcelas([
      p(1, "100.00", "2026-11-01", true),
      p(2, "900.00", "2026-12-20", false, "Gráfica Sol"),
      p(3, "50.00", "2026-12-15", false, "Posto Central"),
    ]);
    expect(vencidas).toMatchObject({ rotulo: "Vencidas", valor: 1, intent: "danger" });
    expect(String(vencidas.detalhe).replace(/\s/g, " ")).toBe("R$ 100,00");
    expect(proxima).toMatchObject({ valor: "15/12/2026", detalhe: "Posto Central" });
    expect(maior).toMatchObject({ detalhe: "Gráfica Sol" });
  });

  it("todas vencidas: sem próximo vencimento; lista vazia não tem indicador", () => {
    const [vencidas, proxima] = indicadoresParcelas([p(1, "10.00", "2026-11-01", true)]);
    expect(vencidas).toMatchObject({ valor: 1 });
    expect(proxima).toMatchObject({ valor: "—", detalhe: "todas vencidas" });
    expect(indicadoresParcelas([])).toEqual([]);
  });
});
