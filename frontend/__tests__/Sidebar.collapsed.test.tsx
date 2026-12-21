/**
 * UX-03 fatia 3.6 — sidebar colapsada: o rótulo dos itens permanece
 * acessível (sr-only) em vez de display:none. (O flyout de item-pai saiu da
 * barra com o menu único: não há mais item-pai.)
 */
import type { ComponentProps } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  // A barra lateral lê a query da URL (qual caixa de Processos está aberta).
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/m/pagamentos",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { nome: "Teste", is_super_usuario: true },
    perms: [],
    loading: false,
    can: () => true,
    logout: vi.fn(),
  }),
}));
vi.mock("@/lib/api", () => ({
  api: {
    admin: { me: () => Promise.resolve({ is_platform_admin: false }) },
    modulos: () => Promise.resolve({ itens: [{ slug: "pagamentos", nome: "Pagamentos", icone: "Wallet", ordem: 2 }] }),
  },
}));

import { Sidebar } from "@/components/Sidebar";
import { ThemeProvider } from "@/lib/theme";

function renderSidebar(props: ComponentProps<typeof Sidebar>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <Sidebar {...props} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

// A trilha de ícones é do desktop (abaixo de md o menu é sempre a gaveta cheia).
const matchMediaOriginal = window.matchMedia;
beforeEach(() => {
  document.documentElement.dataset.sidebarCollapsed = "1";
  window.matchMedia = ((q: string) => ({
    matches: q === "(min-width: 768px)",
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  delete document.documentElement.dataset.sidebarCollapsed;
  window.matchMedia = matchMediaOriginal;
});

describe("sidebar colapsada (UX-03 fatia 3.6)", () => {
  it("os cadastros moram numa tela-índice: na barra, um link direto, sem filhos", async () => {
    // O flyout de item-pai (fatia 3.6) existia para o "Cadastros" de
    // Pagamentos, que tinha filhos. Desde o menu por área (2026-11-14) os
    // cadastros de todos os módulos são um link direto para `/cadastros`.
    renderSidebar({ modulo: "pagamentos", open: false, onClose: () => {} });
    const link = await screen.findByRole("link", { name: /cadastros e configuração/i });
    expect(link).toHaveAttribute("href", "/cadastros");
    expect(screen.queryByRole("link", { name: /naturezas/i })).toBeNull();
  });

  it("na trilha, cada seção é um botão com nome; o painel ao lado traz as telas", async () => {
    // Menu novo (dezembro de 2026, do IAnalisys): recolhido é uma trilha de
    // ícones, e as telas aparecem num painel que voa ao lado do ícone.
    renderSidebar({ modulo: "pagamentos", open: false, onClose: () => {} });
    const secao = await screen.findByRole("button", { name: "Financeiro" });
    expect(screen.queryByRole("link", { name: /conciliação/i })).toBeNull();
    fireEvent.mouseEnter(secao.parentElement!);
    const painel = await screen.findByRole("navigation", { name: "Financeiro" });
    expect(within(painel).getByRole("link", { name: /conciliação/i })).toHaveAttribute(
      "href",
      "/m/pagamentos/conciliacao",
    );
  });
});
