/**
 * Caixa de marcar padrão (core): comportamento do componente e a guarda que
 * impede a volta do `<input type="checkbox">` cru — com ele cada tela tinha
 * a sua caixa (nativa branca no escuro, `accent-*`, `h-5`…).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { Checkbox } from "@/components/ui/checkbox";

describe("Checkbox", () => {
  it("é um checkbox real: marca com clique, rótulo e teclado", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <label>
        <Checkbox onChange={(e) => onChange(e.target.checked)} />
        Incluir concluídas
      </label>,
    );
    const caixa = screen.getByRole("checkbox", { name: "Incluir concluídas" });
    expect(caixa).not.toBeChecked();

    await user.click(screen.getByText("Incluir concluídas"));
    expect(caixa).toBeChecked();
    expect(onChange).toHaveBeenLastCalledWith(true);

    caixa.focus();
    await user.keyboard(" ");
    expect(caixa).not.toBeChecked();
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("id/htmlFor, disabled e aria chegam ao input", () => {
    render(
      <>
        <Checkbox id="ativo" disabled aria-describedby="dica" />
        <label htmlFor="ativo">Ativo</label>
      </>,
    );
    const caixa = screen.getByLabelText("Ativo");
    expect(caixa).toHaveAttribute("type", "checkbox");
    expect(caixa).toBeDisabled();
    expect(caixa).toHaveAttribute("aria-describedby", "dica");
  });

  it("className vai para a caixa externa; o tamanho é o padrão", () => {
    render(<Checkbox aria-label="x" className="mt-0.5" />);
    const caixa = screen.getByRole("checkbox", { name: "x" });
    const externa = caixa.parentElement!;
    expect(externa).toHaveAttribute("data-slot", "checkbox");
    expect(externa).toHaveClass("mt-0.5", "h-4", "w-4");
    expect(caixa).toHaveClass("appearance-none");
  });

  it("ref aponta para o input (telas ligam indeterminate por ele)", () => {
    const ref = React.createRef<HTMLInputElement>();
    render(<Checkbox ref={ref} aria-label="todos" />);
    expect(ref.current).toBe(screen.getByRole("checkbox", { name: "todos" }));
  });

  it("prop indeterminate liga e desliga o meio-marcado", () => {
    const { rerender } = render(<Checkbox aria-label="todos" indeterminate />);
    const caixa = screen.getByRole("checkbox", { name: "todos" }) as HTMLInputElement;
    expect(caixa.indeterminate).toBe(true);
    rerender(<Checkbox aria-label="todos" indeterminate={false} />);
    expect(caixa.indeterminate).toBe(false);
  });

  it("controlado: reflete checked do pai", () => {
    function Pai() {
      const [v, setV] = React.useState(true);
      return <Checkbox aria-label="c" checked={v} onChange={(e) => setV(e.target.checked)} />;
    }
    render(<Pai />);
    const caixa = screen.getByRole("checkbox", { name: "c" });
    expect(caixa).toBeChecked();
    fireEvent.click(caixa);
    expect(caixa).not.toBeChecked();
  });
});

// ---------------------------------------------------------------------------
// Guarda: nenhum `<input type="checkbox">` fora do componente padrão.
// ---------------------------------------------------------------------------

const RAIZ = resolve(__dirname, "../../..");
const DIRS = ["app", "components", "lib"];
const IGNORAR_DIR = new Set(["node_modules", ".next", "coverage", "__tests__"]);

/** Exceções conscientes, com a razão. */
const PERMITIDOS: Record<string, string> = {
  "components/ui/checkbox.tsx": "o próprio componente padrão",
  "app/login/page.tsx":
    "\"Lembrar de mim\" do login: o input é sr-only e o controle visível é o ícone de escudo (peer-checked)",
};

function fontes(dir: string, acc: string[] = []): string[] {
  let nomes: string[];
  try {
    nomes = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const nome of nomes) {
    if (IGNORAR_DIR.has(nome)) continue;
    const full = join(dir, nome);
    if (statSync(full).isDirectory()) fontes(full, acc);
    else if (/\.(tsx|ts)$/.test(nome)) acc.push(full);
  }
  return acc;
}

describe("guarda: checkbox só pelo componente padrão", () => {
  it('não há <input type="checkbox"> cru nas telas', () => {
    const achados: string[] = [];
    for (const d of DIRS) {
      for (const arq of fontes(join(RAIZ, d))) {
        const rel = relative(RAIZ, arq).replace(/\\/g, "/");
        if (rel in PERMITIDOS) continue;
        const txt = readFileSync(arq, "utf8");
        if (/type=\{?["']checkbox["']\}?/.test(txt)) achados.push(rel);
      }
    }
    expect(
      achados,
      'Use <Checkbox> de "@/components/ui/checkbox" em vez de <input type="checkbox">',
    ).toEqual([]);
  });
});
