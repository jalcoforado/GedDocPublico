"use client";

import {
  Check,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { useRef } from "react";

import {
  type ModoPrevia,
  PreviaAutomatico,
  PreviaExpandido,
  PreviaFundoMenu,
  PreviaLateral,
  PreviaRecolhido,
  PreviaTopo,
} from "@/components/menu/PreviasMenu";
import { GlassSlider } from "@/components/ui/glass-slider";
import { estiloAcrilico, nomeDoAcrilico, useBarraClara, useSemTransparencia } from "@/lib/menu-acrilico";
import { type ModoMenu, usePreferenciasMenu } from "@/lib/menu-preferencias";
import { type Skin, SKINS } from "@/lib/skins";
import { type Theme, useTheme, type ThemePreference } from "@/lib/theme";
import { trocarModoComFade } from "@/lib/transicao-modo";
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
  onChange: (v: T) => void;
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
              onClick={() => onChange(opt.value)}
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
  // A chave de sol e lua do cabeçalho saiu (2026-12-02); o modo novo entra
  // num fade por cima do antigo.
  function escolher(p: ThemePreference) {
    const sistemaEscuro = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const proximo: Theme = p === "system" ? (sistemaEscuro ? "dark" : "light") : p;
    trocarModoComFade({ atual: theme, proximo, aplicar: () => setPreference(p) });
  }
  return (
    <div className={cn("space-y-6", className)}>
      <div className="max-w-sm">
        <Radiogroup label="Modo" opts={THEME_OPTS} atual={preference} onChange={escolher} />
      </div>
      <EscolhaDeTema />
      <PreferenciasDoMenu />
    </div>
  );
}

const MODOS_MENU: Array<{ value: ModoMenu; label: string; descricao: string; Previa: () => React.ReactElement }> = [
  { value: "expandido", label: "Expandido", descricao: "Sempre aberto, com o nome das telas.", Previa: PreviaExpandido },
  { value: "recolhido", label: "Recolhido", descricao: "Só ícones; as telas aparecem ao passar o mouse.", Previa: PreviaRecolhido },
  { value: "automatico", label: "Automático", descricao: "Só ícones; abre sozinho quando o mouse chega perto.", Previa: PreviaAutomatico },
];

/**
 * O menu (dezembro de 2026, do IAnalisys): onde ele fica — à esquerda ou numa
 * barra no topo —, o modo de cada um e o fundo, do sólido ao vidro. Muda na
 * hora, sem salvar; vale para a pessoa, neste navegador.
 */
function PreferenciasDoMenu() {
  const menu = usePreferenciasMenu();
  const lateral = menu.posicao !== "topo";
  return (
    <div className="space-y-4 border-t border-border pt-5">
      <div>
        <div className="text-[10px] font-medium uppercase tracking-wider text-foreground-subtle">Onde fica o menu</div>
        <p className="mt-0.5 text-xs text-foreground-muted">
          Muda na hora, sem salvar. Vale só para você, neste navegador. No celular o menu abre pelo botão ☰.
        </p>
      </div>
      <div className="grid max-w-[600px] grid-cols-2 gap-3">
        <OpcaoLayout
          selecionada={lateral}
          onClick={() => menu.setPosicao("lateral")}
          titulo="Menu lateral"
          descricao="À esquerda, com as telas em seções."
        >
          <PreviaLateral />
        </OpcaoLayout>
        <OpcaoLayout
          selecionada={!lateral}
          onClick={() => menu.setPosicao("topo")}
          titulo="Menu no topo"
          descricao="Numa barra sob o cabeçalho; a página ganha largura."
        >
          <PreviaTopo />
        </OpcaoLayout>
      </div>

      <div>
        <div className="mb-2 text-xs font-medium text-foreground">{lateral ? "Menu lateral" : "Menu no topo"}</div>
        {lateral ? (
          <div className="grid max-w-[600px] grid-cols-2 gap-3 sm:grid-cols-3">
            {MODOS_MENU.map(({ value, label, descricao, Previa }) => (
              <OpcaoLayout
                key={value}
                selecionada={menu.modo === value}
                onClick={() => menu.setModo(value)}
                titulo={label}
                descricao={descricao}
              >
                <Previa />
              </OpcaoLayout>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Ao rolar a página">
            <Chip selecionado={menu.topoFixo} onClick={() => menu.setTopoFixo(true)}>
              Fixo
            </Chip>
            <Chip selecionado={!menu.topoFixo} onClick={() => menu.setTopoFixo(false)}>
              Rola com a página
            </Chip>
          </div>
        )}
      </div>

      <FundoDoMenu />
    </div>
  );
}

function Chip({ selecionado, onClick, children }: { selecionado: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selecionado}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-fast",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selecionado
          ? "border-brand bg-brand/10 text-brand"
          : "border-border text-foreground-muted hover:border-border-strong hover:text-foreground",
      )}
    >
      {selecionado && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** "Fundo do menu": slider do sólido (0) ao vidro (100), com a prévia ao vivo do modo em uso. */
function FundoDoMenu() {
  const menu = usePreferenciasMenu();
  const semTransparencia = useSemTransparencia();
  const barraClara = useBarraClara();
  const n = menu.acrilico;
  const modo: ModoPrevia = menu.posicao === "topo" ? "topo" : menu.modo;
  const vidro = n > 0 && !semTransparencia;
  const descricao = nomeDoAcrilico(n);
  return (
    <div className="max-w-[600px]">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label htmlFor="fundo-do-menu" className="text-xs font-medium text-foreground">
          Fundo do menu
        </label>
        <span className="text-xs font-semibold tabular-nums text-brand">
          {descricao}
          {n > 0 ? ` · ${n}%` : ""}
        </span>
      </div>
      <p className="mb-2 text-[11px] leading-snug text-foreground-muted">
        Do sólido ao vidro: a página aparece desfocada por trás do menu. Vale para o menu lateral e o do topo.
      </p>
      <div className="flex items-center gap-3">
        <span className="text-[11px] text-foreground-muted">Sólido</span>
        <GlassSlider
          id="fundo-do-menu"
          className="flex-1"
          min={0}
          max={100}
          step={5}
          value={n}
          onChange={menu.setAcrilico}
          aria-valuetext={n === 0 ? "Sólido" : `${descricao}, ${n}%`}
        />
        <span className="text-[11px] text-foreground-muted">Vidro</span>
      </div>
      <div className="mt-3">
        <PreviaFundoMenu modo={modo} fundo={vidro ? estiloAcrilico(n, { flutuante: modo === "automatico", barraClara }) : {}} />
      </div>
      {semTransparencia && n > 0 && (
        <p className="mt-2 text-[11px] leading-snug text-foreground-muted">
          Seu sistema está com “reduzir transparência” ligado: o menu fica sólido mesmo assim.
        </p>
      )}
    </div>
  );
}

function OpcaoLayout({
  selecionada,
  onClick,
  titulo,
  descricao,
  children,
}: {
  selecionada: boolean;
  onClick: () => void;
  titulo: string;
  descricao?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selecionada}
      className={cn(
        "group/previa flex flex-col gap-2 rounded-lg border bg-surface-1 p-2 text-left text-xs font-medium transition-colors duration-fast",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selecionada ? "border-brand text-brand ring-2 ring-brand/20" : "border-border text-foreground hover:border-border-strong",
      )}
    >
      {children}
      <span className="flex flex-col gap-0.5 px-0.5">
        <span>{titulo}</span>
        {descricao && <span className="text-[11px] font-normal leading-snug text-foreground-muted">{descricao}</span>}
      </span>
    </button>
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
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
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
