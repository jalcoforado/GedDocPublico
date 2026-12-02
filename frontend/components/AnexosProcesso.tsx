"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ClipboardCheck,
  ChevronRight,
  Download,
  Eye,
  File as FileIcon,
  FileImage,
  FileSpreadsheet,
  FileMinus,
  FileText,
  FileUp,
  History,
  Globe,
  Lock,
  Paperclip,
  Send,
  Stamp,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { AcoesDaLinha } from "@/components/ui/acoes-da-linha";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EscolhaSegmentada } from "@/components/ui/escolha-segmentada";
import { FormField, GradeCampos } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { DesentranharDialog } from "@/components/AnexoDesentranhar";
import { PdfViewerDialog } from "@/components/PdfViewerDialog";
import { RedigirDocumentoDialog } from "@/components/RedigirDocumentoDialog";
import { PedirAvaliacaoDialog } from "@/components/protocolo/PedirAvaliacaoDialog";
import {
  anexoCarimbadoUrl,
  anexoDownloadUrl,
  anexoInlineUrl,
  api,
  type AnexoNoProcesso,
  type CotaAnexacaoOut,
  type ProcessoDetail,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  avaliacaoPorAnexo,
  INTENT_SITUACAO,
  reenviosPendentes,
  ROTULO_SITUACAO,
  rotaDoPedido,
} from "@/lib/avaliacoes";
import { cn } from "@/lib/utils";
import { separarVersoes } from "@/lib/versoes-anexo";

function isPdf(a: AnexoNoProcesso): boolean {
  return !!a.e_doc && a.e_doc.toLowerCase().endsWith(".pdf");
}

interface ViewerState {
  title: string;
  src: string;
  downloadUrl: string;
}

export { separarVersoes } from "@/lib/versoes-anexo";

export function AnexosProcesso({ processo }: { processo: ProcessoDetail }) {
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [openUpload, setOpenUpload] = useState(false);
  const [viewer, setViewer] = useState<ViewerState | null>(null);

  const deleteM = useMutation({
    mutationFn: (anexoId: number) =>
      api.processos.deleteAnexo(processo.id, anexoId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["processo", processo.id] });
      toast.success("Anexo excluído.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const carimbarBg = useMutation({
    mutationFn: () => api.jobs.carimbarAnexos(processo.id),
    onSuccess: () => {
      toast.success("Gerando o .zip com os PDFs carimbados. Baixe em Tarefas quando ficar pronto.");
      router.push("/m/administracao/jobs");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // E3 — carimbo grava numero_processo em cada página; rascunho não tem um
  // ainda (backend recusa com 409).
  const temPdf = processo.anexos.some(isPdf) && processo.situacao !== "rascunho";

  function tipoNome(a: AnexoNoProcesso) {
    return a.tipo_anexo ?? "—";
  }

  const podeAnexar = processo.ativo && processo.movimentacoes.length > 0;
  // SI-72 — o backend também recusa (409); aqui só não se oferece o botão.
  const podeNovaVersao = podeAnexar && !processo.arquivado;
  const { principais, anterioresDe, porId } = separarVersoes(processo.anexos);
  const qtdAnteriores = processo.anexos.length - principais.length;
  const [historicoAberto, setHistoricoAberto] = useState<Set<number>>(new Set());
  const [versaoDe, setVersaoDe] = useState<AnexoNoProcesso | null>(null);
  const [desentranhando, setDesentranhando] = useState<AnexoNoProcesso | null>(null);
  // SI-72 — versão nova redigida no sistema (editor de documentos).
  const [redigindoVersao, setRedigindoVersao] = useState<{ anexo: AnexoNoProcesso; motivo: string } | null>(null);
  const { can } = useAuth();

  // SI-74 (RF-04 V3) — avaliação de documentos. Pedir é de quem tramita
  // (mesma permissão do backend); o documento avaliável é o que aceitaria
  // versão nova (o backend também já tira dali o que aguarda avaliação).
  const podePedirAvaliacao =
    podeNovaVersao && processo.situacao !== "rascunho" && can("processo", "atualizar");
  const avaliaveis = principais.filter((a) => a.aceita_nova_versao);
  const [pedindoAvaliacao, setPedindoAvaliacao] = useState<{ anexo: number | null } | null>(null);
  const avaliacoesQ = useQuery({
    queryKey: ["avaliacoes-processo", processo.id],
    queryFn: () => api.avaliacoes.doProcesso(processo.id),
    enabled: processo.situacao !== "rascunho",
  });
  const pedidos = avaliacoesQ.data ?? [];
  const avaliacaoDe = avaliacaoPorAnexo(pedidos);
  const reenvioDe = reenviosPendentes(pedidos, porId);

  function atualizarAvaliacoes() {
    qc.invalidateQueries({ queryKey: ["processo", processo.id] });
    qc.invalidateQueries({ queryKey: ["avaliacoes-processo", processo.id] });
  }

  const reenviarM = useMutation({
    mutationFn: ({ pedido, item }: { pedido: number; item: number }) =>
      api.avaliacoes.reenviar(pedido, item),
    onSuccess: () => {
      atualizarAvaliacoes();
      toast.success("Versão corrigida reenviada ao avaliador.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /** "Abrir" igual em toda linha: PDF no visualizador; o resto numa aba nova,
   *  onde o navegador mostra imagem e texto e baixa o que não sabe exibir
   *  (Word, planilha). */
  function abrir(a: AnexoNoProcesso) {
    if (isPdf(a)) {
      setViewer({
        title: a.descricao ?? `Anexo #${a.id}`,
        src: anexoInlineUrl(a.id),
        downloadUrl: anexoDownloadUrl(a.id),
      });
      return;
    }
    window.open(anexoInlineUrl(a.id), "_blank", "noopener,noreferrer");
  }

  function alternarHistorico(id: number) {
    setHistoricoAberto((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function linha(a: AnexoNoProcesso, { anterior }: { anterior: boolean }) {
    const anteriores = anterior ? [] : anterioresDe(a);
    const aberto = historicoAberto.has(a.id);
    const substituto = a.id_anexo_substituto != null ? porId.get(a.id_anexo_substituto) : undefined;
    const versao = a.versao ?? 1;
    const substituida = a.id_anexo_substituto != null;
    // SI-74 — situação da avaliação DESTA versão (a aprovação da v1 não vale
    // para a v2) e, na vigente, o devolvido anterior que ela corrige.
    const avaliacao = a.avaliacao ? avaliacaoDe.get(a.id) : undefined;
    const reenvio = anterior ? undefined : reenvioDe.get(a.id);
    // Devolvido e ainda sem versão nova: o próximo passo é corrigir (o reenvio
    // só aparece depois, na versão corrigida).
    const aCorrigir =
      !anterior && !substituida && a.avaliacao === "devolvido" && podeNovaVersao && !!a.aceita_nova_versao;
    return (
      <li
        key={a.id}
        className={cn(
          "flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between",
          anterior && "bg-muted/40 pl-8",
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "truncate text-sm font-medium",
                anterior ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {a.descricao ?? "(sem descrição)"}
            </span>
            {versao > 1 && <Badge intent="neutral">versão {versao}</Badge>}
            {anterior && <Badge intent="neutral">substituído</Badge>}
            {/* Não público = fora da consulta pública. Não é o sigilo da LAI
                (`nivel_sigilo` do processo), e "sigiloso" confundia os dois. */}
            {!a.publico && <Badge intent="neutral">interno</Badge>}
            {a.avaliacao &&
              (avaliacao ? (
                <Link
                  href={rotaDoPedido(avaliacao.pedido.id)}
                  className="rounded-badge focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  title={`Ver o pedido de avaliação (avaliador: ${avaliacao.pedido.nome_avaliador ?? "—"})`}
                >
                  <Badge intent={INTENT_SITUACAO[a.avaliacao]} icon={ClipboardCheck}>
                    {ROTULO_SITUACAO[a.avaliacao]}
                  </Badge>
                </Link>
              ) : (
                <Badge intent={INTENT_SITUACAO[a.avaliacao]} icon={ClipboardCheck}>
                  {ROTULO_SITUACAO[a.avaliacao]}
                </Badge>
              ))}
          </div>
          {a.avaliacao === "devolvido" && avaliacao?.item.justificativa && (
            <div className="truncate text-xs text-danger-soft-foreground" title={avaliacao.item.justificativa}>
              devolvido: {avaliacao.item.justificativa}
            </div>
          )}
          {aCorrigir && (
            <div className="text-xs font-medium text-foreground">
              Envie a versão corrigida; depois reenvie ao avaliador.
            </div>
          )}
          {reenvio && (
            <div className="truncate text-xs text-foreground-muted" title={reenvio.item.justificativa ?? undefined}>
              corrige a versão {reenvio.item.versao}, devolvida
              {reenvio.item.justificativa ? `: ${reenvio.item.justificativa}` : ""}. Reenvie para o
              avaliador conferir.
            </div>
          )}
          {/* SI-62 — arquivo que acompanha outro documento (ex.: despacho). */}
          {a.id_anexo_principal != null && (
            <div className="truncate text-xs text-muted-foreground">
              acompanha:{" "}
              {porId.get(a.id_anexo_principal)?.descricao ?? `Doc. #${a.id_anexo_principal}`}
            </div>
          )}
          {anterior && (
            <div className="truncate text-xs text-muted-foreground">
              substituído pela versão {substituto?.versao ?? versao + 1}
              {substituto?.documento_numero != null ? ` (Doc. nº ${substituto.documento_numero})` : ""}
            </div>
          )}
          {a.motivo_versao && (
            <div className="truncate text-xs text-muted-foreground" title={a.motivo_versao}>
              o que mudou: {a.motivo_versao}
            </div>
          )}
          <div className="truncate text-xs text-muted-foreground">
            {tipoNome(a)} · {a.qtd_paginas ?? "?"} pág
            {a.e_doc ? ` · ${a.e_doc}` : ""}
            {a.documento_numero != null ? ` · Doc. nº ${a.documento_numero}` : ""}
            {a.pagina_processo != null ? ` · fls. ${a.pagina_processo}` : ""}
          </div>
          {anteriores.length > 0 && (
            <button
              type="button"
              onClick={() => alternarHistorico(a.id)}
              aria-expanded={aberto}
              className="mt-1 inline-flex items-center gap-1 rounded text-xs font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {aberto ? (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              {aberto ? "Ocultar" : "Ver"}{" "}
              {anteriores.length === 1 ? "versão anterior" : `${anteriores.length} versões anteriores`}
            </button>
          )}
        </div>
        {/* SI-72 — a MESMA forma em toda linha: à vista "Abrir" e "Enviar nova
            versão"; no ⋯ Carimbar (PDF), Baixar, Desentranhar e Excluir, as
            graves por último. Antes o primeiro botão mudava de nome conforme o
            tipo (Visualizar × Baixar), o "Excluir" ficava à vista só em
            algumas linhas e o "Desentranhar" era um link solto. */}
        <div className="flex flex-nowrap items-center gap-1 sm:shrink-0 sm:justify-end">
          <AcoesDaLinha
            // O reenvio entra à vista sem empurrar "Enviar nova versão" para o ⋯.
            visiveis={reenvio && podePedirAvaliacao ? 3 : 2}
            acoes={[
              {
                label: "Abrir",
                icon: Eye,
                ariaLabel: `Abrir ${a.descricao ?? `anexo ${a.id}`}`,
                onClick: () => abrir(a),
              },
              {
                label: "Reenviar para avaliação",
                icon: Send,
                oculta: !reenvio || !podePedirAvaliacao,
                disabled: reenviarM.isPending,
                onClick: () =>
                  reenvio &&
                  reenviarM.mutate({ pedido: reenvio.pedido.id, item: reenvio.item.id }),
              },
              {
                label: "Enviar nova versão",
                icon: FileUp,
                oculta: anterior || !a.aceita_nova_versao || !podeNovaVersao,
                destaque: aCorrigir,
                onClick: () => setVersaoDe(a),
              },
              {
                label: "Pedir avaliação",
                icon: ClipboardCheck,
                sempreNoMenu: true,
                oculta: anterior || !podePedirAvaliacao || !a.aceita_nova_versao,
                onClick: () => setPedindoAvaliacao({ anexo: a.id }),
              },
              {
                label: "Carimbar",
                icon: Stamp,
                oculta: !isPdf(a),
                sempreNoMenu: true,
                onClick: () =>
                  setViewer({
                    title: `Carimbado — ${a.descricao ?? `Anexo #${a.id}`}`,
                    src: anexoCarimbadoUrl(a.id),
                    downloadUrl: anexoCarimbadoUrl(a.id, false),
                  }),
              },
              {
                label: "Baixar",
                icon: Download,
                sempreNoMenu: true,
                onClick: () =>
                  window.open(anexoDownloadUrl(a.id), "_blank", "noopener,noreferrer"),
              },
              {
                label: "Desentranhar",
                icon: FileMinus,
                perigo: true,
                sempreNoMenu: true,
                // Mesma regra do botão antigo: permissão de excluir processo.
                oculta: anterior || a.id_anexo_processo == null || !can("processo", "excluir"),
                onClick: () => setDesentranhando(a),
              },
              {
                label: "Excluir",
                icon: Trash2,
                perigo: true,
                sempreNoMenu: true,
                // A substituída é histórico; a vigente (inclusive uma versão
                // enviada por engano) pode sair, e a anterior volta a valer.
                oculta: substituida,
                onClick: async () => {
                  const ok = await confirm({
                    title: versao > 1 ? `Excluir a versão ${versao}` : "Excluir anexo",
                    message:
                      versao > 1
                        ? `Excluir a versão ${versao} de "${a.descricao ?? `Anexo #${a.id}`}"? A versão anterior volta a valer.`
                        : `Excluir "${a.descricao ?? `Anexo #${a.id}`}"? Esta ação não pode ser desfeita.`,
                    confirmLabel: "Excluir",
                    intent: "danger",
                  });
                  if (ok) deleteM.mutate(a.id);
                },
              },
            ]}
          />
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          {principais.length} anexo{principais.length === 1 ? "" : "s"}
          {qtdAnteriores > 0 &&
            ` · ${qtdAnteriores} ${qtdAnteriores === 1 ? "versão anterior" : "versões anteriores"}`}
        </div>
        <div className="flex gap-2">
          {/* Mesmo tamanho do "Adicionar anexo" (antes era `sm`, e a dupla
              ficava com alturas e letras diferentes). */}
          {temPdf && (
            <Button
              variant="secondary"
              onClick={() => carimbarBg.mutate()}
              disabled={carimbarBg.isPending}
              title="Gera, em segundo plano, um .zip com cada PDF do processo carimbado (um arquivo por documento). Fica em Tarefas para baixar."
            >
              {carimbarBg.isPending ? "Gerando…" : "PDFs carimbados (.zip)"}
            </Button>
          )}
          {podePedirAvaliacao && (
            <Button
              variant="secondary"
              onClick={() => setPedindoAvaliacao({ anexo: null })}
              disabled={avaliaveis.length === 0}
              title={
                avaliaveis.length === 0
                  ? "Nenhum documento pode ser avaliado agora (os que aguardam avaliação não entram de novo)."
                  : "Pede a um servidor que aprove ou devolva documentos deste processo."
              }
            >
              Pedir avaliação
            </Button>
          )}
          <Button onClick={() => setOpenUpload(true)} disabled={!podeAnexar}>
            Adicionar anexo
          </Button>
        </div>
      </div>

      {processo.anexos.length === 0 ? (
        <EmptyState
          icon={Paperclip}
          title="Sem anexos"
          description="Nenhum documento foi anexado a este processo."
          className="p-6"
        />
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {processo.anexos.map((a) => (
            <li key={a.id} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {a.descricao ?? "(sem descrição)"}
                  </span>
                  {/* Não público = fora da consulta pública. Não é o sigilo da LAI
                      (`nivel_sigilo` do processo), e "sigiloso" confundia os dois. */}
                  {!a.publico && <Badge intent="neutral">interno</Badge>}
                </div>
                {/* SI-62 — arquivo que acompanha outro documento (ex.: despacho). */}
                {a.id_anexo_principal != null && (
                  <div className="truncate text-xs text-muted-foreground">
                    acompanha:{" "}
                    {processo.anexos.find((p) => p.id === a.id_anexo_principal)?.descricao ??
                      `Doc. #${a.id_anexo_principal}`}
                  </div>
                )}
                <div className="truncate text-xs text-muted-foreground">
                  {tipoNome(a)} · {a.qtd_paginas ?? "?"} pág
                  {a.e_doc ? ` · ${a.e_doc}` : ""}
                  {a.documento_numero != null ? ` · Doc. nº ${a.documento_numero}` : ""}
                  {a.pagina_processo != null ? ` · fls. ${a.pagina_processo}` : ""}
                </div>
              </div>
              {/* Eram até cinco botões, que quebravam em duas linhas: à vista os
                  dois primeiros, o resto no ⋯ e Excluir por último. Desentranhar
                  tem diálogo próprio e só aparece com permissão. */}
              <div className="flex flex-nowrap items-center gap-1 sm:shrink-0 sm:justify-end">
                {a.id_anexo_processo != null && (
                  <AnexoDesentranhar
                    processoId={processo.id}
                    anexoProcessoId={a.id_anexo_processo}
                    descricaoAnexo={a.descricao}
                  />
                )}
                <AcoesDaLinha
                  acoes={[
                    {
                      label: "Visualizar",
                      icon: Eye,
                      oculta: !isPdf(a),
                      onClick: () =>
                        setViewer({
                          title: a.descricao ?? `Anexo #${a.id}`,
                          src: anexoInlineUrl(a.id),
                          downloadUrl: anexoDownloadUrl(a.id),
                        }),
                    },
                    {
                      label: "Carimbar",
                      icon: Stamp,
                      oculta: !isPdf(a),
                      onClick: () =>
                        setViewer({
                          title: `Carimbado — ${a.descricao ?? `Anexo #${a.id}`}`,
                          src: anexoCarimbadoUrl(a.id, { processoId: processo.id }),
                          downloadUrl: anexoCarimbadoUrl(a.id, {
                            processoId: processo.id,
                            inline: false,
                          }),
                        }),
                    },
                    {
                      label: "Baixar",
                      icon: Download,
                      onClick: () =>
                        window.open(anexoDownloadUrl(a.id), "_blank", "noopener,noreferrer"),
                    },
                    {
                      label: "Excluir",
                      icon: Trash2,
                      perigo: true,
                      onClick: async () => {
                        const ok = await confirm({
                          title: "Excluir anexo",
                          message: `Excluir "${a.descricao ?? `Anexo #${a.id}`}"? Esta ação não pode ser desfeita.`,
                          confirmLabel: "Excluir",
                          intent: "danger",
                        });
                        if (ok) deleteM.mutate(a.id);
                      },
                    },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {desentranhando?.id_anexo_processo != null && (
        <DesentranharDialog
          processoId={processo.id}
          anexoProcessoId={desentranhando.id_anexo_processo}
          descricaoAnexo={desentranhando.descricao}
          onClose={() => setDesentranhando(null)}
        />
      )}

      <PedirAvaliacaoDialog
        open={pedindoAvaliacao != null}
        onClose={() => setPedindoAvaliacao(null)}
        processoId={processo.id}
        numeroProcesso={processo.numero_processo}
        documentos={avaliaveis}
        preSelecionado={pedindoAvaliacao?.anexo ?? null}
        onDone={(pedido) => {
          atualizarAvaliacoes();
          toast.success(
            `Avaliação pedida a ${pedido.nome_avaliador ?? "o avaliador"}. Acompanhe em Avaliações.`,
          );
        }}
      />

      <NovaVersaoDialog
        anexo={versaoDe}
        onClose={() => setVersaoDe(null)}
        onRedigir={(anexo, motivo) => setRedigindoVersao({ anexo, motivo })}
        processoId={processo.id}
        cota={processo.cota_anexacao}
        onDone={(nova) => {
          qc.invalidateQueries({ queryKey: ["processo", processo.id] });
          toast.success(`Versão ${nova.versao ?? 2} juntada. A anterior ficou no histórico.`);
        }}
      />

      <RedigirDocumentoDialog
        open={redigindoVersao != null}
        onClose={() => setRedigindoVersao(null)}
        processoId={processo.id}
        versaoDe={
          redigindoVersao
            ? {
                id: redigindoVersao.anexo.id,
                descricao: redigindoVersao.anexo.descricao,
                versao: redigindoVersao.anexo.versao ?? 1,
                redigido: !!redigindoVersao.anexo.redigido,
              }
            : null
        }
        motivoVersao={redigindoVersao?.motivo}
        onSaved={() => qc.invalidateQueries({ queryKey: ["minutas", processo.id] })}
      />

      <UploadDialog
        open={openUpload}
        onClose={() => setOpenUpload(false)}
        processoId={processo.id}
        numeroProcesso={processo.numero_processo}
        cota={processo.cota_anexacao}
        onDone={() => qc.invalidateQueries({ queryKey: ["processo", processo.id] })}
      />

      {viewer && (
        <PdfViewerDialog
          open={!!viewer}
          onClose={() => setViewer(null)}
          title={viewer.title}
          src={viewer.src}
          downloadUrl={viewer.downloadUrl}
        />
      )}
    </div>
  );
}

const EXTENSOES_ACEITAS = [
  ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".txt", ".csv",
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods",
];

/** "1,2 MB", "830 KB" — no formato brasileiro, como o resto da tela. */
export function tamanhoLegivel(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toLocaleString("pt-BR", { maximumFractionDigits: kb < 10 ? 1 : 0 })} KB`;
  }
  return `${(kb / 1024).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

function extensao(nome: string): string {
  const i = nome.lastIndexOf(".");
  return i < 0 ? "" : nome.slice(i).toLowerCase();
}

export function arquivoAceito(nome: string): boolean {
  return EXTENSOES_ACEITAS.includes(extensao(nome));
}

function IconeDoArquivo({ nome }: { nome: string }) {
  const ext = extensao(nome);
  const Icone = [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)
    ? FileImage
    : [".xls", ".xlsx", ".csv", ".ods"].includes(ext)
      ? FileSpreadsheet
      : [".pdf", ".doc", ".docx", ".odt", ".txt"].includes(ext)
        ? FileText
        : FileIcon;
  return <Icone className="h-5 w-5" aria-hidden="true" />;
}

/**
 * F6 — orçamento do processo, mostrado ANTES de tentar anexar. A barra separa
 * o que já está no processo do que este arquivo vai ocupar: quem escolhe um
 * PDF de 150 MB vê o pedaço dele crescer antes de clicar em Enviar.
 */
function CotaAnexacaoBar({
  cota,
  arquivoBytes,
}: {
  cota: CotaAnexacaoOut;
  arquivoBytes: number;
}) {
  const pct = (b: number) => Math.min(100, (b / cota.limite_bytes) * 100);
  const projetado = cota.usado_bytes + arquivoBytes;
  const excede = projetado > cota.limite_bytes;
  const livre = Math.max(0, cota.limite_bytes - projetado);

  return (
    <div className="rounded-md border border-border bg-surface-1 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="font-medium text-foreground">
          Espaço do processo
          <span className="ml-1.5 font-normal text-foreground-muted">nível {cota.nivel_sigilo}</span>
        </span>
        <span className="tabular-nums text-foreground-muted">
          {tamanhoLegivel(projetado)} de {tamanhoLegivel(cota.limite_bytes)}
        </span>
      </div>
      <div
        className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${tamanhoLegivel(projetado)} usados de ${tamanhoLegivel(cota.limite_bytes)}`}
      >
        <div className="h-full bg-foreground-subtle" style={{ width: `${pct(cota.usado_bytes)}%` }} />
        {arquivoBytes > 0 && (
          <div
            className={cn("h-full", excede ? "bg-danger" : "bg-brand")}
            style={{ width: `${pct(projetado) - pct(cota.usado_bytes)}%` }}
          />
        )}
      </div>
      {excede ? (
        <p className="mt-1.5 text-xs font-medium text-danger-soft-foreground">
          Este arquivo passa do espaço do processo — faltam{" "}
          {tamanhoLegivel(projetado - cota.limite_bytes)}.
        </p>
      ) : arquivoBytes > 0 ? (
        <p className="mt-1.5 text-xs text-foreground-muted">
          Este arquivo ocupa {tamanhoLegivel(arquivoBytes)}; sobram {tamanhoLegivel(livre)}.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Onde se escolhe o arquivo: área de soltar (arrastar do explorador de
 * arquivos) que também abre o seletor ao clicar. Escolhido o arquivo, a área
 * vira o cartão dele — nome, tamanho, trocar, tirar.
 *
 * O `<input type="file">` continua no DOM (fora da vista): é ele que o
 * rótulo do FormField aponta, que o teclado alcança e que o leitor de tela
 * anuncia.
 */
function EscolherArquivo({
  file,
  onChange,
  invalido,
  describedBy,
}: {
  file: File | null;
  onChange: (f: File | null, recusado?: string) => void;
  invalido: boolean;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);

  function receber(f: File | undefined) {
    if (!f) return;
    if (!arquivoAceito(f.name)) {
      onChange(null, `“${f.name}” não é um tipo aceito. Use PDF, imagem, texto, planilha ou documento do Office.`);
      return;
    }
    onChange(f);
  }

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        setArrastando(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastando(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setArrastando(false);
        receber(e.dataTransfer.files?.[0]);
      }}
    >
      <input
        ref={inputRef}
        id="file"
        type="file"
        className="sr-only"
        aria-invalid={invalido || undefined}
        aria-describedby={describedBy}
        accept={EXTENSOES_ACEITAS.join(",")}
        onChange={(e) => {
          receber(e.target.files?.[0]);
          // Limpa para que escolher o MESMO arquivo de novo ainda dispare onChange.
          e.target.value = "";
        }}
      />
      {file ? (
        <div
          className={cn(
            "flex items-center gap-3 rounded-lg border bg-surface-1 px-3 py-3 transition-colors duration-fast",
            arrastando ? "border-brand bg-brand/5" : "border-border",
          )}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand">
            <IconeDoArquivo nome={file.name} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground" title={file.name}>
              {file.name}
            </span>
            <span className="block text-xs text-foreground-muted">
              {tamanhoLegivel(file.size)}
              {extensao(file.name) && ` · ${extensao(file.name).slice(1).toUpperCase()}`}
            </span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => inputRef.current?.click()}>
            Trocar
          </Button>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Tirar o arquivo"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors duration-fast",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            arrastando
              ? "border-brand bg-brand/5"
              : invalido
                ? "border-danger bg-surface-1 hover:bg-surface-2"
                : "border-border bg-surface-1 hover:border-brand/60 hover:bg-surface-2",
          )}
        >
          <span
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-full transition-colors duration-fast",
              arrastando ? "bg-brand text-primary-foreground" : "bg-brand/10 text-brand",
            )}
          >
            <Upload className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-sm font-medium text-foreground">
            {arrastando ? "Solte para anexar" : "Arraste o arquivo para cá"}
          </span>
          <span className="text-xs text-foreground-muted">
            ou <span className="font-medium text-brand underline-offset-2 hover:underline">escolha no computador</span>
          </span>
          <span className="mt-1 text-xs text-foreground-subtle">
            PDF, imagem, texto, planilha ou documento do Office
          </span>
        </button>
      )}
    </div>
  );
}

type Visibilidade = "publico" | "sigiloso";

export function UploadDialog({
  open,
  onClose,
  processoId,
  numeroProcesso,
  cota,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  processoId: number;
  numeroProcesso: string | null;
  cota: CotaAnexacaoOut;
  onDone: () => void;
}) {
  const tiposQ = useQuery({
    queryKey: ["tipos-anexo"],
    queryFn: () => api.tiposAnexo.list(),
  });

  const [file, setFile] = useState<File | null>(null);
  const [recusa, setRecusa] = useState<string | null>(null);
  const [descricao, setDescricao] = useState("");
  // A descrição acompanha o nome do arquivo até a pessoa escrever a sua:
  // trocar o arquivo não deixa para trás o nome do anterior.
  const [descricaoEditada, setDescricaoEditada] = useState(false);
  const [idTipo, setIdTipo] = useState<number | "">("");
  const [visibilidade, setVisibilidade] = useState<Visibilidade>("publico");
  const [err, setErr] = useState<string | null>(null);
  // Erro sob o campo só depois de tentar enviar.
  const [tentou, setTentou] = useState(false);

  const excede = !!file && cota.usado_bytes + file.size > cota.limite_bytes;

  const uploadM = useMutation({
    mutationFn: () => {
      if (!file) throw new Error("Selecione um arquivo");
      return api.processos.uploadAnexo(processoId, {
        file,
        descricao: descricao.trim() || file.name,
        id_tipo_anexo: idTipo || undefined,
        publico: visibilidade === "publico",
      });
    },
    onSuccess: () => {
      onDone();
      reset();
      onClose();
    },
    onError: (e: Error) => setErr(e.message),
  });

  function reset() {
    setFile(null);
    setRecusa(null);
    setDescricao("");
    setDescricaoEditada(false);
    setIdTipo("");
    setVisibilidade("publico");
    setErr(null);
    setTentou(false);
  }

  function fechar() {
    reset();
    onClose();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setTentou(true);
    if (!file) {
      document.getElementById("file")?.focus();
      return;
    }
    if (excede) return;
    uploadM.mutate();
  }

  const erroArquivo = recusa ?? (tentou && !file ? "Escolha o arquivo a anexar." : undefined);

  return (
    <Dialog
      open={open}
      onClose={fechar}
      title="Adicionar anexo"
      description={
        numeroProcesso
          ? `O arquivo entra no processo ${numeroProcesso}.`
          : "O arquivo entra neste processo."
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={uploadM.isPending} disabled={excede}>
            {uploadM.isPending ? "Enviando…" : "Enviar anexo"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="space-y-1">
          <Label htmlFor="file" required>
            Arquivo
          </Label>
          <EscolherArquivo
            file={file}
            invalido={!!erroArquivo}
            describedBy={erroArquivo ? "file-error" : undefined}
            onChange={(f, motivo) => {
              setRecusa(motivo ?? null);
              setFile(f);
              if (!descricaoEditada) setDescricao(f ? f.name.replace(/\.[^.]+$/, "") : "");
            }}
          />
          {erroArquivo && (
            <p id="file-error" role="alert" className="text-xs font-medium text-danger-soft-foreground">
              {erroArquivo}
            </p>
          )}
        </div>

        <GradeCampos>
          <FormField label="Descrição" opcional hint="Em branco, vale o nome do arquivo.">
            <Input
              id="desc"
              value={descricao}
              onChange={(e) => {
                setDescricao(e.target.value);
                setDescricaoEditada(e.target.value !== "");
              }}
              placeholder="Ex.: RG do requerente"
            />
          </FormField>
          <FormField label="Tipo de anexo" opcional>
            <Select
              id="tipo"
              value={idTipo}
              onChange={(e) => setIdTipo(e.target.value ? Number(e.target.value) : "")}
            >
              <option value="">Sem tipo</option>
              {tiposQ.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tipo_anexo}
                </option>
              ))}
            </Select>
          </FormField>
        </GradeCampos>

        <EscolhaSegmentada<Visibilidade>
          nome="anexo-visibilidade"
          titulo="Quem pode ver"
          valor={visibilidade}
          onChange={setVisibilidade}
          opcoes={[
            {
              valor: "publico",
              rotulo: "Público",
              icon: Globe,
              descricao: "Aparece na consulta pública do processo.",
            },
            {
              valor: "sigiloso",
              rotulo: "Interno",
              icon: Lock,
              descricao: "Não aparece na consulta pública do processo.",
            },
          ]}
        />

        <CotaAnexacaoBar cota={cota} arquivoBytes={file?.size ?? 0} />

        {err && (
          <div
            role="alert"
            className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
          >
            {err}
          </div>
        )}
      </form>
    </Dialog>
  );
}

type ComoCorrigir = "arquivo" | "redigir";

/**
 * SI-72 (RF-04 V1) — corrigir um documento sem apagar o anterior. A versão
 * nova herda descrição, tipo e publicidade da anterior (é o MESMO documento) e
 * entra no fim do processo, como qualquer juntada; a anterior fica no
 * histórico, com o mesmo número e as mesmas folhas.
 *
 * Duas formas: enviar o arquivo corrigido, ou redigir no sistema (abre o
 * editor; documento redigido começa com o texto anterior). A redigida vira
 * versão quando o rascunho é FINALIZADO, em "Documentos redigidos".
 */
export function NovaVersaoDialog({
  anexo,
  onClose,
  processoId,
  cota,
  onDone,
  onRedigir,
}: {
  anexo: AnexoNoProcesso | null;
  onClose: () => void;
  processoId: number;
  cota: CotaAnexacaoOut;
  onDone: (nova: AnexoNoProcesso) => void;
  /** Abre o editor para redigir a versão (o pai troca este diálogo pelo do editor). */
  onRedigir?: (anexo: AnexoNoProcesso, motivo: string) => void;
}) {
  const [como, setComo] = useState<ComoCorrigir>("arquivo");
  const [file, setFile] = useState<File | null>(null);
  const [recusa, setRecusa] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);

  // Documento redigido: o natural é corrigir o texto dele.
  const [anexoAberto, setAnexoAberto] = useState<number | null>(null);
  if (anexo && anexo.id !== anexoAberto) {
    setAnexoAberto(anexo.id);
    setComo(anexo.redigido && onRedigir ? "redigir" : "arquivo");
  }

  const excede = como === "arquivo" && !!file && cota.usado_bytes + file.size > cota.limite_bytes;

  const enviarM = useMutation({
    mutationFn: () => {
      if (!file || !anexo) throw new Error("Selecione um arquivo");
      return api.processos.enviarNovaVersao(processoId, anexo.id, { file, motivo });
    },
    onSuccess: (nova) => {
      onDone(nova);
      fechar();
    },
    onError: (e: Error) => setErr(e.message),
  });

  function fechar() {
    setFile(null);
    setRecusa(null);
    setMotivo("");
    setErr(null);
    setTentou(false);
    setAnexoAberto(null);
    onClose();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (como === "redigir") {
      if (anexo && onRedigir) {
        const m = motivo;
        fechar();
        onRedigir(anexo, m);
      }
      return;
    }
    setTentou(true);
    if (!file) {
      document.getElementById("file")?.focus();
      return;
    }
    if (excede) return;
    enviarM.mutate();
  }

  const erroArquivo = recusa ?? (tentou && !file ? "Escolha o arquivo corrigido." : undefined);
  const proxima = (anexo?.versao ?? 1) + 1;

  return (
    <Dialog
      open={!!anexo}
      onClose={fechar}
      title="Enviar nova versão"
      description={
        anexo
          ? `Corrige “${anexo.descricao ?? `Anexo #${anexo.id}`}”. A versão atual não é apagada: fica no histórico do processo, com o mesmo número e as mesmas folhas.`
          : undefined
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={enviarM.isPending} disabled={excede}>
            {como === "redigir"
              ? "Abrir o editor"
              : enviarM.isPending
                ? "Enviando…"
                : `Enviar versão ${proxima}`}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        {onRedigir && (
          <EscolhaSegmentada<ComoCorrigir>
            nome="nova-versao-como"
            titulo="Como corrigir"
            valor={como}
            onChange={setComo}
            opcoes={[
              {
                valor: "arquivo",
                rotulo: "Enviar arquivo",
                icon: Upload,
                descricao: "Você já tem o documento corrigido no computador.",
              },
              {
                valor: "redigir",
                rotulo: "Redigir no sistema",
                icon: FileText,
                descricao: anexo?.redigido
                  ? "Abre o editor com o texto da versão atual, para corrigir."
                  : "Abre o editor para escrever a versão nova.",
              },
            ]}
          />
        )}

        {como === "arquivo" && (
          <div className="space-y-1">
            <Label htmlFor="file" required>
              Arquivo corrigido
            </Label>
            <EscolherArquivo
              file={file}
              invalido={!!erroArquivo}
              describedBy={erroArquivo ? "file-error" : undefined}
              onChange={(f, r) => {
                setRecusa(r ?? null);
                setFile(f);
              }}
            />
            {erroArquivo && (
              <p id="file-error" role="alert" className="text-xs font-medium text-danger-soft-foreground">
                {erroArquivo}
              </p>
            )}
          </div>
        )}

        <FormField
          label="O que mudou"
          opcional
          hint="Ajuda quem vai avaliar o documento. Ex.: incluída a assinatura do requerente."
        >
          <Textarea
            id="motivo-versao"
            rows={3}
            maxLength={1000}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
        </FormField>

        <p className="text-xs text-foreground-muted">
          {como === "redigir"
            ? `O rascunho vira a versão ${proxima} quando você o finalizar, em “Documentos redigidos”. `
            : ""}
          A versão nova mantém {como === "arquivo" ? "a descrição, " : ""}o tipo e quem pode ver (
          {anexo?.publico ? "público" : "interno"}) da atual. Assinaturas da versão
          atual não passam para a nova.
        </p>

        {como === "arquivo" && <CotaAnexacaoBar cota={cota} arquivoBytes={file?.size ?? 0} />}

        {err && (
          <div
            role="alert"
            className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
          >
            {err}
          </div>
        )}
      </form>
    </Dialog>
  );
}
