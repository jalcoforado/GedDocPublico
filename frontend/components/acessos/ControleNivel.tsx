"use client";

import type { AreaAcesso, NivelAcesso } from "@/lib/api";
import { cn } from "@/lib/utils";

import { opcoesDaArea } from "./niveis";

/**
 * Uma linha do editor de perfil: o nome da área, o que ela cobre e o nível,
 * em botões de rádio compactos (o `EscolhaSegmentada` do design system é
 * para 1 escolha por tela; aqui são ~25 linhas e cada uma precisa caber numa
 * só altura).
 *
 * `incluidaPor`: a área está em "Sem acesso", mas outra área do perfil puxa
 * Consultar para ela (dependência). Mostra isso em vez de fingir que a pessoa
 * não vai ver nada.
 */
export function ControleNivel({
  area,
  valor,
  onChange,
  incluidaPor,
  disabled,
}: {
  area: AreaAcesso;
  valor: NivelAcesso;
  onChange: (n: NivelAcesso) => void;
  incluidaPor?: string;
  disabled?: boolean;
}) {
  const opcoes = opcoesDaArea(area, valor);
  const nome = `nivel-${area.chave}`;
  const dicaId = `${nome}-dica`;
  return (
    <div className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{area.nome}</p>
        <p id={dicaId} className="text-xs text-foreground-muted">
          {area.descricao}
          {incluidaPor && (
            <span className="ml-1 text-info-soft-foreground">
              · Consultar incluído por {incluidaPor}
            </span>
          )}
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label={area.nome}
        aria-describedby={dicaId}
        className="inline-flex shrink-0 rounded-md bg-surface-2 p-0.5"
      >
        {opcoes.map((o) => {
          const marcado = o.valor === valor;
          // Dependência: o "Sem acesso" escolhido vira Consultar ao salvar.
          const implicito = !marcado && !!incluidaPor && o.valor === "consultar";
          return (
            <label
              key={o.valor}
              title={o.dica}
              className={cn(
                "relative cursor-pointer select-none whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors duration-fast",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                marcado
                  ? "bg-card font-semibold text-foreground shadow-xs ring-1 ring-border-strong"
                  : "text-foreground-muted hover:text-foreground",
                implicito && "border border-dashed border-info text-info-soft-foreground",
                o.valor === "personalizado" && marcado && "text-warning-soft-foreground",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={nome}
                value={o.valor}
                checked={marcado}
                disabled={disabled || (o.valor === "personalizado" && !marcado)}
                onChange={() => onChange(o.valor)}
              />
              {o.rotulo}
            </label>
          );
        })}
      </div>
    </div>
  );
}
