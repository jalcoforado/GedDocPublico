"use client";

import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";

import { AssinaturaAprimora } from "@/components/AssinaturaAprimora";
import { CommandPaletteProvider } from "@/components/CommandPalette";
import { Header } from "@/components/Header";
import { LoadingBar } from "@/components/LoadingBar";
import { MenuTopo } from "@/components/menu/MenuTopo";
import { PerfilModalProvider } from "@/components/perfil/PerfilModal";
import { RastreadorDeNavegacao } from "@/components/RastreadorDeNavegacao";
import { ShellCarregando } from "@/components/ShellCarregando";
import { Sidebar } from "@/components/Sidebar";
import { TrilhaDoModulo } from "@/components/TrilhaDoModulo";
import { BotaoTutorial, TutorialProvider } from "@/components/tutorial/TutorialGuiado";
import { AuthProvider, useAuth } from "@/lib/auth";
import { usePreferenciasMenu } from "@/lib/menu-preferencias";
import { MENUS } from "@/lib/menus";
import { ModuloAtualProvider } from "@/lib/modulo-atual";
import { moduloDoPathname, nomeDoModulo } from "@/lib/modulos";
import { Providers } from "@/lib/providers";
import { cn } from "@/lib/utils";

function Shell({ children }: { children: React.ReactNode }) {
  const { loading, user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const pathname = usePathname();
  const modulo = moduloDoPathname(pathname);
  const menu = usePreferenciasMenu();

  if (loading) return <ShellCarregando comMenuLateral />;
  if (!user) return null;
  // Publicado para o `PageHeader` montar a trilha sem ler a URL por conta
  // própria (ver `lib/modulo-atual.tsx`).
  const moduloAtual = modulo
    ? { slug: modulo, nome: nomeDoModulo(modulo), raiz: MENUS[modulo]?.raiz ?? `/m/${modulo}` }
    : null;
  return (
    <ModuloAtualProvider value={moduloAtual}>
      {/* Cabeçalho de ponta a ponta no alto (com a marca do município), e
          a barra lateral + conteúdo embaixo dele (2026-11-06). */}
      <div className="flex h-dvh flex-col bg-background">
        {/* Skip link (fatia 3.5): primeiro focável — teclado pula sidebar e
            header direto para o conteúdo. Invisível até receber foco. */}
        <a
          href="#conteudo"
          className="sr-only z-toast focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:rounded-md focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
        >
          Pular para o conteúdo
        </a>
        <LoadingBar />
        {/* SI-17/18 — anota o caminho percorrido, para a seta de voltar e os
            links de volta às listas chegarem com os filtros de antes. */}
        <Suspense fallback={null}>
          <RastreadorDeNavegacao />
        </Suspense>
        {/* Menu único (2026-11-05): a barra lateral está em TODA tela, com
            todos os módulos contratados — no Início, no perfil e dentro dos
            módulos. Antes ela só existia dentro de um módulo e mostrava só ele;
            a troca de módulo passava pelo launcher. */}
        <Header onOpenSidebar={() => setSidebarOpen(true)} />
        <div className="flex min-h-0 flex-1">
          <Sidebar modulo={modulo} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
          {/* `relative` é o que mantém UMA barra de rolagem só (SI-50).
              Sem ele, elemento `absolute` sem ancestral posicionado — o
              `sr-only` dos avisos para leitor de tela, por exemplo — é
              medido contra a página inteira e não contra o <main>: ele
              "vaza" para baixo do fim da tela e a página ganha uma segunda
              barra, além da do <main>. Aparecia no Painel e no montar
              relatório. */}
          <main
            id="conteudo"
            className="relative min-w-0 flex-1 overflow-y-auto p-4 sm:p-[var(--density-space)]"
          >
            {/* Menu no topo (Meu perfil › Aparência): mora DENTRO do <main>,
                que é quem rola, colado nas bordas (as margens negativas
                desfazem o padding; num invólucro o `sticky` não grudaria). Fixo, ele gruda no alto (`sticky`) e a
                página passa por baixo — é o que o vidro desfoca; senão, rola
                junto. Só desktop: no celular o menu é a gaveta. */}
            {menu.posicao === "topo" ? (
              <MenuTopo
                modulo={modulo}
                fixo={menu.topoFixo}
                className={cn(
                  "md:-mx-[var(--density-space)] md:-mt-[var(--density-space)] md:mb-[var(--density-space)]",
                  // O `sticky` mede a partir de DENTRO do padding do <main>:
                  // sem o `top` negativo, a barra grudava a 32 px do cabeçalho.
                  menu.topoFixo && "md:-top-[var(--density-space)]",
                )}
              />
            ) : null}
            {/* Contrato de largura (spec §12.2): max-w-7xl centrado por padrão;
                página full-width (dashboard) opta por fora marcando qualquer
                elemento seu com data-full-width — o :has() solta o teto. */}
            <div
              key={pathname}
              className="pagina mx-auto w-full max-w-7xl animate-page-in motion-reduce:animate-none has-[[data-full-width]]:max-w-none"
            >
              {/* No shell, e não no PageHeader: várias telas de módulo
                  desenham o próprio título sem ele, e ficavam sem trilha. */}
              <div className="flex flex-wrap items-start justify-between gap-x-4">
                {moduloAtual ? <TrilhaDoModulo modulo={moduloAtual} /> : <span />}
                <BotaoTutorial />
              </div>
              {children}
            </div>
            {/* Layout de referência: a assinatura do produto fecha toda tela
                interna, como já fecha o login e o launcher. Dentro do <main>,
                para rolar com o conteúdo em vez de roubar altura da tela. */}
            <AssinaturaAprimora className="pb-2 pt-8" />
          </main>
        </div>
      </div>
    </ModuloAtualProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <AuthProvider>
        {/* Fora do Meu perfil, que tem o "Rever tutorial" (SI-112). */}
        <TutorialProvider>
          {/* Fora da paleta: o Ctrl+K abre o modal Meu perfil (SI-92). */}
          <PerfilModalProvider>
            <CommandPaletteProvider>
              <Shell>{children}</Shell>
            </CommandPaletteProvider>
          </PerfilModalProvider>
        </TutorialProvider>
      </AuthProvider>
    </Providers>
  );
}
