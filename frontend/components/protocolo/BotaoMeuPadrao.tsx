"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";

import { useToast } from "@/components/ui/toast";
import { api, type TemplateDocumento } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * SI-87 — "Usar como meu padrão": a estrela de cada modelo. É preferência de
 * quem está logado (o modelo que já vem selecionado quando ELA redige), não
 * mexe no padrão da prefeitura nem no de ninguém — por isso qualquer pessoa
 * que redige pode marcar, sem a permissão de administrar modelos.
 *
 * Desmarcar volta ao padrão da prefeitura. Modelo inativo não vira padrão (o
 * servidor recusa), então a estrela fica desligada nele.
 */
export function BotaoMeuPadrao({
  modelo,
}: {
  modelo: Pick<TemplateDocumento, "id" | "nome" | "meu_padrao" | "ativo">;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const m = useMutation({
    mutationFn: async () => {
      if (modelo.meu_padrao) await api.templatesDocumento.limparMeuPadrao();
      else await api.templatesDocumento.definirMeuPadrao(modelo.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["templates-documento"] });
      toast.success(
        modelo.meu_padrao
          ? "Pronto: ao redigir, volta a valer o padrão da prefeitura."
          : `"${modelo.nome}" é o seu modelo padrão.`,
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rotulo = modelo.meu_padrao ? "Deixar de usar como meu padrão" : "Usar como meu padrão";
  const desligado = m.isPending || (!modelo.ativo && !modelo.meu_padrao);

  return (
    <button
      type="button"
      onClick={() => m.mutate()}
      disabled={desligado}
      aria-pressed={modelo.meu_padrao}
      aria-label="Usar como meu padrão"
      title={!modelo.ativo && !modelo.meu_padrao ? "Ative o modelo para usá-lo como padrão" : rotulo}
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-button transition-colors duration-fast",
        "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:pointer-events-none disabled:opacity-50",
      )}
    >
      <Star
        className={cn(
          "h-4 w-4",
          modelo.meu_padrao ? "fill-warning text-warning" : "text-foreground-muted",
        )}
        aria-hidden="true"
      />
    </button>
  );
}
