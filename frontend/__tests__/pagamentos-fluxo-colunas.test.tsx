/**
 * SI-83 — "A fila está crescendo ou encolhendo?" em duas colunas por semana.
 *
 * A linha de autorizações sobre as barras de entrada era difícil de ler. Agora
 * são duas colunas lado a lado (Entraram × Autorizadas), e a regra que confundiu
 * o Ramom — a autorização conta na semana em que foi feita, não na semana em
 * que a despesa entrou — fica escrita no gráfico e na dica de cada coluna.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { cloneElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { PanoramaVisaoGeral, TooltipFluxo } from "@/components/pagamentos/PanoramaVisaoGeral";

const { panoramaMock } = vi.hoisted(() => ({
  panoramaMock: vi.fn(() =>
    Promise.resolve({
      etapas: [{ chave: "gestor", rotulo: "Com o gestor", qtd: 2, valor: "1000.00" }],
      envelhecimento: [],
      fluxo_semanal: [
        { semana: "2026-11-16", rotulo: "16/11", entraram: 4, autorizadas: 1 },
        { semana: "2026-11-23", rotulo: "23/11", entraram: 2, autorizadas: 3 },
        { semana: "2026-11-30", rotulo: "30/11", entraram: 1, autorizadas: 0 },
      ],
      em_curso_qtd: 2,
      em_curso_valor: "1000.00",
      mais_antigo_dias: 3,
    }),
  ),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, pagamentos: { ...actual.api.pagamentos, panorama: panoramaMock } },
  };
});

// No jsdom o ResponsiveContainer mede 0×0 e o recharts não desenha nada; com
// tamanho fixo as séries aparecem no SVG e dá para conferir o tipo de cada uma.
vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 480, height: 224 }),
  };
});

async function abrir() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = render(
    <QueryClientProvider client={client}>
      <PanoramaVisaoGeral />
    </QueryClientProvider>,
  );
  await screen.findByText("A fila está crescendo ou encolhendo?");
  return r.container;
}

describe("entradas × autorizações (SI-83)", { timeout: 20000 }, () => {
  it("desenha duas séries de colunas, sem linha", async () => {
    const container = await abrir();
    const quadro = screen
      .getByText("A fila está crescendo ou encolhendo?")
      .closest("section, article, div[class*='rounded']") as HTMLElement;
    expect(quadro.querySelectorAll(".recharts-bar")).toHaveLength(2);
    expect(container.querySelector(".recharts-line")).toBeNull();
    // Três semanas × duas colunas.
    expect(quadro.querySelectorAll(".recharts-bar-rectangle").length).toBeGreaterThanOrEqual(5);
  });

  it("escreve no gráfico, curto, em que semana a autorização conta", async () => {
    await abrir();
    expect(
      screen.getByText("As autorizações são contadas na semana em que foram realizadas, independente de quando a despesa foi criada."),
    ).toBeInTheDocument();
  });

  it("a legenda segue a ordem das colunas: Entraram antes de Autorizadas", async () => {
    const container = await abrir();
    const itens = [...container.querySelectorAll(".recharts-legend-item-text")].map((e) => e.textContent);
    expect(itens).toEqual(["Entraram", "Autorizadas"]);
  });

  it("a dica da semana mostra as duas colunas e o que cada uma significa", () => {
    render(
      <TooltipFluxo
        active
        payload={[{ payload: { rotulo: "23/11", entraram: 2, autorizadas: 3 } }]}
      />,
    );
    expect(screen.getByText("Semana de 23/11")).toBeInTheDocument();
    expect(screen.getByText("Entraram: 2")).toBeInTheDocument();
    expect(screen.getByText("Autorizadas: 3")).toBeInTheDocument();
    expect(screen.getByText(/autorizações realizadas nesta semana/)).toBeInTheDocument();
  });
});
