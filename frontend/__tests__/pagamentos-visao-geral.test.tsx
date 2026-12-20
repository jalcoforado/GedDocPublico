/**
 * Visão geral de pagamentos × permissão de caixa.
 *
 * O painel de caixa exige `pagamento_cadastro` no backend. A tela o consultava
 * para todo mundo: quem não tinha a permissão levava 403 e via "Nenhuma conta
 * cadastrada" — uma informação falsa, não uma ausência.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TOPO_VAZIO } from "./apoio/topoVazio";

const estado = { perms: [] as string[] };
const painelMock = vi.fn(() =>
  Promise.resolve([
    { id_conta: 1, nome: "Conta Movimento", disponivel: "900.00", comprometido: "100.00", saldo_atual: "1000.00" },
  ]),
);
const comprometidoMock = vi.fn(() =>
  Promise.resolve({
    chave: "conta-1", rotulo: "Conta Movimento", tipo: "parcela" as const,
    itens: [
      { id: 71, id_debito: 8, nome_fornecedor: "Gráfica Sol", descricao: "Cartilhas", valor: "60.00",
        urgente: false, criado_em: "2026-12-01T10:00:00", parado_desde: null, parcela_numero: 1,
        qtd_parcelas: 2, vencimento: "2026-12-20", vencida: false },
      { id: 72, id_debito: 9, nome_fornecedor: "Posto Central", descricao: "Combustível", valor: "40.00",
        urgente: false, criado_em: "2026-12-01T10:00:00", parado_desde: null, parcela_numero: 1,
        qtd_parcelas: 1, vencimento: "2026-12-22", vencida: false },
    ],
  }),
);
const filaMock = vi.fn(() =>
  Promise.resolve({
    solicitar: [{ id: 7, nome_fornecedor: "Fornecedor X", valor_total: "50.00", descricao: "Teste" }],
    validar: [], encaminhar: [], autorizar: [], liberar: [], pagar: [], pendencias_ajuste: [],
  }),
);

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: {
        ...actual.api.pagamentos,
        minhaFila: filaMock,
        panoramaTopo: () => Promise.resolve(TOPO_VAZIO),
        caixa: { ...actual.api.pagamentos.caixa, painel: painelMock, comprometido: comprometidoMock },
      },
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { nome: "Teste", is_super_usuario: false },
    perms: estado.perms,
    loading: false,
    can: (codigo: string) => estado.perms.includes(codigo),
  }),
}));

async function abrir() {
  const { default: Pagina } = await import("@/app/(app)/m/pagamentos/page");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Pagina />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(filaMock).toHaveBeenCalled());
}

beforeEach(() => {
  painelMock.mockClear();
  filaMock.mockClear();
});

describe("visão geral de pagamentos", () => {
  it("sem pagamento_cadastro: não consulta o caixa nem mostra a seção", async () => {
    estado.perms = ["pagamento_validar"];
    await abrir();
    await screen.findByText("Meus rascunhos");
    expect(painelMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Caixa" })).toBeNull();
    expect(screen.queryByText("Nenhuma conta bancária cadastrada")).toBeNull();
  });

  it("com pagamento_cadastro: mostra o caixa e o caminho até a tela", async () => {
    estado.perms = ["pagamento_cadastro"];
    await abrir();
    expect(await screen.findByText("Conta Movimento")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ver caixa" })).toHaveAttribute(
      "href", "/m/pagamentos/caixa",
    );
  });

  it("SI-82: cada etapa é um cartão do Painel de controle; sem acesso, sem link nem 'Ver detalhe'", async () => {
    estado.perms = ["pagamento_solicitar"];
    filaMock.mockImplementationOnce(() =>
      Promise.resolve({
        solicitar: [{ id: 7, nome_fornecedor: "Fornecedor X", valor_total: "50.00", descricao: "Teste" }],
        validar: [], encaminhar: [], autorizar: [], liberar: [],
        pagar: null, // o perfil não alcança a tesouraria
        pendencias_ajuste: [],
      } as never),
    );
    await abrir();
    const etapas = await screen.findByRole("navigation", { name: "Etapas do pagamento" });
    expect(within(etapas).getAllByText("Ver detalhe")).toHaveLength(4);
    // SI-85: o cartão abre o drill-down, e o caminho para a fila fica no rodapé dele.
    const solicitar = within(etapas).getByRole("button", { name: /^Solicitar/ });
    expect(solicitar).toHaveTextContent("rascunhos seus");
    await userEvent.click(solicitar);
    const dialogo = await screen.findByRole("dialog", { name: "Meus rascunhos" });
    expect(within(dialogo).getByRole("link", { name: /Abrir as solicitações/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes",
    );
    await userEvent.keyboard("{Escape}");

    const pagar = within(etapas).getByText("Pagar", { selector: "span" }).closest("div.rounded-card")!;
    expect(pagar.tagName).toBe("DIV");
    expect(pagar).toHaveTextContent("sem acesso");
    expect(within(etapas).queryByRole("link", { name: /^Pagar/ })).toBeNull();
    // Sem numeração no rótulo, como os cartões do Painel de controle.
    expect(within(etapas).queryByText(/^\d\. /)).toBeNull();
  });

  it("SI-84: o cartão 'Autorizar despesa' abre o drill-down com as despesas e o total confere", async () => {
    estado.perms = ["pagamento_autorizar"];
    filaMock.mockImplementationOnce(() =>
      Promise.resolve({
        solicitar: [], validar: [], encaminhar: [], liberar: [], pagar: [], pendencias_ajuste: [],
        autorizar: [
          { id: 41, nome_fornecedor: "Papelaria Pacatuba", valor_total: "22410.00", descricao: "Material de expediente",
            urgente: true, criado_em: "2026-12-01T10:00:00" },
          { id: 42, nome_fornecedor: "Clínica Imagem", valor_total: "54800.00", descricao: "Tomografias",
            urgente: false, criado_em: "2026-12-03T10:00:00" },
        ],
      } as never),
    );
    await abrir();
    const etapas = await screen.findByRole("navigation", { name: "Etapas do pagamento" });
    const cartao = within(etapas).getByRole("button", { name: /^Autorizar despesa/ });
    expect(cartao).toHaveTextContent("2");
    await userEvent.click(cartao);

    const dialogo = await screen.findByRole("dialog", { name: "Despesas a autorizar" });
    expect(within(dialogo).getByTestId("drill-quantidade")).toHaveTextContent("2 despesas");
    // Indicadores do módulo Despesa (DrillDespesas).
    const indicadores = within(dialogo).getByRole("list", { name: "Indicadores" });
    expect(indicadores).toHaveTextContent(/Urgentes\s*1/);
    expect(indicadores).toHaveTextContent(/Maior valor\s*R\$\s54\.800,00/);
    expect(within(dialogo).getByTestId("drill-total").textContent?.replace(/\s/g, " ")).toBe("R$ 77.210,00");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
    expect(within(dialogo).getByRole("link", { name: /Papelaria Pacatuba/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/41",
    );
    expect(within(dialogo).getByRole("link", { name: /Abrir a fila de autorização/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/autoridade",
    );
  });

  it("SI-85: 'Aprovar' junta as duas filas e 'Liberar pagamento' lista parcelas", async () => {
    estado.perms = ["pagamento_validar", "pagamento_gerir", "pagamento_autorizar"];
    const debito = (id: number, nome: string, valor: string) =>
      ({ id, nome_fornecedor: nome, valor_total: valor, descricao: "Objeto", urgente: false,
         criado_em: "2026-12-01T10:00:00" });
    filaMock.mockImplementationOnce(() =>
      Promise.resolve({
        solicitar: [], autorizar: [], pagar: [], pendencias_ajuste: [],
        validar: [debito(51, "Credor A", "100.00")],
        encaminhar: [debito(52, "Credor B", "200.00"), debito(53, "Credor C", "300.00")],
        liberar: [
          { id: 91, id_debito: 61, numero: 2, valor: "1250.00", vencimento: "2026-11-30",
            nome_fornecedor: "Construtora Norte", descricao_debito: "Reforma", vencida: true },
        ],
      } as never),
    );
    await abrir();
    const etapas = await screen.findByRole("navigation", { name: "Etapas do pagamento" });

    await userEvent.click(within(etapas).getByRole("button", { name: /^Aprovar/ }));
    let dialogo = await screen.findByRole("dialog", { name: "Despesas a aprovar" });
    expect(within(dialogo).getByTestId("drill-quantidade")).toHaveTextContent("3 despesas");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o cartão");
    // Leva à primeira fila da etapa que tem algo, como o próprio cartão.
    expect(within(dialogo).getByRole("link", { name: /Abrir a fila/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/validacao",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(within(etapas).getByRole("button", { name: /^Liberar pagamento/ }));
    dialogo = await screen.findByRole("dialog", { name: "Parcelas a liberar" });
    expect(within(dialogo).getByTestId("drill-quantidade")).toHaveTextContent("1 parcela");
    expect(within(dialogo).getByText(/venceu 30\/11\/2026/)).toBeInTheDocument();
    expect(within(dialogo).getByRole("link", { name: /Construtora Norte/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/61",
    );
  });

  it("SI-85: o Comprometido de uma conta abre as parcelas que o reservam e confere com a tabela", async () => {
    estado.perms = ["pagamento_cadastro"];
    await abrir();
    await userEvent.click(await screen.findByRole("button", { name: /^Comprometido em Conta Movimento/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Comprometido em Conta Movimento" });
    expect(comprometidoMock).toHaveBeenCalledWith(1);
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("2 parcelas");
    expect(within(dialogo).getByText("1 de 2")).toBeInTheDocument();
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com a tabela");
  });

  it("os links dos cards apontam para a rota atual, não para o redirecionamento antigo", async () => {
    estado.perms = ["pagamento_solicitar"];
    await abrir();
    await screen.findByText("Meus rascunhos");
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "");
    expect(hrefs.some((h) => h.startsWith("/m/pagamentos/solicitacoes"))).toBe(true);
    expect(hrefs.filter((h) => h.includes("contas-a-pagar"))).toEqual([]);
  });
});
