import * as React from "react";

/**
 * Caixa de marcar do sistema.
 *
 * A APARÊNCIA não mora aqui: vem de um lugar só, `input[type="checkbox"]` em
 * `app/globals.css` (SI-51, decisão do time de 18/11), e vale para toda caixa
 * de marcar — com ou sem este componente. Aqui fica só o que o HTML não dá
 * por atributo: o meio-marcado (`indeterminate`, ex.: "selecionar todos" com
 * parte marcada), que também pode ser ligado direto no elemento pelo `ref`.
 *
 * O `<input>` é nativo: `checked`, `defaultChecked`, `onChange`,
 * `id`/`htmlFor`, teclado e leitor de tela funcionam como sempre. `className`
 * é para posição (`mt-0.5`, `shrink-0`) — não troque tamanho nem cor aqui.
 */
export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  indeterminate?: boolean;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ indeterminate, ...props }, ref) => {
    const interno = React.useRef<HTMLInputElement | null>(null);

    const juntarRef = React.useCallback(
      (el: HTMLInputElement | null) => {
        interno.current = el;
        if (typeof ref === "function") ref(el);
        else if (ref) ref.current = el;
      },
      [ref],
    );

    React.useEffect(() => {
      if (interno.current && indeterminate !== undefined) {
        interno.current.indeterminate = indeterminate;
      }
    }, [indeterminate]);

    return <input ref={juntarRef} type="checkbox" {...props} />;
  },
);
Checkbox.displayName = "Checkbox";
