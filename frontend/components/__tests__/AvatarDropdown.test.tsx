/**
 * UX-03 fatia 3.7 — AvatarDropdown: links corretos (auditoria apontava para
 * a rota legada /auditoria e vivia do 308; notificações apontavam para
 * /perfil genérico) e tema/densidade como radiogroup de verdade
 * (menuitemradio fora de um menu válido não é anunciado como opção).
 *
 * E1 (benchmark SUiTE) — "alterar setor": seletor de lotação ativa, só
 * visível com 2+ lotações (com uma só não há troca possível).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const trocarLotacaoMock = vi.fn().mockResolvedValue(undefined);
let mockUser: Record<string, unknown> = {
  id: 1,
  nome: "Ana Souza",
  email: "ana@x.test",
  id_unidade_trabalho: null,
  unidade_contexto_id: null,
  lotacoes: [],
};

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: mockUser,
    perms: { is_super_usuario: true, permissoes: [] },
    loading: false,
    logout: vi.fn(),
    trocarLotacao: trocarLotacaoMock,
  }),
}));
vi.mock("@/lib/branding", () => ({ useBranding: () => null }));

import { AvatarDropdown } from "@/components/AvatarDropdown";
import { PerfilModalProvider } from "@/components/perfil/PerfilModal";
import { ToastProvider } from "@/components/ui/toast";
import { ThemeProvider } from "@/lib/theme";

function renderAvatar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ThemeProvider>
          <AvatarDropdown />
        </ThemeProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function abrir() {
  fireEvent.click(screen.getByRole("button", { name: /conta de ana/i }));
}

afterEach(() => {
  mockUser = {
    id: 1,
    nome: "Ana Souza",
    email: "ana@x.test",
    id_unidade_trabalho: null,
    unidade_contexto_id: null,
    lotacoes: [],
  };
  trocarLotacaoMock.mockClear();
});

describe("AvatarDropdown — links (fatia 3.7)", () => {
  it("notificações levam a /perfil/notificacoes e auditoria à rota canônica /m/administracao/auditoria", () => {
    renderAvatar();
    abrir();
    expect(
      screen.getByRole("link", { name: /preferências de notificação/i }),
    ).toHaveAttribute("href", "/perfil/notificacoes");
    expect(screen.getByRole("link", { name: /auditoria/i })).toHaveAttribute(
      "href",
      "/m/administracao/auditoria",
    );
  });
});

describe("AvatarDropdown — Meu perfil abre o modal (SI-92)", () => {
  function renderComModal() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <ThemeProvider>
            <PerfilModalProvider>
              <AvatarDropdown />
            </PerfilModalProvider>
          </ThemeProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it("o clique simples em Meu perfil abre o modal na aba Conta, sem navegar", () => {
    renderComModal();
    abrir();
    const link = screen.getByRole("link", { name: /meu perfil/i });
    // Continua link de verdade, para Ctrl/clique do meio.
    expect(link).toHaveAttribute("href", "/perfil");
    const naoCancelado = fireEvent.click(link);
    expect(naoCancelado).toBe(false); // preventDefault: o Next não navega
    const dialog = screen.getByRole("dialog", { name: "Meu perfil" });
    expect(within(dialog).getByRole("tab", { name: "Conta" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("o atalho Aparência e tema abre o modal direto nessa aba", () => {
    renderComModal();
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /aparência e tema/i }));
    const dialog = screen.getByRole("dialog", { name: "Meu perfil" });
    expect(within(dialog).getByRole("tab", { name: "Aparência" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("sem o modal (fora do shell) não oferece o atalho", () => {
    renderAvatar();
    abrir();
    expect(screen.queryByRole("button", { name: /aparência e tema/i })).toBeNull();
    expect(screen.getByRole("link", { name: /meu perfil/i })).toHaveAttribute("href", "/perfil");
  });
});

describe("AvatarDropdown — sem preferências de aparência", () => {
  // O tema morou aqui como radiogroup (fatia 3.7) e saiu em 2026-11-11, a
  // pedido do Heitor: o sol/lua da barra de cima troca o tema, e a escolha
  // completa (com "Sistema") fica em /perfil.
  it("não oferece mais o tema", () => {
    renderAvatar();
    abrir();
    expect(screen.queryByRole("radiogroup", { name: /tema/i })).toBeNull();
  });

  it("não oferece mais densidade (o modo compacto saiu em 2026-11-06)", () => {
    renderAvatar();
    abrir();
    expect(screen.queryByRole("radiogroup", { name: /densidade/i })).toBeNull();
  });
});

describe("AvatarDropdown — lotação ativa / alterar setor (E1, benchmark SUiTE)", () => {
  it("some quando o usuário só tem uma lotação (ou nenhuma)", () => {
    mockUser.lotacoes = [{ id: 10, nome: "Setor Único", principal: true }];
    mockUser.id_unidade_trabalho = 10;
    mockUser.unidade_contexto_id = 10;
    renderAvatar();
    abrir();
    expect(screen.queryByRole("radiogroup", { name: /lotação ativa/i })).toBeNull();
  });

  it("lista as lotações e marca a ativa quando há 2 ou mais", () => {
    mockUser.lotacoes = [
      { id: 10, nome: "SEAS/ASCOI", principal: true },
      { id: 20, nome: "SEAS/CSIN", principal: false },
    ];
    mockUser.id_unidade_trabalho = 10;
    mockUser.unidade_contexto_id = 10;
    renderAvatar();
    abrir();
    const grupo = screen.getByRole("radiogroup", { name: /lotação ativa/i });
    const radios = within(grupo).getAllByRole("radio");
    expect(radios.length).toBe(2);
    expect(within(grupo).getByRole("radio", { name: /SEAS\/ASCOI/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(grupo).getByRole("radio", { name: /SEAS\/CSIN/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("clicar numa lotação secundária chama trocarLotacao com o id certo", async () => {
    mockUser.lotacoes = [
      { id: 10, nome: "SEAS/ASCOI", principal: true },
      { id: 20, nome: "SEAS/CSIN", principal: false },
    ];
    mockUser.id_unidade_trabalho = 10;
    mockUser.unidade_contexto_id = 10;
    renderAvatar();
    abrir();
    const grupo = screen.getByRole("radiogroup", { name: /lotação ativa/i });
    fireEvent.click(within(grupo).getByRole("radio", { name: /SEAS\/CSIN/i }));
    await waitFor(() => expect(trocarLotacaoMock).toHaveBeenCalledWith(20));
  });
});
