/**
 * SI-74 (RF-04 V3) — telas da avaliação de documentos.
 *
 * O "pronto quando" do card, do lado da tela: quem tramita pede a avaliação
 * de documentos a um avaliador elegível; o avaliador aprova dois e devolve um
 * (com justificativa) num envio só; quem pediu vê o devolvido, corrige com
 * versão nova e reenvia. A regra mora no backend — aqui se confere que a tela
 * manda o que deve e oferece cada botão a quem deve.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AvaliacaoPedidoPage from "@/app/(app)/m/protocolo/avaliacoes/[id]/page";
import AvaliacoesPage from "@/app/(app)/m/protocolo/avaliacoes/page";
import { AnexosProcesso } from "@/components/AnexosProcesso";
import { PedirAvaliacaoDialog } from "@/components/protocolo/PedirAvaliacaoDialog";
import {
  api,
  type AnexoNoProcesso,
  type AvaliacaoItem,
  type AvaliacaoPedido,
  type ProcessoDetail,
} from "@/lib/api";
import { avaliacaoPorAnexo, reenviosPendentes, resumoDosDocumentos } from "@/lib/avaliacoes";

vi.mock("@/lib/api", () => ({
  api: {
    tiposAnexo: { list: vi.fn(() => Promise.resolve([])) },
    processos: { uploadAnexo: vi.fn(), deleteAnexo: vi.fn(), enviarNovaVersao: vi.fn() },
    jobs: { carimbarAnexos: vi.fn() },
    avaliacoes: {
      avaliadores: vi.fn(),
      pedir: vi.fn(),
      doProcesso: vi.fn(),
      minhas: vi.fn(),
      obter: vi.fn(),
      decidir: vi.fn(),
      reenviar: vi.fn(),
    },
  },
  anexoCarimbadoUrl: () => "",
  anexoDownloadUrl: () => "",
  anexoInlineUrl: () => "",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: "50" }),
  useSearchParams: () => new URLSearchParams("aba=solicitadas"),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/confirm", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/AnexoDesentranhar", () => ({ DesentranharDialog: () => null }));
vi.mock("@/components/RedigirDocumentoDialog", () => ({ RedigirDocumentoDialog: () => null }));

// Quem está logado e o que pode: 10 = quem tramita; 20 = avaliador.
let eu = { id: 10, perms: new Set(["processo", "processo:atualizar"]) };
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: eu.id },
    can: (c: string, acao?: string) => eu.perms.has(acao ? `${c}:${acao}` : c),
  }),
}));
const TRAMITA = { id: 10, perms: new Set(["processo", "processo:atualizar", "processo:excluir"]) };
const AVALIADOR = { id: 20, perms: new Set(["processo", "documento_avaliar"]) };

const COTA = { usado_bytes: 0, limite_bytes: 200 * 1024 * 1024, nivel_sigilo: "ostensivo" };

function anexo(p: Partial<AnexoNoProcesso> & { id: number }): AnexoNoProcesso {
  return {
    descricao: `Doc ${p.id}`, publico: true, qtd_paginas: 1, e_doc: `${p.id}.pdf`,
    tipo_anexo: null, ordem: p.id, documento_numero: p.id, pagina_processo: null,
    versao: 1, id_anexo_anterior: null, id_anexo_substituto: null, motivo_versao: null,
    aceita_nova_versao: true, id_anexo_processo: p.id + 100, avaliacao: null,
    ...p,
  };
}

function item(p: Partial<AvaliacaoItem> & { id: number; id_anexo: number }): AvaliacaoItem {
  return {
    descricao_anexo: `Doc ${p.id_anexo}`, versao: 1, situacao: "aguardando", justificativa: null,
    id_usuario_decisao: null, decidido_em: null, id_avaliacao_anterior: null,
    id_avaliacao_reenvio: null, pode_reenviar: false,
    ...p,
  };
}

function pedido(itens: AvaliacaoItem[], p: Partial<AvaliacaoPedido> = {}): AvaliacaoPedido {
  return {
    id: 50, id_processo: 7, numero_processo: "P1/2026", id_usuario_solicitante: 10,
    nome_solicitante: "Ana Tramita", id_usuario_avaliador: 20, nome_avaliador: "Beto Avalia",
    orientacao: "Conferir com a norma", prazo: null, situacao: "pendente",
    criado_em: "2026-11-28T10:00:00", concluido_em: null, itens, ...p,
  };
}

function processo(anexos: AnexoNoProcesso[]): ProcessoDetail {
  return {
    id: 7, numero_processo: "P1/2026", situacao: "protocolado", ativo: true, arquivado: false,
    movimentacoes: [{ id: 1 }], anexos, cota_anexacao: COTA,
  } as unknown as ProcessoDetail;
}

function comQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  eu = TRAMITA;
  for (const f of Object.values(api.avaliacoes)) vi.mocked(f).mockReset();
  vi.mocked(api.avaliacoes.doProcesso).mockResolvedValue([]);
  vi.mocked(api.avaliacoes.avaliadores).mockResolvedValue([
    { id: 20, nome: "Beto Avalia", unidade: "Obras", cargo: "Engenheiro" },
  ]);
});

// ---------------------------------------------------------------------------

describe("leitura dos pedidos (lib/avaliacoes)", () => {
  it("vale a avaliação mais recente de cada versão; o reenvio aponta para a vigente", () => {
    const p = pedido([
      item({ id: 1, id_anexo: 3, situacao: "devolvido", pode_reenviar: true }),
      item({ id: 2, id_anexo: 4, situacao: "aprovado" }),
    ]);
    const antigo = pedido([item({ id: 0, id_anexo: 4, situacao: "devolvido" })], { id: 49 });
    const m = avaliacaoPorAnexo([p, antigo]);
    expect(m.get(4)?.item.situacao).toBe("aprovado");
    // Doc 3 (v1) foi substituído pelo 8 (v2), que é a linha visível.
    const porId = new Map([
      [3, anexo({ id: 3, id_anexo_substituto: 8 })],
      [8, anexo({ id: 8, versao: 2, id_anexo_anterior: 3 })],
    ]);
    expect([...reenviosPendentes([p], porId).keys()]).toEqual([8]);
  });

  it("o resumo guarda o histórico: o devolvido já corrigido continua, separado", () => {
    const p = pedido([
      item({ id: 1, id_anexo: 1, situacao: "aprovado" }),
      item({ id: 2, id_anexo: 2, situacao: "aprovado" }),
      item({ id: 3, id_anexo: 3, situacao: "devolvido", id_avaliacao_reenvio: 4 }),
      item({ id: 4, id_anexo: 8, versao: 2, id_avaliacao_anterior: 3 }),
    ]);
    expect(resumoDosDocumentos(p)).toBe("1 aguardando · 2 aprovados · 1 devolvido e corrigido");
    // Corrigido num pedido NOVO: o pedido antigo não fica com a coluna vazia.
    const so = pedido([item({ id: 9, id_anexo: 9, situacao: "devolvido", id_avaliacao_reenvio: 10,
                              id_pedido_reenvio: 51 })]);
    expect(resumoDosDocumentos(so)).toBe("1 devolvido e corrigido");
  });
});

describe("Pedir avaliação", () => {
  it("só lista os documentos dados, marca o da linha e manda avaliador, prazo e orientação", async () => {
    vi.mocked(api.avaliacoes.pedir).mockResolvedValue(pedido([]));
    const onDone = vi.fn();
    comQuery(
      <PedirAvaliacaoDialog
        open
        onClose={() => {}}
        processoId={7}
        numeroProcesso="P1/2026"
        documentos={[anexo({ id: 1, descricao: "Projeto" }), anexo({ id: 2, descricao: "Memorial" })]}
        preSelecionado={2}
        onDone={onDone}
      />,
    );
    expect(screen.getByRole("checkbox", { name: /Memorial/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Projeto/ })).not.toBeChecked();

    // Sem avaliador, não envia.
    await userEvent.click(screen.getByRole("button", { name: "Pedir avaliação" }));
    expect(screen.getByText("Escolha quem vai avaliar.")).toBeInTheDocument();
    expect(api.avaliacoes.pedir).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("checkbox", { name: /Projeto/ }));
    await userEvent.click(await screen.findByRole("radio", { name: /Beto Avalia/ }));
    await userEvent.type(screen.getByLabelText(/Orientação/), "Ver a ART");
    await userEvent.type(screen.getByLabelText(/Prazo/), "2099-12-31");
    await userEvent.click(screen.getByRole("button", { name: "Pedir avaliação" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.avaliacoes.pedir).toHaveBeenCalledWith(7, {
      id_avaliador: 20,
      id_anexos: [2, 1],
      orientacao: "Ver a ART",
      prazo: "2099-12-31",
    });
    // A lista de avaliadores vem do backend, pelo processo.
    expect(api.avaliacoes.avaliadores).toHaveBeenCalledWith(7, undefined);
  });

  it("marcar todos / desmarcar todos", async () => {
    comQuery(
      <PedirAvaliacaoDialog open onClose={() => {}} processoId={7} numeroProcesso={null}
        documentos={[anexo({ id: 1 }), anexo({ id: 2 }), anexo({ id: 3 })]} onDone={() => {}} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Marcar todos" }));
    expect(screen.getAllByRole("checkbox").every((c) => (c as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByText("3 marcados")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Desmarcar todos" }));
    expect(screen.getAllByRole("checkbox").some((c) => (c as HTMLInputElement).checked)).toBe(false);
  });
});

describe("situação na lista de documentos do processo", () => {
  const ANEXOS = [
    anexo({ id: 1, descricao: "Projeto", avaliacao: "aprovado" }),
    anexo({ id: 3, descricao: "ART", avaliacao: "devolvido", id_anexo_substituto: 8,
            aceita_nova_versao: false }),
    anexo({ id: 8, descricao: "ART", versao: 2, id_anexo_anterior: 3 }),
    anexo({ id: 9, descricao: "Memorial", avaliacao: "aguardando", aceita_nova_versao: false }),
  ];
  const PEDIDO = pedido([
    item({ id: 1, id_anexo: 1, situacao: "aprovado" }),
    item({ id: 2, id_anexo: 3, situacao: "devolvido", justificativa: "Falta a assinatura",
           pode_reenviar: true }),
    item({ id: 3, id_anexo: 9 }),
  ]);

  it("mostra o selo de cada versão com link para o pedido, e reenvia o devolvido corrigido", async () => {
    vi.mocked(api.avaliacoes.doProcesso).mockResolvedValue([PEDIDO]);
    vi.mocked(api.avaliacoes.reenviar).mockResolvedValue(PEDIDO);
    comQuery(<AnexosProcesso processo={processo(ANEXOS)} />);

    const aprovado = await screen.findByRole("link", { name: /aprovado/ });
    expect(aprovado).toHaveAttribute("href", "/m/protocolo/avaliacoes/50");
    expect(screen.getByText(/aguardando avaliação/)).toBeInTheDocument();

    // A v2 da ART corrige a v1 devolvida: o motivo aparece e o reenvio fica à vista.
    const v2 = screen.getByText("versão 2").closest("li")!;
    expect(within(v2).getByText(/devolvida: Falta a assinatura/)).toBeInTheDocument();
    await userEvent.click(within(v2).getByRole("button", { name: /Reenviar para avaliação/ }));
    await waitFor(() => expect(api.avaliacoes.reenviar).toHaveBeenCalledWith(50, 2));
  });

  it("o diálogo do topo oferece só os avaliáveis (o que aguarda avaliação não entra)", async () => {
    comQuery(<AnexosProcesso processo={processo(ANEXOS)} />);
    await userEvent.click(screen.getByRole("button", { name: "Pedir avaliação" }));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getAllByRole("checkbox").map((c) => c.closest("label")?.textContent))
      .toEqual([expect.stringMatching(/^Projeto/), expect.stringMatching(/^ART/)]);
  });

  it("devolvido ainda sem versão nova: diz o próximo passo e destaca Enviar nova versão", async () => {
    const devolvido = anexo({ id: 5, descricao: "Laudo", avaliacao: "devolvido" });
    vi.mocked(api.avaliacoes.doProcesso).mockResolvedValue([
      pedido([item({ id: 7, id_anexo: 5, situacao: "devolvido", justificativa: "Sem data" })]),
    ]);
    comQuery(<AnexosProcesso processo={processo([devolvido, anexo({ id: 6, descricao: "Outro" })])} />);
    const linha = (await screen.findByText(/devolvido: Sem data/)).closest("li")!;
    expect(within(linha).getByText(/Envie a versão corrigida; depois reenvie/)).toBeInTheDocument();
    expect(within(linha).queryByRole("button", { name: /Reenviar/ })).not.toBeInTheDocument();
    const destacado = within(linha).getByRole("button", { name: /Enviar nova versão/ });
    const comum = within(screen.getByText("Outro").closest("li")!)
      .getByRole("button", { name: /Enviar nova versão/ });
    expect(destacado.className).not.toEqual(comum.className);
    expect(destacado.className).toMatch(/bg-brand/);
  });

  it("quem não tramita (só avalia) não vê o pedido nem o reenvio", async () => {
    eu = AVALIADOR;
    vi.mocked(api.avaliacoes.doProcesso).mockResolvedValue([PEDIDO]);
    comQuery(<AnexosProcesso processo={processo(ANEXOS)} />);
    await screen.findByRole("link", { name: /aprovado/ });
    expect(screen.queryByRole("button", { name: "Pedir avaliação" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reenviar/ })).not.toBeInTheDocument();
  });
});

describe("tela do pedido", () => {
  const TRES = pedido([
    item({ id: 1, id_anexo: 1, descricao_anexo: "Projeto" }),
    item({ id: 2, id_anexo: 2, descricao_anexo: "Memorial" }),
    item({ id: 3, id_anexo: 3, descricao_anexo: "ART" }),
  ]);

  function decisaoDe(nome: string) {
    return screen.getByRole("group", { name: `Decisão sobre ${nome}` });
  }

  it("o avaliador aprova dois e devolve um, com justificativa, num envio só", async () => {
    eu = AVALIADOR;
    vi.mocked(api.avaliacoes.obter).mockResolvedValue(TRES);
    vi.mocked(api.avaliacoes.decidir).mockResolvedValue(TRES);
    comQuery(<AvaliacaoPedidoPage />);

    await screen.findByText("Conferir com a norma");
    await userEvent.click(within(decisaoDe("Projeto")).getByRole("button", { name: /Aprovar/ }));
    await userEvent.click(within(decisaoDe("Memorial")).getByRole("button", { name: /Aprovar/ }));
    await userEvent.click(within(decisaoDe("ART")).getByRole("button", { name: /Devolver/ }));

    // Devolver sem dizer o porquê não sai.
    await userEvent.click(screen.getByRole("button", { name: "Enviar 3 decisões" }));
    expect(screen.getByText("Diga o que precisa ser corrigido.")).toBeInTheDocument();
    expect(api.avaliacoes.decidir).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/Justificativa da devolução/), "Falta a assinatura");
    await userEvent.click(screen.getByRole("button", { name: "Enviar 3 decisões" }));
    await waitFor(() =>
      expect(api.avaliacoes.decidir).toHaveBeenCalledWith(50, [
        { id_item: 1, resultado: "aprovado", justificativa: null },
        { id_item: 2, resultado: "aprovado", justificativa: null },
        { id_item: 3, resultado: "devolvido", justificativa: "Falta a assinatura" },
      ]),
    );
  });

  it("quem pediu não decide; reenvia o devolvido corrigido ou é levado a corrigir", async () => {
    eu = TRAMITA;
    vi.mocked(api.avaliacoes.obter).mockResolvedValue(
      pedido([
        item({ id: 1, id_anexo: 1, descricao_anexo: "Projeto", situacao: "aprovado" }),
        item({ id: 2, id_anexo: 2, descricao_anexo: "Memorial", situacao: "devolvido",
               justificativa: "Ilegível" }),
        item({ id: 3, id_anexo: 3, descricao_anexo: "ART", situacao: "devolvido",
               justificativa: "Sem assinatura", pode_reenviar: true }),
      ], { situacao: "concluida", concluido_em: "2026-11-28T12:00:00" }),
    );
    vi.mocked(api.avaliacoes.reenviar).mockResolvedValue(TRES);
    comQuery(<AvaliacaoPedidoPage />);

    await screen.findByText("justificativa: Ilegível");
    expect(screen.queryByRole("button", { name: /Aprovar/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Enviar a versão corrigida no processo/ }))
      .toHaveAttribute("href", "/m/protocolo/processos/7?tab=documentos");
    await userEvent.click(screen.getByRole("button", { name: /Reenviar para avaliação/ }));
    await waitFor(() => expect(api.avaliacoes.reenviar).toHaveBeenCalledWith(50, 3));
  });

  it("devolvido corrigido num pedido novo: mostra o vínculo e não oferece reenviar", async () => {
    eu = TRAMITA;
    vi.mocked(api.avaliacoes.obter).mockResolvedValue(
      pedido([
        item({ id: 3, id_anexo: 3, descricao_anexo: "ART", situacao: "devolvido",
               justificativa: "Sem assinatura", id_avaliacao_reenvio: 9, id_pedido_reenvio: 61,
               versao_reenvio: 2 }),
      ], { situacao: "concluida" }),
    );
    comQuery(<AvaliacaoPedidoPage />);
    await screen.findByText(/reenviado como versão 2/);
    expect(screen.getByRole("link", { name: "ver" })).toHaveAttribute("href", "/m/protocolo/avaliacoes/61");
    expect(screen.queryByRole("button", { name: /Reenviar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Enviar a versão corrigida/ })).not.toBeInTheDocument();
  });

  it("outro servidor com a permissão, mas não designado, só vê", async () => {
    eu = { id: 99, perms: new Set(["processo", "documento_avaliar"]) };
    vi.mocked(api.avaliacoes.obter).mockResolvedValue(TRES);
    comQuery(<AvaliacaoPedidoPage />);
    await screen.findByText("Conferir com a norma");
    expect(screen.queryByRole("button", { name: /Aprovar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enviar.*decis/ })).not.toBeInTheDocument();
  });
});

describe("tela Avaliações (abas, filtros e selos)", () => {
  it("abre em Todas; filtros vão ao backend; selos coloridos e alerta", async () => {
    const devolvido = pedido(
      [
        item({ id: 1, id_anexo: 1, situacao: "aprovado" }),
        item({ id: 2, id_anexo: 2, situacao: "aprovado" }),
        item({ id: 3, id_anexo: 3, situacao: "devolvido", justificativa: "x" }),
      ],
      { situacao: "concluida", precisa_corrigir: true },
    );
    vi.mocked(api.avaliacoes.minhas).mockResolvedValue({
      items: [devolvido], total: 1, page: 1, page_size: 20,
    } as never);
    comQuery(<AvaliacoesPage />);

    // A aba vem da URL (?aba=solicitadas) e a lista abre em Todas (sem filtro de situação).
    await screen.findByText("precisa corrigir");
    expect(api.avaliacoes.minhas).toHaveBeenCalledWith(
      expect.objectContaining({ papel: "solicitante", situacao: undefined, page: 1 }),
    );
    expect(screen.getByRole("combobox", { name: "Situação" })).toHaveValue("todas");
    expect(screen.getByText("2 aprovados").className).toMatch(/success/);
    expect(screen.getByText("1 devolvido").className).toMatch(/danger/);

    await userEvent.click(screen.getByRole("checkbox", { name: "Precisa corrigir" }));
    await waitFor(() =>
      expect(api.avaliacoes.minhas).toHaveBeenLastCalledWith(
        expect.objectContaining({ papel: "solicitante", precisa_corrigir: true, situacao: undefined }),
      ),
    );
    await userEvent.type(screen.getByLabelText("Prazo a partir de"), "2026-12-01");
    await waitFor(() =>
      expect(api.avaliacoes.minhas).toHaveBeenLastCalledWith(
        expect.objectContaining({ prazo_de: "2026-12-01", precisa_corrigir: true }),
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() =>
      expect(api.avaliacoes.minhas).toHaveBeenLastCalledWith(
        expect.objectContaining({ situacao: undefined, precisa_corrigir: undefined, prazo_de: undefined }),
      ),
    );
  });
});
