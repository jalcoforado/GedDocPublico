import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        display: ["var(--font-display)", "var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      fontSize: {
        xs: ["var(--text-xs)", { lineHeight: "var(--leading-xs)" }], // 12/16
        sm: ["var(--text-sm)", { lineHeight: "var(--leading-sm)" }], // 13/18 — meta/caption
        base: ["var(--text-base)", { lineHeight: "var(--leading-base)" }], // 14/20 — body/tabela
        md: ["var(--text-md)", { lineHeight: "var(--leading-md)" }], // 16/24 — section
        lg: ["var(--text-lg)", { lineHeight: "var(--leading-lg)" }], // 18/26
        xl: ["var(--text-xl)", { lineHeight: "var(--leading-xl)" }], // 22/30 — page title
        "2xl": ["var(--text-2xl)", { lineHeight: "var(--leading-2xl)" }], // 26/34
        "3xl": ["var(--text-3xl)", { lineHeight: "var(--leading-3xl)" }], // 32/40 — KPI hero
      },
      colors: {
        // Primitive ramps expostos apenas onde não colidem com paletas default do
        // Tailwind já usadas literalmente no app (green-*/amber-* aparecem em
        // componentes para status "sucesso"/"rascunho" via classes cruas — não
        // reapontar aqui pra não trocar o significado dessas telas fora de escopo
        // desta task). `brand-*` e `accent-*` (abaixo) já cobrem o ramp da marca.
        neutral: {
          0: "hsl(var(--neutral-0) / <alpha-value>)",
          25: "hsl(var(--neutral-25) / <alpha-value>)",
          50: "hsl(var(--neutral-50) / <alpha-value>)",
          100: "hsl(var(--neutral-100) / <alpha-value>)",
          200: "hsl(var(--neutral-200) / <alpha-value>)",
          300: "hsl(var(--neutral-300) / <alpha-value>)",
          400: "hsl(var(--neutral-400) / <alpha-value>)",
          500: "hsl(var(--neutral-500) / <alpha-value>)",
          600: "hsl(var(--neutral-600) / <alpha-value>)",
          700: "hsl(var(--neutral-700) / <alpha-value>)",
          800: "hsl(var(--neutral-800) / <alpha-value>)",
          900: "hsl(var(--neutral-900) / <alpha-value>)",
          950: "hsl(var(--neutral-950) / <alpha-value>)",
        },
        // Brand
        aprimora: {
          DEFAULT: "hsl(var(--brand) / <alpha-value>)",
          light: "hsl(var(--brand-light) / <alpha-value>)",
          dark: "hsl(var(--brand-dark) / <alpha-value>)",
        },
        brand: {
          DEFAULT: "hsl(var(--brand) / <alpha-value>)",
          light: "hsl(var(--brand-light) / <alpha-value>)",
          dark: "hsl(var(--brand-dark) / <alpha-value>)",
        },
        accent: {
          DEFAULT: "hsl(var(--accent) / <alpha-value>)",
          light: "hsl(var(--accent-light) / <alpha-value>)",
          dark: "hsl(var(--accent-dark) / <alpha-value>)",
          foreground: "hsl(var(--accent-foreground) / <alpha-value>)",
        },
        // Marca do PRODUTO — fixa, o tema do município não a alcança.
        assinatura: {
          DEFAULT: "hsl(var(--assinatura) / <alpha-value>)",
          texto: "hsl(var(--assinatura-texto) / <alpha-value>)",
        },
        "marca-fundo": {
          DEFAULT: "hsl(var(--marca-fundo) / <alpha-value>)",
        },
        // Títulos de página — o município pode trocar a cor (`cor_titulos`).
        titulo: {
          DEFAULT: "hsl(var(--titulo) / <alpha-value>)",
          destaque: "hsl(var(--titulo-destaque) / <alpha-value>)",
        },
        // Semantic surfaces
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        surface: {
          1: "hsl(var(--surface-1) / <alpha-value>)",
          2: "hsl(var(--surface-2) / <alpha-value>)",
          3: "hsl(var(--surface-3) / <alpha-value>)",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar) / <alpha-value>)",
          foreground: "hsl(var(--sidebar-foreground) / <alpha-value>)",
          muted: "hsl(var(--sidebar-muted-foreground) / <alpha-value>)",
          border: "hsl(var(--sidebar-border) / <alpha-value>)",
          accent: "hsl(var(--sidebar-accent) / <alpha-value>)",
          active: "hsl(var(--sidebar-active) / <alpha-value>)",
        },
        card: {
          DEFAULT: "hsl(var(--card) / <alpha-value>)",
          foreground: "hsl(var(--card-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted) / <alpha-value>)",
          foreground: "hsl(var(--muted-foreground) / <alpha-value>)",
        },
        border: "hsl(var(--border) / <alpha-value>)",
        "border-strong": "hsl(var(--border-strong) / <alpha-value>)",
        input: "hsl(var(--input) / <alpha-value>)",
        ring: "hsl(var(--ring) / <alpha-value>)",
        // Semantic intents
        primary: {
          DEFAULT: "hsl(var(--primary) / <alpha-value>)",
          foreground: "hsl(var(--primary-foreground) / <alpha-value>)",
        },
        danger: {
          DEFAULT: "hsl(var(--danger) / <alpha-value>)",
          foreground: "hsl(var(--danger-foreground) / <alpha-value>)",
          soft: "hsl(var(--danger-soft) / <alpha-value>)",
          "soft-foreground": "hsl(var(--danger-soft-foreground) / <alpha-value>)",
          texto: "hsl(var(--danger-texto) / <alpha-value>)",
        },
        success: {
          DEFAULT: "hsl(var(--success) / <alpha-value>)",
          foreground: "hsl(var(--success-foreground) / <alpha-value>)",
          soft: "hsl(var(--success-soft) / <alpha-value>)",
          "soft-foreground": "hsl(var(--success-soft-foreground) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "hsl(var(--warning) / <alpha-value>)",
          foreground: "hsl(var(--warning-foreground) / <alpha-value>)",
          soft: "hsl(var(--warning-soft) / <alpha-value>)",
          "soft-foreground": "hsl(var(--warning-soft-foreground) / <alpha-value>)",
        },
        info: {
          DEFAULT: "hsl(var(--info) / <alpha-value>)",
          foreground: "hsl(var(--info-foreground) / <alpha-value>)",
          soft: "hsl(var(--info-soft) / <alpha-value>)",
          "soft-foreground": "hsl(var(--info-soft-foreground) / <alpha-value>)",
        },
      },
      // Escala de camadas — os tokens `--z-*` existiam em globals.css desde a
      // DS v3 e NENHUM componente os usava: cada overlay escolhia um número
      // solto (z-30/40/50/[100]/[200]) e a ordem entre eles era acidente, não
      // decisão. Expostos aqui, viram classe semântica (`z-modal`), e quem
      // acrescentar uma camada nova escolhe o PAPEL em vez de chutar um número
      // maior que o do vizinho.
      zIndex: {
        dropdown: "var(--z-dropdown)",
        sticky: "var(--z-sticky)",
        fixed: "var(--z-fixed)",
        "modal-backdrop": "var(--z-modal-backdrop)",
        modal: "var(--z-modal)",
        popover: "var(--z-popover)",
        tooltip: "var(--z-tooltip)",
        toast: "var(--z-toast)",
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
        // Camada de componente — DS-2 (rounded-button, rounded-input, ...)
        button: "var(--button-radius)",
        input: "var(--input-radius)",
        table: "var(--table-radius)",
        badge: "var(--badge-radius)",
        card: "var(--card-radius)",
        dialog: "var(--dialog-radius)",
        popover: "var(--popover-radius)",
        dropdown: "var(--dropdown-radius)",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
        brand: "var(--shadow-brand)",
        accent: "var(--shadow-accent)",
        // Camada de componente — DS-2 (shadow-button, shadow-card, ...)
        button: "var(--button-shadow)",
        "button-hover": "var(--button-shadow-hover)",
        input: "var(--input-shadow)",
        table: "var(--table-shadow)",
        "table-header": "var(--table-header-shadow)",
        card: "var(--card-shadow)",
        "card-hover": "var(--card-shadow-hover)",
        dialog: "var(--dialog-shadow)",
        popover: "var(--popover-shadow)",
        dropdown: "var(--dropdown-shadow)",
      },
      transitionDuration: {
        micro: "var(--duration-micro)",
        fast: "var(--duration-fast)",
        base: "var(--duration-base)",
        slow: "var(--duration-slow)",
      },
      transitionTimingFunction: {
        "out-expo": "var(--ease-out-expo)",
        out: "var(--ease-out)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.96)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        "slide-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in-left": {
          from: { transform: "translateX(-100%)" },
          to: { transform: "translateX(0)" },
        },
        "slide-in-right": {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.6" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "page-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        // Placeholder de carregamento que só aparece se a espera passar do
        // atraso da animação: resposta rápida não pisca nada.
        "aparece-depois": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
      },
      animation: {
        "fade-in": "fade-in 180ms var(--ease-out)",
        "scale-in": "scale-in 180ms var(--ease-out-expo)",
        "slide-up": "slide-up 240ms var(--ease-out-expo)",
        "slide-in-left": "slide-in-left 240ms var(--ease-out-expo)",
        "slide-in-right": "slide-in-right 260ms var(--ease-out-expo)",
        "pulse-soft": "pulse-soft 2s ease-in-out infinite",
        shimmer: "shimmer 2s linear infinite",
        "page-in": "page-in 220ms var(--ease-out-expo)",
        "aparece-depois": "aparece-depois 200ms var(--ease-out) 150ms both",
      },
    },
  },
  plugins: [],
};
export default config;
