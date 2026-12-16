/**
 * SI-64 — Visibilidade na abertura: Público / Interno / Restrito, e o sigilo
 * mínimo do assunto (o dele; se não tiver, o do tipo) já vem marcado, com as
 * opções abaixo dele desabilitadas.
 *
 * Antes, "Sigiloso" gravava `interno`, que todo servidor vê. O backend recusa
 * nível abaixo do mínimo de qualquer jeito (tests/test_sigilo_restrito.py);
 * aqui se confere que a tela não oferece o que ele vai recusar.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nivelMinimoDoAssunto } from "@/lib/api";

const TIPOS = [
  { id: 1, tipo_processo: "Ouvidoria", exige_processo_pai: false, nivel_sigilo_minimo: null, ativo: true },
  { id: 2, tipo_processo: "Pessoal", exige_processo_pai: false, nivel_sigilo_minimo: "interno", ativo: true },
];
const base = { exige_processo_pai: false, ativo: true, id_assunto_pai: null, nivel: 1, codigo: null };
const ASSUNTOS = [
  { id: 10, assunto: "Sugestão", id_tipo_processo: 1, nivel_sigilo_minimo: null, ...base },
  { id: 20, assunto: "Denúncia de assédio", id_tipo_processo: 1, nivel_sigilo_minimo: "restrito", ...base },
  { id: 21, assunto: "Férias", id_tipo_processo: 2, nivel_sigilo_minimo: null, ...base },
];

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: 1, nome: "Ana", id_unidade_trabalho: 12, lotacoes: [] },
  }),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      tiposProcesso: { list: () => Promise.resolve(TIPOS) },
      templatesDocumento: { list: () => Promise.resolve([]) },
    },
    organogramaApi: { tree: () => Promise.resolve([]) },
  };
});
vi.mock("@/lib/assuntos", () => ({
  useAssuntosAll: () => ({ data: ASSUNTOS, isLoading: false }),
}));
vi.mock("@/lib/manifestantes", () => ({
  useManifestantesBusca: () => ({
    options: [], selectedOption: null, onQueryChange: () => {}, loading: false, selecionado: null,
  }),
}));
vi.mock("@/components/ui/rich-text-editor", () => ({ RichTextEditor: () => null }));
vi.mock("@/components/UnidadePicker", () => ({
  UnidadePicker: ({ id }: { id?: string }) => <button type="button" id={id}>unidade</button>,
}));

import { FormularioProcesso } from "@/components/protocolo/FormularioProcesso";
import { ConfirmProvider } from "@/components/ui/confirm";
import { ToastProvider } from "@/components/ui/toast";

const DRAFT_KEY = "aprimora.novo-processo.draft.v1";

function montarCom(rascunhoLocal: Record<string, unknown>) {
  window.localStorage.setItem(DRAFT_KEY, JSON.stringify(rascunhoLocal));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ConfirmProvider>
          <FormularioProcesso />
        </ConfirmProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const radio = (nome: string) => screen.getByRole("radio", { name: nome }) as HTMLInputElement;

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("nivelMinimoDoAssunto", () => {
  it("vale o do assunto; sem ele, o do tipo; sem os dois, nenhum", () => {
    expect(nivelMinimoDoAssunto(ASSUNTOS[1] as never, TIPOS as never)).toBe("restrito");
    expect(nivelMinimoDoAssunto(ASSUNTOS[2] as never, TIPOS as never)).toBe("interno");
    expect(nivelMinimoDoAssunto(ASSUNTOS[0] as never, TIPOS as never)).toBeNull();
    expect(nivelMinimoDoAssunto(undefined, TIPOS as never)).toBeNull();
  });
});

describe("Novo processo — Visibilidade (SI-64)", () => {
  it("oferece Público, Interno e Restrito; sem mínimo, todos liberados", async () => {
    montarCom({ id_assunto: 10 });
    await waitFor(() => expect(radio("Público").checked).toBe(true));
    expect(radio("Interno").disabled).toBe(false);
    expect(radio("Restrito").disabled).toBe(false);
    expect(screen.queryByText(/Sigiloso/)).toBeNull();
  });

  it("assunto com mínimo restrito já vem Restrito e trava os de baixo", async () => {
    montarCom({ id_assunto: 20 });
    await waitFor(() => expect(radio("Restrito").checked).toBe(true));
    expect(radio("Público").disabled).toBe(true);
    expect(radio("Interno").disabled).toBe(true);
    expect(screen.getAllByText(/exige no mínimo o nível Restrito/).length).toBeGreaterThan(0);
    // Restrito pede a hipótese legal (opcional, com a padrão no placeholder).
    expect(screen.getByLabelText(/Hipótese legal/)).toBeTruthy();
  });

  it("assunto sem mínimo herda o do tipo (Interno)", async () => {
    montarCom({ id_assunto: 21 });
    await waitFor(() => expect(radio("Interno").checked).toBe(true));
    expect(radio("Público").disabled).toBe(true);
    expect(radio("Restrito").disabled).toBe(false);
  });

  it("autosave de antes do SI-64 (só `publico: false`) volta como Interno", async () => {
    montarCom({ id_assunto: 10, publico: false });
    await waitFor(() => expect(radio("Interno").checked).toBe(true));
  });
});
