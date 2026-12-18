"use client";

import {
  ChevronDown,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Shield,
  Star,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";

import { EstrelaMenu } from "@/components/menu/EstrelaMenu";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { estiloAcrilico, useBarraClara, useSemTransparencia, VIDRO_CLARO } from "@/lib/menu-acrilico";
import {
  EVENTO_ALTERNAR_MENU_AUTOMATICO,
  type ModoMenu,
  usePreferenciasMenu,
} from "@/lib/menu-preferencias";
import { canSeeItem, MENUS, type NavGroup, type NavItem } from "@/lib/menus";
import { navPorArea } from "@/lib/menus/areas";
import { type FavoritosMenu, useFavoritosMenu } from "@/lib/menus/favoritos";
import { AMBAR, TONS_SECAO, TONS_SECAO_CLARA, visualDaSecao } from "@/lib/menus/visual-secao";
import { nomeDoModulo } from "@/lib/modulos";
import { cn } from "@/lib/utils";
import { MarcaDoMunicipio } from "./MarcaDoMunicipio";

/*
 * Menu lateral — o menu novo do IAnalisys (dezembro de 2026) trazido para o
 * Aprimora. Desktop, três modos (Meu perfil › Aparência):
 *   - Expandido : 264 px — Início, FAVORITOS (recolhível, lembra o estado) e
 *                 as seções, todas abertas (cada uma recolhe no clique), com
 *                 azulejo de cor, contador de telas e o ponto "você está aqui".
 *   - Recolhido : TRILHA de ícones (68 px) — passar o mouse num ícone abre um
 *                 painel ao lado com as telas da seção (e dos favoritos).
 *   - Automático: cápsula flutuante só com ícones; o mouse chegando perto
 *                 (~48 px) ela abre no menu cheio, por cima do conteúdo, e
 *                 volta a ser cápsula quando o mouse se afasta.
 * Fundo sólido ou acrílico (slider de 0 a 100, `lib/menu-acrilico.ts`).
 * Abaixo de md vira gaveta (sempre o menu cheio), aberta pelo hambúrguer.
 * Tecla [ alterna Expandido ↔ Recolhido.
 *
 * O CONTEÚDO do menu não mudou: seções por área (`navPorArea`), permissões
 * (`canSeeItem`) e a regra de "qual item está aceso" (`filhoAtivo`) são as
 * mesmas de antes.
 */

function isPathActive(href: string, pathname: string): boolean {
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
function filhoAtivo(filho: NavItem, irmaos: NavItem[], pathname: string): boolean {
  if (!isPathActive(filho.href, pathname)) return false;
  const tamanho = (i: NavItem) => i.href.split("?")[0].length;
  return !irmaos.some(
    (i) => i !== filho && isPathActive(i.href, pathname) && tamanho(i) > tamanho(filho),
  );
}

/** True se o item OU algum descendente corresponde ao pathname atual. */
function itemMatchesPath(item: NavItem, pathname: string): boolean {
  if (isPathActive(item.href, pathname)) return true;
  return item.children?.some((c) => itemMatchesPath(c, pathname)) ?? false;
}

/** Telas (folhas) de uma lista de itens — subgrupos contam pelos filhos. */
function contarTelas(itens: NavItem[]): number {
  return itens.reduce((n, i) => n + (i.children?.length ? contarTelas(i.children) : 1), 0);
}

interface SidebarProps {
  /** Slug do módulo ativo (derivado de `moduloDoPathname`), ou `null` em rota transversal. */
  modulo: string | null;
  open: boolean;
  onClose: () => void;
}

type IconeMenu = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/** A barra do tema é clara (Glacial no claro)? Escolhe o tom dos azulejos. */
const BarraClaraCtx = createContext(false);

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
// Fios, hover e item ativo tingidos com a cor do TEXTO da barra (e não com
// branco): na barra escura dá no mesmo; na clara (Glacial) branco sumia.
const LINHA = "hsl(var(--sidebar-foreground) / 0.12)";
const HOV = "transition-colors duration-fast hover:bg-sidebar-foreground/[.09]";
const LARGURA = 264;
const TRILHA = 68;
/** Automático: distância (px) da cápsula em que o mouse abre o menu. */
const PERTO = 48;
/** Automático: aberto, só recolhe quando o mouse passa desta distância (px) do painel. */
const LONGE = 96;
// Rolagem do menu flutuante: sem arrastar a página no fim da lista, sem barra
// (o esmaecido das bordas já indica que há mais).
const ROLAGEM_SUAVE =
  "overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden " +
  "[mask-image:linear-gradient(to_bottom,transparent,black_6px,black_calc(100%-12px),transparent)]";
const TABLET_QUERY = "(min-width: 768px) and (max-width: 1023.98px)";
const DESKTOP_QUERY = "(min-width: 768px)";

// Densidade do menu cheio. Com todas as seções abertas a lista é longa, então
// o menu usa a compacta; a normal é o padrão das linhas fora dele.
const DENS = {
  normal: {
    cab: "pb-1.5 pt-3.5", linha: "py-1", tile: "h-7 w-7 rounded-[7px]", estrela: "h-[15px] w-[15px]",
    icone: "h-[15px] w-[15px]", guia: "ml-[22px] pb-1.5 pt-0.5", div: "my-3", pilha: "space-y-0.5",
    item: "px-2.5 py-[6px] text-[13.5px]", topo: "px-2 py-1 text-[13.5px]", topoSlot: "h-7 w-7",
    topoIco: "h-[17px] w-[17px]",
  },
  compacto: {
    cab: "pb-1 pt-2.5", linha: "py-[3px]", tile: "h-6 w-6 rounded-[6px]", estrela: "h-[13px] w-[13px]",
    icone: "h-[14px] w-[14px]", guia: "ml-[20px] pb-1", div: "my-2", pilha: "space-y-px",
    item: "px-2.5 py-[5px] text-[13px]", topo: "px-2 py-[3px] text-[13.5px]", topoSlot: "h-6 w-6",
    topoIco: "h-4 w-4",
  },
};
type Dens = typeof DENS.normal;

function useMediaQuery(q: string): boolean {
  const [ok, setOk] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setOk(mq.matches);
    on();
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [q]);
  return ok;
}

/** Linha de 1º nível (Cadastros, Plataforma): ícone no slot das seções. */
interface ItemTopo {
  item: NavItem;
  Icon: IconeMenu;
}

export function Sidebar({ modulo, open, onClose }: SidebarProps) {
  const pathname = usePathname();
  const { can } = useAuth();
  const prefs = usePreferenciasMenu();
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
  // Tablets (768–1024, fatia 3.8): o Expandido vira trilha — a largura sobra
  // para 68 px de ícones, e 264 px apertavam a página.
  const tablet = useMediaQuery(TABLET_QUERY);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const modo: ModoMenu = tablet && prefs.modo === "expandido" ? "recolhido" : prefs.modo;
  const rail = modo === "recolhido";
  const auto = modo === "automatico";
  const semTransparencia = useSemTransparencia();
  const barraClara = useBarraClara();
  // Fundo acrílico: todos os modos, só no desktop (a gaveta do celular fica
  // sólida) e nunca com "reduzir transparência" ligado no sistema.
  const acrilico = isDesktop && prefs.acrilico > 0 && !semTransparencia;

  // Tecla [ alterna Expandido ↔ Recolhido (fora de campos de texto).
  const { setModo } = prefs;
  useEffect(() => {
    if (auto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      setModo(prefs.modo === "recolhido" ? "expandido" : "recolhido");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [auto, prefs.modo, setModo]);

  // ── Gaveta do celular ─────────────────────────────────────────────────
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      onClose();
    }
  }, [pathname, onClose]);

  // Gaveta como Dialog-pattern (UX-03 fatia 3.1): ESC fecha, Tab fica preso
  // dentro, o foco entra ao abrir e volta ao gatilho ao fechar. `open` só é
  // true na gaveta; no desktop nada disto roda.
  const navRef = useRef<HTMLElement | null>(null);
  const [navEl, setNavEl] = useState<HTMLElement | null>(null);
  const refNav = useCallback((el: HTMLElement | null) => {
    navRef.current = el;
    setNavEl(el);
  }, []);
  const focoAnterior = useRef<HTMLElement | null>(null);
  // Seção fechada é `inert`: os links dela não entram na volta do Tab.
  const focaveis = () =>
    Array.from(navRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (el) => !el.closest("[inert]"),
    );

  // Com todos os módulos na barra, ela passa da altura da tela: o item atual
  // pode nascer abaixo da dobra. Rola só a barra, e só o necessário
  // (`nearest`), uma vez por página — pendente até o item estar visível.
  const rolarPendente = useRef(true);
  useEffect(() => {
    rolarPendente.current = true;
  }, [pathname, modulosQ.data]);
  useEffect(() => {
    if (!rolarPendente.current) return;
    const atual = navRef.current?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!atual || atual.getClientRects().length === 0) return; // ainda escondido
    // Rola SÓ a lista do menu, e só na vertical. `scrollIntoView` rolaria
    // também a barra: no Automático o item atual mora na camada do menu
    // cheio (264 px) dentro da cápsula de 68 px, e a cápsula, mesmo com
    // overflow-hidden, rolava 24 px para o lado — os ícones nasciam colados
    // na borda esquerda até o menu abrir e fechar uma vez.
    const rol = atual.closest<HTMLElement>("[data-rolagem]");
    if (rol) {
      const a = atual.getBoundingClientRect();
      const r = rol.getBoundingClientRect();
      const folga = 16; // fora do esmaecido das bordas da lista
      if (a.top < r.top + folga) rol.scrollTop -= r.top + folga - a.top;
      else if (a.bottom > r.bottom - folga) rol.scrollTop += a.bottom - (r.bottom - folga);
    }
    rolarPendente.current = false;
  });
  useEffect(() => {
    if (!open) return;
    const nav = navRef.current;
    const ativo = document.activeElement;
    if (ativo instanceof HTMLElement && !nav?.contains(ativo)) {
      focoAnterior.current = ativo;
    }
    if (nav && !nav.contains(document.activeElement)) {
      focaveis()[0]?.focus();
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const lista = focaveis();
      if (lista.length === 0) return;
      const primeiro = lista[0];
      const ultimo = lista[lista.length - 1];
      const atual = document.activeElement;
      if (e.shiftKey && atual === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && atual === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const anterior = focoAnterior.current;
      focoAnterior.current = null;
      if (anterior?.isConnected) anterior.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  // Clicar em link da ROTA ATUAL não muda o pathname — o efeito acima nunca
  // fecharia. Qualquer clique em <a> dentro da gaveta aberta fecha.
  function fechaAoClicarLink(e: React.MouseEvent) {
    if (!open) return;
    if ((e.target as HTMLElement).closest("a")) onClose();
  }

  // ── Automático ────────────────────────────────────────────────────────
  // Abre quando o mouse chega a ~48 px da cápsula; aberto, fica enquanto o
  // mouse está no painel ou a ~96 px dele, e fecha 100 ms depois de sair
  // (passar raspando não faz piscar). Escolher uma tela NÃO recolhe.
  const [autoAberto, setAutoAbertoEstado] = useState(false);
  const autoRef = useRef(false);
  const autoTimer = useRef<number | undefined>(undefined);
  const autoGeo = useRef({ top: 0, bottom: 0 });
  const setAutoAberto = (v: boolean) => {
    window.clearTimeout(autoTimer.current);
    autoTimer.current = undefined;
    autoRef.current = v;
    setAutoAbertoEstado(v);
  };
  useEffect(() => {
    if (!auto || !isDesktop) {
      setAutoAberto(false);
      return;
    }
    const onMove = (e: MouseEvent) => {
      const el = navRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const g = autoGeo.current;
      const top = Math.min(r.top, g.top);
      const bottom = Math.max(r.bottom, g.bottom);
      const { clientX: x, clientY: y } = e;
      if (autoRef.current) {
        const dentro = x < 8 + LARGURA + LONGE && y > top - LONGE && y < bottom + LONGE;
        if (dentro) {
          if (autoTimer.current !== undefined) {
            window.clearTimeout(autoTimer.current);
            autoTimer.current = undefined;
          }
        } else if (autoTimer.current === undefined && !el.querySelector(":focus-visible")) {
          autoTimer.current = window.setTimeout(() => setAutoAberto(false), 100);
        }
        return;
      }
      const perto = x < 8 + TRILHA + PERTO && y > r.top - PERTO && y < r.bottom + PERTO;
      if (perto) setAutoAberto(true);
    };
    const onSair = () => {
      if (autoRef.current) setAutoAberto(false);
    };
    const onAlternar = () => setAutoAberto(!autoRef.current);
    window.addEventListener(EVENTO_ALTERNAR_MENU_AUTOMATICO, onAlternar);
    document.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onSair);
    return () => {
      window.removeEventListener(EVENTO_ALTERNAR_MENU_AUTOMATICO, onAlternar);
      document.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onSair);
      window.clearTimeout(autoTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, isDesktop]);

  // Altura do Automático = a do conteúdo (sem esticar até o rodapé), centrada
  // na área abaixo do cabeçalho. Conteúdo maior que a tela: ocupa a área toda
  // e rola por dentro.
  const [autoAltura, setAutoAltura] = useState<number | null>(null);
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 800 : window.innerHeight));
  const [topoFim, setTopoFim] = useState(0);
  useLayoutEffect(() => {
    if (!auto || !isDesktop || !navEl) return;
    const nav = navEl;
    const medir = () => {
      const cab = document.querySelector<HTMLElement>("[data-topo-fixo]");
      if (cab) setTopoFim(Math.max(0, Math.round(cab.getBoundingClientRect().bottom)));
      const camada = nav.querySelector<HTMLElement>(`[data-camada="${autoAberto ? "menu" : "trilha"}"]`);
      const rol = camada?.querySelector<HTMLElement>("[data-rolagem]");
      if (!rol) return;
      // Altura do que está DENTRO da área de rolagem (scrollHeight não serve:
      // a área estica até a altura da caixa, então nunca seria menor que ela).
      const topo = rol.getBoundingClientRect().top - rol.scrollTop;
      let fim = 0;
      for (const el of Array.from(rol.children)) fim = Math.max(fim, el.getBoundingClientRect().bottom - topo);
      const conteudo = fim + parseFloat(getComputedStyle(rol).paddingBottom || "0");
      // +2 px de folga: arredondamento não pode deixar 1 px "rolável" à toa.
      setAutoAltura(Math.ceil(nav.offsetHeight - rol.clientHeight + conteudo) + 2);
    };
    const ro = new ResizeObserver(medir);
    const observar = () => {
      nav.querySelectorAll<HTMLElement>("[data-rolagem], [data-rolagem] > *").forEach((el) => ro.observe(el));
      const cab = document.querySelector<HTMLElement>("[data-topo-fixo]");
      if (cab) ro.observe(cab);
    };
    const mo = new MutationObserver(() => {
      ro.disconnect();
      observar();
      medir();
    });
    mo.observe(nav, { childList: true, subtree: true });
    observar();
    const onResize = () => {
      setVh(window.innerHeight);
      medir();
    };
    window.addEventListener("resize", onResize);
    medir();
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [auto, isDesktop, autoAberto, navEl]);

  // Rolagem com a roda do mouse: o navegador pula ~100 px por "clique" da
  // roda; no Automático o passo vira um deslize curto. Trackpad já rola suave.
  useEffect(() => {
    if (!auto || !isDesktop || !navEl) return;
    const nav = navEl;
    let alvo: number | null = null;
    let rol: HTMLElement | null = null;
    let raf = 0;
    const passo = () => {
      raf = 0;
      if (!rol || alvo === null) return;
      const falta = alvo - rol.scrollTop;
      if (Math.abs(falta) < 1) {
        rol.scrollTop = alvo;
        alvo = null;
        return;
      }
      rol.scrollTop += Math.sign(falta) * Math.max(1, Math.abs(falta) * 0.22);
      raf = requestAnimationFrame(passo);
    };
    const onWheel = (e: WheelEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-rolagem]");
      if (!el || !nav.contains(el) || e.ctrlKey) return;
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 0) return;
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * el.clientHeight : e.deltaY;
      if (e.deltaMode === 0 && Math.abs(px) < 50) {
        alvo = null;
        return;
      }
      e.preventDefault();
      if (rol !== el || alvo === null) {
        rol = el;
        alvo = el.scrollTop;
      }
      alvo = Math.max(0, Math.min(max, alvo + px));
      if (!raf) raf = requestAnimationFrame(passo);
    };
    nav.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      nav.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(raf);
    };
  }, [auto, isDesktop, navEl]);

  // A altura só anima na troca cápsula ↔ menu: abrindo/fechando uma seção ela
  // acompanha o conteúdo quadro a quadro (o acordeão já anima).
  const animarAte = useRef(0);
  const abertoAnterior = useRef(autoAberto);
  if (abertoAnterior.current !== autoAberto) {
    abertoAnterior.current = autoAberto;
    animarAte.current = Date.now() + 450;
  }
  const animarAltura = Date.now() < animarAte.current;
  const autoDisp = Math.max(160, vh - topoFim - 16);
  const autoH = Math.min(autoAltura ?? autoDisp, autoDisp);
  const autoTop = topoFim + 8 + Math.round((autoDisp - autoH) / 2);
  autoGeo.current = { top: autoTop, bottom: autoTop + autoH };

  const EASE = "cubic-bezier(.22,1,.36,1)";
  // Abrir um pouco mais devagar que fechar (abrir mostra conteúdo; fechar sai).
  const DUR = autoAberto ? ".34s" : ".28s";
  const estiloAuto: CSSProperties =
    auto && isDesktop
      ? {
          top: autoTop,
          bottom: "auto",
          height: autoH,
          width: autoAberto ? LARGURA : TRILHA,
          borderRadius: autoAberto ? 28 : 33,
          transition: animarAltura
            ? `width ${DUR} ${EASE}, height ${DUR} ${EASE}, top ${DUR} ${EASE}, border-radius ${DUR} ${EASE}, box-shadow ${DUR} ease`
            : `width ${DUR} ${EASE}, border-radius ${DUR} ${EASE}, box-shadow ${DUR} ease`,
          // Acrílico: filete claro no alto (luz batendo no vidro) + a sombra.
          boxShadow:
            (acrilico ? "inset 0 1px 0 rgba(255,255,255,.18), " : "") +
            (autoAberto
              ? "0 24px 60px rgba(0,12,40,.35), 0 4px 12px rgba(0,12,40,.18)"
              : "0 10px 28px rgba(0,12,40,.22)"),
        }
      : {};

  const titulo = isPathActive("/admin", pathname) ? "Plataforma" : "Menu";
  const cheio = (
    <MenuCheio
      home={home}
      principais={principais}
      ajustes={ajustes}
      soltos={soltos}
      secaoAtiva={secaoAtiva}
      fav={fav}
      titulo={titulo}
      pathname={pathname}
      podeRecolher={!auto}
      onRecolher={() => setModo("recolhido")}
      flutuante={auto}
    />
  );
  const trilha = (onExpandir?: () => void) => (
    <Trilha
      home={home}
      principais={principais}
      ajustes={ajustes}
      soltos={soltos}
      secaoAtiva={secaoAtiva}
      fav={fav}
      pathname={pathname}
      onExpandir={onExpandir}
      flutuante={auto}
      vidro={prefs.acrilico > 0 && !semTransparencia}
    />
  );

  const desktopCls = auto
    ? "md:fixed md:left-2 md:z-fixed md:translate-x-0 md:border md:border-white/10"
    : cn("md:static md:translate-x-0", rail ? "md:w-[68px]" : "md:w-[264px]", !acrilico && "md:border-r");

  return (
    <BarraClaraCtx.Provider value={barraClara}>
      {/* Camadas da gaveta, pela escala `--z-*`: o Header é `z-sticky`, o
          overlay fica acima dele (`z-modal-backdrop`) e o painel acima do
          overlay (`z-modal`). Ordem travada em __tests__/z-index-camadas.test.ts. */}
      <div
        onClick={onClose}
        aria-hidden="true"
        data-testid="sidebar-overlay"
        className={cn(
          "fixed inset-0 z-modal-backdrop bg-black/50 transition-opacity duration-200 md:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      {/* Automático: a cápsula é fixed (não ocupa espaço); este calço guarda a
          largura dela (8 + 68 + 8) para o conteúdo não ficar por baixo. */}
      {auto && <div aria-hidden="true" className="hidden w-[84px] shrink-0 md:block" />}
      <nav
        ref={refNav}
        aria-label="Navegação principal"
        onClick={fechaAoClicarLink}
        onFocusCapture={auto && isDesktop ? () => setAutoAberto(true) : undefined}
        onBlurCapture={
          auto && isDesktop
            ? (e) => {
                // Só fecha quando o teclado leva o foco para fora. Clique fora
                // deixa o foco no <body>: quem decide é a distância do mouse.
                const el = e.currentTarget;
                window.setTimeout(() => {
                  const ativo = document.activeElement;
                  if (el.isConnected && ativo && ativo !== document.body && !el.contains(ativo)) setAutoAberto(false);
                }, 0);
              }
            : undefined
        }
        data-collapsed={rail}
        data-menu-modo={modo}
        data-acrilico={acrilico ? "" : undefined}
        style={{ ...estiloAuto, ...(acrilico ? estiloAcrilico(prefs.acrilico, { flutuante: auto, barraClara }) : {}) }}
        className={cn(
          "fixed inset-y-0 left-0 z-modal flex w-72 shrink-0 flex-col overflow-hidden",
          "border-sidebar-border bg-sidebar text-sidebar-foreground pt-safe",
          "transition-[transform,width] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none",
          open ? "translate-x-0 shadow-xl" : "-translate-x-full shadow-none",
          desktopCls,
        )}
      >
        {/* A marca do município mora no cabeçalho, que passa por cima da
            barra (2026-11-06). Aqui ela só aparece na GAVETA do celular, que
            cobre o cabeçalho — num cartão claro, porque a marca de prefeitura
            tem texto escuro e a barra é escura. */}
        <div className="flex items-center justify-between gap-2 border-b border-sidebar-border px-4 py-3 md:hidden">
          <Link
            href="/home"
            aria-label="Início"
            className="flex h-12 min-w-0 items-center rounded-lg bg-marca-fundo px-3 shadow-sm transition-shadow duration-fast hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MarcaDoMunicipio className="h-9" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar menu"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-sidebar-muted transition-colors hover:bg-sidebar-foreground/[.09] hover:text-sidebar-foreground md:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Cada camada tem a SUA largura fixa (a borda da barra só revela ou
            corta) e entra com fade: sem isso o menu cheio se espremia nos
            68 px durante a animação. */}
        {!isDesktop ? (
          <div className="flex min-h-0 flex-1 flex-col">{cheio}</div>
        ) : auto ? (
          // Automático: as duas camadas montadas, uma sobre a outra. Abrir é
          // um cruzamento: a trilha some rápido, o menu cheio entra deslizando
          // enquanto o painel cresce — e o contrário ao fechar.
          <div className="relative min-h-0 flex-1">
            <div
              data-camada="trilha"
              aria-hidden={autoAberto || undefined}
              {...({ inert: autoAberto ? "" : undefined } as Record<string, unknown>)}
              className={cn(
                "absolute inset-y-0 left-0 flex w-[68px] flex-col transition-opacity ease-out motion-reduce:transition-none",
                autoAberto ? "pointer-events-none opacity-0 duration-100" : "opacity-100 delay-100 duration-200",
              )}
            >
              {trilha(undefined)}
            </div>
            <div
              data-camada="menu"
              aria-hidden={!autoAberto || undefined}
              {...({ inert: autoAberto ? undefined : "" } as Record<string, unknown>)}
              className={cn(
                "absolute inset-y-0 left-0 flex w-[264px] flex-col transition-[opacity,transform] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none",
                autoAberto
                  ? "translate-x-0 opacity-100 delay-75 duration-300"
                  : "pointer-events-none -translate-x-3 opacity-0 duration-150",
              )}
            >
              {cheio}
            </div>
          </div>
        ) : rail ? (
          <div className="flex min-h-0 w-[68px] flex-1 shrink-0 flex-col animate-fade-in motion-reduce:animate-none">
            {trilha(tablet ? undefined : () => setModo("expandido"))}
          </div>
        ) : (
          <div className="flex min-h-0 w-[264px] flex-1 shrink-0 flex-col animate-fade-in motion-reduce:animate-none">
            {cheio}
          </div>
        )}
      </nav>
    </BarraClaraCtx.Provider>
  );
}

// ── Menu cheio ────────────────────────────────────────────────────────────

interface MenuCheioProps {
  home: NavItem | null;
  principais: NavGroup[];
  ajustes: NavGroup[];
  soltos: ItemTopo[];
  secaoAtiva: string | null;
  fav: FavoritosMenu;
  titulo: string;
  pathname: string;
  podeRecolher: boolean;
  onRecolher: () => void;
  /** Automático: rolagem suave. */
  flutuante?: boolean;
}

function MenuCheio({
  home, principais, ajustes, soltos, secaoAtiva, fav, titulo, pathname,
  podeRecolher, onRecolher, flutuante = false,
}: MenuCheioProps) {
  // Favoritos vazio: aberto só nesta visita, não lembrado (some a dica de novo).
  const [vazioAberto, setVazioAberto] = useState(false);
  // As seções do Aprimora são sempre as mesmas. As principais (Atendimento,
  // Financeiro, Mobilidade) ficam SEMPRE abertas, sem botão; a de ajustes
  // (Administração) nasce fechada — mesmo dentro dela: o ponto "você está
  // aqui" marca a seção — e abre no clique (não lembrado entre visitas).
  const [ajusteAberto, setAjusteAberto] = useState<Set<string>>(() => new Set());
  const alternarAjuste = (t: string) =>
    setAjusteAberto((f) => {
      const n = new Set(f);
      if (n.has(t)) n.delete(t);
      else n.add(t);
      return n;
    });
  const d = DENS.compacto;
  const secao = (g: NavGroup) => (
    <SecaoAcordeao d={d} key={g.title} grupo={g} fixa ativa={secaoAtiva === g.title} fav={fav} pathname={pathname} />
  );
  const secaoDeAjuste = (g: NavGroup) => (
    <SecaoAcordeao
      d={d}
      key={g.title}
      grupo={g}
      aberta={ajusteAberto.has(g.title)}
      ativa={secaoAtiva === g.title}
      onToggle={() => alternarAjuste(g.title)}
      fav={fav}
      pathname={pathname}
    />
  );
  const vazio = fav.itens.length === 0;
  const favAberto = vazio ? vazioAberto : !fav.recolhido;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cn("flex items-center gap-2 pl-4 pr-2.5", d.cab)}>
        <span className="flex-1 truncate text-[11px] font-semibold uppercase tracking-[.06em] text-sidebar-muted">
          {titulo}
        </span>
        {podeRecolher && (
          <button
            type="button"
            onClick={onRecolher}
            title="Recolher menu  ["
            aria-label="Recolher menu"
            className={cn("hidden h-8 w-8 place-items-center rounded-lg text-sidebar-muted md:grid", HOV)}
          >
            <PanelLeftClose className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        data-rolagem=""
        className={cn(
          "min-h-0 flex-1 overflow-y-auto px-2 pb-3",
          flutuante
            ? cn("pt-1.5", ROLAGEM_SUAVE)
            : "[mask-image:linear-gradient(to_bottom,transparent,black_8px,black_calc(100%-12px),transparent)]",
        )}
      >
        {/* Grade única: toda linha de 1º nível (Início, Favoritos, seções)
            tem o mesmo slot de ícone e a mesma altura — os rótulos alinham
            numa coluna só. */}
        {home && <LinhaItem item={home} Icon={Home} pathname={pathname} irmaos={[home]} topo d={d} />}

        {/* Favoritos. Vazio, fica FECHADO até a pessoa abrir (a dica só
            aparece aí); com favoritos, vale o estado lembrado. */}
        <div className="mt-0.5">
          <button
            type="button"
            onClick={() => (vazio ? setVazioAberto(!vazioAberto) : fav.setRecolhido(!fav.recolhido))}
            aria-expanded={favAberto}
            title={favAberto ? "Recolher favoritos" : "Mostrar favoritos"}
            className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 text-left", d.linha, HOV)}
          >
            <span className={cn("grid shrink-0 place-items-center", d.tile)} style={{ background: "rgba(251,191,36,.16)" }}>
              <Star className={d.estrela} strokeWidth={1.75} style={{ color: AMBAR, fill: AMBAR }} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-sidebar-foreground">Favoritos</span>
            {!vazio && (
              <span className="min-w-[14px] text-right text-[11px] tabular-nums text-sidebar-muted">{fav.itens.length}</span>
            )}
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-sidebar-muted transition-transform duration-200 motion-reduce:transition-none",
                favAberto && "rotate-180",
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
          <Acordeao aberto={favAberto}>
            <div className={cn("border-l pl-2", d.guia)} style={{ borderColor: LINHA }}>
              {fav.itens.map((it) => (
                <LinhaItem
                  d={d}
                  key={it.href}
                  item={it}
                  pathname={pathname}
                  irmaos={fav.itens}
                  estrela={{ fixado: true, onClick: () => fav.alternar(it.href) }}
                />
              ))}
              {vazio && (
                <p className="px-2.5 py-1.5 text-xs leading-snug text-sidebar-muted">
                  Passe o mouse numa tela e clique na estrela para fixá-la aqui.
                </p>
              )}
            </div>
          </Acordeao>
        </div>

        <div className={cn("mx-2 h-px", d.div)} style={{ background: LINHA }} />
        <div className={d.pilha}>{principais.map(secao)}</div>
        {(ajustes.length > 0 || soltos.length > 0) && (
          <div className={cn("mx-2 h-px", d.div)} style={{ background: LINHA }} />
        )}
        <div className={d.pilha}>
          {soltos.map(({ item, Icon }) => (
            <LinhaItem key={item.href} item={item} Icon={Icon} pathname={pathname} irmaos={[item]} topo d={d} />
          ))}
          {ajustes.map(secaoDeAjuste)}
        </div>
      </div>
    </div>
  );
}

/** Abre/fecha com altura animada (grid 0fr↔1fr). Fechado sai da ordem de foco. */
function Acordeao({ aberto, children }: { aberto: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (aberto) el.removeAttribute("inert");
    else el.setAttribute("inert", "");
  }, [aberto]);
  return (
    <div
      ref={ref}
      className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none"
      style={{ gridTemplateRows: aberto ? "1fr" : "0fr" }}
    >
      <div className={cn("min-h-0 overflow-hidden transition-opacity duration-150", aberto ? "opacity-100" : "opacity-0")}>
        {children}
      </div>
    </div>
  );
}

function SecaoAcordeao({
  d, grupo, fixa = false, aberta: abertaProp = false, ativa, onToggle, fav, pathname,
}: {
  d: Dens;
  grupo: NavGroup;
  /** Sempre aberta: cabeçalho sem botão nem seta. */
  fixa?: boolean;
  aberta?: boolean;
  ativa: boolean;
  onToggle?: () => void;
  fav: FavoritosMenu;
  pathname: string;
}) {
  const { Icon, tom } = visualDaSecao(grupo.title, grupo.items[0]?.icon);
  const [bg, fg] = (useContext(BarraClaraCtx) ? TONS_SECAO_CLARA : TONS_SECAO)[tom];
  const aberta = fixa || abertaProp;
  const miolo = (
    <>
      <span className={cn("grid shrink-0 place-items-center", d.tile)} style={{ background: bg, color: fg }}>
        <Icon className={d.icone} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-sidebar-foreground">{grupo.title}</span>
      {ativa && !aberta && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sidebar-foreground" title="Você está aqui" />
      )}
      <span className="min-w-[14px] text-right text-[11px] tabular-nums text-sidebar-muted">{contarTelas(grupo.items)}</span>
    </>
  );
  return (
    <div>
      {fixa ? (
        // Seção sempre aberta: só o título (com o azulejo e o contador).
        <div data-secao-fixa="" className={cn("flex w-full items-center gap-2.5 px-2 pr-8", d.linha)}>
          {miolo}
        </div>
      ) : (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={aberta}
          className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 text-left", d.linha, HOV)}
        >
          {miolo}
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-sidebar-muted transition-transform duration-200 motion-reduce:transition-none",
              aberta && "rotate-180",
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      )}
      <Acordeao aberto={aberta}>
        <div className={cn("border-l pl-2", d.guia)} style={{ borderColor: LINHA }}>
          {grupo.items.map((it) =>
            it.children?.length ? (
              <Subgrupo key={it.label} item={it} d={d} fav={fav} pathname={pathname} />
            ) : (
              <LinhaItem
                d={d}
                key={it.href}
                item={it}
                pathname={pathname}
                irmaos={grupo.items}
                estrela={{ fixado: fav.ehFav(it.href), onClick: () => fav.alternar(it.href) }}
              />
            ),
          )}
        </div>
      </Acordeao>
    </div>
  );
}

/** Subgrupo dentro de uma área (Frota pública, Transporte regulado): abre sozinho com um filho ativo. */
function Subgrupo({ item, d, fav, pathname }: { item: NavItem; d: Dens; fav: FavoritosMenu; pathname: string }) {
  const filhos = item.children ?? [];
  const temAtivo = filhos.some((c) => isPathActive(c.href, pathname));
  const [aberto, setAberto] = useState(temAtivo);
  useEffect(() => {
    if (temAtivo) setAberto(true);
  }, [temAtivo]);
  const Icon = item.icon;
  return (
    <div>
      <button
        type="button"
        onClick={() => setAberto(!aberto)}
        aria-expanded={aberto}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg text-left",
          d.item,
          HOV,
          temAtivo ? "text-sidebar-foreground" : "text-sidebar-foreground/[.82]",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-sidebar-muted transition-transform duration-200 motion-reduce:transition-none",
            aberto && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>
      <Acordeao aberto={aberto}>
        <div className="ml-[17px] border-l pl-2" style={{ borderColor: LINHA }}>
          {filhos.map((c) => (
            <LinhaItem
              d={d}
              key={c.href}
              item={c}
              pathname={pathname}
              irmaos={filhos}
              estrela={{ fixado: fav.ehFav(c.href), onClick: () => fav.alternar(c.href) }}
            />
          ))}
        </div>
      </Acordeao>
    </div>
  );
}

// ── Linha de tela (link + estrela) ─────────────────────────────────────────

function LinhaItem({
  item, Icon, pathname, irmaos, estrela, topo, d = DENS.normal,
}: {
  item: NavItem;
  Icon?: IconeMenu;
  pathname: string;
  irmaos: NavItem[];
  estrela?: { fixado: boolean; onClick: () => void };
  /** Linha de 1º nível (Início, Cadastros): ícone no mesmo slot das seções. */
  topo?: boolean;
  d?: Dens;
}) {
  const Ico: IconeMenu = Icon ?? item.icon;
  const ativo = filhoAtivo(item, irmaos, pathname);
  return (
    <div className="group/linha relative flex items-center rounded-lg">
      <Link
        href={item.href}
        aria-current={ativo ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          topo ? d.topo : d.item,
          HOV,
          estrela && "pr-8",
          // No Automático o realce da tela atual é quase só o negrito (como no IAnalisys).
          ativo
            ? "bg-sidebar-foreground/[.16] font-semibold text-sidebar-foreground [[data-menu-modo=automatico]_&]:bg-sidebar-foreground/[.05]"
            : "text-sidebar-foreground/[.82]",
        )}
      >
        {topo ? (
          <span className={cn("grid shrink-0 place-items-center", d.topoSlot)}>
            <Ico className={d.topoIco} strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : (
          <Ico className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
      </Link>
      {estrela && (
        <button
          type="button"
          onClick={estrela.onClick}
          aria-label={`${estrela.fixado ? "Desafixar" : "Fixar"} ${item.label}`}
          aria-pressed={estrela.fixado}
          title={estrela.fixado ? "Tirar dos favoritos" : "Fixar nos favoritos"}
          className={cn(
            "absolute right-1 grid h-6 w-6 place-items-center rounded-md transition-opacity focus-visible:opacity-100",
            estrela.fixado ? "opacity-100" : "text-sidebar-muted opacity-0 group-hover/linha:opacity-100",
          )}
          style={estrela.fixado ? { color: AMBAR } : undefined}
        >
          <EstrelaMenu fixado={estrela.fixado} />
        </button>
      )}
    </div>
  );
}

// ── Trilha de ícones (Recolhido, e a cápsula do Automático) ─────────────────

function Trilha({
  home, principais, ajustes, soltos, secaoAtiva, fav, pathname, onExpandir, flutuante = false, vidro,
}: {
  home: NavItem | null;
  principais: NavGroup[];
  ajustes: NavGroup[];
  soltos: ItemTopo[];
  secaoAtiva: string | null;
  fav: FavoritosMenu;
  pathname: string;
  /** Sem ele (Automático, tablet) o botão de expandir some. */
  onExpandir?: () => void;
  flutuante?: boolean;
  vidro: boolean;
}) {
  const tons = useContext(BarraClaraCtx) ? TONS_SECAO_CLARA : TONS_SECAO;
  const sep = <div className="my-1.5 h-px w-7 shrink-0" style={{ background: LINHA }} />;
  const bloco = (g: NavGroup) => {
    const { Icon, tom } = visualDaSecao(g.title, g.items[0]?.icon);
    const [bg, fg] = tons[tom];
    const ativa = secaoAtiva === g.title;
    const n = contarTelas(g.items);
    return (
      <Voo
        key={g.title}
        rotulo={g.title}
        titulo={g.title}
        subtitulo={n === 1 ? "1 tela" : `${n} telas`}
        vidro={vidro}
        pathname={pathname}
        botao={
          <span className="relative grid h-10 w-10 place-items-center rounded-[10px]">
            {ativa && <span className="absolute -left-[14px] bottom-2.5 top-2.5 w-[3px] rounded bg-sidebar-foreground" />}
            <span className="grid h-[30px] w-[30px] place-items-center rounded-lg" style={{ background: bg, color: fg }}>
              <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
          </span>
        }
      >
        {g.items.map((it) =>
          it.children?.length ? (
            <div key={it.label} className="pt-1">
              <div className="px-2 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-[.06em] text-foreground-subtle">
                {it.label}
              </div>
              {it.children.map((c) => (
                <LinhaVoo key={c.href} item={c} irmaos={it.children!} fav={fav} pathname={pathname} />
              ))}
            </div>
          ) : (
            <LinhaVoo key={it.href} item={it} irmaos={g.items} fav={fav} pathname={pathname} />
          ),
        )}
      </Voo>
    );
  };
  const linkTopo = (item: NavItem, Icon: IconeMenu) => {
    const ativo = isPathActive(item.href, pathname);
    return (
      <Link
        key={item.href}
        href={item.href}
        title={item.label}
        aria-label={item.label}
        aria-current={ativo ? "page" : undefined}
        className={cn(
          "grid h-9 w-10 shrink-0 place-items-center rounded-[9px]",
          HOV,
          ativo ? "bg-sidebar-foreground/[.16] text-sidebar-foreground" : "text-sidebar-foreground/[.82]",
        )}
      >
        <Icon className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />
      </Link>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-1 pb-3 pt-3.5">
      {onExpandir && (
        <button
          type="button"
          onClick={onExpandir}
          title="Expandir menu  ["
          aria-label="Expandir menu"
          className={cn("grid h-9 w-10 shrink-0 place-items-center rounded-[9px] text-sidebar-muted", HOV)}
        >
          <PanelLeftOpen className="h-[17px] w-[17px]" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {home && linkTopo(home, Home)}
      <Voo
        rotulo="Favoritos"
        titulo="Favoritos"
        vidro={vidro}
        pathname={pathname}
        botao={
          <span className="grid h-9 w-10 place-items-center rounded-[9px]" style={{ color: AMBAR }}>
            <Star className="h-[17px] w-[17px]" strokeWidth={1.75} style={{ fill: AMBAR }} aria-hidden="true" />
          </span>
        }
      >
        {fav.itens.map((it) => (
          <LinhaVoo key={it.href} item={it} irmaos={fav.itens} fav={fav} pathname={pathname} />
        ))}
        {fav.itens.length === 0 && (
          <p className="px-2 py-1 text-xs leading-snug text-foreground-muted">
            Nenhum favorito ainda. Abra uma seção e clique na estrela de uma tela.
          </p>
        )}
      </Voo>
      {sep}
      <div
        data-rolagem=""
        className={cn(
          "flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto",
          flutuante ? cn("py-1.5", ROLAGEM_SUAVE) : "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        )}
      >
        {principais.map(bloco)}
        {(ajustes.length > 0 || soltos.length > 0) && sep}
        {soltos.map(({ item, Icon }) => linkTopo(item, Icon))}
        {ajustes.map(bloco)}
      </div>
    </div>
  );
}

// Um painel da trilha aberto por vez: cada um espera 140 ms para fechar (dá
// tempo de levar o mouse até ele), e passando rápido pelos ícones os painéis
// se empilhavam. Abrir um fecha o anterior na hora.
let fecharVooAberto: (() => void) | null = null;

/** Ícone da trilha + painel que voa ao lado no hover/foco. O painel é `fixed`
 *  (posicionado pelo retângulo do botão) para escapar do overflow da trilha. */
function Voo({
  rotulo, titulo, subtitulo, botao, vidro, pathname, children,
}: {
  rotulo: string;
  titulo: string;
  subtitulo?: string;
  botao: ReactNode;
  /** Menu no vidro: o painel também fica translúcido. */
  vidro: boolean;
  pathname: string;
  children: ReactNode;
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const fecharJa = useRef(() => {
    window.clearTimeout(timer.current);
    setPos(null);
  }).current;
  const abrir = () => {
    window.clearTimeout(timer.current);
    if (fecharVooAberto && fecharVooAberto !== fecharJa) fecharVooAberto();
    fecharVooAberto = fecharJa;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: Math.min(Math.max(8, r.top - 8), window.innerHeight - 160), left: r.right + 10 });
  };
  const fechar = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPos(null), 140);
  };
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (fecharVooAberto === fecharJa) fecharVooAberto = null;
    },
    [fecharJa],
  );
  // Navegou por um link do painel: fecha.
  useEffect(() => {
    setPos(null);
  }, [pathname]);
  return (
    <div
      ref={ref}
      className="shrink-0"
      onMouseEnter={abrir}
      onMouseLeave={fechar}
      onFocus={abrir}
      onBlur={fechar}
      onKeyDown={(e) => {
        if (e.key === "Escape") setPos(null);
      }}
    >
      <button
        type="button"
        aria-label={rotulo}
        aria-expanded={!!pos}
        onClick={abrir}
        className={cn("block rounded-[10px]", HOV)}
      >
        {botao}
      </button>
      {pos &&
        createPortal(
          <div
            onMouseEnter={abrir}
            onMouseLeave={fechar}
            className="fixed z-popover max-h-[calc(100dvh-16px)] w-[260px] animate-fade-in overflow-y-auto rounded-xl border border-border bg-surface-1 p-2.5 text-foreground shadow-[0_14px_36px_rgba(15,23,42,.18)] motion-reduce:animate-none"
            style={{ top: pos.top, left: pos.left, ...(vidro ? VIDRO_CLARO : {}) }}
          >
            <div className="px-2 pb-2 pt-0.5">
              <div className="text-[13.5px] font-semibold">{titulo}</div>
              {subtitulo && <div className="mt-0.5 text-[11.5px] text-foreground-muted">{subtitulo}</div>}
            </div>
            {/* Links de navegação, não menu de ações — sem role=menu. */}
            <nav aria-label={titulo}>{children}</nav>
          </div>,
          document.body,
        )}
    </div>
  );
}

function LinhaVoo({ item, irmaos, fav, pathname }: { item: NavItem; irmaos: NavItem[]; fav: FavoritosMenu; pathname: string }) {
  const fixado = fav.ehFav(item.href);
  const ativo = filhoAtivo(item, irmaos, pathname);
  const Icon = item.icon;
  return (
    <div className="group/voo relative flex items-center rounded-lg hover:bg-muted">
      <Link
        href={item.href}
        aria-current={ativo ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 pr-8 text-[13px]",
          ativo && "bg-brand/10 font-semibold text-brand",
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{item.label}</span>
      </Link>
      <button
        type="button"
        onClick={() => fav.alternar(item.href)}
        aria-label={`${fixado ? "Desafixar" : "Fixar"} ${item.label}`}
        aria-pressed={fixado}
        className={cn(
          "absolute right-1 grid h-6 w-6 place-items-center rounded-md transition-opacity focus-visible:opacity-100",
          fixado ? "text-warning opacity-100" : "text-foreground-subtle opacity-0 group-hover/voo:opacity-100",
        )}
      >
        <EstrelaMenu fixado={fixado} />
      </button>
    </div>
  );
}
