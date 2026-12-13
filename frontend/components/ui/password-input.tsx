"use client";

import { Eye, EyeOff } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  /**
   * Olho das telas de entrada (2026-12-12, fora de card, como o login da
   * IAnalisys): só aparece com algo digitado, sem o quadrado de fundo, surge
   * esmaecendo e, ao alternar, o risco se desenha/apaga. Estilos em
   * `globals.css` (`.olho-entrada`).
   */
  olhoDiscreto?: boolean;
};

/** Olho desenhado à mão para animar só o risco. */
function OlhoAnimado({ aberto }: { aberto: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.2 12s3.6-6.5 9.8-6.5S21.8 12 21.8 12s-3.6 6.5-9.8 6.5S2.2 12 2.2 12Z" />
      <circle cx="12" cy="12" r="3" />
      <path className="olho-risco" d="M4 4l16 16" style={{ strokeDashoffset: aberto ? 26 : 0 }} />
    </svg>
  );
}

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, olhoDiscreto = false, ...props }, ref) => {
    const [show, setShow] = React.useState(false);
    const vazio = props.value === undefined || props.value === null || String(props.value) === "";
    // Apagou tudo: volta a esconder, para não reaparecer revelada ao digitar de novo.
    if (olhoDiscreto && vazio && show) setShow(false);
    return (
      <div className="relative">
        <input
          ref={ref}
          type={show ? "text" : "password"}
          className={cn(
            "flex h-11 w-full rounded-input border border-input bg-card px-3 py-2 pr-11 transition-colors duration-fast",
            "text-base text-foreground shadow-input placeholder:text-muted-foreground",
            "hover:border-border-strong",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:border-ring",
            "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input",
            className,
          )}
          {...props}
        />
        {olhoDiscreto ? (
          !vazio && (
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Ocultar senha" : "Mostrar senha"}
              aria-pressed={show}
              className="olho-entrada absolute right-3 top-1/2 -mt-[9px] inline-flex h-[18px] w-[18px] items-center justify-center text-muted-foreground outline-none transition-colors duration-fast hover:text-brand focus-visible:text-brand"
            >
              <OlhoAnimado aberto={show} />
            </button>
          )
        ) : (
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Ocultar senha" : "Mostrar senha"}
          aria-pressed={show}
          className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-r-input text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {show ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        )}
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
