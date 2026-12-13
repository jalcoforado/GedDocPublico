/**
 * SI-82 — aparência do painel de Despesa.
 *
 * "Com o gestor" e "Em validação" com a mesma contagem liam como número
 * duplicado, e "itens" não dizia o quê. A lista sob o gráfico passa a contar
 * "processos de pagamento", com um tracejado entre as etapas.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { PanoramaVisaoGeral } from "@/components/pagamentos/PanoramaVisaoGeral";

const { panoramaMock, itensMock, faixaMock, semanaMock } = vi.hoisted(() => ({
  itensMock: vi.fn(),
  faixaMock: vi.fn(),
  semanaMock: vi.fn(),
  panoramaMock: vi.fn(() =>
  Promise.resolve({
    etapas: [
      { chave: "gestor", rotulo: "Com o gestor", qtd: 3, valor: "3000.00" },
      { chave: "validacao", rotulo: "Em validação", qtd: 3, valor: "1500.00" },
      { chave: "autoridade", rotulo: "A autorizar", qtd: 1, valor: "800.00" },
      { chave: "liberar", rotulo: "A liberar", qtd: 0, valor: "0" },
      { chave: "pagar", rotulo: "A pagar", qtd: 2, valor: "700.00" },
    ],
    envelhecimento: [
      { faixa: "Até 3 dias", qtd: 2, valor: "900.00" },
      { faixa: "4 a 7 dias", qtd: 0, valor: "0" },
      { faixa: "8 a 15 dias", qtd: 1, valor: "400.00" },
      { faixa: "16 a 30 dias", qtd: 0, valor: "0" },
      { faixa: "Mais de 30 dias", qtd: 0, valor: "0" },
    ],
    fluxo_semanal: [
      { semana: "2026-11-30", rotulo: "30/11", entraram: 3, autorizadas: 1 },
      { semana: "2026-12-07", rotulo: "07/12", entraram: 2, autorizadas: 2 },
    ],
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
    api: { ...actual.api, pagamentos: { ...actual.api.pagamentos, panorama: panoramaMock, itensDaEtapa: itensMock,
      itensDaFaixa: faixaMock, itensDaSemana: semanaMock } },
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
  return within(screen.getByRole("list", { name: "Abrir uma etapa" })).getAllByRole("listitem");
}

describe("despesas por etapa do processo (SI-82)", { timeout: 20000 }, () => {
  it("conta processos de pagamento, não itens, em cada etapa — com o valor em R$ (SI-95)", async () => {
    const itens = await etapasDaLista();
    // `\s`: o Intl separa "R$" e "mil" com espaço inseparável; o ",0" varia
    // com a versão do ICU (Node × navegador).
    const esperado = [
      /^Com o gestorR\$\s3(,0)?\smil · 3 processos$/,
      /^Em validaçãoR\$\s1,5\smil · 3 processos$/,
      /^A autorizarR\$\s800 · 1 processo$/,
      /^A liberarR\$\s0 · 0 processos$/,
      /^A pagarR\$\s700 · 2 processos$/,
    ];
    expect(itens).toHaveLength(esperado.length);
    itens.forEach((li, i) => expect(li.textContent).toMatch(esperado[i]));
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

/** SI-85 — cada número do "Despesas por etapa" abre o drill-down. */
describe("drill-down do Despesas por etapa (SI-85)", { timeout: 20000 }, () => {
  const item = (o: Record<string, unknown>) => ({
    urgente: false, criado_em: "2026-12-01T10:00:00", parado_desde: null,
    parcela_numero: null, qtd_parcelas: null, vencimento: null, vencida: false, ...o,
  });

  async function abrirEtapa(rotulo: RegExp) {
    const itens = await etapasDaLista();
    const li = itens.find((l) => rotulo.test(l.textContent ?? ""))!;
    await userEvent.click(within(li).getByRole("button"));
  }

  it("etapa de débito: busca pela chave, lista as despesas e confere com a barra", async () => {
    itensMock.mockResolvedValueOnce({
      chave: "gestor", rotulo: "Com o gestor", tipo: "debito",
      itens: [
        item({ id: 7, id_debito: 7, nome_fornecedor: "Papelaria Pacatuba", descricao: "Expediente", valor: "1000.00", urgente: true }),
        item({ id: 8, id_debito: 8, nome_fornecedor: "Clínica Imagem", descricao: "Exames", valor: "1500.00" }),
        item({ id: 9, id_debito: 9, nome_fornecedor: "Posto Central", descricao: "Combustível", valor: "500.00" }),
      ],
    });
    await abrirEtapa(/^Com o gestor/);
    const dialogo = await screen.findByRole("dialog", { name: "Despesas com o gestor" });
    expect(itensMock).toHaveBeenCalledWith("gestor", undefined);
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("3 despesas");
    expect(within(dialogo).getByTestId("drill-total").textContent?.replace(/\s/g, " ")).toBe("R$ 3.000,00");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
    expect(within(dialogo).getByRole("link", { name: /Papelaria Pacatuba/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/7",
    );
    expect(within(dialogo).getByRole("link", { name: /Abrir a fila do gestor/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/gestor",
    );
  });

  it("etapa de parcela: uma linha por parcela, com número, vencimento e link para a despesa", async () => {
    itensMock.mockResolvedValueOnce({
      chave: "pagar", rotulo: "A pagar", tipo: "parcela",
      itens: [
        item({ id: 31, id_debito: 5, nome_fornecedor: "Construtora Norte", descricao: "Reforma da escola",
          valor: "400.00", parcela_numero: 2, qtd_parcelas: 3, vencimento: "2026-12-01", vencida: true }),
        item({ id: 32, id_debito: 6, nome_fornecedor: "Gráfica Sol", descricao: "Cartilhas",
          valor: "300.00", parcela_numero: 1, qtd_parcelas: 1, vencimento: "2026-12-20" }),
      ],
    });
    await abrirEtapa(/^A pagar/);
    const dialogo = await screen.findByRole("dialog", { name: "Parcelas na tesouraria" });
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("2 parcelas");
    expect(within(dialogo).getByText("2 de 3")).toBeInTheDocument();
    expect(within(dialogo).getByText(/venceu 01\/12\/2026/)).toBeInTheDocument();
    expect(within(dialogo).getByRole("list", { name: "Indicadores" })).toHaveTextContent(/Vencidas\s*1/);
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
    expect(within(dialogo).getByRole("link", { name: /Construtora Norte/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/5",
    );
  });

  it("se a lista não somar o valor da barra, o modal avisa", async () => {
    itensMock.mockResolvedValueOnce({
      chave: "autoridade", rotulo: "A autorizar", tipo: "debito",
      itens: [item({ id: 1, id_debito: 1, nome_fornecedor: "X", descricao: "Y", valor: "799.00" })],
    });
    await abrirEtapa(/^A autorizar/);
    const dialogo = await screen.findByRole("dialog", { name: "Despesas a autorizar" });
    expect(await within(dialogo).findByRole("status")).toHaveTextContent(
      /Não confere: o gráfico mostra R\$\s800,00, a lista soma R\$\s799,00/,
    );
  });
});

/** SI-85 — os outros dois gráficos da Visão geral, abertos pelo teclado. */
describe("drill-down do envelhecimento e do fluxo semanal (SI-85)", { timeout: 20000 }, () => {
  const item = (o: Record<string, unknown>) => ({
    urgente: false, criado_em: "2026-11-20T10:00:00", parado_desde: null,
    parcela_numero: null, qtd_parcelas: null, vencimento: null, vencida: false, ...o,
  });

  it("faixa de espera: busca pelo índice, mostra 'Parada há' e confere com o gráfico", async () => {
    faixaMock.mockResolvedValueOnce({
      chave: "2", rotulo: "8 a 15 dias", tipo: "debito",
      itens: [item({ id: 4, id_debito: 4, nome_fornecedor: "Gráfica Sol", descricao: "Cartilhas",
        valor: "400.00", parado_desde: new Date(Date.now() - 10 * 86_400_000).toISOString() })],
    });
    await etapasDaLista();
    const atalhos = screen.getByRole("list", { name: "Abrir uma faixa de espera" });
    await userEvent.click(within(atalhos).getByRole("button", { name: "8 a 15 dias: 1 despesa" }));
    const dialogo = await screen.findByRole("dialog", { name: "Esperando há 8 a 15 dias" });
    expect(faixaMock).toHaveBeenCalledWith(2, undefined);
    expect(await within(dialogo).findByText("10 dias")).toBeInTheDocument();
    expect(within(dialogo).getByRole("columnheader", { name: "Parada há" })).toBeInTheDocument();
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
  });

  it("coluna 'Autorizadas' de uma semana: atos da semana, com a data da autorização", async () => {
    semanaMock.mockResolvedValueOnce({
      chave: "2026-12-07:autorizadas", rotulo: "07/12", tipo: "debito",
      itens: [
        item({ id: 901, id_debito: 11, nome_fornecedor: "Posto Central", descricao: "Combustível",
          valor: "300.00", autorizado_em: "2026-12-08T15:00:00" }),
        item({ id: 902, id_debito: 12, nome_fornecedor: "Clínica Imagem", descricao: "Exames",
          valor: "700.00", autorizado_em: "2026-12-09T15:00:00" }),
      ],
    });
    await etapasDaLista();
    const atalhos = screen.getByRole("list", { name: "Abrir uma coluna do fluxo semanal" });
    await userEvent.click(within(atalhos).getByRole("button", { name: "Semana de 07/12, autorizadas: 2" }));
    const dialogo = await screen.findByRole("dialog", { name: "Autorizadas na semana de 07/12" });
    expect(semanaMock).toHaveBeenCalledWith("2026-12-07", "autorizadas", undefined);
    expect(await within(dialogo).findByRole("columnheader", { name: "Autorizada em" })).toBeInTheDocument();
    expect(within(dialogo).getByText("08/12/2026")).toBeInTheDocument();
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
    // A linha é o ato; o link leva à despesa.
    expect(within(dialogo).getByRole("link", { name: /Posto Central/ })).toHaveAttribute(
      "href", "/m/pagamentos/solicitacoes/11",
    );
  });
});

/** SI-85 — bug visto em tela: clicar em "8 a 15 dias" abria "Até 3 dias". */
describe("indiceDaBarra", () => {
  it("usa o item clicado, não a posição entre as barras desenhadas", async () => {
    const { indiceDaBarra } = await import("@/components/ui/drill-down");
    const faixas = [{ faixa: "Até 3 dias" }, { faixa: "4 a 7 dias" }, { faixa: "8 a 15 dias" }];
    // Só a 3ª faixa tem valor: o recharts a desenha como a barra 0.
    expect(indiceDaBarra(faixas, { payload: faixas[2], originalDataIndex: 2 })).toBe(2);
    expect(indiceDaBarra(faixas, { originalDataIndex: 2 })).toBe(2);
    expect(indiceDaBarra(faixas, {})).toBe(-1);
  });
});

/** SI-85 — as frases sob os gráficos também abrem o número que citam. */
describe("frases que abrem drill-down (SI-85)", { timeout: 20000 }, () => {
  const item = (o: Record<string, unknown>) => ({
    urgente: false, criado_em: "2026-11-20T10:00:00", parado_desde: null,
    parcela_numero: null, qtd_parcelas: null, vencimento: null, vencida: false, ...o,
  });

  it("'1 despesa aguarda há mais de 7 dias' junta as faixas de 8 dias para cima", async () => {
    faixaMock.mockReset();
    faixaMock.mockImplementation((i: number) =>
      Promise.resolve({
        chave: String(i), rotulo: "", tipo: "debito",
        itens: i === 2 ? [item({ id: 4, id_debito: 4, nome_fornecedor: "Gráfica Sol", descricao: "x", valor: "400.00" })] : [],
      }),
    );
    await etapasDaLista();
    await userEvent.click(screen.getByRole("button", { name: /1 despesa aguarda há mais de 7 dias/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Esperando há mais de 7 dias" });
    expect(faixaMock.mock.calls.map((c) => c[0])).toEqual([2, 3, 4]);
    expect(await within(dialogo).findByTestId("drill-quantidade")).toHaveTextContent("1 despesa");
    expect(within(dialogo).getByRole("status")).toHaveTextContent("Confere com o gráfico");
    faixaMock.mockReset();
  });

  it("'A maior concentração está em X' abre a etapa X", async () => {
    itensMock.mockResolvedValueOnce({ chave: "gestor", rotulo: "Com o gestor", tipo: "debito", itens: [] });
    await etapasDaLista();
    const leitura = screen.getByText(/A maior concentração está em/);
    await userEvent.click(within(leitura).getByRole("button", { name: "Com o gestor" }));
    await screen.findByRole("dialog", { name: "Despesas com o gestor" });
    expect(itensMock).toHaveBeenLastCalledWith("gestor", undefined);
  });
});
