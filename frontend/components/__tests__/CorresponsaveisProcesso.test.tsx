/**
 * SI-76 (RF-09) — card "Corresponsáveis" do detalhe do processo: quem pode
 * editar vê "Remover" e o seletor; o próprio corresponsável vê "Sair"; quem só
 * lê não mexe na lista dos outros; o histórico mostra quem fez.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CorresponsaveisProcesso } from "@/components/CorresponsaveisProcesso";
import { api } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  api: {
    corresponsaveis: {
      doProcesso: vi.fn(),
      candidatos: vi.fn(),
      adicionar: vi.fn(),
      remover: vi.fn(),
    },
  },
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

function linha(over: Record<string, unknown>) {
  return {
    id: 1,
    id_usuario: 10,
    nome: "Ana Saúde",
    unidade: "Saúde",
    ativo: true,
    id_usuario_adicionou: 1,
    nome_adicionou: "Dono Ouvidoria",
    adicionado_em: "2026-11-29T10:00:00",
    id_usuario_removeu: null,
    nome_removeu: null,
    removido_em: null,
    ...over,
  };
}

function renderiza(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("CorresponsaveisProcesso", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.corresponsaveis.doProcesso).mockResolvedValue([
      linha({}),
      linha({ id: 2, id_usuario: 20, nome: "Bruno", ativo: false,
              id_usuario_removeu: 1, nome_removeu: "Dono Ouvidoria",
              removido_em: "2026-11-29T11:00:00" }),
    ] as never);
    vi.mocked(api.corresponsaveis.candidatos).mockResolvedValue([] as never);
    vi.mocked(api.corresponsaveis.remover).mockResolvedValue([] as never);
  });

  it("quem edita vê Remover, o seletor e o histórico com quem fez", async () => {
    renderiza(
      <CorresponsaveisProcesso processoId={42} podeEditar usuarioAtualId={1} rascunho={false} />,
    );
    expect((await screen.findAllByText("Ana Saúde")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Adicionado por Dono Ouvidoria/)).toBeInTheDocument();
    // Removido não aparece entre os atuais, só no histórico.
    expect(screen.getAllByRole("button", { name: /Remover/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Adicionar/ })).toBeDisabled();
    expect(screen.getByText(/Histórico \(2\)/)).toBeInTheDocument();
    expect(screen.getByText(/removido\s+por Dono Ouvidoria/)).toBeInTheDocument();
    expect(screen.getByText(/não permite encaminhar nem arquivar/)).toBeInTheDocument();
  });

  it("o próprio corresponsável, só com leitura, pode sair e não adiciona", async () => {
    renderiza(
      <CorresponsaveisProcesso
        processoId={42}
        podeEditar={false}
        usuarioAtualId={10}
        rascunho={false}
      />,
    );
    const sair = await screen.findByRole("button", { name: "Sair da lista" });
    expect(screen.queryByRole("button", { name: /Adicionar/ })).not.toBeInTheDocument();
    expect(api.corresponsaveis.candidatos).not.toHaveBeenCalled();
    await userEvent.click(sair);
    await waitFor(() => expect(api.corresponsaveis.remover).toHaveBeenCalledWith(42, 10));
  });

  it("quem só lê não vê botão na linha de outra pessoa", async () => {
    renderiza(
      <CorresponsaveisProcesso processoId={42} podeEditar={false} usuarioAtualId={99} rascunho={false} />,
    );
    await screen.findAllByText("Ana Saúde");
    expect(screen.queryByRole("button", { name: /Remover|Sair/ })).not.toBeInTheDocument();
  });

  it("rascunho não oferece o seletor", async () => {
    renderiza(
      <CorresponsaveisProcesso processoId={42} podeEditar usuarioAtualId={1} rascunho />,
    );
    expect(await screen.findByText(/Abra o processo para adicionar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adicionar/ })).not.toBeInTheDocument();
  });
});
