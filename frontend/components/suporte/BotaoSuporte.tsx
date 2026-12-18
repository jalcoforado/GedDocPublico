"use client";

import { useQuery } from "@tanstack/react-query";
import { Headset, Inbox, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { NovoChamadoDrawer } from "@/components/suporte/NovoChamadoDrawer";
import { suporteApi } from "@/lib/api";
import { capturarTela, type TelaCapturada } from "@/lib/suporte";

/**
 * Headset do cabeçalho, ao lado do sino: abre um chamado a partir da tela em
 * que a pessoa está, ou leva à lista. O número é de quem é a vez: para o
 * servidor, chamados com resposta da equipe; para a equipe, os que esperam
 * por ela.
 */
export function BotaoSuporte() {
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState(false);
  const [tela, setTela] = useState<TelaCapturada | null>(null);
  const caixa = useRef<HTMLDivElement | null>(null);
  const botao = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  const q = useQuery({
    queryKey: ["suporte", "contexto"],
    queryFn: () => suporteApi.contexto(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const badge = q.data?.badge ?? 0;
  const equipe = q.data?.equipe ?? false;

  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAberto(false);
        botao.current?.focus();
      }
    }
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const item =
    "flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

  return (
    <div className="relative" ref={caixa}>
      <button
        ref={botao}
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-label={badge > 0 ? `Atendimento, ${badge} aguardando` : "Atendimento"}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? menuId : undefined}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Headset className="h-5 w-5" aria-hidden="true" />
        {badge > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground"
          >
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </button>

      {aberto && (
        <div
          id={menuId}
          role="menu"
          aria-label="Atendimento"
          className="absolute right-0 top-full z-dropdown mt-2 w-64 overflow-hidden rounded-md border border-border bg-card py-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className={item}
            onClick={() => {
              setTela(capturarTela(pathname ?? ""));
              setAberto(false);
              setNovo(true);
            }}
          >
            <Plus className="h-4 w-4 text-foreground-muted" aria-hidden="true" />
            Abrir chamado
          </button>
          <Link
            role="menuitem"
            href={equipe ? "/suporte?escopo=fila" : "/suporte"}
            className={item}
            onClick={() => setAberto(false)}
          >
            <Inbox className="h-4 w-4 text-foreground-muted" aria-hidden="true" />
            <span className="flex-1">{equipe ? "Fila de atendimento" : "Meus chamados"}</span>
            {badge > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                {badge}
              </span>
            )}
          </Link>
        </div>
      )}

      <NovoChamadoDrawer open={novo} onClose={() => setNovo(false)} tela={tela} />
    </div>
  );
}
