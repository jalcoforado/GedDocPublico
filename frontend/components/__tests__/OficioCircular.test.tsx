/**
 * SI-97 (RF-07) — card "Ofício circular": quem é lotado na unidade que
 * recebeu vê o aviso com "Dar ciência" e "Responder" (link já preenchido);
 * quem enviou vê o andamento; sem circular e sem poder enviar, some.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OficioCircular } from "@/components/protocolo/OficioCircular";
import { api } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  api: {
    circular: {
      painel: vi.fn(),
      darCiencia: vi.fn(),
      unidades: vi.fn(),
      listas: vi.fn(),
      enviar: vi.fn(),
      criarLista: vi.fn(),
      excluirLista: vi.fn(),
    },
  },
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

function destino(over: Record<string, unknown>) {
  return {
    id: 7, id_unidade: 3, unidade: "Saúde", ativo: true, id_usuario_enviou: 1,
    nome_enviou: "Dono", enviado_em: "2026-12-14T09:00:00", ciencia_em: null,
    id_usuario_ciencia: null, nome_ciencia: null, id_processo_resposta: null,
    numero_resposta: null, respondido_em: null, removido_em: null, nome_removeu: null,
    ...over,
  };
}

function painel(over: Record<string, unknown> = {}) {
  return {
    destinos: [destino({}), destino({ id: 8, id_unidade: 4, unidade: "Obras",
      ciencia_em: "2026-12-14T10:00:00", nome_ciencia: "Bia" })],
    total: 2, com_ciencia: 1, com_resposta: 0, minhas_pendentes: [], minhas_unidades: [],
    ...over,
  };
}

function renderiza(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const base = {
  processoId: 42, rascunho: false, numero: "10/2026", idAssunto: 5, idManifestante: 6,
};

describe("OficioCircular", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lotado na unidade pendente dá ciência e tem o link de resposta preenchido", async () => {
    vi.mocked(api.circular.painel).mockResolvedValue(
      painel({ minhas_pendentes: [7], minhas_unidades: [7] }) as never,
    );
    vi.mocked(api.circular.darCiencia).mockResolvedValue(painel() as never);
    renderiza(<OficioCircular {...base} podeEnviar={false} />);

    expect(await screen.findByText(/ainda não deu ciência/)).toBeInTheDocument();
    const responder = screen.getByRole("link", { name: /Responder/ });
    expect(responder.getAttribute("href")).toBe(
      "/m/protocolo/processos/novo?circular=7&unidade=3&assunto=5&manifestante=6&numero=10%2F2026",
    );
    expect(screen.queryByRole("button", { name: /Enviar/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Dar ciência/ }));
    await waitFor(() => expect(api.circular.darCiencia).toHaveBeenCalledWith(42, 7));
  });

  it("quem enviou vê o andamento por unidade e pode enviar a mais", async () => {
    vi.mocked(api.circular.painel).mockResolvedValue(painel() as never);
    renderiza(<OficioCircular {...base} podeEnviar />);
    expect(await screen.findByText(/deram/)).toHaveTextContent("1 de 2 unidade(s) deram ciência");
    expect(screen.getByText("Ciência pendente")).toBeInTheDocument();
    expect(screen.getByText(/Ciência de Bia/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Dar ciência/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Enviar a mais unidades/ })).toBeEnabled();
  });

  it("sem circular e sem poder enviar, não mostra nada", async () => {
    vi.mocked(api.circular.painel).mockResolvedValue(
      painel({ destinos: [], total: 0, com_ciencia: 0 }) as never,
    );
    const { container } = renderiza(<OficioCircular {...base} podeEnviar={false} />);
    await waitFor(() => expect(api.circular.painel).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
