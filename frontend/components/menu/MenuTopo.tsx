"use client";

import { ChevronDown, Home, MoreHorizontal, SlidersHorizontal, Star } from "lucide-react";
import Link from "next/link";
import {
  type CSSProperties,
  type ReactNode,
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { EstrelaMenu } from "@/components/menu/EstrelaMenu";
import {
  estiloAcrilico,
  useBarraClara,
  useSemTransparencia,
  useTemaEscuro,
  VIDRO_CLARO,
} from "@/lib/menu-acrilico";
import { usePreferenciasMenu } from "@/lib/menu-preferencias";
import type { NavGroup, NavItem } from "@/lib/menus";
import type { FavoritosMenu } from "@/lib/menus/favoritos";
import { contarTelas, filhoAtivo, itemMatchesPath, type ItemTopo, useNavegacaoDoMenu } from "@/lib/menus/navegacao";
import { AMBAR, TONS_SECAO, TONS_SECAO_CLARA, visualDaSecao } from "@/lib/menus/visual-secao";
import { cn } from "@/lib/utils";

/*
 * Menu no topo — a `MenuBar` do IAnalisys (dezembro de 2026) trazida para o
 * Aprimora: Meu perfil › Aparência › "Menu no topo". Uma barra sob o
 * cabeçalho, com:
 *   - à esquerda a aba FAVORITOS (Início + as telas fixadas, a mesma memória
 *     da barra lateral);
 *   - uma ABA por seção principal (Atendimento, Financeiro, Mobilidade), cada
 *     uma com um painel: azulejo da seção, "N telas", as telas em 1 ou 2
 *     colunas e a estrela de fixar;
 *   - o que não cabe na largura vai para a aba "Mais";
 *   - à direita, "Configurar": a Administração e as entradas soltas
 *     (Cadastros e configuração, Plataforma), juntas.
 * Um painel aberto por vez: o mouse abre com 110 ms (anti-tremido) e, com
 * outro já aberto, troca na hora; sair fecha em 160 ms; clique alterna; ESC,
 * clique fora e troca de rota fecham. Só desktop (`hidden md:flex`): no
 * celular o menu é a gaveta da barra lateral.
 *
 * O conteúdo vem de `useNavegacaoDoMenu`, o mesmo da barra lateral.
 */

const MAX_ABAS = 7;
/** Largura reservada para a aba "Mais" quando ela precisa aparecer. */
const RESERVA_MAIS = 104;
const ABRIR_MS = 110;
const FECHAR_MS = 160;

const CSS = `
@keyframes mtDrop{from{opacity:0;transform:translateY(-8px) scale(.98)}}
@keyframes mtIn{from{opacity:0;transform:translateY(-3px)}}
.mt-painel{animation:mtDrop .24s cubic-bezier(.2,.8,.2,1) both;text-shadow:none}
.mt-linha{animation:mtIn .26s ease both;animation-delay:calc(var(--i,0)*14ms)}
.mt-linha:hover .mt-pino,.mt-pino:focus-visible{opacity:1}
@media (prefers-reduced-motion:reduce){.mt-painel,.mt-linha{animation:none}}
`;

/** Barra no vidro: os painéis também ficam foscos (portal, ver `Aba`). */
const VidroCtx = createContext(false);

interface MenuTopoProps {
  modulo: string | null;
  /** Gruda no alto do conteúdo ao rolar (padrão) ou rola com a página. */
  fixo: boolean;
  className?: string;
}

export function MenuTopo({ modulo, fixo, className }: MenuTopoProps) {
  const { home, principais, ajustes, soltos, fav, pathname } = useNavegacaoDoMenu(modulo);
  const prefs = usePreferenciasMenu();
  const semTransparencia = useSemTransparencia();
  const barraClara = useBarraClara();
  const escuro = useTemaEscuro();
  const tonsBarra = barraClara ? TONS_SECAO_CLARA : TONS_SECAO;
  // O painel é a superfície do tema: clara no claro, escura no escuro.
  const tonsPainel = escuro ? TONS_SECAO : TONS_SECAO_CLARA;

  // ── Um painel aberto por vez ──────────────────────────────────────────
  const [aberto, setAbertoState] = useState<string | null>(null);
  const abertoRef = useRef<string | null>(null);
  const setAberto = useCallback((v: string | null) => {
    abertoRef.current = v;
    setAbertoState(v);
  }, []);
  const timer = useRef<number | null>(null);
  const limpar = () => {
    if (timer.current) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const entrar = (id: string) => {
    limpar();
    timer.current = window.setTimeout(() => setAberto(id), abertoRef.current ? 0 : ABRIR_MS);
  };
  const sair = () => {
    limpar();
    timer.current = window.setTimeout(() => setAberto(null), FECHAR_MS);
  };
  const alternarAba = (id: string) => {
    limpar();
    setAberto(abertoRef.current === id ? null : id);
  };
  const fechar = useCallback(() => {
    limpar();
    setAberto(null);
  }, [setAberto]);
  useEffect(() => () => limpar(), []);

  const navRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!aberto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    const onDoc = (e: MouseEvent) => {
      const alvo = e.target as Node;
      // O painel no vidro mora num portal (fora da <nav>): clicar nele não é "fora".
      const noPainel = alvo instanceof Element && !!alvo.closest(".mt-painel");
      if (navRef.current && !navRef.current.contains(alvo) && !noPainel) fechar();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, [aberto, fechar]);
  useEffect(() => {
    fechar();
  }, [pathname, fechar]);

  // ── Quantas abas cabem ────────────────────────────────────────────────
  // Mede as abas numa fileira invisível e compara com a largura livre da
  // barra (descontando Favoritos, o fio e Configurar). Teto fixo por cima.
  const [cabem, setCabem] = useState(MAX_ABAS);
  const medidaRef = useRef<HTMLDivElement | null>(null);
  const chaveAbas = principais.map((s) => s.title).join("|");
  useLayoutEffect(() => {
    const nav = navRef.current;
    const med = medidaRef.current;
    if (!nav || !med) return;
    const calcular = () => {
      const larguras = Array.from(med.children).map((el) => (el as HTMLElement).offsetWidth + 2);
      const cs = window.getComputedStyle(nav);
      const fixos = Array.from(nav.querySelectorAll<HTMLElement>("[data-mt-fixo]")).reduce(
        (a, el) => a + el.offsetWidth + 2,
        0,
      );
      const livre =
        nav.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) - fixos;
      // jsdom / ainda sem layout: não corta nada além do teto.
      if (livre <= 0 || larguras.every((w) => w <= 2)) {
        setCabem(MAX_ABAS);
        return;
      }
      const total = larguras.reduce((a, w) => a + w, 0);
      if (total <= livre && larguras.length <= MAX_ABAS) {
        setCabem(larguras.length);
        return;
      }
      let soma = 0;
      let n = 0;
      while (n < larguras.length && soma + larguras[n] <= livre - RESERVA_MAIS) {
        soma += larguras[n];
        n += 1;
      }
      setCabem(Math.max(1, Math.min(n, MAX_ABAS)));
    };
    calcular();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(calcular);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [chaveAbas, ajustes.length, soltos.length]);

  const mostradas = principais.slice(0, cabem);
  const escondidas = principais.slice(cabem);
  const secaoAtiva = (g: NavGroup) => g.items.some((it) => itemMatchesPath(it, pathname));
  const colsMais = Math.min(escondidas.length, 3);
  const temConfig = ajustes.length > 0 || soltos.length > 0;
  const configAtivo = ajustes.some(secaoAtiva) || soltos.some((s) => itemMatchesPath(s.item, pathname));

  // Vidro: numa CAMADA atrás do conteúdo, não na <nav> — um backdrop-filter
  // na <nav> faria dela a raiz do vidro e os painéis (filhos dela) só
  // desfocariam a própria barra. Sem o borderColor: a barra usa só o fio de baixo.
  const vidroEstilo = prefs.acrilico > 0 && !semTransparencia ? estiloAcrilico(prefs.acrilico, { barraClara }) : null;
  const camadaVidro: CSSProperties | null = vidroEstilo
    ? (({ borderColor: _b, textShadow: _t, ...resto }) => resto)(vidroEstilo)
    : null;

  const ctl = (id: string) => ({
    aberto: aberto === id,
    onEnter: () => entrar(id),
    onLeave: sair,
    onToggle: () => alternarAba(id),
  });

  const favs = fav.itens.filter((it) => !home || it.href !== home.href);

  return (
    <nav
      ref={navRef}
      aria-label="Navegação principal"
      data-menu-topo=""
      data-vidro={vidroEstilo ? "" : undefined}
      style={vidroEstilo ? { textShadow: vidroEstilo.textShadow } : undefined}
      className={cn(
        "relative hidden min-h-12 items-center gap-0.5 border-b border-sidebar-border px-3 py-1 text-sidebar-foreground md:flex",
        !vidroEstilo && "bg-sidebar",
        fixo ? "sticky top-0 z-sticky" : "z-dropdown",
        className,
      )}
    >
      <style>{CSS}</style>
      <VidroCtx.Provider value={!!vidroEstilo}>
        {camadaVidro && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={camadaVidro} />
        )}

        {/* Fileira invisível só para medir a largura de cada aba. */}
        <div ref={medidaRef} aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 flex h-0">
          {principais.map((g) => (
            <span key={g.title} className={cn(ABA_CLS, "font-semibold")}>
              <span className="h-6 w-6 shrink-0" />
              <span>{g.title}</span>
              <span className="h-3.5 w-3.5 shrink-0" />
            </span>
          ))}
        </div>

        {/* Favoritos */}
        <Aba
          {...ctl("fav")}
          fixo
          rotulo="Favoritos"
          semSeta
          icone={<Star className="h-[17px] w-[17px] shrink-0" style={{ color: AMBAR, fill: AMBAR }} aria-hidden="true" />}
          painel={{ largura: 300, direita: false }}
        >
          <div className="px-1.5 pb-2 text-sm font-semibold">Favoritos</div>
          {home && (
            <Linha item={home} Icon={Home} i={0} pathname={pathname} irmaos={[home]} onNavegar={fechar} />
          )}
          {favs.map((it, idx) => (
            <Linha
              key={it.href}
              item={it}
              i={idx + 1}
              pathname={pathname}
              irmaos={favs}
              secao={it.secao}
              fav={fav}
              onNavegar={fechar}
            />
          ))}
          {favs.length === 0 && (
            <p className="px-2 py-1.5 text-[12.5px] leading-snug text-foreground-muted">
              Nenhum favorito ainda. Abra uma seção e clique na estrela de uma tela.
            </p>
          )}
        </Aba>

        <span data-mt-fixo="" className="mx-1.5 h-[22px] w-px shrink-0 bg-sidebar-foreground/20" aria-hidden="true" />

        {/* Uma aba por seção */}
        {mostradas.map((g, idx) => {
          const { Icon, tom } = visualDaSecao(g.title, g.items[0]?.icon);
          const [bgBarra, fgBarra] = tonsBarra[tom];
          const [bgPainel, fgPainel] = tonsPainel[tom];
          const n = contarTelas(g.items);
          const duas = n > 6;
          return (
            <Aba
              key={g.title}
              {...ctl(`sec:${g.title}`)}
              rotulo={g.title}
              ativo={secaoAtiva(g)}
              icone={
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px]"
                  style={{ backgroundColor: bgBarra, color: fgBarra }}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                </span>
              }
              painel={{ largura: duas ? 560 : 300, direita: idx >= Math.ceil(mostradas.length / 2) }}
            >
              <div className="mb-1.5 flex items-center gap-3 border-b border-border px-1.5 pb-3">
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
                  style={{ backgroundColor: bgPainel, color: fgPainel }}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{g.title}</span>
                <span className="whitespace-nowrap text-[11.5px] text-foreground-muted">
                  {n} {n === 1 ? "tela" : "telas"}
                </span>
              </div>
              <div className={duas ? "grid grid-cols-2 gap-x-2.5 gap-y-px" : "grid grid-cols-1 gap-y-px"}>
                <Lista itens={g.items} pathname={pathname} fav={fav} onNavegar={fechar} />
              </div>
              <div className="mt-2.5 border-t border-border px-2 pt-2.5 text-[11.5px] text-foreground-muted">
                Passe o mouse numa tela e clique na estrela para fixá-la nos favoritos.
              </div>
            </Aba>
          );
        })}

        {/* Mais: as seções que não couberam */}
        {escondidas.length > 0 && (
          <Aba
            {...ctl("mais")}
            rotulo="Mais"
            ativo={escondidas.some(secaoAtiva)}
            icone={<MoreHorizontal className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />}
            extra={
              <span className="rounded-full bg-sidebar-foreground/15 px-1.5 py-px text-[11px]" aria-label={`${escondidas.length} seções`}>
                {escondidas.length}
              </span>
            }
            painel={{ largura: colsMais * 250, direita: true }}
          >
            <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${colsMais}, minmax(0, 1fr))` }}>
              {escondidas.map((g) => {
                const { Icon, tom } = visualDaSecao(g.title, g.items[0]?.icon);
                const [bg, fg] = tonsPainel[tom];
                return (
                  <div key={g.title} className="min-w-0">
                    <div className="flex items-center gap-2 px-2 pb-2 font-semibold">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[7px]" style={{ backgroundColor: bg, color: fg }}>
                        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <span className="truncate">{g.title}</span>
                    </div>
                    <Lista itens={g.items} pathname={pathname} fav={fav} onNavegar={fechar} />
                  </div>
                );
              })}
            </div>
          </Aba>
        )}

        <span className="flex-1" aria-hidden="true" />

        {/* Configurar: a Administração e as entradas soltas, no canto direito */}
        {temConfig && (
          <Aba
            {...ctl("cfg")}
            fixo
            rotulo="Configurar"
            ativo={configAtivo}
            semSeta
            icone={<SlidersHorizontal className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />}
            painel={{ largura: 340, direita: true }}
          >
            <div className="px-1.5 pb-2.5">
              <div className="text-sm font-semibold">Configurar</div>
              <div className="mt-0.5 text-xs text-foreground-muted">Cadastros, usuários e parâmetros, num lugar só</div>
            </div>
            {soltos.map(({ item, Icon }: ItemTopo, idx) => (
              <Linha key={item.href} item={item} Icon={Icon} i={idx} pathname={pathname} irmaos={[item]} onNavegar={fechar} />
            ))}
            {ajustes.map((g) => (
              <Fragment key={g.title}>
                <Titulo nivel={0}>{g.title}</Titulo>
                <Lista itens={g.items} pathname={pathname} onNavegar={fechar} />
              </Fragment>
            ))}
          </Aba>
        )}
      </VidroCtx.Provider>
    </nav>
  );
}

// ── Aba + painel ──────────────────────────────────────────────────────────

const ABA_CLS = "relative inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-[9px] px-2.5 text-sm";

interface AbaProps {
  rotulo: string;
  icone: ReactNode;
  aberto: boolean;
  ativo?: boolean;
  /** Conta na largura fixa da barra (Favoritos, Configurar). */
  fixo?: boolean;
  semSeta?: boolean;
  extra?: ReactNode;
  painel: { largura: number; direita: boolean };
  onEnter: () => void;
  onLeave: () => void;
  onToggle: () => void;
  children: ReactNode;
}

function Aba({ rotulo, icone, aberto, ativo, fixo, semSeta, extra, painel, onEnter, onLeave, onToggle, children }: AbaProps) {
  const idPainel = `mt-${rotulo.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}`;
  // Barra no vidro: o painel sai da barra (portal no <body>, `fixed`) — dentro
  // de um elemento com camada própria o backdrop-filter não pegaria a página.
  const vidro = useContext(VidroCtx);
  const refAba = useRef<HTMLDivElement>(null);
  const [ancora, setAncora] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!vidro || !aberto) return;
    const medir = () => {
      if (refAba.current) setAncora(refAba.current.getBoundingClientRect());
    };
    medir();
    window.addEventListener("scroll", medir, { passive: true, capture: true });
    window.addEventListener("resize", medir);
    return () => {
      window.removeEventListener("scroll", medir, { capture: true });
      window.removeEventListener("resize", medir);
    };
  }, [vidro, aberto]);
  const classePainel =
    "mt-painel max-h-[calc(100vh-140px)] max-w-[calc(100vw-32px)] overflow-y-auto rounded-[14px] border border-border bg-surface-1 p-3.5 text-[13.5px] text-foreground shadow-[0_22px_50px_rgba(15,23,42,0.22)]";
  return (
    <div
      ref={refAba}
      className="relative"
      data-mt-fixo={fixo ? "" : undefined}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={aberto}
        aria-controls={aberto ? idPainel : undefined}
        onClick={onToggle}
        className={cn(
          ABA_CLS,
          "transition-colors hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground motion-reduce:transition-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          aberto && "bg-sidebar-foreground/10 text-sidebar-foreground",
          ativo ? "font-semibold text-sidebar-foreground" : "font-medium text-sidebar-foreground/[.85]",
        )}
      >
        {icone}
        <span>{rotulo}</span>
        {extra}
        {!semSeta && (
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 opacity-70 transition-transform duration-300 motion-reduce:transition-none",
              aberto && "rotate-180",
            )}
            aria-hidden="true"
          />
        )}
        {/* Sublinhado da seção da tela atual. */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-x-2.5 -bottom-1 h-[3px] rounded-t-[3px] bg-brand-light transition-transform duration-300 motion-reduce:transition-none",
            ativo ? "scale-x-100" : "scale-x-0",
          )}
          style={{ transitionTimingFunction: "cubic-bezier(.2,.8,.2,1)" }}
        />
      </button>

      {aberto && !vidro && (
        <div
          id={idPainel}
          role="region"
          aria-label={rotulo}
          className={cn(
            classePainel,
            "absolute top-[calc(100%+8px)] z-popover",
            painel.direita ? "right-0 origin-top-right" : "left-0 origin-top-left",
          )}
          style={{ width: painel.largura }}
        >
          {children}
        </div>
      )}
      {aberto &&
        vidro &&
        ancora &&
        createPortal(
          <div
            id={idPainel}
            role="region"
            aria-label={rotulo}
            className={cn(classePainel, "fixed z-popover", painel.direita ? "origin-top-right" : "origin-top-left")}
            style={{
              width: painel.largura,
              top: ancora.bottom + 8,
              ...(painel.direita ? { right: window.innerWidth - ancora.right } : { left: ancora.left }),
              ...VIDRO_CLARO,
            }}
            onMouseEnter={onEnter}
            onMouseLeave={onLeave}
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}

// ── Itens ─────────────────────────────────────────────────────────────────

function Titulo({ nivel, children }: { nivel: number; children: ReactNode }) {
  return (
    <div
      className={cn(
        "col-span-full text-foreground-muted",
        nivel === 0
          ? "px-2 pb-[3px] pt-2.5 text-[10.5px] font-semibold uppercase tracking-[.05em]"
          : "px-2 py-1 text-xs font-semibold",
      )}
    >
      {children}
    </div>
  );
}

/** As telas de uma seção; subgrupos (Frota pública, Transporte regulado) viram título + telas. */
function Lista({
  itens,
  pathname,
  fav,
  onNavegar,
}: {
  itens: NavItem[];
  pathname: string;
  fav?: FavoritosMenu;
  onNavegar: () => void;
}) {
  let i = 0;
  return (
    <>
      {itens.map((it) =>
        it.children?.length ? (
          <Fragment key={it.label}>
            <Titulo nivel={1}>{it.label}</Titulo>
            {it.children.map((c) => (
              <Linha
                key={c.href}
                item={c}
                i={i++}
                recuo
                pathname={pathname}
                irmaos={it.children ?? []}
                fav={fav}
                onNavegar={onNavegar}
              />
            ))}
          </Fragment>
        ) : (
          <Linha key={it.href} item={it} i={i++} pathname={pathname} irmaos={itens} fav={fav} onNavegar={onNavegar} />
        ),
      )}
    </>
  );
}

function Linha({
  item,
  Icon,
  i,
  pathname,
  irmaos,
  secao,
  fav,
  recuo,
  onNavegar,
}: {
  item: NavItem;
  Icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  i: number;
  pathname: string;
  irmaos: NavItem[];
  /** Nome da seção à direita (painel de Favoritos). */
  secao?: string;
  /** Sem ele, a linha não tem estrela (Início, Configurar). */
  fav?: FavoritosMenu;
  recuo?: boolean;
  onNavegar: () => void;
}) {
  const Ico = Icon ?? item.icon;
  const ativo = filhoAtivo(item, irmaos, pathname);
  const fixado = fav?.ehFav(item.href) ?? false;
  return (
    <div
      className={cn(
        "mt-linha group flex items-center rounded-lg transition-colors motion-reduce:transition-none",
        ativo ? "bg-brand/10 font-semibold text-brand" : "hover:bg-muted",
        recuo && "ml-2",
      )}
      style={{ "--i": Math.min(i, 24) } as CSSProperties}
    >
      <Link
        href={item.href}
        onClick={onNavegar}
        aria-current={ativo ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Ico className={cn("h-4 w-4 shrink-0", !ativo && "text-foreground-muted")} strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {secao && <span className="ml-auto shrink-0 pl-2 text-[11.5px] font-normal text-foreground-muted">{secao}</span>}
      </Link>
      {fav && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            fav.alternar(item.href);
          }}
          aria-pressed={fixado}
          aria-label={`${fixado ? "Desafixar" : "Fixar"} ${item.label}`}
          title={fixado ? "Tirar dos favoritos" : "Fixar nos favoritos"}
          className={cn(
            "mt-pino shrink-0 rounded-md p-1.5 transition-opacity motion-reduce:transition-none",
            fixado ? "text-warning opacity-100" : "text-foreground-subtle opacity-0",
          )}
        >
          <EstrelaMenu fixado={fixado} />
        </button>
      )}
    </div>
  );
}
