/**
 * Caixa de marcar (SI-51): o componente segue nativo no comportamento, e a
 * aparência vem de um lugar só, `input[type="checkbox"]` em app/globals.css.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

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

describe("estilo central (globals.css)", () => {
  const css = readFileSync(resolve(__dirname, "../../../app/globals.css"), "utf8");
  const bloco = (seletor: string) => {
    const i = css.indexOf(`${seletor} {`);
    expect(i, `regra "${seletor}" sumiu de globals.css`).toBeGreaterThan(-1);
    return css.slice(i, css.indexOf("}", i));
  };

  it("tira a caixa nativa de TODO checkbox, não só do componente", () => {
    expect(bloco('input[type="checkbox"]')).toMatch(/appearance:\s*none/);
  });

  it("usa os tokens do tema, não cor literal", () => {
    expect(bloco('input[type="checkbox"]')).toMatch(/hsl\(var\(--border-strong\)\)/);
    expect(bloco('input[type="checkbox"]')).toMatch(/hsl\(var\(--background\)\)/);
    expect(css).toMatch(/input\[type="checkbox"\]:checked,\s*input\[type="checkbox"\]:indeterminate \{[^}]*hsl\(var\(--primary\)\)/);
    expect(bloco('input[type="checkbox"]::before')).toMatch(/hsl\(var\(--primary-foreground\)\)/);
  });
});
