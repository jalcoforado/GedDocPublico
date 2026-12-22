/**
 * Rosca da "Disponibilidade por conta": apontar uma fatia muda o CENTRO da
 * rosca, em vez de abrir uma caixa flutuante. Numa rosca de 210 px a caixa
 * caía em cima do "Saldo total" e escondia o número (achado do PO, 21/12).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ can: () => true }),
}));

import { DisponibilidadeContas } from "@/components/pagamentos/DisponibilidadeContas";

const itens = [
  {
    id_conta: 1,
    nome: "Conta Movimento",
    banco: "001",
    grupo_despesa: "",
    saldo_atual: "1000",
    disponivel: "600",
    comprometido: "300",
    bloqueado: "100",
  },
];

describe("rosca da disponibilidade", () => {
  it("o centro mostra o saldo total e, ao apontar uma fatia, passa a dizer dela", () => {
    render(<DisponibilidadeContas itens={itens} />);
    const centro = screen.getByTestId("centro-rosca");
    expect(within(centro).getByText("Saldo total")).toBeInTheDocument();

    const legenda = screen.getAllByText("Comprometido").find((el) => el.closest("li"))!;
    fireEvent.mouseEnter(legenda.closest("li")!);
    expect(within(centro).queryByText("Saldo total")).not.toBeInTheDocument();
    expect(within(centro).getByText("Comprometido")).toBeInTheDocument();
    expect(within(centro).getByText(/30.*do saldo/)).toBeInTheDocument();

    fireEvent.mouseLeave(legenda.closest("li")!);
    expect(within(centro).getByText("Saldo total")).toBeInTheDocument();
  });
});
