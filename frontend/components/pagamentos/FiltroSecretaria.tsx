"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { Select } from "@/components/ui/select";
import { api, type SecretariaFiltro } from "@/lib/api";

/**
 * Filtro por secretaria do painel de Despesa (SI-95), pedido do Ramom.
 *
 * A secretaria mora na URL (`?unidade=ID`), não no estado da tela: assim ela
 * segue entre a Visão geral e os Indicadores (`NavVisaoFinanceiro` leva o
 * parâmetro), sobrevive ao recarregar, e o link filtrado pode ser mandado
 * para alguém.
 *
 * "Secretaria" = a unidade setorial de origem da despesa (`Debito.id_unidade`),
 * a mesma régua do gráfico "Despesa por secretaria" dos Indicadores — por isso
 * os números das duas abas batem.
 */

export const PARAM_SECRETARIA = "unidade";

/** A secretaria escolhida (ou `undefined` = todas) e como trocá-la. */
export function useSecretariaDaUrl(): [number | undefined, (id: number | undefined) => void] {
  // `useSearchParams()` pode devolver null fora de um contexto de navegação
  // (testes), como já se trata na tela do caixa.
  const params = useSearchParams();
  const bruto = params?.get(PARAM_SECRETARIA) ?? null;
  const n = bruto === null ? NaN : Number(bruto);
  const atual = Number.isInteger(n) && n > 0 ? n : undefined;

  // `history.replaceState` e não `router.replace`: o Next 15 integra a API
  // nativa ao `useSearchParams` (a tela re-renderiza com o parâmetro novo)
  // sem refazer a navegação nem rolar a página — e sem exigir o app router
  // montado, o que os testes de tela não têm.
  const trocar = useCallback((id: number | undefined) => {
    const url = new URL(window.location.href);
    if (id === undefined) url.searchParams.delete(PARAM_SECRETARIA);
    else url.searchParams.set(PARAM_SECRETARIA, String(id));
    window.history.replaceState(window.history.state, "", url);
  }, []);
  return [atual, trocar];
}

/** Leva a secretaria escolhida para outro link do painel. */
export function comSecretaria(href: string, unidade: number | undefined): string {
  if (unidade === undefined) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${PARAM_SECRETARIA}=${unidade}`;
}

export function rotuloSecretaria(s: SecretariaFiltro): string {
  return s.sigla ? `${s.sigla} — ${s.nome}` : s.nome;
}

/** As opções do filtro. A mesma query serve o seletor e o rótulo do recorte. */
export function useSecretarias() {
  return useQuery({
    queryKey: ["pag-secretarias"],
    queryFn: () => api.pagamentos.secretarias(),
    staleTime: 5 * 60_000,
  });
}

export function FiltroSecretaria({
  valor,
  onChange,
}: {
  valor: number | undefined;
  onChange: (id: number | undefined) => void;
}) {
  const q = useSecretarias();
  const opcoes = q.data ?? [];
  // Secretaria da URL que não está na lista (sem despesa, ou link antigo):
  // aparece mesmo assim, para o seletor não mentir sobre o filtro ativo.
  const fora = valor !== undefined && !opcoes.some((s) => s.id === valor);
  return (
    <Select
      value={valor ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      aria-label="Filtrar por secretaria"
      className="w-auto max-w-[18rem]"
      disabled={q.isLoading}
    >
      <option value="">Todas as secretarias</option>
      {fora && <option value={valor}>Secretaria nº {valor}</option>}
      {opcoes.map((s) => (
        <option key={s.id} value={s.id}>
          {rotuloSecretaria(s)}
        </option>
      ))}
    </Select>
  );
}
