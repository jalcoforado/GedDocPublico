/**
 * Menu no topo (dezembro de 2026, a `MenuBar` do IAnalisys): Meu perfil ›
 * Aparência › "Onde fica o menu". O conteúdo é o MESMO da barra lateral
 * (`useNavegacaoDoMenu`); aqui se protege a forma: uma aba por seção, a
 * Administração e Cadastros juntos em "Configurar", Favoritos à esquerda,
 * o painel que abre e fecha, e a troca lateral ↔ topo nas preferências.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const onde = { pathname: "/m/frota/veiculos" };
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => onde.pathname,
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
    modulos: () =>
      Promise.resolve({
        itens: ["protocolo", "pagamentos", "frota", "transporte", "administracao"].map((slug, i) => ({
          slug,
          nome: slug,
          icone: null,
          ordem: i,
        })),
      }),
  },
}));

import { MenuTopo } from "@/components/menu/MenuTopo";
import { salvarPreferenciasMenu } from "@/lib/menu-preferencias";

function renderBarra(fixo = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MenuTopo modulo="frota" fixo={fixo} />
    </QueryClientProvider>,
  );
}

const barra = () => screen.getByRole("navigation", { name: "Navegação principal" });
const aba = (nome: string | RegExp) => within(barra()).getByRole("button", { name: nome });

beforeEach(() => {
  onde.pathname = "/m/frota/veiculos";
  window.localStorage.clear();
});

describe("menu no topo", () => {
  it("uma aba por seção principal, Favoritos à esquerda e Configurar à direita", async () => {
    renderBarra();
    await screen.findByRole("button", { name: "Mobilidade" });
    const rotulos = within(barra())
      .getAllByRole("button")
      .map((b) => b.textContent?.trim());
    expect(rotulos[0]).toBe("Favoritos");
    expect(rotulos).toEqual(expect.arrayContaining(["Atendimento", "Financeiro", "Mobilidade"]));
    expect(rotulos[rotulos.length - 1]).toBe("Configurar");
    // A Administração não ganha aba própria: mora em Configurar.
    expect(rotulos).not.toContain("Administração");
  });

  it("a seção da tela atual fica em negrito; o clique abre o painel com as telas e o ESC fecha", async () => {
    renderBarra();
    const mob = await screen.findByRole("button", { name: "Mobilidade" });
    expect(mob.className).toContain("font-semibold");
    expect(aba("Atendimento").className).not.toContain("font-semibold");

    fireEvent.click(mob);
    expect(mob).toHaveAttribute("aria-expanded", "true");
    const painel = screen.getByRole("region", { name: "Mobilidade" });
    const atual = within(painel).getByRole("link", { name: "Veículos" });
    expect(atual).toHaveAttribute("aria-current", "page");
    expect(within(painel).getByText(/\d+ telas/)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(mob).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Mobilidade" })).not.toBeInTheDocument();
  });

  it("Configurar junta a Administração e Cadastros e configuração", async () => {
    renderBarra();
    await screen.findByRole("button", { name: "Configurar" });
    fireEvent.click(aba("Configurar"));
    const painel = screen.getByRole("region", { name: "Configurar" });
    expect(within(painel).getByText("Administração")).toBeInTheDocument();
    expect(within(painel).getByRole("link", { name: "Cadastros e configuração" })).toBeInTheDocument();
  });

  it("a estrela fixa a tela, e ela aparece no painel de Favoritos", async () => {
    renderBarra();
    fireEvent.click(await screen.findByRole("button", { name: "Mobilidade" }));
    fireEvent.click(screen.getByRole("button", { name: "Fixar Veículos" }));
    fireEvent.click(aba("Favoritos"));
    const painel = screen.getByRole("region", { name: "Favoritos" });
    expect(within(painel).getByRole("link", { name: /Veículos/ })).toBeInTheDocument();
    expect(within(painel).queryByText(/Nenhum favorito ainda/)).not.toBeInTheDocument();
  });

  it("Fixo gruda no alto; Rola com a página, não", async () => {
    const { unmount } = renderBarra(true);
    await screen.findByRole("button", { name: "Mobilidade" });
    expect(barra().className).toContain("sticky");
    unmount();
    renderBarra(false);
    await screen.findByRole("button", { name: "Mobilidade" });
    expect(barra().className).not.toContain("sticky");
  });

  it("a escolha lateral ↔ topo fica gravada e marcada no <html> antes da pintura", () => {
    act(() => salvarPreferenciasMenu({ posicao: "topo", topoFixo: false }));
    const salvo = JSON.parse(window.localStorage.getItem("aprimora.menu") ?? "{}");
    expect(salvo).toMatchObject({ posicao: "topo", topoFixo: false });
    expect(document.documentElement.dataset.menuPosicao).toBe("topo");
    act(() => salvarPreferenciasMenu({ posicao: "lateral" }));
    expect(document.documentElement.dataset.menuPosicao).toBe("lateral");
  });
});
