/**
 * Meu perfil › "Tela inicial" (complemento do SI-111): o cardápio vem da
 * sessão, "Padrão do perfil" diz qual é o padrão, e escolher grava pela API
 * (vazio volta ao padrão, mandando `null`).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const escolherTelaInicial = vi.fn(async (_: string | null) => {});
let user: Record<string, unknown> = {};

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user, escolherTelaInicial }),
}));

import { MinhaTelaInicial } from "@/components/perfil/PerfilModal";

beforeEach(() => {
  escolherTelaInicial.mockClear();
  user = {
    id: 1,
    tela_inicial_escolhida: null,
    tela_inicial_do_perfil: "Visão geral da Despesa",
    telas_iniciais: [
      { chave: "despesa_visao_geral", rotulo: "Visão geral da Despesa" },
      { chave: "processos_caixas", rotulo: "Caixas de processos" },
    ],
  };
});

describe("Minha tela inicial", () => {
  it("mostra o padrão do perfil e grava a escolha", async () => {
    render(<MinhaTelaInicial />);
    const select = screen.getByLabelText("Minha tela inicial") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(screen.getByRole("option", { name: "Padrão do perfil (Visão geral da Despesa)" })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "processos_caixas" } });
    await waitFor(() => expect(escolherTelaInicial).toHaveBeenCalledWith("processos_caixas"));
    expect(await screen.findByText(/Salvo/)).toBeInTheDocument();
  });

  it("voltar ao padrão manda null", async () => {
    user = { ...user, tela_inicial_escolhida: "processos_caixas" };
    render(<MinhaTelaInicial />);
    fireEvent.change(screen.getByLabelText("Minha tela inicial"), { target: { value: "" } });
    await waitFor(() => expect(escolherTelaInicial).toHaveBeenCalledWith(null));
  });

  it("sem perfil com tela, o padrão é o Início; sem opções, a seção some", () => {
    user = { ...user, tela_inicial_do_perfil: null };
    const { unmount } = render(<MinhaTelaInicial />);
    expect(screen.getByRole("option", { name: "Padrão do perfil (Início)" })).toBeInTheDocument();
    unmount();
    user = { ...user, telas_iniciais: [] };
    render(<MinhaTelaInicial />);
    expect(screen.queryByLabelText("Minha tela inicial")).not.toBeInTheDocument();
  });
});
