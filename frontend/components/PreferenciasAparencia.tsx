"use client";

import {
  Monitor,
  Moon,
  Sun,
} from "lucide-react";

import { type Theme, useTheme, type ThemePreference } from "@/lib/theme";
import { trocarModoComCirculo } from "@/lib/transicao-modo";
import { cn } from "@/lib/utils";

const THEME_OPTS: Array<{
  value: ThemePreference;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Como o ícone "acende" ao ser escolhido: o sol gira, a lua inclina. */
  acende: string;
}> = [
  { value: "system", label: "Sistema", icon: Monitor, acende: "scale-110" },
  { value: "light", label: "Claro", icon: Sun, acende: "rotate-90 scale-110" },
  { value: "dark", label: "Escuro", icon: Moon, acende: "-rotate-[20deg] scale-110" },
];

function Radiogroup<T extends string>({
  label,
  opts,
  atual,
  onChange,
}: {
  label: string;
  opts: Array<{ value: T; label: string; icon: React.ComponentType<{ className?: string }>; acende?: string }>;
  atual: T;
  /** Recebe também o botão clicado: é dele que a transição de modo nasce. */
  onChange: (v: T, origem: HTMLElement) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-foreground-subtle">
        {label}
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex rounded-md border border-border bg-surface-1 p-0.5"
      >
        {opts.map((opt) => {
          const Icon = opt.icon;
          const active = atual === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={(e) => onChange(opt.value, e.currentTarget)}
              className={cn(
                "inline-flex h-8 flex-1 items-center justify-center gap-1 rounded text-xs font-medium transition-colors duration-fast",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-brand text-primary-foreground shadow-sm"
                  : "text-foreground-muted hover:bg-muted hover:text-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex transition-transform duration-slow ease-out-expo motion-reduce:transition-none",
                  active && opt.acende,
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Modo como radiogroup de verdade (UX-03 fatia 3.7) — a única escolha de
 * claro/escuro do sistema desde que a chave do cabeçalho saiu (2026-12-02),
 * na aba Aparência do modal Meu perfil. Antes eram `menuitemradio` fora de menu válido, que leitor de
 * tela não anuncia como opção selecionável.
 */
export function PreferenciasAparencia({ className }: { className?: string }) {
  const { theme, preference, setPreference } = useTheme();
  // A animação da antiga chave de sol e lua do cabeçalho (que saiu em
  // 2026-12-02): o modo novo se espalha num círculo a partir do botão.
  function escolher(p: ThemePreference, origem: HTMLElement) {
    const sistemaEscuro = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const proximo: Theme = p === "system" ? (sistemaEscuro ? "dark" : "light") : p;
    trocarModoComCirculo({ origem, atual: theme, proximo, aplicar: () => setPreference(p) });
  }
  return (
    <div className={cn("space-y-3", className)}>
      <Radiogroup label="Tema" opts={THEME_OPTS} atual={preference} onChange={escolher} />
    </div>
  );
}
