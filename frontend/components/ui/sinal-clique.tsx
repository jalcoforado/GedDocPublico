import { ChevronRight, Filter, MousePointerClick, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const ICONE: Record<"abrir" | "filtrar", LucideIcon> = { abrir: MousePointerClick, filtrar: Filter };

/**
 * O sinal de "clique aqui" (SI-110), um só para o sistema inteiro: sempre
 * visível, na cor da marca, dizendo O QUE o clique faz. Mudar só o cursor não
 * basta: quem não passa o mouse não descobre, e no toque nem cursor existe.
 *
 * `acao="filtrar"` é para o clique que recorta a própria tela em vez de abrir
 * algo. Só use onde o clique funciona: sinal sem ação é pior que sinal nenhum.
 * Dentro de um alvo com `group`, acende junto com ele.
 */
export function SinalClique({
  acao = "abrir",
  discreto = false,
  soIcone = false,
  className,
  children,
}: {
  acao?: "abrir" | "filtrar";
  /** Sem caixa, do tamanho do subtítulo: para o cabeçalho de gráfico. */
  discreto?: boolean;
  /** Só o ícone, sem caixa e em tom apagado que acende com o alvo: para "Ver
   *  detalhe", que se repete em todo card. O texto continua para leitor de tela. */
  soIcone?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Icone = ICONE[acao];
  if (soIcone) {
    return (
      <span
        data-sinal-clique={acao}
        title={typeof children === "string" ? children : undefined}
        className={cn(
          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-foreground-subtle",
          "transition-colors duration-fast group-hover:bg-brand/10 group-hover:text-brand",
          "dark:group-hover:bg-brand/20 dark:group-hover:text-brand-light",
          className,
        )}
      >
        <Icone className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{children}</span>
      </span>
    );
  }
  return (
    <span
      data-sinal-clique={acao}
      className={cn(
        "inline-flex w-fit max-w-full items-center text-xs leading-tight",
        discreto
          ? "gap-1 text-foreground-muted"
          : [
              "gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-2.5 py-1 font-medium text-brand",
              "transition-colors duration-fast group-hover:border-brand group-hover:bg-brand group-hover:text-primary-foreground",
              "dark:border-brand-light/40 dark:bg-brand/20 dark:text-brand-light",
            ],
        className,
      )}
    >
      <Icone className={cn("shrink-0", discreto ? "h-3 w-3 text-brand dark:text-brand-light" : "h-3.5 w-3.5")} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

/** O mesmo sinal para linha de lista, onde não cabe texto: seta num círculo
 *  da marca, no fim da linha. O link em volta precisa ter `group`. */
export function SetaClique({ className }: { className?: string }) {
  return (
    <span
      data-sinal-clique="seta"
      aria-hidden="true"
      className={cn(
        "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand",
        "transition-colors duration-fast group-hover:bg-brand group-hover:text-primary-foreground",
        "dark:bg-brand/20 dark:text-brand-light",
        className,
      )}
    >
      <ChevronRight className="h-3.5 w-3.5" />
    </span>
  );
}
