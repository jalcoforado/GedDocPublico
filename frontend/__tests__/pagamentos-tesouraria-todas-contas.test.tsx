/**
 * Central da tesouraria, aba Selecionar, com TODAS as contas (SI-109).
 *
 * O que importa: a tela abre sem escolher conta e já lista as parcelas
 * liberadas (as de prioridade pedida vêm no topo pela API), dizendo de qual
 * conta é cada uma. O lote é de UMA conta pagadora: a primeira parcela marcada
 * fixa a conta, as de outras contas ficam desabilitadas, e o lote sai para a
 * conta da parcela marcada.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import type { ContaBancaria, LotePagamento, ParcelaElegivel } from "@/lib/api";

const conta = (id: number, nome: string) =>
  ({ id, nome, banco: "Caixa Econômica", agencia: "0987", conta: "1", ativa: true }) as ContaBancaria;

const base = {
  numero: 1, status: "LIBERADA", data_pagamento: null, forma_pagamento: null,
  id_movimentacao: null, data_prevista_pagamento: null, vencimento: "2026-12-30",
} as const;

// A API já devolve a prioridade no topo; a tela respeita a ordem.
const ELEGIVEIS = [
  { ...base, id: 61, id_debito: 31, valor: "500.00", nome_fornecedor: "Merenda Boa",
    descricao_debito: "Merenda escolar", id_conta_pagadora: 2,
    prioridade: { pedida_em: "2026-12-21T15:00:00", id_usuario: 1, pedida_por: "Prefeito",
      tem_mensagem: true, mensagem: "Pagar esta semana" } },
  { ...base, id: 62, id_debito: 32, valor: "300.00", nome_fornecedor: "Papelaria Central",
    descricao_debito: "Material", id_conta_pagadora: 1, prioridade: null },
] as unknown as ParcelaElegivel[];

const elegiveisMock = vi.fn((_conta?: number) => Promise.resolve(ELEGIVEIS));
const criarMock = vi.fn((_: unknown) => Promise.resolve({ id: 9, numero: "L-1" } as LotePagamento));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: {
        ...actual.api.pagamentos,
        cadastros: {
          ...actual.api.pagamentos.cadastros,
          contas: {
            ...actual.api.pagamentos.cadastros.contas,
            list: () => Promise.resolve([conta(1, "Conta Principal"), conta(2, "DEMO Conta Saúde — Fundo Municipal")]),
          },
        },
        lotes: { ...actual.api.pagamentos.lotes, elegiveis: elegiveisMock, criar: criarMock },
      },
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { nome: "T" }, perms: ["pagamento_pagar"], loading: false, can: () => true }),
}));

vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}));

beforeAll(async () => {
  await import("@/app/(app)/m/pagamentos/tesouraria/page");
}, 60_000);

async function montar() {
  const { default: TesourariaPage } = await import("@/app/(app)/m/pagamentos/tesouraria/page");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TesourariaPage />
    </QueryClientProvider>,
  );
  await screen.findByText(/Merenda Boa · parcela 1/);
}

describe("tesouraria com todas as contas (SI-109)", () => {
  it("abre sem escolher conta, com a prioridade no topo e a conta de cada parcela", async () => {
    await montar();
    expect(elegiveisMock).toHaveBeenCalledWith(undefined);
    expect((screen.getByLabelText(/conta pagadora/i) as HTMLSelectElement).value).toBe("");
    const linhas = screen.getAllByText(/· parcela 1/).map((n) => n.textContent);
    expect(linhas).toEqual(["Merenda Boa · parcela 1", "Papelaria Central · parcela 1"]);
    expect(screen.getByText("prioridade pedida")).toBeInTheDocument();
    expect(screen.getByText("“Pagar esta semana”")).toBeInTheDocument();
    expect(screen.getByText(/conta DEMO Conta Saúde — Fundo Municipal — Caixa Econômica\/0987/)).toBeInTheDocument();
  });

  it("a primeira marcada fixa a conta: a de outra conta fica desabilitada e o lote sai para a conta certa", async () => {
    await montar();
    const merenda = screen.getByLabelText(/selecionar parcela 1 do débito #31/i);
    const papelaria = screen.getByLabelText(/selecionar parcela 1 do débito #32/i);
    fireEvent.click(merenda);
    await waitFor(() => expect(papelaria).toBeDisabled());
    expect(screen.getByText(/outra conta pagadora/)).toBeInTheDocument();

    // Desmarcar tudo libera as outras contas de novo.
    fireEvent.click(merenda);
    await waitFor(() => expect(papelaria).not.toBeDisabled());
    fireEvent.click(merenda);
    await waitFor(() => expect(papelaria).toBeDisabled());

    fireEvent.click(await screen.findByRole("button", { name: /criar lote/i }));
    await waitFor(() =>
      expect(criarMock).toHaveBeenCalledWith({ id_conta_pagadora: 2, parcela_ids: [61] }),
    );
  });
});
