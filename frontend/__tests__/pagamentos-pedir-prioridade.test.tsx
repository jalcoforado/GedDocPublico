/**
 * "Pedir prioridade" à tesouraria (SI-109).
 *
 * O que importa: quem autoriza tem o botão; o diálogo manda a mensagem
 * (opcional) e, ao voltar, o card é recarregado; depois de pedida, a linha
 * mostra "prioridade pedida" no lugar do botão; a mensagem só aparece quando
 * a API a mandou (tesouraria e quem pediu), e quem não autoriza não tem botão.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/ui/toast";
import type { ItemAutorizadoTopo, PrioridadePedida, TopoVisaoGeral } from "@/lib/api";

const LINHA: ItemAutorizadoTopo = {
  id: 91, id_debito: 9, nome_fornecedor: "Construtora Norte", descricao: "Reforma da escola",
  secretaria: "Secretaria de Educação", fonte_codigo: "1540", fonte_descricao: "FUNDEB",
  valor: "900.00", parcela_numero: 1, qtd_parcelas: 1, vencimento: "2026-12-30", urgente: false,
  autorizado_em: "2026-12-07T13:00:00", dias_autorizado: 12, prioridade: null,
};

function topo(prioridade: PrioridadePedida | null): TopoVisaoGeral {
  return {
    saldo_total: "20000.00", autorizado_nao_pago_total: "900.00", autorizado_nao_pago_qtd: 1,
    nao_comprometido_total: "19100.00", aguardando_total: "0.00", aguardando_qtd: 0,
    fontes_excedidas: 0, contas: [], fontes: [],
    autorizado_nao_pago: [{ ...LINHA, prioridade }], aguardando_autorizacao: [],
    apurado_em: "2026-12-20T15:00:00",
  };
}

// 23:30 UTC = 20:30 em Brasília.
const PEDIDA: PrioridadePedida = {
  pedida_em: "2026-12-20T23:30:00", id_usuario: 7, pedida_por: "Prefeito Teste",
  tem_mensagem: true, mensagem: null,
};

const topoMock = vi.fn((_unidade?: number) => Promise.resolve(topo(null)));
const pedirMock = vi.fn((_id: number, _mensagem: string | null) => Promise.resolve(PEDIDA));
let autoriza = true;

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      pagamentos: {
        ...actual.api.pagamentos,
        panoramaTopo: topoMock,
        debitos: { ...actual.api.pagamentos.debitos, pedirPrioridade: pedirMock },
      },
    },
  };
});

/** Monta como a página da Visão geral: a coluna "Ação" só para quem autoriza. */
async function montar() {
  const { CardsDoTopo } = await import("@/components/pagamentos/CardsDoTopo");
  const { PedirPrioridade } = await import("@/components/pagamentos/PedirPrioridade");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CardsDoTopo
          acaoAutorizado={
            autoriza
              ? (i) =>
                  i.prioridade ? null : (
                    <PedirPrioridade
                      idDebito={i.id_debito}
                      rotulo={`${i.nome_fornecedor} — ${i.descricao}`}
                      prioridade={null}
                      podePedir
                    />
                  )
              : undefined
          }
        />
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("R$ 20.000,00");
  await userEvent.click(screen.getByText("Autorizado e não pago").closest("button") as HTMLButtonElement);
  return screen.findByRole("dialog");
}

beforeEach(() => {
  autoriza = true;
  topoMock.mockReset();
  topoMock.mockResolvedValue(topo(null));
  pedirMock.mockClear();
});

describe("pedir prioridade à tesouraria (SI-109)", () => {
  it("pede com a mensagem, avisa e recarrega o card; a linha passa a mostrar a marca", async () => {
    const detalhe = await montar();
    await userEvent.click(
      within(detalhe).getByRole("button", { name: "Pedir prioridade — Construtora Norte — Reforma da escola" }),
    );
    const pedido = await screen.findByRole("dialog", { name: "Pedir prioridade à tesouraria" });
    await userEvent.type(within(pedido).getByLabelText(/Mensagem para a tesouraria/), "Pagar esta semana");
    topoMock.mockResolvedValue(topo(PEDIDA));
    await userEvent.click(within(pedido).getByRole("button", { name: "Pedir prioridade" }));

    await waitFor(() => expect(pedirMock).toHaveBeenCalledWith(9, "Pagar esta semana"));
    expect(await screen.findByText("Prioridade pedida. A tesouraria foi avisada.")).toBeInTheDocument();
    const linha = await screen.findByText("prioridade pedida");
    expect(linha).toBeInTheDocument();
    expect(topoMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: /Pedir prioridade —/ })).not.toBeInTheDocument();
  });

  it("mensagem em branco vai como null", async () => {
    const detalhe = await montar();
    await userEvent.click(within(detalhe).getByRole("button", { name: /Pedir prioridade —/ }));
    const pedido = await screen.findByRole("dialog", { name: "Pedir prioridade à tesouraria" });
    await userEvent.type(within(pedido).getByLabelText(/Mensagem para a tesouraria/), "   ");
    await userEvent.click(within(pedido).getByRole("button", { name: "Pedir prioridade" }));
    await waitFor(() => expect(pedirMock).toHaveBeenCalledWith(9, null));
  });

  it("já pedida e sem a mensagem (não é tesouraria nem quem pediu): só a marca, com quem e quando", async () => {
    topoMock.mockResolvedValue(topo(PEDIDA));
    const detalhe = await montar();
    expect(within(detalhe).getByText("prioridade pedida")).toBeInTheDocument();
    // Hora de Brasília, não a UTC da API.
    expect(within(detalhe).getByText("Prioridade pedida por Prefeito Teste em 20/12/26 às 20:30")).toBeInTheDocument();
    expect(within(detalhe).queryByText(/“/)).not.toBeInTheDocument();
    expect(within(detalhe).queryByRole("button", { name: /Pedir prioridade —/ })).not.toBeInTheDocument();
  });

  it("com a mensagem (tesouraria ou quem pediu): mostra o texto", async () => {
    topoMock.mockResolvedValue(topo({ ...PEDIDA, mensagem: "Pagar esta semana" }));
    const detalhe = await montar();
    expect(within(detalhe).getByText("“Pagar esta semana”")).toBeInTheDocument();
  });

  it("quem não autoriza não tem o botão", async () => {
    autoriza = false;
    const detalhe = await montar();
    expect(within(detalhe).getByText("Construtora Norte")).toBeInTheDocument();
    expect(within(detalhe).queryByRole("button", { name: /Pedir prioridade/ })).not.toBeInTheDocument();
  });
});
