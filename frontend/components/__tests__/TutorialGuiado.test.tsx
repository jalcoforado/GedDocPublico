/**
 * SI-112 — quando o tutorial abre sozinho, quando não, e o que acontece ao
 * pular. A posição do balão não dá para conferir aqui (o jsdom não mede nada).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let rota = "/home";
let usuario: { tutorial_visto: boolean; must_change_password: boolean } | null = null;
const marcarTutorialVisto = vi.fn();

vi.mock("next/navigation", () => ({ usePathname: () => rota }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: usuario, marcarTutorialVisto }) }));

import { BotaoTutorial, TutorialProvider } from "@/components/tutorial/TutorialGuiado";

function montar(
  { em = "/home", visto = false, trocaSenha = false } = {},
  tela: React.ReactNode = <div data-tutorial="menu">menu</div>,
) {
  rota = em;
  usuario = { tutorial_visto: visto, must_change_password: trocaSenha };
  return render(
    <TutorialProvider>
      <BotaoTutorial />
      {tela}
    </TutorialProvider>,
  );
}

const balao = () => screen.queryByRole("dialog");
const clicar = (nome: string) => fireEvent.click(screen.getByRole("button", { name: nome }));

beforeEach(() => {
  marcarTutorialVisto.mockClear();
  // Sem medida, todo alvo pareceria escondido e o passo seria pulado.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 100, 40));
});
afterEach(() => vi.restoreAllMocks());

describe("tutorial inicial", () => {
  it("abre sozinho na primeira entrada e pular marca como visto", () => {
    montar();
    expect(balao()).toHaveAccessibleName("Bem-vindo ao Aprimora");
    clicar("Pular");
    expect(balao()).toBeNull();
    expect(marcarTutorialVisto).toHaveBeenCalledOnce();
  });

  it.each([
    ["já visto", { visto: true }],
    ["com a troca de senha pendente", { trocaSenha: true }],
    ["fora do Início", { em: "/m/protocolo/processos/42" }],
  ])("não abre sozinho: %s", (_, caso) => {
    montar(caso);
    expect(balao()).toBeNull();
  });

  it("dá para rever, sem marcar de novo", () => {
    montar({ visto: true });
    clicar("Como usar esta tela");
    expect(balao()).not.toBeNull();
    fireEvent.keyDown(balao()!, { key: "Escape" });
    expect(balao()).toBeNull();
    expect(marcarTutorialVisto).not.toHaveBeenCalled();
  });

  it("pula o passo cujo alvo não está na tela, e a contagem acompanha", () => {
    montar(); // só o menu está na tela
    expect(balao()).toHaveTextContent("passo 1 de 2");
    clicar("Próximo");
    expect(balao()).toHaveAccessibleName("O menu leva a todas as telas");
    expect(screen.queryByRole("button", { name: "Pular" })).toBeNull();
    clicar("Entendi");
    expect(marcarTutorialVisto).toHaveBeenCalledOnce();
  });
});

describe("tutorial da tela", () => {
  it("lista vazia não esconde a explicação do que se faz nela", () => {
    montar({ em: "/para-assinar", visto: true });
    clicar("Como usar esta tela");
    clicar("Próximo");
    expect(balao()).toHaveAccessibleName("Leia antes e assine com a sua senha");
  });

  it("o botão some na tela sem tutorial", () => {
    montar({ em: "/m/protocolo/cidades", visto: true });
    expect(screen.queryByRole("button", { name: "Como usar esta tela" })).toBeNull();
  });

  it("ver o de uma tela não conta como ter visto o inicial, e o foco volta para o botão", () => {
    montar({ em: "/m/protocolo/painel" }, <div data-tutorial="quadros" />);
    const botao = screen.getByRole("button", { name: "Como usar esta tela" });
    botao.focus();
    fireEvent.click(botao);
    expect(screen.getByRole("button", { name: "Entendi" })).toHaveFocus();
    clicar("Entendi");
    expect(botao).toHaveFocus();
    expect(marcarTutorialVisto).not.toHaveBeenCalled();
  });
});
