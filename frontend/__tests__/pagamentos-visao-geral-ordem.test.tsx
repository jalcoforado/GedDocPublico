/**
 * SI-107 — a Visão geral da Despesa na ordem pedida pelo Ramom (17/12):
 * os 4 cards → "Despesas por etapa do processo" → fluxo de caixa →
 * disponibilidade por conta → espera e ritmo semanal → filas.
 *
 * O fluxo de caixa (12 meses, com a frase do mês corrente) e a
 * disponibilidade vêm da aba Indicadores e continuam abrindo o detalhe. Com
 * secretaria (decisão do usuário), o fluxo recorta só as SAÍDAS; entradas e
 * disponibilidade seguem consolidadas, e a tela diz isso.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SECRETARIAS_CREDORES_VAZIO, TOPO_VAZIO } from "./apoio/topoVazio";

const nav = vi.hoisted(() => ({ busca: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.busca),
  usePathname: () => "/m/pagamentos",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const m = vi.hoisted(() => ({
  minhaFila: vi.fn(),
  panorama: vi.fn(),
  dashboard: vi.fn(),
  fluxo: vi.fn(),
  parcelas: vi.fn(),
  secretarias: vi.fn(),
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
        panorama: m.panorama,
        panoramaTopo: () => Promise.resolve(TOPO_VAZIO),
        secretariasCredores: () => Promise.resolve(SECRETARIAS_CREDORES_VAZIO),
        secretarias: m.secretarias,
        dashboard: m.dashboard,
        dashboardDrill: { ...actual.api.pagamentos.dashboardDrill, fluxo: m.fluxo, parcelas: m.parcelas },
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

const PANORAMA = {
  etapas: [
    { chave: "gestor", rotulo: "Com o gestor", qtd: 1, valor: "300.00" },
    { chave: "validacao", rotulo: "Em validação", qtd: 0, valor: "0" },
    { chave: "autoridade", rotulo: "A autorizar", qtd: 0, valor: "0" },
    { chave: "liberar", rotulo: "A liberar", qtd: 0, valor: "0" },
    { chave: "pagar", rotulo: "A pagar", qtd: 0, valor: "0" },
  ],
  envelhecimento: [
    { faixa: "Até 3 dias", qtd: 1, valor: "300.00" },
    { faixa: "4 a 7 dias", qtd: 0, valor: "0" },
    { faixa: "8 a 15 dias", qtd: 0, valor: "0" },
  ],
  fluxo_semanal: [{ semana: "2026-12-14", rotulo: "14/12", entraram: 1, autorizadas: 0 }],
  em_curso_qtd: 1,
  em_curso_valor: "300.00",
  mais_antigo_dias: 2,
};

const PAINEL = {
  fluxo_mensal: [
    { mes: "2026-11", entradas: "0", saidas: "0" },
    { mes: "2026-12", entradas: "5000.00", saidas: "120.00" },
  ],
  disponibilidade_contas: [
    { id_conta: 1, nome: "Conta Movimento", banco: "BB", grupo_despesa: "x", saldo_atual: "10000.00",
      disponivel: "8800.00", comprometido: "1200.00", bloqueado: "0", insuficiencia: "0", abaixo_minimo: false },
  ],
};

const FILA = { solicitar: [], validar: [], encaminhar: [], autorizar: [], liberar: [], pagar: [], pendencias_ajuste: [] };

async function abrir() {
  const { default: Pagina } = await import("@/app/(app)/m/pagamentos/page");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Pagina />
    </QueryClientProvider>,
  );
  await screen.findByRole("navigation", { name: "Etapas do pagamento" });
}

/** `a` vem antes de `b` no documento. */
function antes(a: Element, b: Element) {
  return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  nav.busca = "";
  m.minhaFila.mockResolvedValue(FILA);
  m.panorama.mockResolvedValue(PANORAMA);
  m.dashboard.mockResolvedValue(PAINEL);
  m.secretarias.mockResolvedValue([{ id: 5, codigo: "SMS", descricao: "Saúde" }]);
});

describe("Visão geral na ordem do SI-107", { timeout: 20000 }, () => {
  it("cards → etapas → fluxo de caixa → disponibilidade → secretarias e credores (SI-108) → espera → filas", async () => {
    await abrir();
    const fluxo = await screen.findByText("Fluxo de caixa mensal");
    const ordem = [
      screen.getByRole("region", { name: "Despesas por etapa do processo" }),
      fluxo,
      screen.getByRole("region", { name: "Disponibilidade por conta" }),
      screen.getByRole("region", { name: "Quanto cada secretaria tem a caminho?" }),
      screen.getByRole("region", { name: "Quem são os maiores credores?" }),
      screen.getByRole("region", { name: "Há quanto tempo as despesas esperam?" }),
      screen.getByRole("navigation", { name: "Etapas do pagamento" }),
      screen.getByRole("region", { name: "Na sua mesa" }),
    ];
    for (let i = 1; i < ordem.length; i++) expect(antes(ordem[i - 1], ordem[i]), `posição ${i}`).toBe(true);
    // Os 12 meses padrão, com a mesma chave da aba Indicadores, sem secretaria.
    expect(m.dashboard).toHaveBeenCalledWith(12, {});
    // A tabela "Caixa" antiga saiu.
    expect(screen.queryByRole("heading", { name: "Caixa" })).toBeNull();
  });

  it("a frase do mês corrente diz o que entrou, saiu e o saldo, e abre o detalhe", async () => {
    m.fluxo.mockResolvedValue({ chave: "2026-12:SAIDA", rotulo: "2026-12", itens: [] });
    await abrir();
    const frase = (await screen.findByText(/^Em dezembro, entraram/)).closest("p")!;
    expect(frase.textContent?.replace(/\s/g, " ")).toBe(
      "Em dezembro, entraram R$ 5.000,00 e saíram R$ 120,00: saldo do mês de R$ 4.880,00.",
    );
    await userEvent.click(within(frase).getByRole("button", { name: /120,00/ }));
    await screen.findByRole("dialog", { name: /^Saídas de dez/ });
    expect(m.fluxo).toHaveBeenCalledWith("2026-12", "SAIDA", 12, undefined);
  });

  it("com ?unidade=5: as saídas vão com a secretaria, e a tela avisa o que segue consolidado", async () => {
    nav.busca = "unidade=5";
    m.fluxo.mockResolvedValue({ chave: "2026-12:SAIDA", rotulo: "2026-12", itens: [] });
    await abrir();
    await waitFor(() => expect(m.dashboard).toHaveBeenCalledWith(12, { unidade: 5 }));
    expect(await screen.findByText(/as saídas são só os pagamentos das despesas dela/)).toBeInTheDocument();
    expect(screen.getByText(/A disponibilidade não se recorta por secretaria/)).toBeInTheDocument();
    const frase = screen.getByText(/^Em dezembro, entraram/).closest("p")!;
    expect(frase).toHaveTextContent("(saídas só desta secretaria)");

    await userEvent.click(within(frase).getByRole("button", { name: /120,00/ }));
    const dialogo = await screen.findByRole("dialog", { name: /^Saídas de dez/ });
    expect(m.fluxo).toHaveBeenCalledWith("2026-12", "SAIDA", 12, 5);
    expect(dialogo).toHaveTextContent("Pagamentos das despesas desta secretaria");

    // Entradas: o backend as mantém consolidadas; a tela não muda a pergunta.
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(frase).getByRole("button", { name: /5\.000,00/ }));
    await screen.findByRole("dialog", { name: /^Entradas de dez/ });
    expect(m.fluxo).toHaveBeenLastCalledWith("2026-12", "ENTRADA", 12, 5);
  });

  it("o drill do fluxo aberto enquanto o panorama carrega não fecha quando ele chega", async () => {
    let chegar!: (v: typeof PANORAMA) => void;
    m.panorama.mockReturnValue(new Promise((r) => (chegar = r)));
    m.fluxo.mockResolvedValue({ chave: "2026-12:SAIDA", rotulo: "2026-12", itens: [] });
    await abrir();
    const frase = (await screen.findByText(/^Em dezembro, entraram/)).closest("p")!;
    await userEvent.click(within(frase).getByRole("button", { name: /120,00/ }));
    await screen.findByRole("dialog", { name: /^Saídas de dez/ });
    chegar(PANORAMA);
    await screen.findByRole("region", { name: "Despesas por etapa do processo" });
    expect(screen.getByRole("dialog", { name: /^Saídas de dez/ })).toBeInTheDocument();
  });

  it("panorama sem despesas em curso: o caixa continua na tela", async () => {
    m.panorama.mockResolvedValue({
      ...PANORAMA,
      etapas: PANORAMA.etapas.map((e) => ({ ...e, qtd: 0, valor: "0" })),
      em_curso_qtd: 0,
    });
    await abrir();
    expect(await screen.findByText("Fluxo de caixa mensal")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Disponibilidade por conta" })).toBeInTheDocument();
  });
});
