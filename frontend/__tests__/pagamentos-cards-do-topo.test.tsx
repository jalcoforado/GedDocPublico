/**
 * Os 4 cards grandes do topo da Visão geral da Despesa (SI-105).
 *
 * O que importa: cada card mostra o total que veio da API e diz "Ver
 * detalhes"; o detalhe traz os campos que o card pede e confere com o card;
 * o card 3 agrupa as contas por fonte e avisa quando o que aguarda
 * autorização passa do não comprometido; a secretaria vai para a consulta.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TopoVisaoGeral } from "@/lib/api";

const TOPO: TopoVisaoGeral = {
  saldo_total: "20000.00",
  autorizado_nao_pago_total: "900.00",
  autorizado_nao_pago_qtd: 1,
  nao_comprometido_total: "18800.00",
  aguardando_total: "10200.00",
  aguardando_qtd: 2,
  fontes_excedidas: 1,
  contas: [
    {
      id_conta: 1, nome: "Conta Saúde", banco: "Banco do Brasil", agencia: "1234", conta: "****5678-9",
      id_fonte: 10, fonte_codigo: "1500", fonte_descricao: "Recursos próprios",
      // 17:30 em UTC = 14:30 em Brasília, no mesmo dia do extrato.
      ultimo_extrato: "2026-12-09", ultimo_extrato_importado_em: "2026-12-09T17:30:00", dias_sem_extrato: 10,
      saldo_atual: "10000.00", comprometido: "0.00", bloqueado: "300.00", nao_comprometido: "9700.00",
    },
    {
      id_conta: 2, nome: "Conta FUNDEB", banco: "Caixa", agencia: "0001", conta: "****4321",
      id_fonte: 20, fonte_codigo: "1540", fonte_descricao: "FUNDEB",
      ultimo_extrato: null, ultimo_extrato_importado_em: null, dias_sem_extrato: null,
      saldo_atual: "10000.00", comprometido: "900.00", bloqueado: "0.00", nao_comprometido: "9100.00",
    },
  ],
  fontes: [
    { id_fonte: 20, codigo: "1540", descricao: "FUNDEB", nao_comprometido: "9100.00",
      aguardando_autorizacao: "9500.00", qtd_aguardando: 1, excede: true },
    { id_fonte: 10, codigo: "1500", descricao: "Recursos próprios", nao_comprometido: "9700.00",
      aguardando_autorizacao: "700.00", qtd_aguardando: 1, excede: false },
  ],
  autorizado_nao_pago: [
    { id: 91, id_debito: 9, nome_fornecedor: "Construtora Norte", descricao: "Reforma da escola",
      secretaria: "Secretaria de Educação", fonte_codigo: "1540", fonte_descricao: "FUNDEB",
      valor: "900.00", parcela_numero: 1, qtd_parcelas: 1, vencimento: "2026-12-30", urgente: false,
      autorizado_em: "2026-12-07T13:00:00", dias_autorizado: 12 },
  ],
  aguardando_autorizacao: [
    { id: 5, id_debito: 5, nome_fornecedor: "Posto Central", descricao: "Combustível",
      secretaria: "Secretaria de Saúde", fonte_codigo: "1500", fonte_descricao: "Recursos próprios",
      valor: "700.00", urgente: true, parado_desde: null, acima_do_nao_comprometido: false },
    { id: 6, id_debito: 6, nome_fornecedor: "Livraria Sol", descricao: "Livros didáticos",
      secretaria: "Secretaria de Educação", fonte_codigo: "1540", fonte_descricao: "FUNDEB",
      valor: "9500.00", urgente: false, parado_desde: null, acima_do_nao_comprometido: true },
  ],
  apurado_em: "2026-12-19T15:00:00",
};

const topoMock = vi.fn((_unidade?: number) => Promise.resolve(TOPO));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, pagamentos: { ...actual.api.pagamentos, panoramaTopo: topoMock } },
  };
});

async function montar(unidade?: number) {
  const { CardsDoTopo } = await import("@/components/pagamentos/CardsDoTopo");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <CardsDoTopo unidade={unidade} />
    </QueryClientProvider>,
  );
  await screen.findByText("R$ 20.000,00");
}

function card(rotulo: string) {
  return screen.getByText(rotulo).closest("button") as HTMLButtonElement;
}

beforeEach(() => topoMock.mockClear());

describe("cards do topo da Visão geral (SI-105)", () => {
  it("os 4 cards com o total e o 'Ver detalhes'", async () => {
    await montar();
    for (const [rotulo, valor] of [
      ["Saldo nas contas", "R$ 20.000,00"],
      ["Autorizado e não pago", "R$ 900,00"],
      ["Saldo não comprometido", "R$ 18.800,00"],
      ["Aguardando autorização", "R$ 10.200,00"],
    ]) {
      const c = card(rotulo);
      expect(within(c).getByText(valor)).toBeInTheDocument();
      expect(within(c).getByText("Ver detalhes")).toBeInTheDocument();
    }
    expect(within(card("Saldo não comprometido")).getByText(/1 fonte com mais aguardando/)).toBeInTheDocument();
    expect(within(card("Aguardando autorização")).getByText(/1 urgente/)).toBeInTheDocument();
  });

  it("saldo nas contas: fonte, agência e conta, último extrato, e confere com o card", async () => {
    await montar();
    await userEvent.click(card("Saldo nas contas"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Banco do Brasil · ag. 1234 · conta ****5678-9")).toBeInTheDocument();
    expect(within(dialogo).getByText("1500 · Recursos próprios")).toBeInTheDocument();
    // Hora LOCAL (Brasília), não a UTC que vem da API.
    expect(within(dialogo).getByText("09/12/2026 às 14:30")).toBeInTheDocument();
    expect(within(dialogo).queryByText(/17:30/)).not.toBeInTheDocument();
    expect(within(dialogo).getByText("há 10 dias")).toBeInTheDocument();
    expect(within(dialogo).getByText("sem extrato")).toBeInTheDocument();
    expect(within(dialogo).getByText("Confere com o cartão")).toBeInTheDocument();
  });

  it("importado noutro dia: mostra quando, em hora de Brasília (02:10 UTC é 23:10 do dia anterior)", async () => {
    const [c1, c2] = TOPO.contas;
    topoMock.mockResolvedValueOnce({
      ...TOPO,
      contas: [{ ...c1, ultimo_extrato_importado_em: "2026-12-11T02:10:00" }, c2],
    });
    await montar();
    await userEvent.click(card("Saldo nas contas"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("09/12/2026")).toBeInTheDocument();
    expect(within(dialogo).getByText("importado em 10/12/26 às 23:10")).toBeInTheDocument();
  });

  it("a fonte é a primeira coluna nos detalhes em tabela, e a secretaria vem logo depois", async () => {
    await montar();
    for (const rotulo of ["Saldo nas contas", "Autorizado e não pago", "Aguardando autorização"]) {
      await userEvent.click(card(rotulo));
      const dialogo = await screen.findByRole("dialog");
      const colunas = within(dialogo).getAllByRole("columnheader").map((c) => c.textContent);
      expect(colunas[0]).toBe("Fonte");
      if (rotulo !== "Saldo nas contas") expect(colunas[1]).toBe("Secretaria");
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
  });

  it("autorizado e não pago: credor, secretaria, fonte e há quantos dias", async () => {
    await montar();
    await userEvent.click(card("Autorizado e não pago"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Construtora Norte")).toBeInTheDocument();
    expect(within(dialogo).getByText("Secretaria de Educação")).toBeInTheDocument();
    expect(within(dialogo).getByText("1540 · FUNDEB")).toBeInTheDocument();
    expect(within(dialogo).getByText("há 12 dias")).toBeInTheDocument();
    expect(within(dialogo).getByText(/autorizada há mais de 7 dias/)).toBeInTheDocument();
    expect(within(dialogo).getByText("Confere com o cartão")).toBeInTheDocument();
  });

  it("não comprometido: agrupa por fonte e avisa quando o que aguarda passa do livre", async () => {
    await montar();
    await userEvent.click(card("Saldo não comprometido"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Fonte 1540 · FUNDEB")).toBeInTheDocument();
    expect(within(dialogo).getByText("Fonte 1500 · Recursos próprios")).toBeInTheDocument();
    const [aviso] = within(dialogo).getAllByRole("alert");
    expect(aviso).toHaveTextContent("passa do não comprometido em R$ 400,00");
    expect(within(dialogo).getByTestId("drill-total")).toHaveTextContent("R$ 18.800,00");
    expect(within(dialogo).getByText("Confere com o cartão")).toBeInTheDocument();
  });

  it("aguardando autorização: credor, objeto, fonte, valor e urgente", async () => {
    await montar();
    await userEvent.click(card("Aguardando autorização"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Livros didáticos")).toBeInTheDocument();
    expect(within(dialogo).getByText("urgente")).toBeInTheDocument();
  });

  it("SI-106: marca 'acima do saldo não comprometido' só na despesa cujo valor passa do livre", async () => {
    await montar();
    await userEvent.click(card("Aguardando autorização"));
    const dialogo = await screen.findByRole("dialog");
    const [marca] = within(dialogo).getAllByText("acima do saldo não comprometido");
    expect(within(dialogo).getAllByText("acima do saldo não comprometido")).toHaveLength(1);
    expect(marca.closest("tr")).toHaveTextContent("Livros didáticos");
    // A urgente vem primeiro (ordem da API) e não tem a marca.
    const linhas = within(dialogo).getAllByRole("row");
    const primeira = linhas.find((l) => l.textContent?.includes("Combustível"));
    expect(primeira).toHaveTextContent("urgente");
    expect(primeira).not.toHaveTextContent("acima do saldo");
    expect(within(dialogo).getByText(/1 urgente · 1 acima do saldo não comprometido/)).toBeInTheDocument();
  });

  it("SI-106: 'Abrir para autorizar' leva à fila da autoridade", async () => {
    await montar();
    await userEvent.click(card("Aguardando autorização"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByRole("link", { name: /Abrir para autorizar/ })).toHaveAttribute(
      "href",
      "/m/pagamentos/solicitacoes/autoridade",
    );
  });

  it("SI-106: cada despesa tem o seu 'Autorizar', que abre a despesa", async () => {
    await montar();
    await userEvent.click(card("Aguardando autorização"));
    const dialogo = await screen.findByRole("dialog");
    const botoes = within(dialogo).getAllByRole("link", { name: /^Autorizar / });
    expect(botoes.map((b) => b.getAttribute("href"))).toEqual([
      "/m/pagamentos/solicitacoes/5",
      "/m/pagamentos/solicitacoes/6",
    ]);
    expect(botoes[1]).toHaveAccessibleName("Autorizar Livraria Sol — Livros didáticos");
  });

  it("com secretaria: vai para a consulta e avisa que os saldos são consolidados", async () => {
    await montar(42);
    expect(topoMock).toHaveBeenCalledWith(42);
    expect(screen.getByText(/Os saldos são das contas bancárias/)).toBeInTheDocument();
    // SI-106: o "Abrir para autorizar" leva a mesma secretaria para a fila.
    await userEvent.click(card("Aguardando autorização"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByRole("link", { name: /Abrir para autorizar/ })).toHaveAttribute(
      "href",
      "/m/pagamentos/solicitacoes/autoridade?unidade=42",
    );
  });
});
