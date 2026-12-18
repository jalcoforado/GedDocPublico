"use client";

import { useSyncExternalStore } from "react";

/**
 * Preferências do menu lateral (aba Aparência do Meu perfil), no modelo do
 * menu novo do IAnalisys (dezembro de 2026):
 *
 * - `modo`:
 *   - `"expandido"`  — sempre aberto, com o nome das telas;
 *   - `"recolhido"`  — trilha de ícones; passar o mouse num ícone abre um
 *                      painel com as telas da seção;
 *   - `"automatico"` — cápsula flutuante só com ícones, que abre no menu
 *                      cheio, por cima da página, quando o mouse chega perto.
 * - `posicao`: onde fica o menu — `"lateral"` (padrão) ou `"topo"` (uma barra
 *   sob o cabeçalho, com uma aba por seção; a página ganha a largura toda).
 *   No celular é sempre a gaveta.
 * - `topoFixo`: com o menu no topo, a barra gruda no alto ao rolar (padrão)
 *   ou rola junto com a página.
 * - `acrilico`: fundo do menu, de 0 (sólido, padrão) a 100 (o vidro mais
 *   claro). Vale para os três modos, só no desktop.
 *
 * Por navegador (localStorage), como o tema: é conveniência, não dado de
 * negócio. Fica num store de módulo, e não num Provider, para a barra lateral,
 * o cabeçalho e a aba Aparência lerem a mesma coisa sem depender de onde cada
 * um está montado (os testes montam a Sidebar sozinha).
 */

export type ModoMenu = "expandido" | "recolhido" | "automatico";
export type PosicaoMenu = "lateral" | "topo";

export interface PreferenciasMenu {
  modo: ModoMenu;
  posicao: PosicaoMenu;
  topoFixo: boolean;
  acrilico: number;
}

export const STORAGE_MENU = "aprimora.menu";
/** Chave antiga (só recolhido sim/não), lida para quem já tinha escolhido. */
export const STORAGE_SIDEBAR_COLAPSADA = "aprimora.sidebar.collapsed";

export const PREFERENCIAS_MENU_PADRAO: PreferenciasMenu = {
  modo: "expandido",
  posicao: "lateral",
  topoFixo: true,
  acrilico: 0,
};

const MODOS: readonly ModoMenu[] = ["expandido", "recolhido", "automatico"];

export function modoValido(v: unknown): v is ModoMenu {
  return typeof v === "string" && (MODOS as readonly string[]).includes(v);
}

function limitar(n: number): number {
  return Math.round(Math.min(100, Math.max(0, n)));
}

/** Lê o que está salvo. O `<html>` marcado pelo script de `<head>` vence: é ele que o 1º render tem de casar. */
export function lerPreferenciasMenu(): PreferenciasMenu {
  const p = { ...PREFERENCIAS_MENU_PADRAO };
  if (typeof window === "undefined") return p;
  try {
    const raw = localStorage.getItem(STORAGE_MENU);
    if (raw) {
      const salvo = JSON.parse(raw) as Partial<PreferenciasMenu>;
      if (modoValido(salvo.modo)) p.modo = salvo.modo;
      if (salvo.posicao === "topo" || salvo.posicao === "lateral") p.posicao = salvo.posicao;
      if (typeof salvo.topoFixo === "boolean") p.topoFixo = salvo.topoFixo;
      if (typeof salvo.acrilico === "number" && Number.isFinite(salvo.acrilico)) p.acrilico = limitar(salvo.acrilico);
    } else if (localStorage.getItem(STORAGE_SIDEBAR_COLAPSADA) === "1") {
      p.modo = "recolhido";
    }
  } catch {
    /* sem storage: fica o padrão */
  }
  const marcado = document.documentElement.dataset.menuModo;
  if (modoValido(marcado)) p.modo = marcado;
  const posicao = document.documentElement.dataset.menuPosicao;
  if (posicao === "topo" || posicao === "lateral") p.posicao = posicao;
  else if (document.documentElement.dataset.sidebarCollapsed === "1") p.modo = "recolhido";
  return p;
}

let atual: PreferenciasMenu | null = null;
const ouvintes = new Set<() => void>();

function snapshot(): PreferenciasMenu {
  if (!atual) atual = lerPreferenciasMenu();
  return atual;
}

/** Espelha o modo no `<html>`, que o script de `<head>` relê no próximo load. */
function marcarHtml(p: PreferenciasMenu) {
  const html = document.documentElement;
  html.dataset.menuModo = p.modo;
  html.dataset.menuPosicao = p.posicao;
  if (p.modo === "recolhido") html.dataset.sidebarCollapsed = "1";
  else delete html.dataset.sidebarCollapsed;
}

export function salvarPreferenciasMenu(parcial: Partial<PreferenciasMenu>) {
  const { modo, posicao, topoFixo, acrilico } = { ...snapshot(), ...parcial };
  const novo: PreferenciasMenu = { modo, posicao, topoFixo, acrilico };
  novo.acrilico = limitar(novo.acrilico);
  atual = novo;
  try {
    localStorage.setItem(STORAGE_MENU, JSON.stringify(novo));
    localStorage.setItem(STORAGE_SIDEBAR_COLAPSADA, novo.modo === "recolhido" ? "1" : "0");
  } catch {
    /* sem storage: vale só nesta visita */
  }
  try {
    marcarHtml(novo);
  } catch {
    /* sem DOM */
  }
  ouvintes.forEach((o) => o());
}

/** Só para testes: esquece o que foi lido, para o próximo render reler. */
export function zerarPreferenciasMenu() {
  atual = null;
}

function assinar(o: () => void) {
  ouvintes.add(o);
  const deOutraAba = (e: StorageEvent) => {
    if (e.key !== STORAGE_MENU) return;
    atual = null;
    o();
  };
  window.addEventListener("storage", deOutraAba);
  return () => {
    ouvintes.delete(o);
    window.removeEventListener("storage", deOutraAba);
  };
}

export function usePreferenciasMenu() {
  const prefs = useSyncExternalStore(assinar, snapshot, () => PREFERENCIAS_MENU_PADRAO);
  return {
    ...prefs,
    setModo: (modo: ModoMenu) => salvarPreferenciasMenu({ modo }),
    setPosicao: (posicao: PosicaoMenu) => salvarPreferenciasMenu({ posicao }),
    setTopoFixo: (topoFixo: boolean) => salvarPreferenciasMenu({ topoFixo }),
    setAcrilico: (acrilico: number) => salvarPreferenciasMenu({ acrilico }),
  };
}

/**
 * O hambúrguer do cabeçalho dispara isto no modo Automático: abre ou fecha o
 * painel sem trocar de modo (no IAnalisys, trocar de modo no clique fazia a
 * pessoa perder o Automático).
 */
export const EVENTO_ALTERNAR_MENU_AUTOMATICO = "aprimora:alternar-menu-automatico";
