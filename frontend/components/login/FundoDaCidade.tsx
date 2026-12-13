"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useState } from "react";

import { AssinaturaAprimora } from "@/components/AssinaturaAprimora";
import { MarcaDoMunicipio } from "@/components/MarcaDoMunicipio";
import { useBranding } from "@/lib/branding";

import { FundoVidro } from "./FundoVidro";
import { cn } from "@/lib/utils";

/**
 * As telas de entrada (login do servidor, login e cadastro do cidadão) usam
 * a mesma moldura desde 2026-12-03 (fora de card, pedido do Heitor): a foto
 * do município em tela cheia e um cartão centralizado, como um modal. Antes,
 * cada uma tinha o seu layout, e quem passava de uma para a outra parecia
 * mudar de produto. Mora aqui para não voltarem a divergir.
 */

/** Se alguma tela de entrada já abriu nesta visita (o cartão não anima de novo). */
const MOLDURA_JA_ABERTA = { valor: false };

/**
 * O branding chegou (ou desistimos de esperar por ele).
 *
 * Enquanto `/branding/me` não responde, a tela não mostra a marca padrão
 * ("A Aprimora" sobre o azul do produto): era ela que piscava antes da marca
 * do município, como se fosse a tela antiga. Se a API não responder em
 * 2,5 s, o padrão entra, para a tela não ficar sem marca nenhuma.
 */
export function useBrandingPronto(): boolean {
  const branding = useBranding();
  const [desistiu, setDesistiu] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDesistiu(true), 2500);
    return () => window.clearTimeout(t);
  }, []);
  return branding !== null || desistiu;
}

/**
 * A moldura das telas de entrada: o fundo de vidro na cor do município e o
 * conteúdo centralizado.
 *
 * Até 2026-12-12 o fundo era a foto do município (`imagem_login_url`) sob um
 * véu escuro; desde então (fora de card, pedido do Heitor: "como o login novo
 * da IAnalisys, nas cores de Itaitinga") é o `FundoVidro`, desenhado em SVG
 * com as cores do tema. A foto continua no cadastro do município, só não
 * aparece aqui.
 */
export function FundoDaCidade({
  children,
  rolavel = false,
}: {
  children: React.ReactNode;
  /**
   * Página mais alta que a tela (Carta de serviços): o fundo fica PARADO
   * atrás (`fixed`) enquanto o conteúdo rola, e o conteúdo começa no topo em
   * vez de centralizado.
   */
  rolavel?: boolean;
}) {
  // O cartão sobe com animação só na primeira tela de entrada da visita.
  // Passando de uma para a outra, a moldura fica parada e só o conteúdo troca.
  useEffect(() => {
    MOLDURA_JA_ABERTA.valor = true;
  }, []);

  return (
    <main
      className="relative isolate flex min-h-dvh flex-col overflow-hidden bg-background"
    >
      <div className={cn(rolavel ? "fixed" : "absolute", "inset-0 -z-10")}>
        <FundoVidro />
      </div>

      <div
        className={cn(
          "flex flex-1 justify-center px-4 py-4 sm:px-6 sm:py-6",
          rolavel ? "items-start sm:py-10" : "items-center",
        )}
      >
        {children}
      </div>

    </main>
  );
}

/**
 * O cartão de vidro no centro da moldura, com a assinatura do produto no pé.
 *
 * Desde 2026-12-12 (fora de card, pedido do Heitor: "mais parecido com o
 * login da IAnalisys") são duas camadas: um aro de vidro fosco por fora
 * (`.entrada-aro`) e o cartão leitoso por dentro (`.entrada-vidro`), com
 * cantos concêntricos e a sombra na cor do município. O conteúdo entra em
 * cascata, um bloco por vez. Os estilos moram em `globals.css`.
 *
 * A largura vem de quem usa (`className`, aplicado ao aro): o login cabe em
 * 30rem, o cadastro em duas colunas precisa de mais. O respiro interno é do
 * próprio cartão — não passe `px-*`/`py-*`. `voltar` põe um link discreto no
 * canto.
 */
export function CartaoDaCidade({
  children,
  className,
  voltar,
}: {
  children: React.ReactNode;
  className?: string;
  voltar?: { href: string; rotulo: string };
}) {
  const [anima] = useState(() => !MOLDURA_JA_ABERTA.valor);
  return (
    <div className={cn("entrada-aro w-full max-w-[30rem]", anima && "entrada-cartao", className)}>
      <div className="entrada-vidro" data-voltar={voltar ? "" : undefined}>
        {voltar ? (
          <Link
            href={voltar.href}
            className="absolute left-[calc(var(--respiro)/2)] top-[calc(var(--respiro)/2)] inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-sm text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {voltar.rotulo}
          </Link>
        ) : null}
        {/* Da segunda tela de entrada em diante o cartão fica parado e só o
            conteúdo troca: um esmaecer curto, só de opacidade, para a troca não
            ser um corte seco (e não chamar atenção). */}
        <div className={anima ? "entrada-cascata" : "motion-safe:animate-fade-in"}>{children}</div>
        <AssinaturaAprimora className="mt-5 border-t border-border pt-4" />
      </div>
    </div>
  );
}

/**
 * A marca do município no topo do cartão, com o título da tela.
 *
 * Usa `MarcaDoMunicipio`, a mesma do cabeçalho: no tema escuro entra a
 * variante `-escuro` (texto claro); no claro, a normal (texto escuro). Antes
 * do branding, só o espaço da marca — nada de "A Aprimora" piscando.
 */
export function TopoDoCartao({
  titulo,
  subtitulo,
  compacto = false,
}: {
  /** Vazio: só a marca (a tela tem o próprio h1, como o resultado da validação). */
  titulo?: string;
  subtitulo?: React.ReactNode;
  /** Marca menor, para o cartão que precisa de altura (cadastro). */
  compacto?: boolean;
}) {
  const branding = useBranding();
  const pronto = useBrandingPronto();
  const nome = branding?.nome ?? "Aprimora";
  return (
    <div className="flex flex-col items-center text-center">
      <div
        className={cn(
          "flex items-center justify-center transition-opacity duration-slow motion-reduce:transition-none",
          compacto ? "min-h-12" : "min-h-16 [@media(max-height:900px)]:min-h-12",
          pronto ? "opacity-100" : "opacity-0",
        )}
      >
        {!pronto ? null : branding?.logo_login_url || branding?.logo_url ? (
          <MarcaDoMunicipio
            className={cn(
              "max-w-full",
              compacto ? "h-12" : "h-16 [@media(max-height:900px)]:h-12",
            )}
          />
        ) : (
          <div className="flex items-center gap-3">
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-lg bg-brand-gradient font-display text-xl font-bold text-white shadow-brand">
              A
            </div>
            <div className="text-left font-display text-lg font-semibold tracking-tight text-foreground">
              {nome}
            </div>
          </div>
        )}
      </div>
      {titulo ? (
        <h1
          className={cn(
            "font-display text-2xl font-semibold tracking-tight text-foreground",
            compacto ? "mt-3" : "mt-4 [@media(max-height:900px)]:mt-3",
          )}
        >
          {titulo}
        </h1>
      ) : null}
      {subtitulo ? <p className="mt-1 text-sm text-foreground-muted">{subtitulo}</p> : null}
    </div>
  );
}

/**
 * A página está dentro da moldura pública (Carta de serviços vista por quem
 * não entrou). O layout do portal liga; a página lê para trocar o próprio
 * cabeçalho, a busca e os cartões pelo estilo da moldura. Fora dela (cidadão
 * com sessão) fica o padrão, com o menu do portal.
 */
export const NaMolduraPublica = createContext(false);

export function useNaMolduraPublica(): boolean {
  return useContext(NaMolduraPublica);
}
