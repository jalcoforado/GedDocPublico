"use client";

import {
  Check,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { useRef } from "react";

import { type Skin, SKINS } from "@/lib/skins";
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
 * Aparência, na aba do modal Meu perfil: o MODO (sistema/claro/escuro — a
 * única escolha de claro/escuro desde que a chave de sol e lua saiu do
 * cabeçalho, 2026-12-02) e o TEMA (SI-91), cada um um radiogroup de verdade
 * (UX-03 fatia 3.7 — antes eram `menuitemradio` fora de menu válido, que
 * leitor de tela não anuncia como opção selecionável).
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
    <div className={cn("space-y-6", className)}>
      <div className="max-w-sm">
        <Radiogroup label="Modo" opts={THEME_OPTS} atual={preference} onChange={escolher} />
      </div>
      <EscolhaDeTema />
    </div>
  );
}

/**
 * Os temas em cartões. A prévia de cada cartão é pintada pelo próprio CSS do
 * tema (`[data-skin-previa]` em `globals.css`), no modo atual — a cor não é
 * repetida aqui, e a prévia não tem como divergir do que a tela vai mostrar.
 * Teclado de radiogroup: setas andam e escolhem, Home/End vão às pontas.
 */
function EscolhaDeTema() {
  const { skin, setSkin } = useTheme();
  const grupoRef = useRef<HTMLDivElement>(null);

  function tecla(e: React.KeyboardEvent) {
    const i = SKINS.findIndex((s) => s.id === skin);
    let j: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % SKINS.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + SKINS.length) % SKINS.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = SKINS.length - 1;
    if (j === null) return;
    e.preventDefault();
    const proximo = SKINS[j].id;
    setSkin(proximo);
    grupoRef.current?.querySelector<HTMLElement>(`[data-skin-opcao="${proximo}"]`)?.focus();
  }

  return (
    <div>
      <div
        id="rotulo-tema"
        className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-foreground-subtle"
      >
        Tema
      </div>
      <div
        ref={grupoRef}
        role="radiogroup"
        aria-labelledby="rotulo-tema"
        onKeyDown={tecla}
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5"
      >
        {SKINS.map(({ id, nome }) => {
          const ativo = id === skin;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={ativo}
              tabIndex={ativo ? 0 : -1}
              data-skin-opcao={id}
              onClick={() => setSkin(id)}
              className={cn(
                "relative rounded-lg border bg-surface-1 p-1.5 text-left transition-colors duration-fast",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                ativo ? "border-brand ring-1 ring-brand" : "border-border hover:border-border-strong",
              )}
            >
              <PreviaDoTema id={id} />
              <span className="mt-1.5 block px-0.5 text-xs font-semibold text-foreground">{nome}</span>
              {ativo && (
                <span className="absolute right-2.5 top-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand text-primary-foreground shadow-sm">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-foreground-muted">
        Cada tema tem versão clara e escura; a prévia mostra o modo atual. Botões e links seguem a
        cor da prefeitura, quando ela tiver uma.
      </p>
    </div>
  );
}

/** Miniatura de uma tela no tema: barra lateral, um cartão, texto e um link. */
function PreviaDoTema({ id }: { id: Skin }) {
  const c = (token: string) => `hsl(var(${token}))`;
  return (
    <span
      data-skin-previa={id}
      aria-hidden="true"
      className="flex h-14 overflow-hidden rounded-md"
      style={{ background: c("--bg") }}
    >
      <span className="flex w-1/4 flex-col gap-1 p-1.5" style={{ background: c("--sidebar") }}>
        <span className="h-1 rounded-sm" style={{ background: c("--accent") }} />
        <span className="h-1 rounded-sm opacity-70" style={{ background: c("--sidebar-muted-foreground") }} />
        <span className="h-1 rounded-sm opacity-70" style={{ background: c("--sidebar-muted-foreground") }} />
      </span>
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span
          className="h-3 rounded-sm"
          style={{ background: c("--surface-1"), border: `1px solid ${c("--border")}` }}
        />
        <span className="h-1 w-3/4 rounded-sm" style={{ background: c("--foreground") }} />
        <span className="h-1 w-1/2 rounded-sm" style={{ background: c("--brand") }} />
      </span>
    </span>
  );
}
