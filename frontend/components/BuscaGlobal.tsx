"use client";

import { Search } from "lucide-react";

import { useCommandPalette } from "@/components/CommandPalette";
import { cn } from "@/lib/utils";

/** Trigger do Command Palette no Header. Visual de "campo de busca" pra não
 *  confundir o usuário, mas ao clicar/teclar abre a paleta (Ctrl+K). */
export function BuscaGlobal() {
  const cmd = useCommandPalette();
  return (
    <button
      type="button"
      onClick={() => cmd?.open()}
      aria-label="Buscar (Ctrl+K)"
      data-tutorial="busca"
      className={cn(
        // Caixa centralizada sobre a faixa do cabeçalho, no padrão da busca do
        // topo do IAnalisys (dezembro de 2026): cantos de 8 px, 22rem no máximo.
        "group relative mx-auto flex h-10 w-full min-w-[9rem] max-w-[22rem] items-center gap-2 rounded-lg border border-border bg-surface-1 px-2.5 text-sm",
        "text-foreground-subtle transition-colors duration-fast",
        "hover:border-border-strong hover:bg-surface-1 hover:text-foreground-muted",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-left">Buscar processos e telas…</span>
      <kbd className="ml-auto hidden shrink-0 items-center rounded border border-border bg-surface-1 px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted lg:inline-flex">
        Ctrl K
      </kbd>
    </button>
  );
}
