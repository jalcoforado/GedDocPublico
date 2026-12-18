import { MousePointer2 } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

/**
 * Miniaturas que MOSTRAM o que cada opção do menu faz, na aba Aparência do
 * Meu perfil (do IAnalisys). Tudo é <span> (vai dentro de <button>) e usa os
 * tokens do tema (`bg-sidebar`, `bg-surface-1`…), então a miniatura segue o
 * tema e o modo escuro. O Automático anima no hover do cartão (grupo
 * `group/previa`): a cápsula abre como o menu de verdade.
 */

const BLOCO = "rounded-[3px] bg-surface-1 ring-1 ring-border";

/** Moldura de uma "tela" em miniatura. */
function Tela({ children }: { children: ReactNode }) {
  return (
    <span className="relative flex h-[84px] w-full flex-col overflow-hidden rounded-md border border-border bg-background">
      {children}
    </span>
  );
}

/** Cabeçalho claro com a "marca". */
function Cabecalho() {
  return (
    <span className="flex h-3 shrink-0 items-center gap-1 border-b border-border bg-surface-1 px-1.5">
      <span className="h-1 w-4 rounded-full bg-brand" />
      <span className="ml-auto h-1 w-6 rounded-full bg-border" />
    </span>
  );
}

/** Conteúdo genérico da página: título, 3 cartões e um painel. */
function Conteudo() {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1 p-1.5">
      <span className="h-1 w-1/3 rounded-full bg-border-strong" />
      <span className="grid grid-cols-3 gap-1">
        <span className={`h-3.5 ${BLOCO}`} />
        <span className={`h-3.5 ${BLOCO}`} />
        <span className={`h-3.5 ${BLOCO}`} />
      </span>
      <span className={`flex-1 ${BLOCO}`} />
    </span>
  );
}

function LinhaMenu({ ativa = false, curta = false }: { ativa?: boolean; curta?: boolean }) {
  return (
    <span className={`flex items-center gap-1 rounded-[2px] px-0.5 py-[2px] ${ativa ? "bg-white/15" : ""}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-[1px] bg-white/60" />
      <span className={`h-[3px] rounded-full bg-white/45 ${curta ? "w-1/2" : "w-3/4"}`} />
    </span>
  );
}

// ── Onde fica o menu ─────────────────────────────────────────────────────

export function PreviaLateral() {
  return (
    <Tela>
      <Cabecalho />
      <span className="flex min-h-0 flex-1">
        <span className="flex w-[28%] shrink-0 flex-col gap-[1px] bg-sidebar p-1">
          <LinhaMenu ativa />
          <LinhaMenu curta />
          <LinhaMenu />
          <LinhaMenu curta />
          <LinhaMenu />
        </span>
        <Conteudo />
      </span>
    </Tela>
  );
}

export function PreviaTopo() {
  return (
    <Tela>
      <Cabecalho />
      <span className="flex h-3 shrink-0 items-center gap-1.5 bg-sidebar px-1.5">
        <span className="h-[3px] w-4 rounded-full bg-white" />
        <span className="h-[3px] w-5 rounded-full bg-white/50" />
        <span className="h-[3px] w-3 rounded-full bg-white/50" />
        <span className="h-[3px] w-5 rounded-full bg-white/50" />
        <span className="ml-auto h-[3px] w-4 rounded-full bg-white/50" />
      </span>
      <Conteudo />
    </Tela>
  );
}

function Ponto({ ativo = false }: { ativo?: boolean }) {
  return <span className={`h-1.5 w-1.5 rounded-[2px] ${ativo ? "bg-white" : "bg-white/50"}`} />;
}

export function PreviaExpandido() {
  return (
    <Tela>
      <Cabecalho />
      <span className="flex min-h-0 flex-1">
        <span className="flex w-[36%] shrink-0 flex-col gap-[1px] bg-sidebar p-1">
          <LinhaMenu ativa />
          <LinhaMenu curta />
          <LinhaMenu />
          <LinhaMenu curta />
          <LinhaMenu />
        </span>
        <Conteudo />
      </span>
    </Tela>
  );
}

export function PreviaRecolhido() {
  return (
    <Tela>
      <Cabecalho />
      <span className="flex min-h-0 flex-1">
        <span className="flex w-[11%] shrink-0 flex-col items-center gap-1 bg-sidebar py-1.5">
          <Ponto ativo />
          <Ponto />
          <Ponto />
          <Ponto />
        </span>
        {/* painel que abre ao lado do ícone, por cima do conteúdo */}
        <span className="relative flex min-w-0 flex-1">
          <Conteudo />
          <span className="absolute left-0.5 top-1 flex w-[46%] flex-col gap-[3px] rounded-[3px] bg-surface-1 p-1 shadow-md ring-1 ring-border">
            <span className="h-[3px] w-2/3 rounded-full bg-foreground-subtle" />
            <span className="h-[3px] w-full rounded-full bg-border" />
            <span className="h-[3px] w-4/5 rounded-full bg-border" />
          </span>
        </span>
      </span>
    </Tela>
  );
}

export function PreviaAutomatico() {
  return (
    <Tela>
      <Cabecalho />
      <span className="relative flex min-h-0 flex-1">
        <span className="w-[16%] shrink-0" />
        <Conteudo />
        {/* cápsula flutuante: só ícones; no hover do cartão abre por cima */}
        <span className="absolute left-1 top-1/2 flex h-[78%] w-3 -translate-y-1/2 flex-col justify-center gap-1 overflow-hidden rounded-[6px] bg-sidebar pl-[3px] shadow-md transition-[width,border-radius] duration-200 ease-[cubic-bezier(.22,1,.36,1)] group-hover/previa:w-[46%] group-hover/previa:rounded-[5px] motion-reduce:transition-none">
          {/* largura fixa por dentro: a borda só revela; os rótulos não se espremem */}
          {[true, false, false, false].map((ativo, i) => (
            <span key={i} className="flex w-14 shrink-0 items-center gap-1">
              <Ponto ativo={ativo} />
              <span className="h-[3px] w-8 rounded-full bg-white/45 opacity-0 transition-opacity duration-150 group-hover/previa:opacity-100 group-hover/previa:delay-100 group-hover/previa:duration-200" />
            </span>
          ))}
        </span>
        <MousePointer2
          aria-hidden="true"
          className="absolute left-[34%] top-[46%] h-3 w-3 fill-foreground text-surface-1 transition-[left,top] duration-200 ease-[cubic-bezier(.22,1,.36,1)] group-hover/previa:left-[22%] group-hover/previa:top-[40%] motion-reduce:transition-none"
          strokeWidth={1.5}
        />
      </span>
    </Tela>
  );
}

// ── Fundo do menu: do sólido ao vidro (slider) ──────────────────────────────
// Prévia AO VIVO: o modo de menu que a pessoa usa por cima de uma página com
// cores, pintado com o MESMO `estiloAcrilico` do menu de verdade. Onde nada
// passa por trás do menu (Expandido, Recolhido) o vidro só clareia o tom: a
// prévia mostra isso honestamente.

export type ModoPrevia = "expandido" | "recolhido" | "automatico" | "topo";

// Cores de demonstração, fora dos tokens de propósito: são "a página de trás".
const COR = {
  ambar: "rgb(251 191 36)",
  azul: "rgb(14 165 233)",
  rosa: "rgb(244 63 94)",
  verde: "rgb(16 185 129)",
};

function PaginaColorida() {
  return (
    <span className="absolute inset-x-0 bottom-0 top-5" aria-hidden="true">
      {/* formas que atravessam a borda do menu: nítidas fora, desfocadas dentro */}
      <span className="absolute left-[24%] top-[4%] h-14 w-14 rounded-full" style={{ background: COR.ambar }} />
      <span className="absolute left-[4%] top-[46%] h-6 w-[64%] rounded-sm" style={{ background: COR.azul }} />
      <span className="absolute left-[34%] top-[70%] h-8 w-8 rounded-full" style={{ background: COR.rosa }} />
      <span className="absolute right-[6%] top-[14%] h-12 w-[26%] rounded-md bg-surface-1 shadow-sm ring-1 ring-border" />
      <span className="absolute right-[10%] top-[62%] h-6 w-[30%] rounded-md" style={{ background: COR.verde }} />
    </span>
  );
}

function Itens({ rotulos }: { rotulos: boolean }) {
  return (
    <>
      {[true, false, false, false].map((ativo, i) => (
        <span
          key={i}
          className={`flex h-[18px] items-center gap-1.5 rounded-[4px] ${rotulos ? "px-1.5" : "justify-center"} ${ativo ? "bg-white/15" : ""}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-[2px] ${ativo ? "bg-white" : "bg-white/60"}`} />
          {rotulos && <span className="h-[4px] w-12 rounded-full bg-white/70" />}
        </span>
      ))}
    </>
  );
}

export function PreviaFundoMenu({ modo, fundo }: { modo: ModoPrevia; fundo: CSSProperties }) {
  return (
    <span
      className="relative block h-[150px] w-full overflow-hidden rounded-lg border border-border bg-background"
      aria-hidden="true"
    >
      <span className="absolute inset-x-0 top-0 z-20 flex h-5 items-center gap-1.5 border-b border-border bg-surface-1 px-2">
        <span className="h-1.5 w-6 rounded-full bg-brand" />
        <span className="ml-auto h-1.5 w-10 rounded-full bg-border" />
      </span>
      <PaginaColorida />
      {modo === "expandido" && (
        <span className="absolute bottom-0 left-0 top-5 z-10 flex w-[34%] flex-col gap-1 bg-sidebar p-1.5" style={fundo}>
          <Itens rotulos />
        </span>
      )}
      {modo === "recolhido" && (
        <span className="absolute bottom-0 left-0 top-5 z-10 flex w-7 flex-col gap-1 bg-sidebar p-1" style={fundo}>
          <Itens rotulos={false} />
        </span>
      )}
      {modo === "automatico" && (
        <span
          className="absolute bottom-2 left-1.5 top-7 z-10 flex w-[44%] flex-col justify-center gap-1 rounded-[14px] border bg-sidebar p-1.5 shadow-lg"
          style={{ borderColor: "rgba(255,255,255,.1)", ...fundo }}
        >
          <Itens rotulos />
        </span>
      )}
      {modo === "topo" && (
        // Menu no topo: a barra sob o cabeçalho, com as abas; a página passa por baixo.
        <span className="absolute inset-x-0 top-5 z-10 flex h-6 items-center gap-2 bg-sidebar px-2" style={fundo}>
          {[true, false, false, false].map((ativo, i) => (
            <span key={i} className="flex items-center gap-1">
              <span className={`h-2 w-2 shrink-0 rounded-[2px] ${ativo ? "bg-white" : "bg-white/60"}`} />
              <span className={`h-[4px] w-8 rounded-full ${ativo ? "bg-white" : "bg-white/60"}`} />
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
