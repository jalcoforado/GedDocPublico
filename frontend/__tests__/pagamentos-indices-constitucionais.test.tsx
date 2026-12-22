/**
 * SI-114/SI-115 — índices constitucionais de Saúde (15%) e Educação (25%) na
 * Visão geral da Despesa.
 *
 * O que importa: sem receita lançada o card diz isso (não mostra 0%); com
 * receita, cada índice traz o aplicado, o mínimo e, abaixo dele, "faltam
 * cerca de R$ X até 31/12"; na Educação, os 20% retidos para o Fundeb
 * aparecem como parte do aplicado; fonte sem marcação vira aviso.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IndicesConstitucionais as Dados } from "@/lib/api";

const m = vi.hoisted(() => ({ indices: vi.fn(), can: vi.fn(() => true) }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, pagamentos: { ...actual.api.pagamentos, indices: m.indices } } };
});
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: m.can }) }));

import { IndicesConstitucionais } from "@/components/pagamentos/IndicesConstitucionais";

const COM_DADOS: Dados = {
  exercicio: 2026,
  calculado_ate: "2026-11-30",
  meses_lancados: [11],
  fontes_saude: 1,
  fontes_educacao: 0,
  indices: [
    { chave: "saude", rotulo: "Saúde", minimo_pct: "15", base: "125000000.00", minimo: "18750000.00",
      aplicado: "20000000.00", retencao_fundeb: "0.00", aplicado_proprio: "20000000.00",
      percentual: "16.00", falta: "0", atingido: true },
    { chave: "educacao", rotulo: "Educação", minimo_pct: "25", base: "125000000.00",
      minimo: "31250000.00", aplicado: "20000000.00", retencao_fundeb: "20000000.00",
      aplicado_proprio: "0.00", percentual: "16.00", falta: "11250000.00", atingido: false },
  ],
};

function renderiza() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <IndicesConstitucionais />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  m.indices.mockReset();
  m.can.mockReturnValue(true);
});

describe("índices constitucionais", () => {
  it("sem receita lançada, explica o que falta em vez de mostrar 0%", async () => {
    m.indices.mockResolvedValue({ ...COM_DADOS, calculado_ate: null, meses_lancados: [] });
    renderiza();
    expect(await screen.findByText(/nenhuma receita lançada ainda/)).toBeInTheDocument();
    expect(screen.queryByTestId("indice-saude")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lançar receitas/ })).toHaveAttribute("href", "/m/pagamentos/indices");
  });

  it("mostra aplicado × mínimo, o que falta e a retenção do Fundeb na Educação", async () => {
    m.indices.mockResolvedValue(COM_DADOS);
    renderiza();
    expect(await screen.findByText(/calculado até 30\/11\/2026/)).toBeInTheDocument();

    const saude = screen.getByTestId("indice-saude");
    expect(within(saude).getByText("mínimo 15,0%")).toBeInTheDocument();
    expect(within(saude).getByText("Mínimo atingido.")).toBeInTheDocument();

    const educ = screen.getByTestId("indice-educacao");
    expect(within(educ).getByText("16,0%")).toBeInTheDocument();
    expect(within(educ).getByText(/Faltam cerca de R\$\s?11\.250\.000,00 até 31\/12/)).toBeInTheDocument();
    expect(within(educ).getByText("Retido para o Fundeb (já conta)")).toBeInTheDocument();
    // A Saúde não tem retenção: a linha não aparece.
    expect(within(saude).queryByText("Retido para o Fundeb (já conta)")).not.toBeInTheDocument();

    // Nenhuma fonte marcada para a Educação: o aplicado próprio sai zerado, e a tela avisa.
    expect(screen.getByText(/nenhuma fonte marcada para a Educação/)).toBeInTheDocument();
  });

  it("quem só lê vê o link para consultar, não para lançar", async () => {
    m.can.mockReturnValue(false);
    m.indices.mockResolvedValue(COM_DADOS);
    renderiza();
    expect(await screen.findByRole("link", { name: /Ver receitas/ })).toBeInTheDocument();
  });
});
