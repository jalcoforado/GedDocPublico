"use client";

import { Star } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const FAISCAS = [0, 60, 120, 180, 240, 300];

/**
 * A estrela de favoritar do menu, com a animação de fixar/desafixar (do
 * IAnalisys). Só anima quando `fixado` MUDA depois de montar: abrir o menu com
 * favoritos já fixados não dispara nada. O botão em volta é do chamador.
 * Estilos em `globals.css` (`.estrela-menu`).
 */
export function EstrelaMenu({
  fixado,
  className = "h-3.5 w-3.5",
  strokeWidth = 1.75,
}: {
  fixado: boolean;
  className?: string;
  strokeWidth?: number;
}) {
  const anterior = useRef(fixado);
  const [anim, setAnim] = useState<{ tipo: "liga" | "desliga"; n: number } | null>(null);
  useEffect(() => {
    if (anterior.current !== fixado) {
      setAnim((a) => ({ tipo: fixado ? "liga" : "desliga", n: (a?.n ?? 0) + 1 }));
    }
    anterior.current = fixado;
  }, [fixado]);
  return (
    // A key muda a cada troca: o span remonta e a animação CSS recomeça.
    <span key={anim?.n ?? 0} className="estrela-menu" data-anim={anim?.tipo} aria-hidden="true">
      <Star
        className={cn("estrela-menu__icone", className)}
        strokeWidth={strokeWidth}
        fill={fixado ? "currentColor" : "none"}
      />
      {anim?.tipo === "liga" && (
        <span className="estrela-menu__brilho">
          {FAISCAS.map((a) => (
            <i key={a} style={{ "--a": `${a}deg` } as CSSProperties} />
          ))}
        </span>
      )}
    </span>
  );
}
