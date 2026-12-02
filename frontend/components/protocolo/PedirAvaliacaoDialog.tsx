"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { FormField, GradeCampos } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type AnexoNoProcesso, type AvaliacaoPedido } from "@/lib/api";
import { cn } from "@/lib/utils";

/** Hoje em AAAA-MM-DD no fuso local (o `min` do campo de prazo). */
function hojeIso(): string {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
}

/**
 * SI-74 (RF-04 V3) — quem tramita pede a um servidor que avalie documentos do
 * processo. Só aparecem para marcar os documentos AVALIÁVEIS (a versão
 * vigente que aceitaria versão nova: é o que se corrige se for devolvido) e,
 * para avaliar, só quem o backend diz que pode avaliar ESTE processo
 * (`GET /processos/{id}/avaliadores`): ninguém escolhe alguém que daria 422.
 */
export function PedirAvaliacaoDialog({
  open,
  onClose,
  processoId,
  numeroProcesso,
  documentos,
  preSelecionado,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  processoId: number;
  numeroProcesso: string | null;
  /** Os avaliáveis, já filtrados pelo chamador. */
  documentos: AnexoNoProcesso[];
  /** Aberto pelo ⋯ de uma linha: aquele documento já vem marcado. */
  preSelecionado?: number | null;
  onDone: (pedido: AvaliacaoPedido) => void;
}) {
  const [idsAnexos, setIdsAnexos] = useState<number[]>([]);
  const [idAvaliador, setIdAvaliador] = useState<number | null>(null);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  const [orientacao, setOrientacao] = useState("");
  const [prazo, setPrazo] = useState("");
  const [tentou, setTentou] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Abriu (ou reabriu por outra linha): marca o documento da linha.
  const [abertoCom, setAbertoCom] = useState<number | null | undefined>(undefined);
  if (open && abertoCom !== (preSelecionado ?? null)) {
    setAbertoCom(preSelecionado ?? null);
    setIdsAnexos(preSelecionado != null ? [preSelecionado] : []);
  }

  // A busca vai ao servidor (ele devolve no máximo 20); espera a digitação parar.
  useEffect(() => {
    const t = setTimeout(() => setTermo(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);

  const avaliadoresQ = useQuery({
    queryKey: ["avaliadores", processoId, termo],
    queryFn: () => api.avaliacoes.avaliadores(processoId, termo || undefined),
    enabled: open,
  });

  const m = useMutation({
    mutationFn: () =>
      api.avaliacoes.pedir(processoId, {
        id_avaliador: idAvaliador!,
        id_anexos: idsAnexos,
        orientacao: orientacao.trim() || null,
        prazo: prazo || null,
      }),
    onSuccess: (pedido) => {
      onDone(pedido);
      fechar();
    },
    onError: (e: Error) => setErr(e.message),
  });

  function fechar() {
    setIdsAnexos([]);
    setIdAvaliador(null);
    setBusca("");
    setTermo("");
    setOrientacao("");
    setPrazo("");
    setTentou(false);
    setErr(null);
    setAbertoCom(undefined);
    onClose();
  }

  const faltaDocumento = idsAnexos.length === 0;
  const todosMarcados =
    documentos.length > 0 && documentos.every((a) => idsAnexos.includes(a.id));
  const faltaAvaliador = idAvaliador == null;
  const prazoPassado = !!prazo && prazo < hojeIso();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setTentou(true);
    if (faltaDocumento || faltaAvaliador || prazoPassado) return;
    m.mutate();
  }

  function alternar(id: number) {
    setIdsAnexos((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  const avaliadores = avaliadoresQ.data ?? [];
  const grupo = "max-h-48 overflow-y-auto rounded-md border border-border p-2";
  const erroGrupo = "mt-1.5 flex items-start gap-1 text-xs font-medium text-danger-soft-foreground";

  return (
    <Dialog
      open={open}
      onClose={fechar}
      title="Pedir avaliação"
      description={
        `O avaliador aprova ou devolve cada documento marcado${numeroProcesso ? ` do processo ${numeroProcesso}` : ""}. Avaliar não é assinar.`
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={fechar}>
            Cancelar
          </Button>
          <Button onClick={submit} loading={m.isPending}>
            {m.isPending ? "Enviando…" : "Pedir avaliação"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <fieldset>
          <legend className="mb-1 flex w-full items-baseline justify-between text-sm font-medium text-foreground">
            <span>
              Documentos
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            </span>
            <span className="flex items-baseline gap-3">
              {idsAnexos.length > 0 && (
                <span className="text-xs font-normal tabular-nums text-foreground-muted">
                  {idsAnexos.length} marcado{idsAnexos.length === 1 ? "" : "s"}
                </span>
              )}
              {documentos.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setIdsAnexos(todosMarcados ? [] : documentos.map((a) => a.id))
                  }
                  className="rounded text-xs font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {todosMarcados ? "Desmarcar todos" : "Marcar todos"}
                </button>
              )}
            </span>
          </legend>
          {documentos.length === 0 ? (
            <p className="text-xs text-foreground-muted">
              Nenhum documento pode ser avaliado agora (os que já aguardam avaliação não entram de novo).
            </p>
          ) : (
            <div className={grupo}>
              {documentos.map((a) => (
                <label
                  key={a.id}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-surface-2"
                >
                  <Checkbox
                    checked={idsAnexos.includes(a.id)}
                    onChange={() => alternar(a.id)}
                    className="h-4 w-4"
                  />
                  <span className="text-foreground">
                    {a.descricao ?? `Anexo ${a.id}`}
                    <span className="ml-1 text-foreground-muted">
                      {a.documento_numero != null ? `· Doc. nº ${a.documento_numero}` : ""}
                      {(a.versao ?? 1) > 1 ? ` · versão ${a.versao}` : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {tentou && faltaDocumento && (
            <p className={erroGrupo}>
              <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Marque pelo menos um documento.
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-sm font-medium text-foreground">
            Avaliador
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          </legend>
          <Input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar pelo nome…"
            aria-label="Buscar avaliador"
            className="mb-2"
          />
          <div className={grupo} role="radiogroup" aria-label="Avaliador">
            {avaliadoresQ.isLoading ? (
              <p className="px-1 py-1 text-xs text-foreground-muted">Carregando…</p>
            ) : avaliadoresQ.isError ? (
              <p className="px-1 py-1 text-xs text-danger-soft-foreground">
                Não foi possível carregar os avaliadores: {(avaliadoresQ.error as Error).message}
              </p>
            ) : avaliadores.length === 0 ? (
              <p className="px-1 py-1 text-xs text-foreground-muted">
                {termo
                  ? "Ninguém com esse nome pode avaliar este processo."
                  : "Ninguém no município pode avaliar este processo (é preciso a permissão de avaliar documentos e credencial para o sigilo dele)."}
              </p>
            ) : (
              avaliadores.map((u) => (
                <label
                  key={u.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-surface-2",
                    idAvaliador === u.id && "bg-brand/5",
                  )}
                >
                  <input
                    type="radio"
                    name="avaliador"
                    value={u.id}
                    checked={idAvaliador === u.id}
                    onChange={() => setIdAvaliador(u.id)}
                    className="h-4 w-4 accent-[hsl(var(--brand))]"
                  />
                  <span className="text-foreground">
                    {u.nome}
                    {(u.unidade || u.cargo) && (
                      <span className="text-foreground-muted">
                        {" "}
                        · {[u.cargo, u.unidade].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                </label>
              ))
            )}
          </div>
          {tentou && faltaAvaliador && (
            <p className={erroGrupo}>
              <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Escolha quem vai avaliar.
            </p>
          )}
        </fieldset>

        <GradeCampos>
          <FormField
            label="Prazo"
            opcional
            error={tentou && prazoPassado ? "O prazo não pode ser uma data passada." : undefined}
          >
            <Input
              id="prazo-avaliacao"
              type="date"
              min={hojeIso()}
              value={prazo}
              onChange={(e) => setPrazo(e.target.value)}
            />
          </FormField>
        </GradeCampos>

        <FormField label="Orientação ao avaliador" opcional hint="Ex.: conferir com a norma municipal.">
          <Textarea
            id="orientacao-avaliacao"
            rows={3}
            maxLength={2000}
            value={orientacao}
            onChange={(e) => setOrientacao(e.target.value)}
          />
        </FormField>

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
