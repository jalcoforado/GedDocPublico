"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { AssinaturaAprimora } from "@/components/AssinaturaAprimora";
import { MarcaDoMunicipio } from "@/components/MarcaDoMunicipio";
import { useBranding } from "@/lib/branding";
import { cn } from "@/lib/utils";

/**
 * As telas de entrada (login do servidor, login e cadastro do cidadão) usam
 * a mesma moldura desde 2026-12-03 (fora de card, pedido do Heitor): a foto
 * do município em tela cheia e um cartão centralizado, como um modal. Antes,
 * cada uma tinha o seu layout, e quem passava de uma para a outra parecia
 * mudar de produto. Mora aqui para não voltarem a divergir.
 */

/** Fotos de fundo que este navegador já carregou nesta visita. */
const FOTOS_CARREGADAS = new Set<string>();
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
 * A foto do município em tela cheia, com um véu e o conteúdo centralizado.
 *
 * Empilhamento pela ORDEM do DOM (foto → véu → conteúdo → crédito). A foto
 * vai em COR. O véu é NEUTRO (preto translúcido), não a cor do município: o
 * véu laranja de 2026-10 tingia o pórtico da arte de Itaitinga. Ele só baixa
 * a foto um tom, como o fundo de um modal, para o cartão ler na frente dela.
 */
export function FundoDaCidade({
  children,
  rolavel = false,
}: {
  children: React.ReactNode;
  /**
   * Página mais alta que a tela (Carta de serviços): a foto e o véu ficam
   * PARADOS atrás (`fixed`) enquanto o conteúdo rola, e o conteúdo começa no
   * topo em vez de centralizado. Sem isso a foto esticava junto com a página.
   */
  rolavel?: boolean;
}) {
  const branding = useBranding();
  const pronto = useBrandingPronto();

  // A foto entra com fade quando termina de carregar. Sem isso, em conexão
  // lenta ela era pintada de cima para baixo, aos pedaços, por vários
  // segundos. O `ref` cobre o caso em que o navegador já a tinha em cache e o
  // `load` dispara antes de o React anexar o `onLoad`.
  //
  // Cada tela de entrada monta a sua moldura. Sem lembrar das fotos já
  // carregadas, ir do login para "Criar conta" recomeçava o fade do zero e o
  // fundo piscava por baixo dela. Foto já vista entra pronta e sem fade.
  const fotoUrl = branding?.imagem_login_url ?? null;
  const jaVista = fotoUrl !== null && FOTOS_CARREGADAS.has(fotoUrl);
  const fotoRef = useRef<HTMLImageElement>(null);
  const [fotoPronta, setFotoPronta] = useState(jaVista);
  useEffect(() => {
    const img = fotoRef.current;
    const ok = img?.complete === true && img.naturalWidth > 0;
    if (ok && fotoUrl) FOTOS_CARREGADAS.add(fotoUrl);
    setFotoPronta(ok || (fotoUrl !== null && FOTOS_CARREGADAS.has(fotoUrl)));
  }, [fotoUrl]);

  // O cartão sobe com animação só na primeira tela de entrada da visita.
  // Passando de uma para a outra, a moldura fica parada e só o conteúdo troca.
  useEffect(() => {
    MOLDURA_JA_ABERTA.valor = true;
  }, []);

  // Fundo enquanto a foto carrega: um neutro escuro, o mesmo tom do véu.
  // Era a cor de destaque do município (laranja em Itaitinga), e ela piscava
  // antes da foto. A cor do município só fica como fundo para o tenant sem
  // foto. Antes de o branding chegar, o neutro da tela. Vai por `style`
  // porque vem do banco.
  const tinta = !pronto
    ? "hsl(var(--muted))"
    : fotoUrl
      ? "hsl(var(--neutral-900))"
      : (branding?.cor_destaque ?? branding?.cor_primaria ?? "hsl(var(--brand))");

  return (
    <main
      className="relative isolate flex min-h-dvh flex-col overflow-hidden"
      style={{ backgroundColor: tinta }}
    >
      {fotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={fotoRef}
          src={fotoUrl}
          alt=""
          // É a maior imagem da tela: pede prioridade de rede.
          fetchPriority="high"
          decoding="async"
          onLoad={() => {
            if (fotoUrl) FOTOS_CARREGADAS.add(fotoUrl);
            setFotoPronta(true);
          }}
          // Ancorar a 15% da largura poupa o texto da arte, à esquerda, onde
          // a tela é mais estreita que a foto.
          className={cn(
            rolavel ? "fixed" : "absolute",
            "inset-0 -z-10 h-full w-full object-cover object-[15%_50%]",
            !jaVista && "transition-opacity duration-slow motion-reduce:transition-none",
            fotoPronta ? "opacity-100" : "opacity-0",
          )}
        />
      ) : null}
      <div
        className={cn(
          rolavel ? "fixed" : "absolute",
          "inset-0 -z-10 bg-gradient-to-b from-black/25 via-black/35 to-black/55 dark:from-black/45 dark:via-black/55 dark:to-black/70",
        )}
        aria-hidden="true"
      />

      <div
        className={cn(
          "flex flex-1 justify-center px-4 py-4 sm:px-6 sm:py-6",
          rolavel ? "items-start sm:py-10" : "items-center",
        )}
      >
        {children}
      </div>

      {branding?.imagem_login_credito ? (
        // Atribuição exigida pela licença da foto: fica legível, não
        // escondida de leitor de tela.
        <p className="px-4 pb-3 text-center text-[11px] text-white/80 sm:text-left">
          {branding.imagem_login_credito}
        </p>
      ) : null}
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
          compacto ? "min-h-12" : "min-h-16 [@media(max-height:760px)]:min-h-12",
          pronto ? "opacity-100" : "opacity-0",
        )}
      >
        {!pronto ? null : branding?.logo_login_url || branding?.logo_url ? (
          <MarcaDoMunicipio
            className={cn(
              "max-w-full",
              compacto ? "h-12" : "h-16 [@media(max-height:760px)]:h-12",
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
            compacto ? "mt-3" : "mt-4",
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
