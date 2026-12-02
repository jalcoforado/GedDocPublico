/**
 * SI-92 — o avatar do cabeçalho abre o modal Meu perfil direto, sem menu da
 * conta no meio (pedido do Heitor, 2026-12-02). O que o menu tinha mora em
 * outro lugar: trocar de lotação é a `UnidadeAtiva` (testada em
 * `UnidadeAtiva.test.tsx`), Auditoria é o menu Administração, Sair é o
 * rodapé do modal.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: {
      id: 1,
      nome: "Ana Souza",
      email: "ana@x.test",
      id_unidade_trabalho: null,
      unidade_contexto_id: null,
      lotacoes: [],
    },
    perms: { is_super_usuario: true, permissoes: [] },
    loading: false,
    logout: vi.fn(),
  }),
}));
vi.mock("@/lib/branding", () => ({ useBranding: () => ({ nome: "Prefeitura de Itaitinga" }) }));

import { AvatarPerfil } from "@/components/AvatarPerfil";
import { PerfilModalProvider } from "@/components/perfil/PerfilModal";
import { ToastProvider } from "@/components/ui/toast";
import { ThemeProvider } from "@/lib/theme";

function montar({ comModal }: { comModal: boolean }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const avatar = comModal ? (
    <PerfilModalProvider>
      <AvatarPerfil />
    </PerfilModalProvider>
  ) : (
    <AvatarPerfil />
  );
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ThemeProvider>{avatar}</ThemeProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("AvatarPerfil (SI-92)", () => {
  it("o clique no avatar abre o modal na aba Conta, sem menu no meio", () => {
    montar({ comModal: true });
    fireEvent.click(screen.getByRole("button", { name: /meu perfil — ana souza/i }));
    expect(screen.queryByRole("menu")).toBeNull();
    const dialog = screen.getByRole("dialog", { name: "Meu perfil" });
    expect(within(dialog).getByRole("tab", { name: "Conta" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("o cabeçalho do modal leva o que ficava no menu: super usuário e o município", () => {
    montar({ comModal: true });
    fireEvent.click(screen.getByRole("button", { name: /meu perfil/i }));
    const dialog = screen.getByRole("dialog", { name: "Meu perfil" });
    expect(within(dialog).getByText("Super usuário")).toBeTruthy();
    expect(within(dialog).getByText("Prefeitura de Itaitinga")).toBeTruthy();
    expect(within(dialog).getAllByRole("button", { name: "Sair" }).length).toBeGreaterThan(0);
  });

  it("fora do shell (sem o modal) é um link para /perfil", () => {
    montar({ comModal: false });
    expect(screen.getByRole("link", { name: /meu perfil — ana souza/i })).toHaveAttribute(
      "href",
      "/perfil",
    );
  });
});
