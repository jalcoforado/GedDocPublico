/**
 * SI-85 — drill-down na aba Indicadores (/m/pagamentos/dashboard).
 *
 * Cada número abre a lista que o explica, buscada pela rota com o mesmo
 * filtro, e a conferência compara a lista com o número mostrado. O clique nas
 * barras dos gráficos de despesa paga continua recortando o painel; o drill
 * deles entra pelo "Ver pagamentos" e pelo "Pago no recorte".
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const parcela = (o: Record<string, unknown>) => ({
  urgente: false, criado_em: "2026-11-01T10:00:00", parado_desde: null, parcela_numero: 1,
  qtd_parcelas: 1, vencimento: "2026-11-20", vencida: true, descricao: "Objeto", ...o,
});
const pagamento = (o: Record<string, unknown>) => ({
  tipo: "SAIDA", origem: "PAGAMENTO", descricao: null, id_conta: 1, nome_conta: "Conta Movimento",
  data: "2026-12-05", descricao_debito: "Objeto", ...o,
});

const m = vi.hoisted(() => ({
  dashboard: vi.fn(),
  parcelas: vi.fn(),
  despesas: vi.fn(),
  pagoNoMes: vi.fn(),
  contas: vi.fn(),
  pagoNoPeriodo: vi.fn(),
  fluxo: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: {
        ...actual.api.pagamentos,
        dashboard: m.dashboard,
        dashboardDrill: {
          parcelas: m.parcelas, despesas: m.despesas, pagoNoMes: m.pagoNoMes, contas: m.contas,
          pagoNoPeriodo: m.pagoNoPeriodo, fluxo: m.fluxo,
        },
      },
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { nome: "Teste", is_super_usuario: false },
    perms: ["pagamento_auditar"],
    loading: false,
    can: () => false,
  }),
}));

const PAINEL = {
  kpis: {
    saldo_total: "10000.00", disponivel_total: "8000.00", comprometido_total: "1200.00",
    a_pagar_30d: "300.00", vencidas_qtd: 1, vencidas_valor: "900.00", pago_no_mes: "120.00",
    aguardando_aprovacao_qtd: 2, aguardando_autorizacao_qtd: 1,
  },
  fluxo_mensal: [
    { mes: "2026-11", entradas: "0", saidas: "0" },
    { mes: "2026-12", entradas: "5000.00", saidas: "120.00" },
  ],
  por_natureza: [{ codigo: "3.3.90.30", descricao: "Material de consumo", valor: "120.00", id: 3 }],
  por_fonte: [],
  por_secretaria: [{ codigo: "SME", descricao: "Educação", valor: "120.00", id: 9 }],
  top_fornecedores: [],
  top_contratos: [],
  disponibilidade_contas: [
    { id_conta: 1, nome: "Conta Movimento", banco: "BB", grupo_despesa: "x", saldo_atual: "10000.00",
      disponivel: "8800.00", comprometido: "1200.00", bloqueado: "0", insuficiencia: "0",
      abaixo_minimo: false },
  ],
  maiores_debitos: [],
  alertas: { parcelas_vencidas: [], parcelas_7dias: [], contas_abaixo_minimo: [] },
  periodo_inicio: "2026-01-01",
  apurado_em: "2026-12-10T12:00:00",
  filtros_ativos: {},
  total_filtrado: "120.00",
};

async function abrir() {
  const { default: Pagina } = await import("@/app/(app)/m/pagamentos/dashboard/page");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Pagina />
    </QueryClientProvider>,
  );
  await screen.findByText("Indicadores financeiros");
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.dashboard.mockResolvedValue(PAINEL);
});

describe("drill-down da aba Indicadores (SI-85)", { timeout: 20000 }, () => {
  it("SI-110: o sinal diz 'filtrar' nos gráficos que recortam e 'ver' no que abre detalhe", async () => {
    m.dashboard.mockResolvedValue({
      ...PAINEL,
      // Só a linha agregada, sem id: a barra não filtra nada, então não há sinal.
      por_fonte: [{ codigo: "Outras", descricao: "Outras", valor: "120.00", id: null }],
    });
    await abrir();
    expect(screen.getByText("Clique nas barras para ver as movimentações do mês")).toBeInTheDocument();
    // Secretaria e natureza; fonte (sem id), fornecedores e contratos (vazios) ficam de fora.
    expect(screen.getAllByText("Clique nas barras para filtrar o painel")).toHaveLength(2);
  });

  it("'Disponível' lista as contas ativas e o total soma a coluna Disponível", async () => {
    m.contas.mockResolvedValue({
      itens: [
        { id_conta: 1, nome: "Conta Movimento", banco: "BB", saldo_atual: "9000.00",
          comprometido: "1200.00", bloqueado: "0", disponivel: "7800.00" },
        { id_conta: 2, nome: "FUNDEB", banco: "CEF", saldo_atual: "1000.00",
          comprometido: "800.00", bloqueado: "0", disponivel: "200.00" },
      ],
    });
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: /^Disponível/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Disponível" });
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("2 contas");
    expect(within(dialogo).getByTestId("drill-total").textContent?.replace(/\s/g, " ")).toBe("R$ 8.000,00");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
    // Sem pagamento_cadastro a conta não leva ao caixa.
    expect(within(dialogo).queryByRole("link", { name: /FUNDEB/ })).toBeNull();
  });

  it("cartão 'Vencidas' abre as parcelas vencidas e confere com o cartão", async () => {
    m.parcelas.mockResolvedValue({
      chave: "vencidas", rotulo: "Vencidas", tipo: "parcela",
      itens: [parcela({ id: 5, id_debito: 50, nome_fornecedor: "Construtora Norte", valor: "900.00" })],
    });
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: /^Vencidas/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Parcelas vencidas" });
    expect(m.parcelas).toHaveBeenCalledWith("vencidas", undefined, undefined);
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("1 parcela");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
    expect(within(dialogo).getByRole("link", { name: /Construtora Norte/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/50",
    );
  });

  it("'Aguardando aprovação' abre as despesas (antes só levava à Visão geral)", async () => {
    m.despesas.mockResolvedValue({
      chave: "aguardando_aprovacao", rotulo: "", tipo: "debito",
      itens: [
        parcela({ id: 1, id_debito: 1, nome_fornecedor: "A", valor: "10.00" }),
        parcela({ id: 2, id_debito: 2, nome_fornecedor: "B", valor: "20.00" }),
      ],
    });
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: /^Aguardando aprovação/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Aguardando aprovação" });
    expect(m.despesas).toHaveBeenCalledWith("aguardando_aprovacao", undefined);
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("2 despesas");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("'Pago no mês' lista os pagamentos; aporte não vira link", async () => {
    m.pagoNoMes.mockResolvedValue({
      chave: "pago_no_mes", rotulo: "Pago no mês",
      itens: [pagamento({ id: 1, valor: "120.00", id_debito: 50, nome_fornecedor: "Gráfica Sol" })],
    });
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: /^Pago no mês/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Pago no mês" });
    expect(await within(dialogo).findByRole("link", { name: /Gráfica Sol/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/50",
    );
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
  });

  it("fluxo mensal: o atalho de um mês abre as entradas daquele mês, não do primeiro", async () => {
    m.fluxo.mockResolvedValue({
      chave: "2026-12:ENTRADA", rotulo: "2026-12",
      itens: [pagamento({ id: 9, tipo: "ENTRADA", origem: "APORTE", valor: "5000.00", id_debito: null,
        nome_fornecedor: null, descricao_debito: null, descricao: "Repasse" })],
    });
    await abrir();
    const atalhos = screen.getByRole("list", { name: "Abrir as movimentações de um mês" });
    const botoes = within(atalhos).getAllByRole("button");
    await userEvent.click(botoes[2]); // 2º mês, entradas
    const dialogo = await screen.findByRole("dialog", { name: /^Entradas de/ });
    expect(m.fluxo).toHaveBeenCalledWith("2026-12", "ENTRADA", 12, undefined);
    expect(await within(await within(dialogo).findByRole("table")).findByText("Aporte")).toBeInTheDocument();
    expect(within(dialogo).queryByRole("link", { name: /Aporte/ })).toBeNull();
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
  });

  it("'Ver pagamentos' de um gráfico confere com a soma das barras dele", async () => {
    m.pagoNoPeriodo.mockResolvedValue({
      chave: "pago_no_periodo", rotulo: "",
      itens: [pagamento({ id: 1, valor: "120.00", id_debito: 50, nome_fornecedor: "Gráfica Sol" })],
    });
    await abrir();
    const [verSecretaria] = screen.getAllByRole("button", { name: "Ver pagamentos" });
    await userEvent.click(verSecretaria);
    const dialogo = await screen.findByRole("dialog", { name: "Pago no período" });
    expect(m.pagoNoPeriodo).toHaveBeenCalledWith(12, {});
    expect(await within(dialogo).findByRole("status")).toHaveTextContent("Confere com o gráfico");
  });

  it("comprometido de uma conta (Disponibilidade por conta) busca só aquela conta", async () => {
    m.parcelas.mockResolvedValue({
      chave: "comprometido", rotulo: "", tipo: "parcela",
      itens: [parcela({ id: 5, id_debito: 50, nome_fornecedor: "Construtora Norte", valor: "1200.00", vencida: false })],
    });
    await abrir();
    await userEvent.click(screen.getByRole("button", { name: /Comprometido: .* ver parcelas/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Comprometido em Conta Movimento" });
    expect(m.parcelas).toHaveBeenCalledWith("comprometido", 1, undefined);
    await waitFor(() =>
      expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão"),
    );
  });
});
