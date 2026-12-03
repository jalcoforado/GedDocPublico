/**
 * "Documentos redigidos" mostra só o que ainda está em redação. O documento
 * finalizado vira PDF e fica em "Anexos" (abrir, carimbar, assinar, versão);
 * repetir aqui mostrava o mesmo documento em dois lugares, sem ação nenhuma.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MinutasProcesso } from "@/components/MinutasProcesso";
import { api, type ProcessoDetail } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  api: { minutas: { list: vi.fn(), remove: vi.fn(), finalizar: vi.fn() } },
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/components/ui/confirm", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/RedigirDocumentoDialog", () => ({ RedigirDocumentoDialog: () => null }));
vi.mock("@/components/protocolo/RegistrarDespachoDialog", () => ({
  RegistrarDespachoDialog: () => null,
}));

const PROCESSO = { id: 42, ativo: true, anexos: [] } as unknown as ProcessoDetail;

function minuta(over: Record<string, unknown>) {
  return {
    id: 1,
    titulo: "Ofício",
    status: "rascunho",
    versao: 1,
    origem: "sistema",
    finalidade: null,
    id_anexo_substitui: null,
    ...over,
  };
}

function renderiza(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("MinutasProcesso", () => {
  beforeEach(() => vi.clearAllMocks());

  it("finalizado não aparece aqui; rascunho aparece; a contagem aponta Anexos", async () => {
    vi.mocked(api.minutas.list).mockResolvedValue([
      minuta({ id: 1, titulo: "Ofício em andamento" }),
      minuta({ id: 2, titulo: "Parecer pronto", status: "finalizada" }),
    ] as never);

    renderiza(<MinutasProcesso processo={PROCESSO} />);

    expect(await screen.findByText("Ofício em andamento")).toBeInTheDocument();
    expect(screen.queryByText("Parecer pronto")).not.toBeInTheDocument();
    expect(screen.getByText(/1 em redação · 1 finalizado em Anexos/)).toBeInTheDocument();
  });

  it("só finalizados: estado vazio diz que estão em Anexos", async () => {
    vi.mocked(api.minutas.list).mockResolvedValue([
      minuta({ id: 2, titulo: "Parecer pronto", status: "finalizada" }),
    ] as never);

    renderiza(<MinutasProcesso processo={PROCESSO} />);

    expect(await screen.findByText("Nenhum documento em redação")).toBeInTheDocument();
    expect(screen.getByText(/finalizados estão em Anexos/)).toBeInTheDocument();
    expect(screen.queryByText("Parecer pronto")).not.toBeInTheDocument();
  });
});
