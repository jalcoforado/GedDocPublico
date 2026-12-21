"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { NavItem } from "./tipos";

/**
 * Telas fixadas com a estrela no menu lateral (como no IAnalisys). Por
 * navegador — conveniência, não estado de negócio. Guarda também se o bloco
 * "Favoritos" está recolhido.
 */

const STORAGE_FAVORITOS = "aprimora.menu.favoritos";
const STORAGE_RECOLHIDO = "aprimora.menu.favoritosRecolhido";
const EVENTO = "aprimora:favoritos-do-menu";

function ler(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_FAVORITOS);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export interface FavoritoDoMenu extends NavItem {
  secao: string;
}

/** `secoes`: [título da seção, itens visíveis dela] na ordem do menu. */
export function useFavoritosMenu(secoes: ReadonlyArray<{ title: string; items: NavItem[] }>) {
  const [favs, setFavs] = useState<string[]>(() => (typeof window === "undefined" ? [] : ler()));
  useEffect(() => {
    const sync = () => setFavs(ler());
    window.addEventListener(EVENTO, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENTO, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // Só o que existe no menu DESTE usuário (tela de módulo não contratado ou
  // sem permissão não aparece). Ordem = ordem do menu.
  const itens = useMemo<FavoritoDoMenu[]>(() => {
    const out: FavoritoDoMenu[] = [];
    const vistos = new Set<string>();
    const fav = new Set(favs);
    const visitar = (secao: string, it: NavItem) => {
      if (it.children?.length) {
        it.children.forEach((c) => visitar(secao, c));
        return;
      }
      if (vistos.has(it.href) || !fav.has(it.href)) return;
      vistos.add(it.href);
      out.push({ ...it, secao });
    };
    for (const s of secoes) for (const it of s.items) visitar(s.title, it);
    return out;
  }, [secoes, favs]);

  const ehFav = useCallback((href: string) => favs.includes(href), [favs]);
  const alternar = useCallback((href: string) => {
    const atual = ler();
    const novo = atual.includes(href) ? atual.filter((h) => h !== href) : [...atual, href];
    try {
      localStorage.setItem(STORAGE_FAVORITOS, JSON.stringify(novo));
    } catch {
      /* sem storage: vale só nesta visita */
    }
    setFavs(novo);
    window.dispatchEvent(new Event(EVENTO));
  }, []);

  const [recolhido, setRecolhidoState] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(STORAGE_RECOLHIDO) === "1";
    } catch {
      return false;
    }
  });
  const setRecolhido = useCallback((v: boolean) => {
    setRecolhidoState(v);
    try {
      localStorage.setItem(STORAGE_RECOLHIDO, v ? "1" : "0");
    } catch {
      /* só não lembra */
    }
  }, []);

  return { itens, ehFav, alternar, recolhido, setRecolhido };
}

export type FavoritosMenu = ReturnType<typeof useFavoritosMenu>;
