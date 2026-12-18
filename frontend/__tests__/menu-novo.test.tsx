/**
 * Menu lateral novo (dezembro de 2026, trazido do IAnalisys): modos
 * Expandido/Recolhido/Automático, fundo acrílico de 0 a 100, favoritos e o
 * hambúrguer do cabeçalho comandando o menu no desktop.
 */
import type { ComponentProps } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/m/frota/veiculos",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { nome: "Teste", email: "teste@e2e.test", is_super_usuario: true },
    perms: [],
    loading: false,
    can: () => true,
    logout: vi.fn(),
  }),
}));
vi.mock("@/lib/api", () => ({
  api: {
    admin: { me: () => Promise.resolve({ is_platform_admin: false }) },
    modulos: () =>
      Promise.resolve({
        itens: [
          { slug: "frota", nome: "Frota", icone: "Truck", ordem: 1 },
          { slug: "pagamentos", nome: "Pagamentos", icone: "Wallet", ordem: 2 },
        ],
      }),
  },
}));

import { Sidebar } from "@/components/Sidebar";
import { estiloAcrilico, nomeDoAcrilico } from "@/lib/menu-acrilico";
import {
  EVENTO_ALTERNAR_MENU_AUTOMATICO,
  lerPreferenciasMenu,
  salvarPreferenciasMenu,
  zerarPreferenciasMenu,
} from "@/lib/menu-preferencias";
import { ThemeProvider } from "@/lib/theme";

const matchMediaOriginal = window.matchMedia;
/** Simula a largura (desktop ou não) e o "reduzir transparência" do sistema. */
function midia({ desktop, semTransparencia = false }: { desktop: boolean; semTransparencia?: boolean }) {
  window.matchMedia = ((q: string) => ({
    matches:
      (desktop && q === "(min-width: 768px)") ||
      (semTransparencia && q === "(prefers-reduced-transparency: reduce)"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function renderSidebar(props: Partial<ComponentProps<typeof Sidebar>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <Sidebar modulo="frota" open={false} onClose={() => {}} {...props} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}
const nav = () => screen.getByRole("navigation", { name: /navegação principal/i });

beforeEach(() => {
  localStorage.clear();
  zerarPreferenciasMenu();
  delete document.documentElement.dataset.sidebarCollapsed;
  delete document.documentElement.dataset.menuModo;
});
afterEach(() => {
  window.matchMedia = matchMediaOriginal;
});

describe("estiloAcrilico", () => {
  it("0 é sólido: não mexe no fundo", () => {
    expect(estiloAcrilico(0)).toEqual({});
  });

  it("acima de 0 é vidro: desfoque leve e a tinta dos tokens da barra do TEMA", () => {
    const e = estiloAcrilico(100);
    expect(e.backdropFilter).toContain("blur(5px)");
    expect(String(e.backgroundImage)).toContain("var(--sidebar)");
    expect(e.backgroundColor).toBe("transparent");
  });

  it("quanto mais alto, mais transparente", () => {
    const alfa = (n: number) =>
      Number(/hsl\(var\(--sidebar\) \/ ([\d.]+)\)/.exec(String(estiloAcrilico(n).backgroundImage))?.[1]);
    expect(alfa(20)).toBeGreaterThan(alfa(60));
    expect(alfa(60)).toBeGreaterThan(alfa(100));
  });

  it("flutuante (cápsula do Automático, por cima do conteúdo): tinta com piso alto mesmo no vidro máximo", () => {
    const alfas = (e: ReturnType<typeof estiloAcrilico>) =>
      Array.from(String(e.backgroundImage).matchAll(/hsl\(var\(--sidebar(?:-active)?\) \/ ([\d.]+)\)/g)).map((m) => Number(m[1]));
    expect(Math.min(...alfas(estiloAcrilico(100, { flutuante: true })))).toBeGreaterThanOrEqual(0.8);
    expect(Math.min(...alfas(estiloAcrilico(100)))).toBeLessThan(0.5);
  });

  it("barra clara: o vidro clareia em vez de escurecer, e sem sombra no texto (escuro)", () => {
    const e = estiloAcrilico(100, { barraClara: true });
    expect(e.backdropFilter).toContain("brightness(1.05)");
    expect(e.textShadow).toBeUndefined();
    expect(estiloAcrilico(100).textShadow).toBeDefined();
  });

  it("o rótulo do slider acompanha o nível", () => {
    expect([0, 20, 60, 90].map(nomeDoAcrilico)).toEqual(["Sólido", "Vidro leve", "Acrílico", "Vidro claro"]);
  });
});

describe("preferências do menu", () => {
  it("quem tinha a barra recolhida (chave antiga) nasce no Recolhido", () => {
    localStorage.setItem("aprimora.sidebar.collapsed", "1");
    expect(lerPreferenciasMenu().modo).toBe("recolhido");
  });

  it("salva, limita o acrílico a 0–100 e marca o <html>", () => {
    salvarPreferenciasMenu({ modo: "automatico", acrilico: 140 });
    expect(JSON.parse(localStorage.getItem("aprimora.menu") ?? "{}")).toMatchObject({
      modo: "automatico",
      acrilico: 100,
    });
    expect(document.documentElement.dataset.menuModo).toBe("automatico");
  });
});

describe("fundo acrílico na barra", () => {
  it("no desktop, com o slider acima de 0, a barra vira vidro", () => {
    midia({ desktop: true });
    salvarPreferenciasMenu({ acrilico: 60 });
    renderSidebar();
    expect(nav()).toHaveAttribute("data-acrilico");
    expect(nav().style.backdropFilter).toContain("blur(5px)");
  });

  it("padrão é sólido", () => {
    midia({ desktop: true });
    renderSidebar();
    expect(nav()).not.toHaveAttribute("data-acrilico");
  });

  it("na gaveta do celular fica sólido", () => {
    midia({ desktop: false });
    salvarPreferenciasMenu({ acrilico: 60 });
    renderSidebar();
    expect(nav()).not.toHaveAttribute("data-acrilico");
  });

  it("com 'reduzir transparência' no sistema fica sólido", () => {
    midia({ desktop: true, semTransparencia: true });
    salvarPreferenciasMenu({ acrilico: 60 });
    renderSidebar();
    expect(nav()).not.toHaveAttribute("data-acrilico");
  });
});

describe("Automático", () => {
  it("nasce cápsula (só a trilha), e o hambúrguer abre o menu cheio sem trocar de modo", async () => {
    midia({ desktop: true });
    salvarPreferenciasMenu({ modo: "automatico" });
    renderSidebar();
    expect(nav()).toHaveAttribute("data-menu-modo", "automatico");
    const menu = nav().querySelector('[data-camada="menu"]')!;
    expect(menu).toHaveAttribute("aria-hidden", "true");
    act(() => {
      window.dispatchEvent(new Event(EVENTO_ALTERNAR_MENU_AUTOMATICO));
    });
    expect(menu).not.toHaveAttribute("aria-hidden");
    expect(lerPreferenciasMenu().modo).toBe("automatico");
  });
});

describe("favoritos", () => {
  it("a estrela fixa a tela no bloco Favoritos, e o navegador lembra", async () => {
    midia({ desktop: true });
    renderSidebar();
    fireEvent.click(await screen.findByRole("button", { name: "Fixar Veículos" }));
    const bloco = screen.getByRole("button", { name: /favoritos/i, expanded: true }).parentElement!;
    expect(within(bloco).getByRole("link", { name: "Veículos" })).toHaveAttribute("href", "/m/frota/veiculos");
    expect(JSON.parse(localStorage.getItem("aprimora.menu.favoritos") ?? "[]")).toEqual(["/m/frota/veiculos"]);
  });
});
