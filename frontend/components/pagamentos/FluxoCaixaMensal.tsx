"use client";

import { BarChart3 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DrillAtalhos, indiceDaBarra } from "@/components/ui/drill-down";
import { EmptyState } from "@/components/ui/empty-state";
import { SinalClique } from "@/components/ui/sinal-clique";
import type { PagamentosDashboard } from "@/lib/api";
import { EIXO, GRAFICO } from "@/lib/chart-theme";

/**
 * "Fluxo de caixa mensal": entradas × saídas por mês. Um componente só para
 * as duas telas que o mostram — a aba Indicadores e, desde o SI-107, a Visão
 * geral (pedido do Ramom: "isso é um dado super importante para ele").
 *
 * Com secretaria escolhida (SI-107, decisão do usuário), as SAÍDAS são só os
 * pagamentos das despesas dela; as entradas seguem consolidadas — dinheiro
 * que entra na conta não tem secretaria. O backend recorta (`?unidade=`) e a
 * tela diz isso, porque um filtro que vale para metade do gráfico sem avisar
 * engana.
 */

// Entradas/saídas seguem o semântico do caixa (positivo/negativo).
const COR_ENTRADAS = GRAFICO.positivo;
const COR_SAIDAS = GRAFICO.negativo;

type ItemFluxo = PagamentosDashboard["fluxo_mensal"][number];
export type SerieFluxo = "ENTRADA" | "SAIDA";

export function fmtBRL(v: string | number): string {
  const n = typeof v === "string" ? Number(v) : v;
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** BRL compacto pros eixos e rótulos ("R$ 1,2 mi", "R$ 850 mil"). */
export function fmtBRLCompacto(v: unknown): string {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    maximumFractionDigits: 1,
  });
}

/** 'AAAA-MM' → "dez 26". */
export function fmtMesLabel(mes: string): string {
  const [ano, m] = mes.split("-");
  const d = new Date(Number(ano), Number(m) - 1, 1);
  return d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(".", "");
}

/** 'AAAA-MM' → "dezembro". */
function fmtMesExtenso(mes: string): string {
  const [ano, m] = mes.split("-");
  return new Date(Number(ano), Number(m) - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
}

export function TooltipBRL({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-md border border-border bg-surface-1 px-3 py-2 text-xs shadow-md">
      {label && <p className="mb-1 font-semibold text-foreground">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-foreground-muted">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: p.color }}
            aria-hidden="true"
          />
          {p.name}: <span className="tabular-nums text-foreground">{fmtBRL(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

/** O que a barra clicada abre: o mês, a série e o valor que o drill confere. */
export interface PedidoFluxo {
  mes: string;
  rotulo: string;
  serie: SerieFluxo;
  valor: number;
}

export function FluxoCaixaMensal({
  itens,
  aoAbrir,
  comSecretaria = false,
  leituraDoMes = false,
}: {
  itens: ItemFluxo[];
  aoAbrir: (p: PedidoFluxo) => void;
  /** Há secretaria escolhida: as saídas estão recortadas (aviso na tela). */
  comSecretaria?: boolean;
  /** Visão geral (SI-107): frase com o mês corrente — entrou, saiu, saldo. */
  leituraDoMes?: boolean;
}) {
  const fluxo = itens.map((f) => ({
    chave: f.mes,
    mes: fmtMesLabel(f.mes),
    entradas: Number(f.entradas),
    saidas: Number(f.saidas),
  }));

  const abrirMes = (i: number, serie: SerieFluxo) => {
    const f = fluxo[i];
    if (!f) return;
    aoAbrir({ mes: f.chave, rotulo: f.mes, serie, valor: serie === "ENTRADA" ? f.entradas : f.saidas });
  };

  // O backend devolve os meses em ordem, terminando no corrente.
  const ultimo = fluxo.length - 1;
  const atual = fluxo[ultimo];
  const saldoDoMes = atual ? atual.entradas - atual.saidas : 0;
  const botaoNaFrase =
    "rounded font-semibold tabular-nums text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Fluxo de caixa mensal</CardTitle>
        {fluxo.length > 0 && <SinalClique discreto>Clique nas barras para ver as movimentações do mês</SinalClique>}
      </CardHeader>
      <CardContent>
        {leituraDoMes && atual && (
          <p className="mb-3 text-sm text-foreground-muted">
            Em {fmtMesExtenso(atual.chave)}, entraram{" "}
            <button type="button" aria-haspopup="dialog" className={botaoNaFrase} onClick={() => abrirMes(ultimo, "ENTRADA")}>
              {fmtBRL(atual.entradas)}
            </button>{" "}
            e saíram{" "}
            <button type="button" aria-haspopup="dialog" className={botaoNaFrase} onClick={() => abrirMes(ultimo, "SAIDA")}>
              {fmtBRL(atual.saidas)}
            </button>
            {comSecretaria ? (
              " (saídas só desta secretaria)."
            ) : (
              <>
                : saldo do mês de{" "}
                <strong className={saldoDoMes < 0 ? "font-semibold text-danger" : "font-semibold text-foreground"}>
                  {fmtBRL(saldoDoMes)}
                </strong>
                .
              </>
            )}
          </p>
        )}
        {fluxo.length === 0 ? (
          <EmptyState icon={BarChart3} title="Sem movimentações no período" description="Tente um período maior." />
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fluxo} margin={{ top: 10, right: 20, left: 0, bottom: 0 }} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} vertical={false} />
                <XAxis dataKey="mes" {...EIXO} />
                {/* Eixo em BRL compacto: o valor cheio ("R$ 1.400.000,00") não cabia
                    na largura do eixo e saía cortado. O exato fica no tooltip. */}
                <YAxis {...EIXO} tickFormatter={fmtBRLCompacto} width={72} />
                <Tooltip content={<TooltipBRL />} cursor={false} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {/* SI-85: a barra abre as movimentações do mês. O índice vem
                    do item clicado (`indiceDaBarra`): mês sem movimento não
                    é desenhado e deslocaria a posição. */}
                <Bar
                  className="barra-clicavel"
                  dataKey="entradas"
                  name="Entradas"
                  fill={COR_ENTRADAS}
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  cursor="pointer"
                  onClick={(b) => abrirMes(indiceDaBarra(fluxo, b), "ENTRADA")}
                />
                <Bar
                  className="barra-clicavel"
                  dataKey="saidas"
                  name={comSecretaria ? "Saídas da secretaria" : "Saídas"}
                  fill={COR_SAIDAS}
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  cursor="pointer"
                  onClick={(b) => abrirMes(indiceDaBarra(fluxo, b), "SAIDA")}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <DrillAtalhos
          rotulo="Abrir as movimentações de um mês"
          itens={fluxo.flatMap((f, i) => [
            { nome: `${f.mes}, entradas: ${fmtBRL(f.entradas)}`, abrir: () => abrirMes(i, "ENTRADA") },
            { nome: `${f.mes}, saídas: ${fmtBRL(f.saidas)}`, abrir: () => abrirMes(i, "SAIDA") },
          ])}
        />
        {comSecretaria && (
          <p className="mt-2 text-xs text-foreground-subtle">
            Com a secretaria escolhida, as saídas são só os pagamentos das despesas dela. As entradas
            são da conta bancária e seguem consolidadas.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
