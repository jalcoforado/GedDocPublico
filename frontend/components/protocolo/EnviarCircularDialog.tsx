"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Building2, Network, Search, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { comDescendentes, gruposPorTipo, soDisponiveis } from "@/lib/circular";

/**
 * SI-97 (RF-07) — "Enviar como circular": escolhe várias unidades do
 * município de uma vez. Atalhos do organograma ("todas do tipo X", "X e as
 * abaixo dela") e listas salvas pelo próprio usuário só MARCAM unidades; a
 * lista final é a que está marcada. O processo continua onde está.
 */
export function EnviarCircularDialog({
  processoId,
  open,
  onClose,
}: {
  processoId: number;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [busca, setBusca] = useState("");
  const [nomeLista, setNomeLista] = useState("");
  const [raiz, setRaiz] = useState<number | null>(null);

  const unidadesQ = useQuery({
    queryKey: ["circular-unidades", processoId],
    queryFn: () => api.circular.unidades(processoId),
    enabled: open,
  });
  const listasQ = useQuery({
    queryKey: ["listas-unidades"],
    queryFn: () => api.circular.listas(),
    enabled: open,
  });
  const unidades = useMemo(() => unidadesQ.data ?? [], [unidadesQ.data]);
  const grupos = useMemo(() => gruposPorTipo(unidades), [unidades]);
  const visiveis = useMemo(() => {
    const t = busca.trim().toLocaleLowerCase("pt-BR");
    return t
      ? unidades.filter(
          (u) =>
            u.nome.toLocaleLowerCase("pt-BR").includes(t) ||
            (u.sigla ?? "").toLocaleLowerCase("pt-BR").includes(t),
        )
      : unidades;
  }, [unidades, busca]);

  function marcar(ids: number[]) {
    const ok = soDisponiveis(unidades, ids);
    setMarcadas((m) => new Set([...m, ...ok]));
  }
  function alternar(id: number) {
    setMarcadas((m) => {
      const n = new Set(m);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function fechar() {
    setMarcadas(new Set());
    setBusca("");
    setNomeLista("");
    setRaiz(null);
    onClose();
  }

  const enviar = useMutation({
    mutationFn: () => api.circular.enviar(processoId, [...marcadas]),
    onSuccess: (painel) => {
      qc.setQueryData(["circular", processoId], painel);
      qc.invalidateQueries({ queryKey: ["corresponsaveis", processoId] });
      qc.invalidateQueries({ queryKey: ["circular-unidades", processoId] });
      toast.success(
        `Ofício circular enviado. ${painel.total} unidade(s) precisam dar ciência.`,
      );
      fechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const salvarLista = useMutation({
    mutationFn: () => api.circular.criarLista(nomeLista.trim(), [...marcadas]),
    onSuccess: (lista) => {
      qc.invalidateQueries({ queryKey: ["listas-unidades"] });
      toast.success(`Lista "${lista.nome}" salva.`);
      setNomeLista("");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const excluirLista = useMutation({
    mutationFn: (id: number) => api.circular.excluirLista(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["listas-unidades"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const n = marcadas.size;

  return (
    <Dialog
      open={open}
      onClose={fechar}
      size="lg"
      title="Enviar como ofício circular"
      description="Cada unidade recebe o processo na caixa Ciência pendente e dá ciência em nome dela. O processo continua com você."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-foreground-muted">
            {n === 0 ? "Nenhuma unidade marcada" : `${n} unidade(s) marcada(s)`}
          </span>
          <span className="flex gap-2">
            <Button variant="ghost" onClick={fechar}>
              Cancelar
            </Button>
            <Button disabled={n === 0 || enviar.isPending} onClick={() => enviar.mutate()}>
              {enviar.isPending ? "Enviando…" : `Enviar para ${n} unidade(s)`}
            </Button>
          </span>
        </div>
      }
    >
      {unidadesQ.isLoading ? (
        <p className="text-sm text-foreground-muted">Carregando unidades…</p>
      ) : unidadesQ.isError ? (
        <p className="text-sm text-danger-soft-foreground">
          Não foi possível carregar as unidades: {(unidadesQ.error as Error).message}
        </p>
      ) : (
        <div className="space-y-4 text-sm">
          {/* Atalhos: só marcam, nunca desmarcam o que já foi escolhido. */}
          <section aria-labelledby="atalhos-circular" className="space-y-2">
            <h3 id="atalhos-circular" className="font-medium text-foreground">
              Atalhos
            </h3>
            {grupos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {grupos.map((g) => (
                  <Button
                    key={g.id}
                    size="sm"
                    variant="secondary"
                    onClick={() => marcar(g.ids)}
                  >
                    <Building2 aria-hidden className="mr-1 h-4 w-4" />
                    Todas do tipo {g.tipo} ({g.ids.length})
                  </Button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-64 flex-1">
                <label htmlFor="circular-raiz" className="sr-only">
                  Unidade e as abaixo dela
                </label>
                <Combobox
                  id="circular-raiz"
                  placeholder="Uma unidade e as abaixo dela…"
                  options={unidades.map((u) => ({ value: u.id, label: u.nome }))}
                  value={raiz}
                  onChange={(v) => setRaiz(typeof v === "number" ? v : null)}
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={raiz === null}
                onClick={() => raiz !== null && marcar(comDescendentes(unidades, raiz))}
              >
                <Network aria-hidden className="mr-1 h-4 w-4" />
                Marcar com as abaixo
              </Button>
            </div>
            {(listasQ.data ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {(listasQ.data ?? []).map((l) => (
                  <span
                    key={l.id}
                    className="inline-flex items-center rounded-md border border-border"
                  >
                    <button
                      type="button"
                      className="inline-flex items-center px-2 py-1 hover:bg-muted"
                      onClick={() => marcar(l.ids_unidade)}
                      title={`Marcar as ${l.ids_unidade.length} unidade(s) da lista`}
                    >
                      <Bookmark aria-hidden className="mr-1 h-4 w-4 text-foreground-muted" />
                      {l.nome} ({l.ids_unidade.length})
                    </button>
                    <button
                      type="button"
                      className="border-l border-border px-1.5 py-1 text-foreground-muted hover:bg-muted"
                      aria-label={`Excluir a lista ${l.nome}`}
                      disabled={excluirLista.isPending}
                      onClick={() => excluirLista.mutate(l.id)}
                    >
                      <X aria-hidden className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="unidades-circular" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="unidades-circular" className="font-medium text-foreground">
                Unidades
              </h3>
              {n > 0 && (
                <Button size="sm" variant="ghost" onClick={() => setMarcadas(new Set())}>
                  Desmarcar todas
                </Button>
              )}
            </div>
            <div className="relative">
              <Search
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-muted"
              />
              <Input
                aria-label="Buscar unidade"
                placeholder="Buscar unidade pelo nome ou sigla"
                className="pl-8"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {visiveis.map((u) => (
                <li key={u.id}>
                  <label
                    className={`flex items-center gap-2 px-3 py-1.5 ${
                      u.indisponivel ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted"
                    }`}
                  >
                    <Checkbox
                      checked={marcadas.has(u.id)}
                      disabled={!!u.indisponivel}
                      onChange={() => alternar(u.id)}
                    />
                    <span className="flex-1">
                      {u.nome}
                      {u.sigla && <span className="text-foreground-muted"> · {u.sigla}</span>}
                    </span>
                    {u.indisponivel ? (
                      <span className="text-xs text-foreground-muted">{u.indisponivel}</span>
                    ) : (
                      u.tipo && <span className="text-xs text-foreground-muted">{u.tipo}</span>
                    )}
                  </label>
                </li>
              ))}
              {visiveis.length === 0 && (
                <li className="px-3 py-2 text-foreground-muted">Nenhuma unidade encontrada.</li>
              )}
            </ul>
          </section>

          {n > 0 && (
            <section className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1">
                <Input
                  aria-label="Nome da lista"
                  placeholder="Salvar esta seleção como… (ex.: Todas as secretarias)"
                  maxLength={80}
                  value={nomeLista}
                  onChange={(e) => setNomeLista(e.target.value)}
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={!nomeLista.trim() || salvarLista.isPending}
                onClick={() => salvarLista.mutate()}
              >
                <Bookmark aria-hidden className="mr-1 h-4 w-4" />
                Salvar lista
              </Button>
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}
