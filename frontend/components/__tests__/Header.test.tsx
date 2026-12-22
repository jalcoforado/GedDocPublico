/**
 * UX-03 fatia 3.4 — Header: busca presente no mobile (ícone abre o palette;
 * antes a busca simplesmente sumia abaixo de md) e alturas unificadas em
 * h-10 nos controles do cluster.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const openSpy = vi.fn();
vi.mock("@/components/CommandPalette", () => ({
  useCommandPalette: () => ({ open: openSpy }),
}));
vi.mock("@/components/NotificacoesBell", () => ({
  NotificacoesBell: () => <div data-testid="bell" />,
}));
vi.mock("@/components/suporte/BotaoSuporte", () => ({
  BotaoSuporte: () => <div data-testid="suporte" />,
}));
vi.mock("@/components/AvatarPerfil", () => ({
  AvatarPerfil: () => <div data-testid="avatar" />,
}));
vi.mock("@/components/UnidadeAtiva", () => ({
  UnidadeAtiva: () => <div data-testid="unidade" />,
}));
vi.mock("@/lib/branding", () => ({ useBranding: () => null }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));

import { Header } from "@/components/Header";

describe("Header — busca no mobile (UX-03 fatia 3.4)", () => {
  it("existe um botão de busca só-ícone (visível abaixo de md) que abre o palette", () => {
    render(<Header onOpenSidebar={() => {}} />);
    const botao = screen.getByRole("button", { name: /^buscar$/i });
    expect(botao.className).toContain("md:hidden");
    fireEvent.click(botao);
    expect(openSpy).toHaveBeenCalled();
  });

  it("a busca completa continua presente a partir de md", () => {
    render(<Header onOpenSidebar={() => {}} />);
    // o wrapper da BuscaGlobal é hidden md:block
    expect(document.querySelector(".md\\:block")).not.toBeNull();
  });
});

describe("Header — unidade ativa no celular", () => {
  it("abaixo de sm a unidade vai para uma linha só dela; de sm em diante, na linha", () => {
    // jsdom não calcula layout: o que dá para travar aqui é a intenção. Na
    // mesma linha, a 390px, a pílula era o único item que encolhia e o nome
    // virava só reticências.
    render(<Header onOpenSidebar={() => {}} />);
    const header = screen.getByRole("banner", { name: /cabeçalho do sistema/i });
    expect(header.className).toContain("flex-wrap");
    expect(header.className).toContain("sm:flex-nowrap");
    const linha = screen.getByTestId("unidade").parentElement!;
    for (const c of ["order-last", "basis-full", "sm:order-none", "sm:basis-auto"]) {
      expect(linha.className).toContain(c);
    }
  });
});

describe("Header — alturas unificadas", () => {
  it("hambúrguer e botão de busca mobile são h-10", () => {
    render(<Header onOpenSidebar={() => {}} />);
    expect(screen.getByRole("button", { name: /abrir menu/i }).className).toContain("h-10");
    expect(screen.getByRole("button", { name: /^buscar$/i }).className).toContain("h-10");
  });
});

describe("Header — hambúrguer no desktop (menu novo, dezembro de 2026)", () => {
  it("no desktop o hambúrguer alterna Expandido ↔ Recolhido", async () => {
    const { lerPreferenciasMenu, zerarPreferenciasMenu } = await import("@/lib/menu-preferencias");
    localStorage.clear();
    zerarPreferenciasMenu();
    render(<Header onOpenSidebar={() => {}} />);
    const botao = screen.getByRole("button", { name: "Recolher menu" });
    expect(botao.className).toContain("md:inline-flex");
    fireEvent.click(botao);
    expect(lerPreferenciasMenu().modo).toBe("recolhido");
    fireEvent.click(screen.getByRole("button", { name: "Expandir menu" }));
    expect(lerPreferenciasMenu().modo).toBe("expandido");
  });

  it("no Automático ele só abre/fecha a cápsula — não troca de modo", async () => {
    const m = await import("@/lib/menu-preferencias");
    localStorage.clear();
    m.zerarPreferenciasMenu();
    m.salvarPreferenciasMenu({ modo: "automatico" });
    const ouvinte = vi.fn();
    window.addEventListener(m.EVENTO_ALTERNAR_MENU_AUTOMATICO, ouvinte);
    render(<Header onOpenSidebar={() => {}} />);
    const desktop = screen.getAllByRole("button", { name: "Abrir menu" }).find((b) => b.className.includes("md:inline-flex"))!;
    fireEvent.click(desktop);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    expect(m.lerPreferenciasMenu().modo).toBe("automatico");
    window.removeEventListener(m.EVENTO_ALTERNAR_MENU_AUTOMATICO, ouvinte);
  });
});

describe("Header — tela cheia (topo do IAnalisys, dezembro de 2026)", () => {
  it("o botão só aparece no desktop e entra/sai da tela cheia", () => {
    const pedir = vi.fn(() => Promise.resolve());
    const sair = vi.fn(() => Promise.resolve());
    Object.defineProperty(document.documentElement, "requestFullscreen", { value: pedir, configurable: true });
    Object.defineProperty(document, "exitFullscreen", { value: sair, configurable: true });
    render(<Header onOpenSidebar={() => {}} />);
    const botao = screen.getByRole("button", { name: "Tela cheia" });
    expect(botao.className).toContain("hidden");
    expect(botao.className).toContain("md:inline-flex");
    fireEvent.click(botao);
    expect(pedir).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "fullscreenElement", { value: document.documentElement, configurable: true });
    fireEvent.click(botao);
    expect(sair).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
  });
});
