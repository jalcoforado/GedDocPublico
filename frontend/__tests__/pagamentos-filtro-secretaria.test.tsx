/**
 * SI-95 — valor em R$ por etapa e filtro por secretaria no painel de Despesa.
 *
 * A secretaria mora na URL (`?unidade=`): ela decide o que a Visão geral e
 * os Indicadores pedem ao backend, segue na troca de aba, e o seletor a
 * troca sem recarregar a página. Os cartões de etapa mostram o volume em R$
 * ao lado da quantidade.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SECRETARIAS_CREDORES_VAZIO, TOPO_VAZIO } from "./apoio/topoVazio";

const nav = vi.hoisted(() => ({ busca: "", pathname: "/m/pagamentos" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.busca),
  usePathname: () => nav.pathname,
}));

const m = vi.hoisted(() => ({
  minhaFila: vi.fn(),
  panoramaTopo: vi.fn(),
  secretariasCredores: vi.fn(),
  panorama: vi.fn(),
  itensDaEtapa: vi.fn(),
  secretarias: vi.fn(),
  dashboard: vi.fn(),
  despesas: vi.fn(),
  parcelas: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: {
        ...actual.api.pagamentos,
        minhaFila: m.minhaFila,
        panoramaTopo: m.panoramaTopo,
        secretariasCredores: m.secretariasCredores,
        panorama: m.panorama,
        itensDaEtapa: m.itensDaEtapa,
        secretarias: m.secretarias,
        dashboard: m.dashboard,
        dashboardDrill: { ...actual.api.pagamentos.dashboardDrill, despesas: m.despesas, parcelas: m.parcelas },
      },
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { nome: "Teste", is_super_usuario: false },
    perms: ["pagamento_autorizar"],
    loading: false,
    can: (c: string) => c !== "pagamento_cadastro",
  }),
}));

const debito = (id: number, valor: string) => ({
  id, nome_fornecedor: `Fornecedor ${id}`, valor_total: valor, descricao: "Objeto",
});

const PANORAMA = {
  etapas: [
    { chave: "gestor", rotulo: "Com o gestor", qtd: 1, valor: "250.00" },
    { chave: "validacao", rotulo: "Em validação", qtd: 0, valor: "0" },
    { chave: "autoridade", rotulo: "A autorizar", qtd: 2, valor: "206000.00" },
    { chave: "liberar", rotulo: "A liberar", qtd: 0, valor: "0" },
    { chave: "pagar", rotulo: "A pagar", qtd: 0, valor: "0" },
  ],
  envelhecimento: [{ faixa: "Até 3 dias", qtd: 3, valor: "206250.00" }],
  fluxo_semanal: [{ semana: "2026-12-07", rotulo: "07/12", entraram: 3, autorizadas: 0 }],
  em_curso_qtd: 3,
  em_curso_valor: "206250.00",
  mais_antigo_dias: 1,
  apurado_em: "2026-12-13T10:00:00",
};

function renderizar(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  nav.busca = "";
  nav.pathname = "/m/pagamentos";
  m.secretarias.mockResolvedValue([
    { id: 5, sigla: "SME", nome: "Secretaria de Educação" },
    { id: 6, sigla: null, nome: "Secretaria de Saúde" },
  ]);
  m.panorama.mockResolvedValue(PANORAMA);
  m.panoramaTopo.mockResolvedValue(TOPO_VAZIO);
  m.secretariasCredores.mockResolvedValue(SECRETARIAS_CREDORES_VAZIO);
  m.minhaFila.mockResolvedValue({
    solicitar: null, validar: null, encaminhar: null,
    autorizar: [debito(1, "200000.00"), debito(2, "6000.00")],
    liberar: null, pagar: null, pendencias_ajuste: [],
  });
});

describe("Visão geral filtrada por secretaria (SI-95)", { timeout: 20000 }, () => {
  it("sem filtro, consulta tudo; o cartão mostra R$ e quantidade", async () => {
    const { default: Pagina } = await import("@/app/(app)/m/pagamentos/page");
    renderizar(<Pagina />);
    await waitFor(() => expect(m.minhaFila).toHaveBeenCalledWith(undefined));
    expect(m.panorama).toHaveBeenCalledWith(undefined);
    expect(m.panoramaTopo).toHaveBeenCalledWith(undefined);
    expect(m.secretariasCredores).toHaveBeenCalledWith(undefined);
    const etapas = await screen.findByRole("navigation", { name: "Etapas do pagamento" });
    // 200.000 + 6.000 = "R$ 206 mil · 2 processos", como o Ramom pediu.
    expect(within(etapas).getByText(/^R\$\s206\smil · 2 processos$/)).toBeInTheDocument();
  });

  it("com ?unidade=5, a fila, o panorama e os drills vão com a secretaria", async () => {
    nav.busca = "unidade=5";
    m.itensDaEtapa.mockResolvedValue({ chave: "gestor", rotulo: "Com o gestor", tipo: "debito", itens: [] });
    const { default: Pagina } = await import("@/app/(app)/m/pagamentos/page");
    renderizar(<Pagina />);
    await waitFor(() => expect(m.minhaFila).toHaveBeenCalledWith(5));
    expect(m.panorama).toHaveBeenCalledWith(5);
    expect(m.panoramaTopo).toHaveBeenCalledWith(5);
    expect(m.secretariasCredores).toHaveBeenCalledWith(5);

    const seletor = await screen.findByRole("combobox", { name: "Filtrar por secretaria" });
    await waitFor(() => expect(seletor).toHaveValue("5"));
    expect(within(seletor).getByRole("option", { name: "SME — Secretaria de Educação" })).toBeInTheDocument();

    // O drill de uma etapa do gráfico pede a mesma secretaria.
    const lista = await screen.findByRole("list", { name: "Abrir uma etapa" });
    await userEvent.click(within(lista).getAllByRole("button")[0]);
    await waitFor(() => expect(m.itensDaEtapa).toHaveBeenCalledWith("gestor", 5));

    // A aba Indicadores leva a secretaria junto.
    const abas = screen.getByRole("navigation", { name: "Visão do financeiro" });
    expect(within(abas).getByRole("link", { name: "Indicadores" })).toHaveAttribute(
      "href",
      "/m/pagamentos/dashboard?unidade=5",
    );
    // O caixa avisa que não se recorta (aqui sem permissão de caixa, não aparece).
    expect(screen.queryByText(/O caixa não se recorta/)).toBeNull();
  });

  it("o seletor troca a secretaria na URL, sem recarregar", async () => {
    const espiao = vi.spyOn(window.history, "replaceState");
    const { default: Pagina } = await import("@/app/(app)/m/pagamentos/page");
    renderizar(<Pagina />);
    const seletor = await screen.findByRole("combobox", { name: "Filtrar por secretaria" });
    await screen.findByRole("option", { name: "Secretaria de Saúde" });
    await userEvent.selectOptions(seletor, "6");
    expect(String(espiao.mock.calls.at(-1)?.[2])).toMatch(/[?&]unidade=6$/);
    await userEvent.selectOptions(seletor, "");
    expect(String(espiao.mock.calls.at(-1)?.[2])).not.toMatch(/unidade=/);
    espiao.mockRestore();
  });
});

describe("Indicadores filtrados por secretaria (SI-95)", { timeout: 20000 }, () => {
  const PAINEL = {
    kpis: {
      saldo_total: "10000.00", disponivel_total: "8000.00", comprometido_total: "1200.00",
      a_pagar_30d: "300.00", vencidas_qtd: 0, vencidas_valor: "0", pago_no_mes: "0",
      aguardando_aprovacao_qtd: 1, aguardando_autorizacao_qtd: 0,
    },
    fluxo_mensal: [], por_natureza: [], por_fonte: [],
    por_secretaria: [{ codigo: "SME", descricao: "Educação", valor: "120.00", id: 5 }],
    top_fornecedores: [], top_contratos: [], disponibilidade_contas: [], maiores_debitos: [],
    alertas: { parcelas_vencidas: [], parcelas_7dias: [], contas_abaixo_minimo: [], contas_desatualizadas: [] },
    periodo_inicio: "2026-01-01", apurado_em: "2026-12-13T10:00:00",
    filtros_ativos: { unidade: 5 }, total_filtrado: "120.00",
  };

  it("a secretaria da URL é o recorte 'unidade' e vale para os cartões de despesa", async () => {
    nav.busca = "unidade=5";
    nav.pathname = "/m/pagamentos/dashboard";
    m.dashboard.mockResolvedValue(PAINEL);
    m.despesas.mockResolvedValue({ chave: "aguardando_aprovacao", rotulo: "x", tipo: "debito", itens: [] });
    m.parcelas.mockResolvedValue({ chave: "comprometido", rotulo: "x", tipo: "parcela", itens: [] });
    const { default: Pagina } = await import("@/app/(app)/m/pagamentos/dashboard/page");
    renderizar(<Pagina />);
    await waitFor(() => expect(m.dashboard).toHaveBeenCalledWith(12, { unidade: 5 }));

    // O recorte aparece com o nome da secretaria e o aviso diz o que segue consolidado.
    expect(
      await screen.findByRole("button", { name: "Remover filtro Secretaria: SME — Secretaria de Educação" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/A secretaria recorta também os indicadores de despesa/)).toBeInTheDocument();

    // Drill de cartão de despesa: com a secretaria. Comprometido: sem ela.
    await userEvent.click(screen.getByRole("button", { name: /Aguardando aprovação/ }));
    await waitFor(() => expect(m.despesas).toHaveBeenCalledWith("aguardando_aprovacao", 5));
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: /^Comprometido/ }));
    await waitFor(() => expect(m.parcelas).toHaveBeenCalledWith("comprometido", undefined, undefined));
  });
});
