"use client";

import { Expand, Menu, Search } from "lucide-react";
import Link from "next/link";
import { useCallback } from "react";

import { LogoAprimora } from "@/components/AssinaturaAprimora";
import { AvatarPerfil } from "@/components/AvatarPerfil";
import { BuscaGlobal } from "@/components/BuscaGlobal";
import { useCommandPalette } from "@/components/CommandPalette";
import { MarcaDoMunicipio } from "@/components/MarcaDoMunicipio";
import { NotificacoesBell } from "@/components/NotificacoesBell";
import { UnidadeAtiva } from "@/components/UnidadeAtiva";
import { useAuth } from "@/lib/auth";
import { EVENTO_ALTERNAR_MENU_AUTOMATICO, usePreferenciasMenu } from "@/lib/menu-preferencias";

interface HeaderProps {
  /** Abre a barra lateral em gaveta (abaixo de md). */
  onOpenSidebar?: () => void;
}

/**
 * Cabeçalho do sistema — faixa CLARA, de ponta a ponta, acima da barra
 * lateral, com as marcas à esquerda: a da Aprimora e a do município, nessa
 * ordem, separadas por um fio (2026-12-02; até então só a do município).
 *
 * Antes era uma faixa na cor da marca, com a marca da prefeitura num cartão
 * branco e os controles da direita noutro cartão branco — dois remendos para
 * a mesma coisa: brasões e logotipos de prefeitura têm texto escuro e cores
 * próprias (o de Itaitinga é marinho e dourado), que somem sobre verde. Com
 * a faixa clara a marca entra direto, em PNG transparente, e os controles
 * (feitos para fundo claro) ficam soltos. A cor do produto fica com a barra
 * lateral, logo abaixo.
 *
 * Dezembro de 2026, no padrão da barra do topo do IAnalisys: 64 px de altura,
 * o hambúrguer também no desktop (recolhe/expande o menu lateral, ou abre a
 * cápsula do menu Automático sem trocar de modo), um véu bem leve da cor da
 * marca no fundo, a busca em caixa de 22rem, o botão de tela cheia e um fio
 * separando a pessoa dos ícones.
 */
export function Header({ onOpenSidebar }: HeaderProps) {
  const cmd = useCommandPalette();
  const { user } = useAuth();
  const menu = usePreferenciasMenu();
  const rotuloMenuDesktop =
    menu.modo === "automatico" ? "Abrir menu" : menu.modo === "recolhido" ? "Expandir menu" : "Recolher menu";
  function alternarMenuDesktop() {
    if (menu.modo === "automatico") window.dispatchEvent(new Event(EVENTO_ALTERNAR_MENU_AUTOMATICO));
    else menu.setModo(menu.modo === "recolhido" ? "expandido" : "recolhido");
  }
  const alternarTelaCheia = useCallback(() => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    else document.exitFullscreen?.().catch(() => {});
  }, []);
  // `flex-wrap` só abaixo de sm, e só a unidade ativa quebra: ela vai para
  // uma segunda linha (`order-last basis-full`). Na mesma linha não cabia —
  // marca, hambúrguer e os controles já ocupam quase os 390px de um celular
  // comum. O grupo da esquerda é `flex-1` com base zero, então ele nunca
  // força a quebra dos controles da direita.
  return (
    <header
      aria-label="Cabeçalho do sistema"
      data-topo-fixo
      // Véu da cor da marca (como o `accentRamp[50]` do IAnalisys): 5% do
      // --brand por cima da superfície, então segue a skin e o modo escuro.
      style={{ backgroundImage: "linear-gradient(hsl(var(--brand) / .05), hsl(var(--brand) / .05))" }}
      className="
        sticky top-0 z-sticky
        flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface-1
        px-4 py-2 pt-safe
        sm:flex-nowrap sm:gap-6 sm:px-6
      "
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-6">
        {onOpenSidebar ? (
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Abrir menu"
            className="
              inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md
              text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
              md:hidden
            "
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        ) : null}
        {/* No desktop o hambúrguer comanda o menu lateral: Expandido ↔
            Recolhido, e no Automático só abre/fecha a cápsula. */}
        <button
          type="button"
          onClick={alternarMenuDesktop}
          aria-label={rotuloMenuDesktop}
          title={rotuloMenuDesktop}
          className="
            hidden h-10 w-10 shrink-0 items-center justify-center rounded-md
            text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
            md:inline-flex
          "
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* As duas marcas lado a lado, "APRIMORA | PREFEITURA" (2026-12-02):
            o produto primeiro, um fio apagado, e o município. No celular só
            o município — as duas não cabem com o hambúrguer e os controles.
            No escuro cada marca troca para a sua variante `-escuro` (texto
            claro), sem cartão — ver `LogoAprimora` e `MarcaDoMunicipio`. */}
        <Link
          href="/home"
          aria-label="Início"
          className="
            flex h-12 shrink-0 items-center gap-3 rounded-lg px-2
            transition-colors duration-fast hover:bg-muted
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring
            sm:gap-4
          "
        >
          <span className="hidden items-center sm:flex">
            <LogoAprimora className="h-6" />
          </span>
          <span aria-hidden="true" className="hidden h-8 w-px bg-foreground/15 sm:block" />
          <MarcaDoMunicipio className="h-11 max-w-[11rem] sm:max-w-none" />
        </Link>

        <div className="hidden flex-1 md:block">
          <BuscaGlobal />
        </div>
        <div className="flex-1 md:hidden" />
      </div>

      {/* A unidade ativa fica à vista em toda largura: é ela que as caixas e
          o painel contam. No celular, numa linha só dela (ver o comentário do
          `header`); de sm em diante, ao lado do nome. */}
      <div className="order-last flex min-w-0 basis-full sm:order-none sm:basis-auto">
        <UnidadeAtiva />
      </div>

      <div className="flex min-w-0 items-center gap-1 sm:gap-2">
        {/* Busca no mobile (fatia 3.4): abaixo de md o campo some — este
            ícone mantém o palette a um toque. */}
        <button
          type="button"
          onClick={() => cmd?.open()}
          aria-label="Buscar"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
        >
          <Search className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={alternarTelaCheia}
          aria-label="Tela cheia"
          title="Tela cheia"
          className="hidden h-10 w-10 items-center justify-center rounded-md text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:inline-flex"
        >
          <Expand className="h-4 w-4" aria-hidden="true" />
        </button>
        <NotificacoesBell />
        {/* A pessoa à direita, depois de um fio (como no IAnalisys): nome e
            e-mail ao lado da foto, a partir de xl. */}
        <span aria-hidden="true" className="mx-1 hidden h-6 w-px shrink-0 bg-border md:block" />
        {user ? (
          <div className="mr-1 hidden min-w-0 flex-col items-end text-right leading-tight xl:flex">
            <span className="max-w-[140px] truncate text-[13px] font-semibold text-foreground">{user.nome}</span>
            <span className="max-w-[160px] truncate text-[11.5px] text-foreground-muted">{user.email}</span>
          </div>
        ) : null}
        <AvatarPerfil />
      </div>
    </header>
  );
}
