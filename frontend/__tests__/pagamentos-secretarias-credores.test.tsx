/**
 * SI-108 — secretarias e maiores credores na Visão geral da Despesa.
 *
 * O que importa: cada secretaria mostra as três partes escritas (em
 * tramitação, autorizado e não pago, pago no mês); o clique abre o detalhe
 * com a secretaria (e o filtro da tela) e o total confere com a barra; os
 * credores trazem CNPJ, pedidos, em aberto, pago no mês e participação, com
 * CPF mascarado e a linha "Demais credores" sem clique.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ItemSecretariaCredor, SecretariasCredores } from "@/lib/api";

const DADOS: SecretariasCredores = {
  secretarias: [
    { id_unidade: 1, nome: "Secretaria de Saúde", em_tramitacao: "6400.00", autorizado_nao_pago: "0",
      pago_no_mes: "0", total: "6400.00", qtd_processos: 4 },
    { id_unidade: 2, nome: "Secretaria de Educação", em_tramitacao: "0", autorizado_nao_pago: "900.00",
      pago_no_mes: "250.00", total: "1150.00", qtd_processos: 1 },
  ],
  credores: [
    { id_fornecedor: 30, nome: "Construtora Norte", cnpj_cpf: "12345678000190", qtd_pedidos: 1,
      em_aberto: "900.00", pago_no_mes: "250.00", participacao: "53.5" },
    { id_fornecedor: 31, nome: "José Ribeiro (MEI)", cnpj_cpf: "99911122233", qtd_pedidos: 2,
      em_aberto: "1000.00", pago_no_mes: "0", participacao: "46.5" },
    { id_fornecedor: null, nome: "Demais credores (3)", cnpj_cpf: null, qtd_pedidos: 3,
      em_aberto: "0", pago_no_mes: "0", participacao: "0" },
  ],
  total_em_tramitacao: "6400.00",
  total_autorizado_nao_pago: "900.00",
  total_pago_no_mes: "250.00",
  total_credores: "2150.00",
  fora_dos_credores: "5400.00",
  apurado_em: "2026-12-20T15:00:00",
};

const DETALHE_EDUCACAO: ItemSecretariaCredor[] = [
  { chave: "autorizado-91", situacao: "autorizado", id: 91, id_debito: 9, secretaria: "Secretaria de Educação",
    nome_fornecedor: "Construtora Norte", cnpj_cpf: "12345678000190", descricao: "Reforma da escola",
    valor: "900.00", data: "2026-12-30", parcela_numero: 1, qtd_parcelas: 1, situacao_tramitacao: null },
  { chave: "pago_mes-7", situacao: "pago_mes", id: 7, id_debito: 9, secretaria: "Secretaria de Educação",
    nome_fornecedor: "Construtora Norte", cnpj_cpf: "12345678000190", descricao: "Reforma da escola",
    valor: "250.00", data: "2026-12-18", parcela_numero: null, qtd_parcelas: null, situacao_tramitacao: null },
];

const m = vi.hoisted(() => ({ resumo: vi.fn(), detalhe: vi.fn() }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: { ...actual.api.pagamentos, secretariasCredores: m.resumo, detalheSecretariaCredor: m.detalhe },
    },
  };
});

async function montar(unidade?: number) {
  const { SecretariasECredores } = await import("@/components/pagamentos/SecretariasECredores");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SecretariasECredores unidade={unidade} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: /Secretaria de Saúde/ });
}

beforeEach(() => {
  m.resumo.mockReset().mockResolvedValue(DADOS);
  m.detalhe.mockReset().mockResolvedValue({ itens: DETALHE_EDUCACAO });
});

describe("Secretarias e credores (SI-108)", { timeout: 20000 }, () => {
  it("cada secretaria mostra as três partes escritas, a maior primeiro", async () => {
    await montar();
    const quadro = screen.getByRole("region", { name: "Quanto cada secretaria tem a caminho?" });
    const barras = within(quadro).getAllByRole("button");
    expect(barras[0]).toHaveAccessibleName(/Secretaria de Saúde/);
    const educacao = barras[1];
    expect(educacao).toHaveTextContent("R$ 1.150,00");
    expect(educacao).toHaveTextContent(/Em tramitação\s*R\$\s*0,00/);
    expect(educacao).toHaveTextContent(/Autorizado e não pago\s*R\$\s*900,00/);
    expect(educacao).toHaveTextContent(/Pago no mês\s*R\$\s*250,00/);
    expect(educacao).toHaveTextContent("1 processo");
  });

  it("o clique abre o detalhe da secretaria, com o filtro da tela, e confere com a barra", async () => {
    await montar(2);
    expect(m.resumo).toHaveBeenCalledWith(2);
    await userEvent.click(screen.getByRole("button", { name: /Secretaria de Educação/ }));
    const modal = await screen.findByRole("dialog");
    expect(m.detalhe).toHaveBeenCalledWith({ unidade: 2, id_unidade: 2 });
    await within(modal).findAllByText("Reforma da escola", { exact: false });
    expect(within(modal).getByText("Autorizado e não pago")).toBeInTheDocument();
    expect(within(modal).getByText("Pago no mês")).toBeInTheDocument();
    expect(within(modal).getByTestId("drill-total")).toHaveTextContent("R$ 1.150,00");
    // A faixa de conferência diz que bate com o número clicado.
    expect(within(modal).queryByText(/não bate|diferença/i)).toBeNull();
  });

  it("credores: CNPJ formatado, CPF mascarado, participação, e 'Demais' sem clique", async () => {
    await montar();
    const quadro = screen.getByRole("region", { name: "Quem são os maiores credores?" });
    expect(quadro).toHaveTextContent("Sem folha de pagamento nem benefícios a pessoa física");
    expect(quadro).toHaveTextContent("R$ 5.400,00 fora da tabela");
    expect(within(quadro).getByText("12.345.678/0001-90")).toBeInTheDocument();
    expect(within(quadro).getByText("***.111.222-**")).toBeInTheDocument();
    expect(within(quadro).queryByText("99911122233")).toBeNull();
    expect(within(quadro).getByText("53,5%")).toBeInTheDocument();
    expect(within(quadro).queryByRole("button", { name: /Demais credores/ })).toBeNull();
    expect(within(quadro).getByText("Demais credores (3)")).toBeInTheDocument();

    m.detalhe.mockResolvedValue({ itens: DETALHE_EDUCACAO });
    await userEvent.click(within(quadro).getByRole("button", { name: "Construtora Norte" }));
    const modal = await screen.findByRole("dialog");
    expect(m.detalhe).toHaveBeenCalledWith({ unidade: undefined, id_fornecedor: 30 });
    expect(within(modal).getByTestId("drill-total")).toHaveTextContent("R$ 1.150,00");
  });
});
