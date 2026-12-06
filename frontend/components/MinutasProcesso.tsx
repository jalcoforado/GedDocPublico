"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

import { RedigirDocumentoDialog } from "@/components/RedigirDocumentoDialog";
import { RegistrarDespachoDialog } from "@/components/protocolo/RegistrarDespachoDialog";
import { AcoesDaLinha } from "@/components/ui/acoes-da-linha";
import { Badge } from "@/components/ui/badge";
import { useConfirm } from "@/components/ui/confirm";
import { useToast } from "@/components/ui/toast";
import { api, type MinutaListItem, type ProcessoDetail } from "@/lib/api";

/**
 * SI-45 — documentos redigidos dentro da lista de documentos do processo.
 *
 * Antes havia um bloco "Documentos redigidos" separado de "Anexos". Ao
 * finalizar, o PDF ia para Anexos e o item daqui ficava só com o selo
 * "Finalizada", sem ação: o mesmo documento em dois lugares. Agora o
 * rascunho é uma linha da lista "Documentos" (selo "Rascunho", Editar /
 * Finalizar / Excluir) e, ao finalizar, vira o PDF no mesmo lugar. Finalizadas
 * e canceladas não aparecem: a finalizada JÁ É o documento da lista.
 *
 * Este hook guarda o estado dos rascunhos e dos diálogos de redação; quem
 * monta a lista (`AnexosProcesso`) só chama `linhas()`, `dialogos` e
 * `redigirNovo()`.
 */
export function useRascunhosDoProcesso(processo: ProcessoDetail) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<number | undefined>(undefined);
  // SI-62 — rascunho de despacho abre no diálogo próprio (assina com senha).
  const [despachoId, setDespachoId] = useState<number | undefined>(undefined);

  const minutasQ = useQuery({
    queryKey: ["minutas", processo.id],
    queryFn: () => api.minutas.list(processo.id),
  });
  const rascunhos = (minutasQ.data ?? []).filter((m) => m.status === "rascunho");

  function atualizar() {
    qc.invalidateQueries({ queryKey: ["minutas", processo.id] });
    qc.invalidateQueries({ queryKey: ["processo", processo.id] });
  }

  const removeM = useMutation({
    mutationFn: (id: number) => api.minutas.remove(id),
    onSuccess: () => {
      atualizar();
      toast.success("Rascunho excluído.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const finalizarM = useMutation({
    mutationFn: (id: number) => api.minutas.finalizar(id),
    onSuccess: () => {
      // o rascunho sai e o PDF gerado entra na mesma lista
      atualizar();
      toast.success("Documento finalizado: o PDF entrou na lista de documentos.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function descricaoDoAnexo(id: number) {
    return processo.anexos.find((a) => a.id === id)?.descricao ?? `Anexo #${id}`;
  }

  async function finalizar(m: MinutaListItem) {
    // SI-72 — rascunho de versão nova: ao finalizar, substitui o documento.
    const substitui = m.id_anexo_substitui;
    const anterior = substitui != null ? processo.anexos.find((a) => a.id === substitui) : undefined;
    if (
      await confirm({
        title: substitui != null ? "Finalizar a versão nova?" : "Finalizar documento?",
        message:
          substitui != null
            ? `Será gerado um PDF que entra no processo como versão ${(anterior?.versao ?? 1) + 1} de “${descricaoDoAnexo(substitui)}”. A versão atual fica no histórico. Depois de finalizado, o documento não pode mais ser editado.`
            : "Será gerado um PDF que entra no processo no lugar deste rascunho. Depois de finalizado, o documento não pode mais ser editado (mas pode ser carimbado e assinado).",
        confirmLabel: "Finalizar",
      })
    ) {
      finalizarM.mutate(m.id);
    }
  }

  async function excluir(id: number) {
    if (
      await confirm({
        title: "Excluir rascunho?",
        message: "O rascunho será removido. Esta ação não pode ser desfeita.",
        confirmLabel: "Excluir",
        intent: "danger",
      })
    ) {
      removeM.mutate(id);
    }
  }

  function redigirNovo() {
    setEditId(undefined);
    setDialogOpen(true);
  }

  function linha(m: MinutaListItem): ReactNode {
    const despacho = m.finalidade === "despacho";
    const excluirAcao = {
      label: "Excluir",
      icon: Trash2,
      perigo: true,
      // Como nas linhas de documento: a ação grave fica no ⋯.
      sempreNoMenu: true,
      onClick: () => excluir(m.id),
      disabled: removeM.isPending,
    };
    return (
      <li
        key={`rascunho-${m.id}`}
        className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-foreground">{m.titulo}</span>
            <Badge intent="warning">Rascunho</Badge>
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {despacho
              ? "Despacho · só você vê até assinar"
              : `Redigido no sistema${m.origem === "google" ? " (Google Docs)" : ""} · ainda não é documento do processo`}
            {m.id_anexo_substitui != null &&
              ` · versão nova de “${descricaoDoAnexo(m.id_anexo_substitui)}”`}
          </div>
        </div>
        <div className="flex flex-nowrap items-center gap-1 sm:shrink-0 sm:justify-end">
          <AcoesDaLinha
            acoes={
              despacho
                ? [
                    { label: "Continuar despacho", icon: Pencil, onClick: () => setDespachoId(m.id) },
                    excluirAcao,
                  ]
                : [
                    {
                      label: "Editar",
                      icon: Pencil,
                      onClick: () => {
                        setEditId(m.id);
                        setDialogOpen(true);
                      },
                    },
                    {
                      label: "Finalizar",
                      icon: CheckCircle2,
                      onClick: () => finalizar(m),
                      disabled: finalizarM.isPending,
                    },
                    excluirAcao,
                  ]
            }
          />
        </div>
      </li>
    );
  }

  const dialogos = (
    <>
      <RegistrarDespachoDialog
        open={despachoId !== undefined}
        onClose={() => setDespachoId(undefined)}
        processoId={processo.id}
        minutaId={despachoId}
      />
      <RedigirDocumentoDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        processoId={processo.id}
        minutaId={editId}
        onSaved={() => qc.invalidateQueries({ queryKey: ["minutas", processo.id] })}
      />
    </>
  );

  return {
    rascunhos,
    carregando: minutasQ.isLoading,
    linhas: () => rascunhos.map(linha),
    dialogos,
    redigirNovo,
  };
}
