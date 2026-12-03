import { cn } from "@/lib/utils";
import * as React from "react";

/**
 * Caixa de marcar padrão do sistema — a ÚNICA forma de pôr um checkbox na
 * tela (guardado por `__tests__/checkbox.test.tsx`, que reprova
 * `<input type="checkbox">` cru fora daqui).
 *
 * Por que desenhada e não a nativa: a caixa do navegador muda de cara entre
 * Chrome, Firefox e Edge, ignora o tema (no escuro aparecia uma caixa branca
 * com ✓ preto no meio de uma tabela escura) e cada tela tentava remendar com
 * `accent-*`, `rounded`, `h-5`… — havia quatro checkboxes diferentes.
 *
 * O `<input>` continua real (só sem a aparência nativa): `checked`,
 * `defaultChecked`, `onChange`, `id`/`htmlFor`, `required`, foco por teclado e
 * leitor de tela funcionam como antes, e o `ref` aponta para o input.
 * `className` vai para a caixa externa (margem, `shrink-0`, alinhamento); o
 * tamanho é fixo em 16 px para ser o mesmo em todo lugar.
 *
 * `indeterminate` (meio-marcado, ex.: "selecionar todos" com parte marcada)
 * pode vir pela prop ou ser ligado direto no elemento pelo `ref`.
 */
export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  indeterminate?: boolean;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, indeterminate, style, ...props }, ref) => {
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

    return (
      <span
        data-slot="checkbox"
        className={cn(
          "relative inline-grid h-4 w-4 shrink-0 place-items-center align-middle",
          "has-[:disabled]:opacity-50",
          className,
        )}
        style={style}
      >
        <input
          ref={juntarRef}
          type="checkbox"
          className={cn(
            "peer col-start-1 row-start-1 m-0 h-full w-full cursor-pointer appearance-none",
            "rounded-[4px] border border-border-strong bg-background",
            "transition-colors duration-fast",
            "hover:border-primary",
            "checked:border-primary checked:bg-primary",
            "indeterminate:border-primary indeterminate:bg-primary",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "disabled:cursor-not-allowed disabled:hover:border-border-strong",
            "aria-[invalid=true]:border-danger",
          )}
          {...props}
        />
        {/* ✓ — aparece só marcado (e não quando meio-marcado). */}
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className={cn(
            "pointer-events-none col-start-1 row-start-1 h-3 w-3 text-primary-foreground",
            "opacity-0 transition-opacity duration-fast",
            "peer-checked:opacity-100 peer-indeterminate:!opacity-0",
          )}
        >
          <path
            d="M3.5 8.5l3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {/* — : meio-marcado. */}
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="pointer-events-none col-start-1 row-start-1 h-3 w-3 text-primary-foreground opacity-0 peer-indeterminate:opacity-100"
        >
          <path d="M4 8h8" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
        </svg>
      </span>
    );
  },
);
Checkbox.displayName = "Checkbox";
