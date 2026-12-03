/**
 * SI-82 — aparência do painel de Despesa.
 *
 * "Com o gestor" e "Em validação" com a mesma contagem liam como número
 * duplicado, e "itens" não dizia o quê. A lista sob o gráfico passa a contar
 * "processos de pagamento", com um tracejado entre as etapas.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PanoramaVisaoGeral } from "@/components/pagamentos/PanoramaVisaoGeral";

const { panoramaMock } = vi.hoisted(() => ({
  panoramaMock: vi.fn(() =>
  Promise.resolve({
    etapas: [
      { chave: "gestor", rotulo: "Com o gestor", qtd: 3, valor: "3000.00" },
      { chave: "validacao", rotulo: "Em validação", qtd: 3, valor: "1500.00" },
      { chave: "autoridade", rotulo: "A autorizar", qtd: 1, valor: "800.00" },
      { chave: "liberar", rotulo: "A liberar", qtd: 0, valor: "0" },
      { chave: "pagar", rotulo: "A pagar", qtd: 2, valor: "700.00" },
    ],
    envelhecimento: [],
    fluxo_semanal: [],
    em_curso_qtd: 9,
    em_curso_valor: "6000.00",
    mais_antigo_dias: 4,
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

/** As cinco etapas da lista sob o gráfico (o eixo do recharts repete os rótulos). */
async function etapasDaLista() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PanoramaVisaoGeral />
    </QueryClientProvider>,
  );
  await screen.findByText(/processos de pagamento em andamento/);
  return screen.getAllByRole("listitem");
}

describe("despesas por etapa do processo (SI-82)", { timeout: 20000 }, () => {
  it("conta processos de pagamento, não itens, em cada etapa", async () => {
    const itens = await etapasDaLista();
    expect(itens.map((li) => li.textContent)).toEqual([
      "Com o gestor3 processos de pagamento",
      "Em validação3 processos de pagamento",
      "A autorizar1 processo de pagamento",
      "A liberar0 processos de pagamento",
      "A pagar2 processos de pagamento",
    ]);
    expect(screen.getByText(/em 9 processos de pagamento em andamento/)).toBeInTheDocument();
    expect(screen.queryByText(/\bitens?\b/)).toBeNull();
  });

  it("separa as etapas com tracejado, menos antes da primeira", async () => {
    const itens = await etapasDaLista();
    for (const li of itens) {
      expect(li.className).toContain("border-dashed");
      expect(li.className).toContain("sm:border-l");
    }
    expect(itens[0].className).toContain("sm:first:border-l-0");
  });
});
