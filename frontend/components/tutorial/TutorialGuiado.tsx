"use client";

import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/react-dom";
import { CircleHelp } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { TUTORIAL_INICIAL, tutorialDaRota, type Passo, type Tutorial } from "@/lib/tutoriais";

/*
 * SI-112 — tutorial guiado: escurece a tela, acende o pedaço de que o passo
 * fala e explica num balão ao lado. Serve ao tutorial inicial (abre sozinho na
 * primeira entrada) e ao de cada tela ("Como usar esta tela"). Os textos moram
 * em `lib/tutoriais`; a tela só marca os pedaços com `data-tutorial="nome"`.
 */

/** O pedaço visível marcado com esse nome. Há nomes repetidos de propósito (o
 * menu é a barra no desktop e o hambúrguer no celular): vale o que aparece. */
function achar(nome: string): HTMLElement | null {
  const todos = document.querySelectorAll<HTMLElement>(`[data-tutorial="${nome}"]`);
  return (
    Array.from(todos).find((el) => {
      const r = el.getBoundingClientRect();
      // A gaveta do menu fechada tem tamanho, mas está fora da janela.
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth;
    }) ?? null
  );
}

/** Somem quando a lista está vazia, que é como a tela está para quem começa. */
const DA_LISTA = ["lista", "acoes-da-linha"];

/** Passo sobre algo que não está na tela (sem permissão, por exemplo) é pulado;
 * o que fala da lista é explicado mesmo assim, com o balão no centro. */
const disponivel = (p: Passo) => !p.alvo || DA_LISTA.includes(p.alvo) || achar(p.alvo) !== null;

interface TutorialCtx {
  /** O tutorial da tela atual, se ela tiver um. */
  daTela: Tutorial | null;
  abrir: (t: Tutorial) => void;
}

const TutorialContext = createContext<TutorialCtx | null>(null);

/** `null` fora do shell autenticado. */
export function useTutorial(): TutorialCtx | null {
  return useContext(TutorialContext);
}

export function TutorialProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, marcarTutorialVisto } = useAuth();
  const [aberto, setAberto] = useState<Tutorial | null>(null);

  // Só no Início: quem entrou por um link direto (um processo para assinar)
  // vê a tela que pediu, e o tutorial espera a primeira ida ao Início.
  const primeiraEntrada =
    !!user && !user.tutorial_visto && !user.must_change_password && pathname === TUTORIAL_INICIAL.rota;
  useEffect(() => {
    setAberto(primeiraEntrada ? TUTORIAL_INICIAL : null);
  }, [pathname, primeiraEntrada]);

  const fechar = useCallback(() => {
    setAberto(null);
    if (aberto === TUTORIAL_INICIAL && user && !user.tutorial_visto) marcarTutorialVisto();
  }, [aberto, user, marcarTutorialVisto]);

  const ctx = useMemo(() => ({ daTela: tutorialDaRota(pathname), abrir: setAberto }), [pathname]);
  return (
    <TutorialContext.Provider value={ctx}>
      {children}
      {aberto && <TutorialGuiado key={aberto.rota} tutorial={aberto} onFechar={fechar} />}
    </TutorialContext.Provider>
  );
}

/** "Como usar esta tela" — some nas telas sem tutorial. */
export function BotaoTutorial() {
  const tutorial = useTutorial();
  const daTela = tutorial?.daTela;
  if (!daTela) return null;
  return (
    <Button variant="ghost" size="sm" onClick={() => tutorial.abrir(daTela)} aria-haspopup="dialog">
      <CircleHelp className="h-4 w-4" aria-hidden="true" />
      Como usar esta tela
    </Button>
  );
}

const FOLGA = 6;

export function TutorialGuiado({ tutorial, onFechar }: { tutorial: Tutorial; onFechar: () => void }) {
  const { passos } = tutorial;
  const [atual, setAtual] = useState(() => Math.max(0, passos.findIndex(disponivel)));
  const balaoRef = useRef<HTMLDivElement>(null);
  const avancarRef = useRef<HTMLButtonElement>(null);
  // Onde acender e onde pôr o balão; nulo = passo sem alvo, balão no centro.
  const [luz, setLuz] = useState<DOMRect | null>(null);
  const [posicao, setPosicao] = useState<{ x: number; y: number } | null>(null);
  const tituloId = useId();
  const textoId = useId();

  const passo = passos[atual];
  const visiveis = passos.filter((p) => p === passo || disponivel(p));
  const ordem = visiveis.indexOf(passo);
  const ultimo = ordem === visiveis.length - 1;

  function avancar() {
    const i = passos.findIndex((p, j) => j > atual && disponivel(p));
    if (i < 0) onFechar();
    else setAtual(i);
  }
  function voltar() {
    const i = passos.findLastIndex((p, j) => j < atual && disponivel(p));
    if (i >= 0) setAtual(i);
  }

  // O foco volta para quem abriu. Antes do efeito que o leva ao balão, senão
  // "quem abriu" seria o próprio botão do balão.
  useEffect(() => {
    const anterior = document.activeElement;
    return () => {
      if (anterior instanceof HTMLElement && anterior.isConnected) anterior.focus();
    };
  }, []);

  // Leva o alvo à vista e acompanha rolagem, redimensionamento e conteúdo que chega.
  useEffect(() => {
    avancarRef.current?.focus();
    const alvo = passo.alvo ? achar(passo.alvo) : null;
    const balao = balaoRef.current;
    if (!alvo || !balao) {
      setLuz(null);
      setPosicao(null);
      return;
    }
    alvo.scrollIntoView?.({ block: alvo.offsetHeight > window.innerHeight * 0.6 ? "start" : "center" });
    let vivo = true;
    const parar = autoUpdate(alvo, balao, () => {
      setLuz(alvo.isConnected ? alvo.getBoundingClientRect() : null);
      void computePosition(alvo, balao, {
        strategy: "fixed",
        placement: "bottom",
        // `crossAxis`: alvo maior que a janela (uma lista) não empurra o balão
        // para fora dela; ele fica por cima do alvo.
        middleware: [
          offset(FOLGA + 10),
          flip({ padding: 12, fallbackPlacements: ["top", "right", "left"] }),
          shift({ padding: 12, crossAxis: true }),
        ],
      }).then(({ x, y }) => {
        if (vivo) setPosicao(alvo.isConnected ? { x, y } : null);
      });
    });
    return () => {
      vivo = false;
      parar();
    };
  }, [passo]);

  function aoTeclar(e: React.KeyboardEvent) {
    // Os atalhos da tela (Ctrl+K, os do balcão) não valem por trás do tutorial.
    e.stopPropagation();
    if (e.key === "Escape") onFechar();
    else if (e.key === "ArrowRight") avancar();
    else if (e.key === "ArrowLeft") voltar();
    else if (e.key === "Tab") {
      const botoes = Array.from(balaoRef.current?.querySelectorAll("button") ?? []);
      const i = botoes.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      botoes[(i + (e.shiftKey ? -1 : 1) + botoes.length) % botoes.length]?.focus();
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-modal"
      onKeyDown={aoTeclar}
      // Clique fora não fecha nem tira o foco do balão: quem tem pouca prática
      // clica no que está aceso, e o tutorial sumiria sem explicação.
      onMouseDown={(e) => {
        if (!balaoRef.current?.contains(e.target as Node)) e.preventDefault();
      }}
    >
      {luz ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-lg ring-2 ring-white transition-[top,left,width,height] duration-base motion-reduce:transition-none"
          style={{
            top: luz.top - FOLGA,
            left: luz.left - FOLGA,
            width: luz.width + FOLGA * 2,
            height: luz.height + FOLGA * 2,
            // A sombra enorme escurece tudo MENOS o alvo.
            boxShadow: "0 0 0 200vmax rgb(0 0 0 / 0.6)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-black/60" />
      )}
      <div
        ref={balaoRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={textoId}
        className={
          "fixed w-[min(24rem,calc(100vw-1.5rem))] rounded-dialog border border-border bg-card p-5 text-card-foreground shadow-dialog " +
          (posicao ? "" : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2")
        }
        style={posicao ? { left: posicao.x, top: posicao.y } : undefined}
      >
        <div aria-live="polite">
          <p className="text-xs font-medium text-foreground-muted">
            {tutorial.titulo} · passo {ordem + 1} de {visiveis.length}
          </p>
          <h2 id={tituloId} className="mt-1 font-display text-lg font-semibold text-titulo">
            {passo.titulo}
          </h2>
          <p id={textoId} className="mt-2 text-base leading-relaxed text-foreground">
            {passo.texto}
          </p>
        </div>
        <div className="mt-5 flex items-center justify-between gap-2">
          {ultimo ? (
            <span />
          ) : (
            <Button variant="ghost" size="sm" onClick={onFechar}>
              Pular
            </Button>
          )}
          <div className="flex gap-2">
            {ordem > 0 && (
              <Button variant="secondary" size="sm" onClick={voltar}>
                Voltar
              </Button>
            )}
            <Button ref={avancarRef} size="sm" onClick={avancar}>
              {ultimo ? "Entendi" : "Próximo"}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
