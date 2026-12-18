"use client";

import { type CSSProperties, type InputHTMLAttributes, useState } from "react";

import { cn } from "@/lib/utils";

type Nativos = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange" | "min" | "max" | "step" | "className" | "style"
>;

export interface GlassSliderProps extends Nativos {
  value: number;
  onChange: (valor: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Classe do contêiner (largura: `w-36`, `flex-1`…). */
  className?: string;
}

/**
 * Slider do app (do IAnalisys): por baixo é o `<input type="range">` nativo,
 * invisível e por cima do desenho — teclado, leitor de tela e toque funcionam
 * como sempre. O desenho: trilho, preenchimento na cor da marca e o polegar
 * sólido que vira uma lente de vidro só enquanto é arrastado. Estilos em
 * `globals.css` (`.glass-slider`).
 */
export function GlassSlider({
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  className,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onBlur,
  ...nativos
}: GlassSliderProps) {
  const [arrastando, setArrastando] = useState(false);
  const frac = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return (
    <div
      className={cn("glass-slider", className)}
      data-arrastando={arrastando || undefined}
      style={{ "--gs-frac": frac } as CSSProperties}
    >
      <span className="glass-slider__track" aria-hidden="true" />
      <span className="glass-slider__fill" aria-hidden="true" />
      <span className="glass-slider__thumb" aria-hidden="true" />
      <input
        {...nativos}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={(e) => {
          setArrastando(true);
          onPointerDown?.(e);
        }}
        onPointerUp={(e) => {
          setArrastando(false);
          onPointerUp?.(e);
        }}
        onPointerCancel={(e) => {
          setArrastando(false);
          onPointerCancel?.(e);
        }}
        onBlur={(e) => {
          setArrastando(false);
          onBlur?.(e);
        }}
        className="glass-slider__input"
      />
    </div>
  );
}
