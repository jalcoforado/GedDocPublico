/**
 * SI-45 — documentos do processo num bloco só.
 *
 * - Um botão "Incluir documento" com "Enviar arquivo" e "Redigir no editor".
 * - O rascunho aparece na mesma lista, com selo "Rascunho" e Editar /
 *   Finalizar / Excluir.
 * - O finalizado aparece uma vez só: como o documento (PDF) da lista, sem um
 *   segundo item "Finalizada" num bloco à parte.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AnexosProcesso } from "@/components/AnexosProcesso";
import { api, type AnexoNoProcesso, type ProcessoDetail } from "@/lib/api";

const redigir = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    tiposAnexo: { list: vi.fn(() => Promise.resolve([])) },
    processos: { uploadAnexo: vi.fn(), deleteAnexo: vi.fn(), enviarNovaVersao: vi.fn() },
    jobs: { carimbarAnexos: vi.fn() },
    avaliacoes: { doProcesso: vi.fn(() => Promise.resolve([])), avaliadores: vi.fn(() => Promise.resolve([])) },
    minutas: { list: vi.fn(), remove: vi.fn(), finalizar: vi.fn() },
  },
  anexoCarimbadoUrl: () => "",
  anexoDownloadUrl: () => "",
  anexoInlineUrl: () => "",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/confirm", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/AnexoDesentranhar", () => ({ DesentranharDialog: () => null }));
vi.mock("@/components/protocolo/RegistrarDespachoDialog", () => ({ RegistrarDespachoDialog: () => null }));
vi.mock("@/components/RedigirDocumentoDialog", () => ({
  RedigirDocumentoDialog: ({ open, minutaId, versaoDe }: { open: boolean; minutaId?: number; versaoDe?: unknown }) => {
    if (open && !versaoDe) redigir(minutaId ?? "novo");
    return null;
  },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ can: () => true }) }));

const COTA = { usado_bytes: 0, limite_bytes: 200 * 1024 * 1024, nivel_sigilo: "ostensivo" };

const PARECER: AnexoNoProcesso = {
  id: 10, descricao: "Parecer jurídico", publico: true, qtd_paginas: 2, e_doc: "10.pdf",
  tipo_anexo: null, ordem: 1, documento_numero: 1, pagina_processo: 2, versao: 1,
  id_anexo_anterior: null, id_anexo_substituto: null, motivo_versao: null,
  aceita_nova_versao: true, id_anexo_processo: 110, redigido: true,
} as AnexoNoProcesso;

function minuta(over: Record<string, unknown>) {
  return {
    id: 1, id_processo: 7, titulo: "Ofício", origem: "sistema", finalidade: "documento",
    status: "rascunho", versao: 1, id_anexo_final: null, id_usuario_criacao: 1,
    criado_em: "2026-12-04T10:00:00", atualizado_em: null, id_anexo_substitui: null,
    ...over,
  };
}

function montar(p: Partial<ProcessoDetail> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const processo = {
    id: 7, numero_processo: "P1/2026", situacao: "protocolado", ativo: true, arquivado: false,
    movimentacoes: [{ id: 1 }], anexos: [PARECER], cota_anexacao: COTA, ...p,
  } as unknown as ProcessoDetail;
  render(
    <QueryClientProvider client={qc}>
      <AnexosProcesso processo={processo} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  redigir.mockReset();
  vi.mocked(api.minutas.list).mockResolvedValue([
    // finalizada: o PDF dela é o "Parecer jurídico" da lista
    minuta({ id: 1, titulo: "Parecer jurídico", status: "finalizada", id_anexo_final: 10 }),
    minuta({ id: 2, titulo: "Ofício ao gabinete" }),
    minuta({ id: 3, titulo: "Minuta antiga", status: "cancelada" }),
  ] as never);
});

describe("SI-45 — documentos num bloco só", () => {
  it("rascunho entra na mesma lista; finalizado aparece uma vez só", async () => {
    montar();

    const rascunho = (await screen.findByText("Ofício ao gabinete")).closest("li")!;
    expect(within(rascunho).getByText("Rascunho")).toBeInTheDocument();
    expect(within(rascunho).getByRole("button", { name: /Editar/ })).toBeInTheDocument();
    expect(within(rascunho).getByRole("button", { name: /Finalizar/ })).toBeInTheDocument();

    expect(screen.getAllByText("Parecer jurídico")).toHaveLength(1);
    expect(screen.queryByText("Finalizada")).not.toBeInTheDocument();
    expect(screen.queryByText("Minuta antiga")).not.toBeInTheDocument();
    expect(screen.getByText(/1 documento · 1 rascunho/)).toBeInTheDocument();
  });

  it("'Incluir documento' oferece enviar arquivo e redigir no editor", async () => {
    montar();
    await userEvent.click(screen.getByRole("button", { name: /Incluir documento/ }));

    expect(screen.getByRole("menuitem", { name: /Enviar arquivo/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: /Redigir no editor/ }));
    expect(redigir).toHaveBeenCalledWith("novo");
  });

  it("'Editar' do rascunho abre o editor com ele", async () => {
    montar();
    const rascunho = (await screen.findByText("Ofício ao gabinete")).closest("li")!;
    await userEvent.click(within(rascunho).getByRole("button", { name: /Editar/ }));
    expect(redigir).toHaveBeenCalledWith(2);
  });

  it("processo encerrado: as duas opções ficam desabilitadas", async () => {
    montar({ ativo: false });
    await userEvent.click(screen.getByRole("button", { name: /Incluir documento/ }));
    expect(screen.getByRole("menuitem", { name: /Enviar arquivo/ })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: /Redigir no editor/ })).toBeDisabled();
  });

  it("sem documento nem rascunho: estado vazio aponta o botão", async () => {
    vi.mocked(api.minutas.list).mockResolvedValue([] as never);
    montar({ anexos: [] });
    expect(await screen.findByText("Sem documentos")).toBeInTheDocument();
    expect(screen.getByText(/Incluir documento/, { selector: "p, div, span" })).toBeInTheDocument();
  });
});
