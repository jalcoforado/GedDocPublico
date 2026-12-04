/**
 * SI-75 (RF-04 V4) — a transição travada pela aprovação documental fica à
 * vista, desabilitada, com o motivo e o caminho até os documentos; a livre
 * continua clicável.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProcessoWorkflowPanel } from "@/components/ProcessoWorkflowPanel";
import { workflowApi } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  workflowApi: {
    getProcessoWorkflow: vi.fn(),
    getDefinition: vi.fn(),
    listAlertas: vi.fn(),
    transicionar: vi.fn(),
    resolverAlerta: vi.fn(),
    listDefinitions: vi.fn(),
    iniciarInstance: vi.fn(),
  },
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));
vi.mock("@/components/ui/confirm", () => ({ usePrompt: () => vi.fn() }));
vi.mock("@/components/workflow/WorkflowDiagram", () => ({ WorkflowDiagram: () => null }));

const MOTIVO = "Aguardando aprovação documental: 1 documento em avaliação.";

function transicao(para: string, label: string, bloqueada: boolean) {
  return {
    de: "triagem",
    para,
    label,
    descricao: null,
    grupos_permitidos: [],
    exige_aprovacao_documental: bloqueada,
    bloqueada,
    motivo_bloqueio: bloqueada ? MOTIVO : null,
  };
}

function renderiza(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("ProcessoWorkflowPanel — trava de aprovação documental", () => {
  beforeEach(() => {
    vi.mocked(workflowApi.getProcessoWorkflow).mockResolvedValue({
      id: 7,
      id_workflow_definition: 3,
      id_processo: 42,
      estado_atual: "triagem",
      ativa: true,
      iniciada_em: "2026-11-28T10:00:00",
      finalizada_em: null,
      transicoes_disponiveis: [
        transicao("devolvido", "Devolver ao requerente", false),
        transicao("analise_juridica", "Enviar ao jurídico", true),
      ],
      log: [],
      contexto_atual: {},
    } as never);
    vi.mocked(workflowApi.getDefinition).mockResolvedValue({
      id: 3,
      dsl: { version: "1.0", estado_inicial: "triagem", estados: [], transicoes: [] },
    } as never);
    vi.mocked(workflowApi.listAlertas).mockResolvedValue([] as never);
    vi.mocked(workflowApi.transicionar).mockReset();
  });

  it("desabilita a travada, mostra o motivo e leva aos documentos", async () => {
    renderiza(<ProcessoWorkflowPanel processoId={42} />);
    const travada = await screen.findByRole("button", { name: /Enviar ao jurídico/ });
    expect(travada).toBeDisabled();
    expect(travada).toHaveAttribute("title", MOTIVO);
    expect(screen.getByText(MOTIVO, { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver documentos" })).toHaveAttribute(
      "href",
      "/m/protocolo/processos/42?tab=documentos",
    );

    await userEvent.click(travada);
    expect(workflowApi.transicionar).not.toHaveBeenCalled();
  });

  it("a transição sem trava continua clicável", async () => {
    vi.mocked(workflowApi.transicionar).mockResolvedValue({} as never);
    renderiza(<ProcessoWorkflowPanel processoId={42} />);
    const livre = await screen.findByRole("button", { name: "Devolver ao requerente" });
    expect(livre).toBeEnabled();
    await userEvent.click(livre);
    expect(workflowApi.transicionar).toHaveBeenCalledWith(7, "devolvido");
  });
});
