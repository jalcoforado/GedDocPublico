"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

import { QuadroGrafico } from "@/components/home/graficos";
import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { api, type IndiceConstitucional, type IndicesConstitucionais } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

/**
 * Índices constitucionais na Visão geral da Despesa (SI-114/SI-115), pedido do
 * Ramom (17/12): aplicar abaixo do mínimo pode reprovar as contas no Tribunal
 * e tornar o prefeito inelegível. Saúde (15%) e Educação (25%), com a regra
 * que ele mandou em 21/12 (`services/pagamentos_indices.py`).
 *
 * - O mínimo é sobre a receita de impostos e transferências LANÇADA na tela
 *   "Quanto a prefeitura arrecadou" (tela Índices constitucionais); sem lançamento, o card diz isso em vez de 0%.
 * - O aplicado é a despesa PAGA com fonte marcada para o índice; na
 *   Educação, mais os 20% retidos para o Fundeb.
 * - Não recorta por secretaria: o índice é do município.
 */

const n = (v: string | number | null | undefined) => (v == null ? 0 : Number(v));

const fmtPct = (v: number) =>
  `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function BarraIndice({ indice }: { indice: IndiceConstitucional }) {
  const minimoPct = n(indice.minimo_pct);
  const aplicadoPct = n(indice.percentual);
  // A régua vai até o dobro do mínimo (30% na Saúde, 50% na Educação): o
  // marco do mínimo fica no meio e o excesso ainda cabe.
  const teto = minimoPct * 2;
  const largura = Math.min(aplicadoPct / teto, 1) * 100;
  return (
    <div className="relative mt-3 h-3 rounded-full bg-muted" aria-hidden="true">
      <div
        className={cn(
          "h-3 rounded-full",
          indice.atingido ? "bg-success" : "bg-warning",
        )}
        style={{ width: `${largura}%` }}
      />
      <div className="absolute inset-y-[-4px] left-1/2 w-0.5 bg-foreground" title={`Mínimo: ${fmtPct(minimoPct)}`} />
    </div>
  );
}

function Indice({ indice }: { indice: IndiceConstitucional }) {
  const minimoPct = n(indice.minimo_pct);
  const temBase = n(indice.base) > 0;
  return (
    <div data-testid={`indice-${indice.chave}`} className="min-w-0 space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold text-foreground">{indice.rotulo}</span>
        <span className="text-xs text-foreground-muted">mínimo {fmtPct(minimoPct)}</span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="font-display text-[28px] font-bold leading-none tabular-nums text-foreground">
          {temBase ? fmtPct(n(indice.percentual)) : "—"}
        </span>
        <span className="text-xs text-foreground-muted">aplicado</span>
      </div>
      {temBase && <BarraIndice indice={indice} />}
      {temBase && (
        <p
          className={cn(
            "flex items-start gap-1.5 pt-2 text-sm",
            indice.atingido ? "text-success" : "text-warning-soft-foreground",
          )}
        >
          {indice.atingido ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          {indice.atingido
            ? "Mínimo atingido."
            : `Faltam cerca de ${fmtMoeda(indice.falta)} até 31/12.`}
        </p>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 pt-2 text-xs">
        <dt className="text-foreground-muted">Arrecadação no ano (base do cálculo)</dt>
        <dd className="text-right tabular-nums text-foreground">{fmtMoeda(indice.base)}</dd>
        <dt className="text-foreground-muted">Mínimo a aplicar</dt>
        <dd className="text-right tabular-nums text-foreground">{fmtMoeda(indice.minimo)}</dd>
        {n(indice.retencao_fundeb) > 0 && (
          <>
            <dt className="text-foreground-muted">Retido para o Fundeb (já conta)</dt>
            <dd className="text-right tabular-nums text-foreground">{fmtMoeda(indice.retencao_fundeb)}</dd>
          </>
        )}
        <dt className="text-foreground-muted">Despesa paga com recurso próprio</dt>
        <dd className="text-right tabular-nums text-foreground">{fmtMoeda(indice.aplicado_proprio)}</dd>
      </dl>
    </div>
  );
}

/** A frase de baixo: o que falta para o número ser confiável. */
function Avisos({ dados }: { dados: IndicesConstitucionais }) {
  const avisos: string[] = [];
  if (dados.fontes_saude === 0) avisos.push("nenhuma fonte marcada para a Saúde");
  if (dados.fontes_educacao === 0) avisos.push("nenhuma fonte marcada para a Educação");
  if (avisos.length === 0) return null;
  return (
    <p className="mt-4 text-xs text-foreground-muted">
      Atenção: {avisos.join(" e ")}. Sem isso a despesa paga aparece zerada — marque em Cadastros ›
      Fontes de recursos.
    </p>
  );
}

/** `semAtalho`: na própria tela de receitas o link "Lançar receitas" levaria a ela mesma. */
export function IndicesConstitucionais({ semAtalho = false }: { semAtalho?: boolean }) {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ["pag-indices"], queryFn: () => api.pagamentos.indices() });
  const dados = q.data;
  const resposta = !dados
    ? undefined
    : dados.calculado_ate
      ? `Exercício ${dados.exercicio}, calculado até ${fmtData(dados.calculado_ate)}.`
      : `Exercício ${dados.exercicio}: nenhuma receita lançada ainda.`;
  return (
    <QuadroGrafico
      pergunta="A prefeitura está cumprindo os mínimos da Saúde e da Educação?"
      resposta={resposta}
      acao={
        semAtalho
          ? undefined
          : can("pagamento_cadastro", "atualizar")
          ? { href: "/m/pagamentos/indices", label: "Lançar receitas" }
          : { href: "/m/pagamentos/indices", label: "Ver receitas" }
      }
    >
      {q.isLoading && <div className="h-40 animate-pulse rounded bg-muted motion-reduce:animate-none" aria-hidden="true" />}
      {q.isError && <p className="text-sm text-danger">Não foi possível calcular os índices.</p>}
      {dados && !dados.calculado_ate && (
        <p className="text-sm text-foreground-muted">
          O mínimo é calculado sobre a receita de impostos e transferências do município. Lance os
          valores de cada mês em &ldquo;Quanto a prefeitura arrecadou&rdquo;, na tela Índices constitucionais, para o cálculo aparecer aqui.
        </p>
      )}
      {dados && dados.calculado_ate && (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            {dados.indices.map((i) => (
              <Indice key={i.chave} indice={i} />
            ))}
          </div>
          <Avisos dados={dados} />
        </>
      )}
    </QuadroGrafico>
  );
}
