/**
 * SI-92 — Meu perfil como modal: abre na aba pedida, navega entre as abas
 * pelo teclado, filtra as permissões e fecha com Esc. As rotas antigas
 * (`/perfil`, `/perfil/notificacoes`) abrem o modal e trocam o endereço.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replaceMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

const PERMISSOES = Array.from({ length: 10 }, (_, i) => ({
  codigo: `PRT${String(i + 1).padStart(3, "0")}`,
  transacao: i === 3 ? "Arquivar processo" : `Transação ${i + 1}`,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: {
      id: 1042,
      nome: "Ana Lúcia Ribeiro",
      email: "ana@x.test",
      cargo: "Analista de protocolo",
      id_unidade_trabalho: 10,
      lotacoes: [{ id: 10, nome: "Secretaria de Administração", principal: true }],
    },
    perms: { is_super_usuario: false, permissoes: PERMISSOES },
    loading: false,
    logout: vi.fn(),
  }),
}));

vi.mock("@/lib/api", () => ({
  api: { alterarSenha: vi.fn() },
  notificacoesApi: {
    getPreferencias: vi.fn().mockResolvedValue([]),
    getTelefone: vi.fn().mockResolvedValue({ telefone: null }),
    setPreferenciaEvento: vi.fn(),
    setTelefone: vi.fn(),
    whatsappTest: vi.fn(),
  },
}));

import { AbrirPerfilNaAba } from "@/components/perfil/AbrirPerfilNaAba";
import {
  type AbaPerfil,
  abaDoHref,
  PerfilModalProvider,
  usePerfilModal,
} from "@/components/perfil/PerfilModal";
import { ToastProvider } from "@/components/ui/toast";
import { ThemeProvider } from "@/lib/theme";

function Abridor({ aba }: { aba: AbaPerfil }) {
  const perfil = usePerfilModal();
  return (
    <button type="button" onClick={() => perfil?.abrir(aba)}>
      abrir
    </button>
  );
}

function montar(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <ThemeProvider>
          <PerfilModalProvider>{children}</PerfilModalProvider>
        </ThemeProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function abrirEm(aba: AbaPerfil) {
  montar(<Abridor aba={aba} />);
  fireEvent.click(screen.getByRole("button", { name: "abrir" }));
  return screen.getByRole("dialog", { name: "Meu perfil" });
}

beforeEach(() => replaceMock.mockClear());

describe("PerfilModal", () => {
  it("abre na aba pedida, com o foco nela", () => {
    const dialog = abrirEm("aparencia");
    const aba = within(dialog).getByRole("tab", { name: "Aparência" });
    expect(aba).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(aba);
    expect(within(dialog).getByRole("radiogroup", { name: /tema/i })).toBeTruthy();
  });

  it("mostra os dados da conta com a unidade pelo nome", () => {
    const dialog = abrirEm("conta");
    expect(within(dialog).getByText("Secretaria de Administração")).toBeTruthy();
    expect(within(dialog).getByText("1042")).toBeTruthy();
  });

  it("setas e End trocam de aba; a seleção segue o foco", () => {
    const dialog = abrirEm("conta");
    const conta = within(dialog).getByRole("tab", { name: "Conta" });
    fireEvent.keyDown(conta, { key: "ArrowDown" });
    expect(within(dialog).getByRole("tab", { name: "Aparência" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowRight" });
    const senha = within(dialog).getByRole("tab", { name: "Senha e segurança" });
    expect(senha).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(senha);
    expect(within(dialog).getByRole("heading", { name: "Trocar senha" })).toBeTruthy();

    fireEvent.keyDown(senha, { key: "End" });
    expect(within(dialog).getByRole("tab", { name: "Permissões" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Da última, a seta para baixo volta à primeira.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(conta).toHaveAttribute("aria-selected", "true");
  });

  it("filtra as permissões por código ou transação", () => {
    const dialog = abrirEm("permissoes");
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(10);
    const filtro = within(dialog).getByRole("searchbox", { name: "Filtrar permissões" });
    fireEvent.change(filtro, { target: { value: "arquivar" } });
    const itens = within(dialog).getAllByRole("listitem");
    expect(itens).toHaveLength(1);
    expect(itens[0].textContent).toContain("PRT004");
    fireEvent.change(filtro, { target: { value: "nada disso" } });
    expect(within(dialog).getByText("Nenhuma permissão com esse texto.")).toBeTruthy();
  });

  it("fecha com Esc", () => {
    abrirEm("conta");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("rotas antigas de perfil", () => {
  it("abaDoHref reconhece só as duas rotas", () => {
    expect(abaDoHref("/perfil")).toBe("conta");
    expect(abaDoHref("/perfil/notificacoes")).toBe("notificacoes");
    expect(abaDoHref("/perfil/notificacoes?x=1")).toBe("notificacoes");
    expect(abaDoHref("/perfilx")).toBeNull();
    expect(abaDoHref("/m/protocolo/processos")).toBeNull();
  });

  it("a rota abre o modal na aba e troca o endereço pelo Início", async () => {
    montar(<AbrirPerfilNaAba aba="notificacoes" />);
    const dialog = await screen.findByRole("dialog", { name: "Meu perfil" });
    expect(within(dialog).getByRole("tab", { name: "Notificações" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/home"));
  });
});
