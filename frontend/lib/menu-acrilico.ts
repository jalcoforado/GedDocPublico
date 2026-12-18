"use client";

import { type CSSProperties, useEffect, useState } from "react";

/**
 * Fundo acrílico do menu lateral — trazido do IAnalisys (`menuTheme.ts`,
 * 2026-12-15), com os mesmos números. A diferença é de onde vem a tinta: lá é
 * a cor de destaque; aqui são os tokens `--sidebar*` do TEMA, então o vidro
 * acompanha o tema escolhido e o modo escuro sem conta nenhuma (no escuro a
 * página de trás é escura e o vidro some mais — de propósito).
 */

// Granulado fino do acrílico: ruído SVG em tons de cinza a 9% — pontinhos
// claros E escuros, então aparece sobre a tinta sem chamar atenção. Sem ele o
// vidro parece só uma cor transparente.
const GRAO_ACRILICO =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 .09'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/** O 100 do slider é o 68 da primeira versão do IAnalisys (lá o máximo ficava claro demais). */
const ESCALA_MAX = 0.68;

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Fundo acrílico do menu, no estilo do macOS. `intensidade` vem do slider da
 * aba Aparência: 0 = sólido (devolve `{}` e o menu fica no `bg-sidebar`),
 * 100 = o vidro mais claro. A tinta vai do tom de item ativo (um pouco mais
 * claro, no alto) ao fundo da barra, cada vez mais transparente, com desfoque
 * leve de 5 px e saturação alta (as cores de trás ficam vivas, não cinzentas),
 * um brilho claro no alto e sombra no texto para o claro seguir legível sobre
 * a página clara.
 */
export function estiloAcrilico(
  intensidade: number,
  { flutuante = false, barraClara = false }: { flutuante?: boolean; barraClara?: boolean } = {},
): CSSProperties {
  const t = (Math.min(100, Math.max(0, intensidade)) / 100) * ESCALA_MAX;
  if (t <= 0) return {};
  // Flutuante (a cápsula do Automático) passa POR CIMA do conteúdo, não só do
  // fundo da página: com a tinta fina do IAnalisys, no tema claro, o texto
  // claro do menu ficava sobre um cinza médio (texto, tabelas, cartões por
  // trás). Ali a tinta tem piso alto — o vidro segue aparecendo no desfoque
  // e nas bordas, mas o contraste do texto fica perto do sólido.
  const alto = Math.max(flutuante ? 0.8 : 0.15, 1 - 0.94 * t);
  const baixo = Math.max(flutuante ? 0.86 : 0.28, 1 - 0.8 * t);
  // Barra clara (tema Glacial): escurecer o que está atrás deixava o vidro
  // cinzento sob texto escuro; ali o vidro clareia em vez de escurecer.
  const filtro = `blur(${flutuante ? 8 : 5}px) saturate(170%) brightness(${barraClara ? 1.05 : 0.8})`;
  return {
    backgroundColor: "transparent",
    backgroundImage: `${GRAO_ACRILICO}, linear-gradient(180deg, rgba(255, 255, 255, 0.03) 0%, rgba(255, 255, 255, 0) 14%), linear-gradient(165deg, hsl(var(--sidebar-active) / ${r2(alto)}) 0%, hsl(var(--sidebar) / ${r2(baixo)}) 100%)`,
    backdropFilter: filtro,
    WebkitBackdropFilter: filtro,
    borderColor: barraClara ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.3)",
    // A sombra ajuda texto CLARO sobre fundo claro; em texto escuro ela borra.
    textShadow: !barraClara && t >= 0.3 ? "0 1px 2px rgba(0, 10, 32, 0.4)" : undefined,
  };
}

/**
 * A barra lateral do tema atual é clara? (Glacial no modo claro é a única
 * hoje; todas as outras são escuras.) Lê a luminosidade de `--sidebar` no
 * `<html>` e acompanha troca de tema e de modo.
 */
export function barraEhClara(): boolean {
  if (typeof window === "undefined") return false;
  const v = getComputedStyle(document.documentElement).getPropertyValue("--sidebar");
  const l = /([\d.]+)%\s*$/.exec(v.trim().replace(/!important/, "").trim());
  return !!l && Number(l[1]) > 60;
}

export function useBarraClara(): boolean {
  const [clara, setClara] = useState(false);
  useEffect(() => {
    const ver = () => setClara(barraEhClara());
    ver();
    const mo = new MutationObserver(ver);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-skin"] });
    return () => mo.disconnect();
  }, []);
  return clara;
}

// Granulado ESCURO (preto a 5%) do vidro claro dos painéis.
const GRAO_FOSCO =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .05 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

/**
 * Vidro dos painéis que abrem a partir do menu no vidro (os da trilha de
 * ícones): transparente de verdade — a página aparece por trás, só suavizada.
 * Usa a superfície do tema (branca no claro, escura no escuro) a ~45%.
 */
export const VIDRO_CLARO: CSSProperties = {
  backgroundColor: "hsl(var(--surface-1) / 0.45)",
  backgroundImage: `${GRAO_FOSCO}, linear-gradient(180deg, hsl(var(--surface-1) / 0.35) 0%, hsl(var(--surface-1) / 0.08) 100%)`,
  backdropFilter: "blur(8px) saturate(160%)",
  WebkitBackdropFilter: "blur(8px) saturate(160%)",
  borderColor: "hsl(var(--surface-1) / 0.7)",
  boxShadow:
    "inset 0 1px 0 hsl(var(--surface-1) / 0.9), 0 0 0 0.5px rgba(15, 23, 42, 0.1), 0 22px 50px rgba(15, 23, 42, 0.2)",
};

/** Nome do nível do slider, para o rótulo e o leitor de tela. */
export function nomeDoAcrilico(n: number): string {
  return n === 0 ? "Sólido" : n < 40 ? "Vidro leve" : n < 80 ? "Acrílico" : "Vidro claro";
}

const QUERY_SEM_TRANSPARENCIA = "(prefers-reduced-transparency: reduce)";

function consultar(): MediaQueryList | null {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(QUERY_SEM_TRANSPARENCIA)
      : null;
  } catch {
    return null;
  }
}

/**
 * "Reduzir transparência" do sistema (macOS, iOS, Windows): quem liga isso
 * pediu para não ter vidro. O menu volta ao sólido.
 */
export function useSemTransparencia(): boolean {
  const [sem, setSem] = useState(() => consultar()?.matches ?? false);
  useEffect(() => {
    const mq = consultar();
    if (!mq) return;
    const mudou = () => setSem(mq.matches);
    mudou();
    mq.addEventListener?.("change", mudou);
    return () => mq.removeEventListener?.("change", mudou);
  }, []);
  return sem;
}

/** O modo escuro está ligado? (classe `dark` no `<html>`.) Acompanha a troca. */
export function useTemaEscuro(): boolean {
  const [escuro, setEscuro] = useState(false);
  useEffect(() => {
    const ver = () => setEscuro(document.documentElement.classList.contains("dark"));
    ver();
    const mo = new MutationObserver(ver);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return escuro;
}
