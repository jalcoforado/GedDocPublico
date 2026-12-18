"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { aplicarSkin, SKIN_PADRAO, SKINS, type Skin, skinValido, STORAGE_SKIN } from "@/lib/skins";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

interface ThemeCtx {
  theme: Theme; // resolvido (light/dark) — segue sistema quando pref="system"
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  /** SI-91 — o tema (skin), independente de claro/escuro. */
  skin: Skin;
  setSkin: (s: Skin) => void;
}

function readSkin(): Skin {
  if (typeof window === "undefined") return SKIN_PADRAO;
  try {
    const raw = localStorage.getItem(STORAGE_SKIN);
    return skinValido(raw) ? raw : SKIN_PADRAO;
  } catch {
    return SKIN_PADRAO;
  }
}

const ThemeContext = createContext<ThemeCtx | null>(null);

const STORAGE_THEME = "aprimora.theme";

function readPreference(): ThemePreference {
  if (typeof window === "undefined") return "system";
  const raw = localStorage.getItem(STORAGE_THEME);
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

function systemPrefersDark(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolveTheme(pref: ThemePreference): Theme {
  if (pref === "system") return systemPrefersDark() ? "dark" : "light";
  return pref;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPrefState] = useState<ThemePreference>("system");
  const [theme, setThemeState] = useState<Theme>("light");
  // Nasce do que o script de <head> já gravou: começar no Padrão faria o
  // efeito abaixo apagar o `data-skin` e a tela piscar até a hidratação.
  // Nada no HTML do servidor depende disto, então não há divergência.
  const [skin, setSkinState] = useState<Skin>(() => {
    if (typeof document === "undefined") return SKIN_PADRAO;
    const atual = document.documentElement.dataset.skin;
    return skinValido(atual) ? atual : SKIN_PADRAO;
  });

  // Hidrata do localStorage no mount
  useEffect(() => {
    const p = readPreference();
    setPrefState(p);
    setThemeState(resolveTheme(p));
    setSkinState(readSkin());
  }, []);

  // O script de <head> já pôs o tema antes da 1ª pintura; daqui em diante é
  // o provider que mantém o <html> em dia.
  useEffect(() => {
    aplicarSkin(document.documentElement, skin);
  }, [skin]);

  // Aplica class no <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.dataset.theme = theme;
    // color-scheme avisa o browser pra inverter scrollbars/inputs nativos
    root.style.colorScheme = theme;
  }, [theme]);

  // Escuta mudança do sistema quando preference=system
  useEffect(() => {
    if (preference !== "system") return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) =>
      setThemeState(e.matches ? "dark" : "light");
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, [preference]);

  const setPreference = useCallback((p: ThemePreference) => {
    setPrefState(p);
    setThemeState(resolveTheme(p));
    try {
      localStorage.setItem(STORAGE_THEME, p);
    } catch {
      /* ignore */
    }
  }, []);

  const setSkin = useCallback((s: Skin) => {
    setSkinState(s);
    try {
      if (s === SKIN_PADRAO) localStorage.removeItem(STORAGE_SKIN);
      else localStorage.setItem(STORAGE_SKIN, s);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo(
    () => ({ theme, preference, setPreference, skin, setSkin }),
    [theme, preference, setPreference, skin, setSkin],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme deve ser usado dentro de <ThemeProvider>");
  return ctx;
}

/**
 * Script inline para o `<head>` que evita FOUC (flash of unstyled content):
 * aplica `dark` class no `<html>` antes do JS carregar.
 * Renderize via `<Script id="theme-init" strategy="beforeInteractive">`.
 */
export const THEME_INIT_SCRIPT = `
(function() {
  try {
    var p = localStorage.getItem("${STORAGE_THEME}") || "system";
    var dark = p === "dark" || (p === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (dark) document.documentElement.classList.add("dark");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    // SI-91 — o tema (skin) antes da 1ª pintura, só se for um dos conhecidos:
    // o localStorage não é confiável o bastante para virar atributo sem filtro.
    var s = localStorage.getItem("${STORAGE_SKIN}");
    if (s && s !== "${SKIN_PADRAO}" && ${JSON.stringify(SKINS.map((k) => k.id))}.indexOf(s) >= 0) {
      document.documentElement.dataset.skin = s;
    }
    // O "modo compacto" saiu (2026-11-06): limpa a escolha que ficou guardada.
    localStorage.removeItem("aprimora.density");
    // Sidebar colapsada (UX-03 fatia 3.2): a marca no <html> deixa a Sidebar
    // nascer no estado certo em vez de pintar larga e encolher um frame depois.
    if (localStorage.getItem("aprimora.sidebar.collapsed") === "1") {
      document.documentElement.dataset.sidebarCollapsed = "1";
    }
    // Modo do menu lateral (Expandido/Recolhido/Automático, dezembro de 2026):
    // mesma razão — o 1º render já sai no modo certo. Só valor conhecido.
    var menu = JSON.parse(localStorage.getItem("aprimora.menu") || "{}");
    var m = menu.modo;
    if (menu.posicao === "topo" || menu.posicao === "lateral") document.documentElement.dataset.menuPosicao = menu.posicao;
    if (m === "expandido" || m === "recolhido" || m === "automatico") {
      document.documentElement.dataset.menuModo = m;
      if (m === "recolhido") document.documentElement.dataset.sidebarCollapsed = "1";
      else delete document.documentElement.dataset.sidebarCollapsed;
    }
  } catch (e) {}
})();
`.trim();
