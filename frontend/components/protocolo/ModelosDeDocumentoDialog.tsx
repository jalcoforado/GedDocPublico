"use client";

import { useQuery } from "@tanstack/react-query";
import { FileText, Lock, Pencil, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BotaoMeuPadrao } from "@/components/protocolo/BotaoMeuPadrao";
import { FormularioModeloDialog } from "@/components/protocolo/FormularioModeloDialog";
import { api } from "@/lib/api";
import { padraoEfetivo, rotuloDoPadrao } from "@/lib/modelo-padrao";
import { cn } from "@/lib/utils";

/** Sem acento e em minúsculas: "oficio" acha "Ofício". */
function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * "Modelos de documentos" do editor (SI-67) — a lista da imagem 2 do Suite:
 * busca por nome e um clique escolhe. Quem chama decide o que fazer com a
 * escolha (avisar que o texto será substituído e aplicar).
 *
 * `null` é o "Documento em branco".
 */
export function ModelosDeDocumentoDialog({
  open,
  onClose,
  onEscolher,
  modeloAtualId,
}: {
  open: boolean;
  onClose: () => void;
  onEscolher: (modelo: { id: number | null; nome: string }) => void;
  /** O modelo de onde o texto veio, marcado na lista. */
  modeloAtualId?: number | null;
}) {
  const [busca, setBusca] = useState("");
  // SI-67 — criar um modelo sem sair do documento: o mesmo formulário de
  // Cadastros › Templates de documento, por cima desta lista. SI-87: quem
  // redige pode criar — "só para mim" sem a permissão de administrar modelos,
  // para todos com ela (o formulário decide; a barreira é o servidor).
  // `aberto`: `null` = novo; número = editar o seu "só para mim".
  const [aberto, setAberto] = useState<{ id: number | null } | null>(null);
  useEffect(() => {
    if (open) setBusca("");
  }, [open]);

  const modelosQ = useQuery({
    queryKey: ["templates-documento", "ativos"],
    queryFn: () => api.templatesDocumento.list({ apenas_ativos: true }),
    enabled: open,
  });

  // SI-87 — o padrão de quem está logado (ou o da prefeitura, se não escolheu).
  const padrao = padraoEfetivo(modelosQ.data ?? []);

  const filtrados = useMemo(() => {
    const termo = normalizar(busca.trim());
    const lista = modelosQ.data ?? [];
    const achados = termo
      ? lista.filter((m) => normalizar(`${m.nome} ${m.descricao ?? ""}`).includes(termo))
      : lista;
    // O padrão primeiro, depois por nome.
    const primeiro = (id: number) => Number(id === padrao?.id);
    return [...achados].sort(
      (a, b) => primeiro(b.id) - primeiro(a.id) || a.nome.localeCompare(b.nome, "pt-BR"),
    );
  }, [modelosQ.data, busca, padrao?.id]);

  const linha =
    "flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors duration-fast " +
    "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

  return (
    <>
    <Dialog
      open={open}
      onClose={onClose}
      title="Modelos de documentos"
      description="Escolha um modelo para o documento. Os dados do processo já entram preenchidos."
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" onClick={() => setAberto({ id: null })}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Criar novo modelo
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted"
            aria-hidden="true"
          />
          <Input
            aria-label="Buscar modelo"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Digite para buscar um modelo"
            className="pl-9"
          />
        </div>

        <ul aria-label="Modelos" className="divide-y divide-border rounded-md border border-border">
          {!busca.trim() && (
            <li>
              <button
                type="button"
                className={cn(linha, modeloAtualId === null && "bg-brand/5")}
                onClick={() => onEscolher({ id: null, nome: "Documento em branco" })}
              >
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
                <span className="text-sm font-medium text-foreground">Documento em branco</span>
              </button>
            </li>
          )}
          {modelosQ.isLoading && (
            <li className="px-3 py-3 text-sm text-foreground-muted">Carregando modelos…</li>
          )}
          {modelosQ.isError && (
            <li role="alert" className="px-3 py-3 text-sm text-danger-soft-foreground">
              Não foi possível carregar os modelos.
            </li>
          )}
          {filtrados.map((m) => {
            const rotulo = rotuloDoPadrao(m, padrao);
            return (
              <li
                key={m.id}
                className={cn("flex items-center gap-1 pr-2", modeloAtualId === m.id && "bg-brand/5")}
              >
                <button
                  type="button"
                  className={cn(linha, "min-w-0 flex-1")}
                  onClick={() => onEscolher({ id: m.id, nome: m.nome })}
                >
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                      {m.nome}
                      {rotulo && <Badge intent="info">{rotulo}</Badge>}
                      {m.so_para_mim && (
                        <Badge intent="neutral" icon={Lock}>
                          Só para mim
                        </Badge>
                      )}
                      {modeloAtualId === m.id && <Badge intent="neutral">Em uso</Badge>}
                    </span>
                    {m.descricao && (
                      <span className="mt-0.5 block text-xs text-foreground-muted">{m.descricao}</span>
                    )}
                  </span>
                </button>
                {m.so_para_mim && m.eh_meu && (
                  <button
                    type="button"
                    onClick={() => setAberto({ id: m.id })}
                    aria-label="Editar este modelo"
                    title="Editar este modelo"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-button text-foreground-muted transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                <BotaoMeuPadrao modelo={m} />
              </li>
            );
          })}
          {modelosQ.isSuccess && filtrados.length === 0 && (
            <li className="px-3 py-3 text-sm text-foreground-muted">
              {busca.trim() ? `Nenhum modelo com "${busca.trim()}".` : "Nenhum modelo cadastrado."}
            </li>
          )}
        </ul>
      </div>
    </Dialog>

    <FormularioModeloDialog
      open={aberto !== null}
      onClose={() => setAberto(null)}
      modeloId={aberto?.id ?? null}
      onSalvo={(t) => {
        // Modelo novo e ativo já vale para este documento: segue para a troca
        // (com o aviso, se houver texto). Inativo só fica guardado; editar um
        // modelo não troca o texto do documento.
        if (aberto?.id === null && t.ativo) onEscolher({ id: t.id, nome: t.nome });
      }}
    />
    </>
  );
}
