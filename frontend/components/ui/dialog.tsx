"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Frase curta sob o título; vira o `aria-describedby` do dialog. */
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "2xl" | "tela" | "painel" | "gaveta";
  /** Sem o topo do diálogo (título e X): o conteúdo traz o próprio, como o
   * editor de documento. O título continua nomeando o diálogo (sr-only). */
  semCabecalho?: boolean;
}

const SIZES = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
  // Editor e pré-visualização lado a lado (SI-30): duas colunas que precisam
  // de largura de verdade cada uma.
  "2xl": "max-w-[min(96rem,calc(100vw-2rem))]",
  // SI-67 — o editor de documento ocupa a tela inteira, como o Google Docs:
  // o conteúdo é quem rola (a folha), não o diálogo.
  tela: "flex h-[100dvh] max-w-none flex-col",
  // SI-92 — painel com navegação própria (Meu perfil): altura fixa, e quem
  // rola é o conteúdo da aba, não o diálogo. No celular ocupa a tela toda.
  painel:
    "flex h-[100dvh] flex-col overflow-hidden sm:h-[min(42rem,calc(100dvh-2rem))] sm:max-w-5xl",
  // Gaveta que entra pela direita e ocupa a altura toda, por cima da tela em
  // que a pessoa estava (Atendimento: a conversa do chamado). Quem rola é o
  // conteúdo, não a gaveta.
  gaveta: "flex h-[100dvh] max-w-[min(82rem,100vw)] flex-col overflow-hidden",
};

/**
 * Diálogos abertos, do mais antigo ao mais novo. Só o de cima responde a
 * Escape e prende o Tab: com um diálogo aberto sobre outro (o editor e, por
 * cima, a lista de modelos ou a confirmação), os dois escutavam a mesma tecla
 * na `window` e o Escape fechava os dois de uma vez.
 */
const pilhaDeDialogos: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  semCabecalho = false,
}: DialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const previouslyFocused = useRef<HTMLElement | null>(null);
  // Onde o último mousedown começou. Selecionar texto dentro do painel e
  // soltar o mouse fora dispara `click` no ancestral comum (o overlay) — sem
  // esta memória, o drag fechava o dialog e levava o texto junto.
  const mousedownNoOverlay = useRef(false);

  // Destino de retorno do foco: o PRIMEIRO evento de foco que cruza a
  // fronteira "fora → dentro" do dialog carrega em `relatedTarget` o
  // elemento que perdeu o foco — o trigger. Isso cobre inclusive o
  // `autoFocus` de filho, que dispara no commit, ANTES de qualquer efeito
  // do pai (efeitos, mesmo de layout, rodam filho-primeiro): o evento é a
  // única testemunha do trigger nesse instante. Movimentação de foco
  // interna tem relatedTarget dentro do dialog e não sobrescreve; o ciclo
  // zera no fechamento, então reabrir captura o novo trigger.
  function capturaRetorno(e: React.FocusEvent) {
    if (previouslyFocused.current) return; // primeiro ingresso vence o ciclo
    const origem = e.relatedTarget;
    if (
      origem instanceof HTMLElement &&
      origem !== document.body &&
      !dialogRef.current?.contains(origem)
    ) {
      previouslyFocused.current = origem;
    }
  }

  // `onClose` costuma ser um arrow function inline no call-site — nova
  // referência a cada render do pai (ex.: a cada letra digitada num campo
  // controlado fora do dialog). Guardar num ref evita que o efeito abaixo
  // rode de novo nesses casos e roube o foco de volta pro primeiro elemento
  // focável a cada re-render do pai.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    // Foco inicial. O botão "Fechar" mora no header, antes do conteúdo no
    // DOM — como primeiro focável, ele capturava o foco de TODO dialog. A
    // regra aqui: (1) `autoFocus` de um filho já focou algo durante o commit
    // (antes deste efeito) → preservar; (2) senão, primeiro focável que não
    // seja o Fechar (campo do conteúdo ou 1ª ação do footer); (3) só Fechar
    // existe → Fechar. Ele continua na ordem de tabulação normal (trap).
    const root = dialogRef.current;
    if (root && !root.contains(document.activeElement)) {
      // Fallback defensivo da captura de retorno: neste ponto a árvore já
      // foi commitada e nada dentro do dialog recebeu foco — quem está
      // focado AGORA é o elemento externo anterior. (O caminho principal é
      // o evento de foco em `capturaRetorno`; este cobre ambiente sem
      // relatedTarget.)
      const ativo = document.activeElement;
      if (
        !previouslyFocused.current &&
        ativo instanceof HTMLElement &&
        ativo !== document.body
      ) {
        previouslyFocused.current = ativo;
      }
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      const alvo = items.find((el) => el !== closeRef.current) ?? items[0];
      alvo?.focus();
    }

    const eu = Symbol("dialog");
    pilhaDeDialogos.push(eu);

    function onKey(e: KeyboardEvent) {
      if (pilhaDeDialogos[pilhaDeDialogos.length - 1] !== eu) return;
      if (e.key === "Escape") {
        // Um menu aberto dentro do diálogo (Popover em portal) já tratou o
        // Escape para fechar a si mesmo: não é pedido para fechar o diálogo.
        if (e.defaultPrevented) return;
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const cur = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!cur || cur.length === 0) return;
      const first = cur[0];
      const last = cur[cur.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", onKey);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKey);
      const i = pilhaDeDialogos.indexOf(eu);
      if (i >= 0) pilhaDeDialogos.splice(i, 1);
      document.body.style.overflow = prevOverflow;
      // Lido no CLEANUP (não no corpo do efeito): a captura pode acontecer
      // depois do efeito rodar (evento de foco do autoFocus/StrictMode).
      const previous = previouslyFocused.current;
      previouslyFocused.current = null; // cada abertura é um novo ciclo
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  if (!open) return null;

  // Portal para o <body>, como o Popover: um ancestral com transform, filter
  // ou animação de transform vira o bloco de contenção do `fixed inset-0`, e
  // o fundo escuro cobria só aquele pedaço da tela (cabeçalho e menu lateral
  // ficavam acesos). No body, o diálogo cobre a janela venha de onde vier.
  const conteudo = (
    <div
      className={cn(
        "fixed inset-0 z-modal flex justify-center bg-black/55 p-0 backdrop-blur-[2px] animate-fade-in",
        // "tela" cobre a janela inteira: nada da página aparece por trás.
        size === "tela"
          ? "items-stretch"
          : size === "gaveta"
            ? "items-stretch justify-end"
            : "items-end sm:items-center sm:p-4",
      )}
      onMouseDown={(e) => {
        mousedownNoOverlay.current = e.target === e.currentTarget;
      }}
      onClick={() => {
        // Só fecha se o gesto COMEÇOU no overlay — clique de verdade lá fora,
        // não um drag que escapou do painel.
        if (mousedownNoOverlay.current) onClose();
        mousedownNoOverlay.current = false;
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onFocus={capturaRetorno}
        className={cn(
          "w-full bg-card text-card-foreground shadow-dialog",
          size === "tela"
            ? "animate-fade-in"
            : size === "gaveta"
              ? "animate-slide-in-right sm:rounded-l-dialog"
              : "rounded-t-dialog animate-slide-up sm:rounded-dialog sm:animate-scale-in",
          SIZES[size],
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {semCabecalho ? (
          // O conteúdo traz o próprio topo (o editor de documento): o título
          // continua nomeando o diálogo para leitor de tela.
          <div className="sr-only">
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
        ) : (
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg font-semibold tracking-tight text-titulo">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-sm text-foreground-muted">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground active:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        )}
        <div
          className={
            size === "tela" || size === "painel" || size === "gaveta"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden"
              : "max-h-[70vh] overflow-y-auto p-5"
          }
        >
          {children}
        </div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3 pb-safe">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );

  return typeof document === "undefined" ? conteudo : createPortal(conteudo, document.body);
}
