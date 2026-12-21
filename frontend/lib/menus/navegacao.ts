"use client";

import { Shield } from "lucide-react";
import { usePathname } from "next/navigation";
import type React from "react";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { canSeeItem, MENUS, type NavGroup, type NavItem } from "@/lib/menus";
import { navPorArea } from "@/lib/menus/areas";
import { useFavoritosMenu } from "@/lib/menus/favoritos";
import { nomeDoModulo } from "@/lib/modulos";

/**
 * O CONTEÚDO do menu, igual para os dois lugares onde ele aparece — a barra
 * lateral (`components/Sidebar.tsx`) e o menu no topo
 * (`components/menu/MenuTopo.tsx`): módulos contratados, seções por área,
 * permissões, Início, as entradas soltas e os favoritos. Duas cópias disto
 * divergiriam, e o sintoma seria item aparecendo num menu e não no outro.
 */

export function isPathActive(href: string, pathname: string): boolean {
  // Query no `href` não conta para o CAMINHO.
  const caminho = href.split("?")[0];
  return pathname === caminho || pathname.startsWith(caminho + "/");
}

/**
 * Qual item do grupo está aberto. O caminho de um item casa também com as
 * subpáginas dele, então irmãos aninhados casam juntos: em
 * `/m/pagamentos/dashboard`, "Visão geral" (`/m/pagamentos`) e "Dashboard"
 * casavam os dois, e o menu marcava duas páginas atuais. Vence o irmão de
 * caminho MAIS LONGO — o mais específico. Sem irmão mais específico casando,
 * o item continua aceso nas próprias subpáginas (o detalhe de um processo
 * acende "Caixas de trabalho").
 */
export function filhoAtivo(filho: NavItem, irmaos: NavItem[], pathname: string): boolean {
  if (!isPathActive(filho.href, pathname)) return false;
  const tamanho = (i: NavItem) => i.href.split("?")[0].length;
  return !irmaos.some(
    (i) => i !== filho && isPathActive(i.href, pathname) && tamanho(i) > tamanho(filho),
  );
}

/** True se o item OU algum descendente corresponde ao pathname atual. */
export function itemMatchesPath(item: NavItem, pathname: string): boolean {
  if (isPathActive(item.href, pathname)) return true;
  return item.children?.some((c) => itemMatchesPath(c, pathname)) ?? false;
}

/** Telas (folhas) de uma lista de itens — subgrupos contam pelos filhos. */
export function contarTelas(itens: NavItem[]): number {
  return itens.reduce((n, i) => n + (i.children?.length ? contarTelas(i.children) : 1), 0);
}

export type IconeMenu = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/** Linha de 1º nível (Cadastros, Plataforma): ícone no slot das seções. */
export interface ItemTopo {
  item: NavItem;
  Icon: IconeMenu;
}

export function useNavegacaoDoMenu(modulo: string | null) {
  const pathname = usePathname();
  const { can } = useAuth();
  // MENU ÚNICO (2026-11-05): a barra mostra TODOS os módulos contratados, em
  // toda tela. Contratação vem de `/modulos/me` (mesma chave do guard de
  // módulo). Se ela falhar, cai no comportamento antigo — só o módulo da
  // URL —, para uma falha temporária não esvaziar o menu.
  const modulosQ = useQuery({ queryKey: ["modulos-me"], queryFn: api.modulos, staleTime: 5 * 60_000 });
  const contratados = modulosQ.isError
    ? modulo && MENUS[modulo] ? [modulo] : []
    : [...(modulosQ.data?.itens ?? [])]
        .sort((a, b) => a.ordem - b.ordem)
        .map((m) => m.slug)
        .filter((s) => s !== "comum" && !!MENUS[s]);
  // MENU POR ÁREA (2026-11-14): as seções são áreas de trabalho, não módulos
  // (`lib/menus/areas.ts`).
  const NAV: NavGroup[] = [
    ...MENUS.comum.grupos.map((g) => ({ ...g, items: g.items.filter((i) => (i.lugar ?? "barra") === "barra") })),
    ...navPorArea(contratados, nomeDoModulo),
  ];
  // PR3a — link de plataforma só aparece para admin de plataforma (allowlist).
  const adminMeQ = useQuery({
    queryKey: ["admin-me"],
    queryFn: () => api.admin.me(),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const isPlatformAdmin = adminMeQ.data?.is_platform_admin ?? false;

  // Só o que a pessoa pode ver; subgrupo sem filho visível sai.
  const grupos = NAV.map((g) => ({
    ...g,
    items: g.items
      .filter((item) => canSeeItem(item, can))
      .map((item) => (item.children ? { ...item, children: item.children.filter((c) => canSeeItem(c, can)) } : item))
      .filter((item) => !item.children || item.children.length > 0),
  })).filter((g) => g.items.length > 0);
  const assinatura = grupos.map((g) => `${g.title}:${g.items.map((i) => i.href).join(",")}`).join("|");

  // Início sobe para o topo; as entradas soltas (Cadastros e configuração, e
  // Plataforma para o admin de plataforma) vão para o fim, com a Administração.
  const { home, principais, ajustes, soltos, comTelas } = useMemo(() => {
    const semTitulo = grupos.filter((g) => g.semTitulo).flatMap((g) => g.items);
    const inicio = semTitulo.find((i) => i.href === "/home") ?? null;
    const avulsos: ItemTopo[] = semTitulo.filter((i) => i !== inicio).map((item) => ({ item, Icon: item.icon }));
    if (isPlatformAdmin) avulsos.push({ item: { label: "Plataforma", href: "/admin/tenants", icon: Shield }, Icon: Shield });
    const secoes = grupos.filter((g) => !g.semTitulo);
    return {
      home: inicio,
      principais: secoes.filter((g) => !g.quieto),
      ajustes: secoes.filter((g) => g.quieto),
      soltos: avulsos,
      // Para os favoritos: as seções e as entradas soltas, na ordem do menu.
      comTelas: [...secoes, { title: "", items: semTitulo.filter((i) => i !== inicio) }],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura, isPlatformAdmin]);
  const fav = useFavoritosMenu(comTelas);

  const secaoAtiva =
    [...principais, ...ajustes].find((g) => g.items.some((i) => itemMatchesPath(i, pathname)))?.title ?? null;

  return { home, principais, ajustes, soltos, fav, secaoAtiva, modulosQ, pathname };
}
