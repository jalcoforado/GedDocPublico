/**
 * Aba "Liberar pagamento": o dinheiro da parcela JÁ foi reservado na
 * autorização, e o "disponível" da conta já vem com a reserva descontada.
 * Achado do PO (21/12): despesa de R$ 250 mil, conta com R$ 330 mil de saldo
 * (R$ 80 mil livres depois da reserva) — a tela dizia, em vermelho, que o
 * marcado "passava R$ 170 mil do disponível", contando a despesa duas vezes.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MedidorDaReserva } from "@/components/pagamentos/autorizacao-partes";

describe("medidor da liberação", () => {
  it("parcela já reservada e saldo cobrindo: nada de vermelho", () => {
    render(<MedidorDaReserva selecionado={250000} disponivel="80000.00" />);
    const m = screen.getByTestId("medidor-reserva");
    expect(m.textContent).toMatch(/250\.000,00.*já reservados/);
    expect(m.textContent).toMatch(/continuam livres.*80\.000,00/);
    expect(m.textContent).not.toMatch(/passa|faltam/);
    expect(m.className).not.toMatch(/danger/);
  });

  it("saldo menor que o reservado (bloqueio depois da autorização): avisa quanto falta", () => {
    render(<MedidorDaReserva selecionado={250000} disponivel="-20000.00" />);
    const m = screen.getByTestId("medidor-reserva");
    expect(m.textContent).toMatch(/faltam R\$\s?20\.000,00/);
    expect(m.className).toMatch(/danger/);
  });

  it("nada marcado: diz o que fazer", () => {
    render(<MedidorDaReserva selecionado={0} disponivel="80000.00" />);
    expect(screen.getByText(/Marque as parcelas abaixo/)).toBeInTheDocument();
  });
});
