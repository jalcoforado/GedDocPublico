"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { IndicesConstitucionais } from "@/components/pagamentos/IndicesConstitucionais";
import { fmtMoeda } from "@/components/pagamentos/format";
import { Button } from "@/components/ui/button";
import { CampoComUnidade } from "@/components/ui/campo-com-unidade";
import { FormField } from "@/components/ui/form-field";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { api, type TipoReceitaIndice } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { hojeEmBrasilia } from "@/lib/datas";

/**
 * Índices constitucionais (SI-114/SI-115): a tesouraria lança, mês a mês, o
 * valor BRUTO de cada receita da base — antes dos 20% do Fundeb, como manda a
 * classificação do Ramom. O banco credita as transferências já líquidas, por
 * isso o número vem do demonstrativo da contabilidade, não do extrato.
 */

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function ondeEntra(t: TipoReceitaIndice): string {
  const base =
    t.base_saude && t.base_educacao ? "Saúde e Educação" : t.base_educacao ? "Só Educação" : "Só Saúde";
  return t.retencao_fundeb ? `${base} · 20% já vão ao Fundeb e contam como gasto na Educação` : base;
}

export default function IndicesPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const podeLancar = can("pagamento_cadastro", "atualizar");

  const hoje = hojeEmBrasilia();
  const anoAtual = Number(hoje.slice(0, 4));
  const [exercicio, setExercicio] = useState(anoAtual);
  const [mes, setMes] = useState(Number(hoje.slice(5, 7)));
  const [valores, setValores] = useState<Record<string, string>>({});

  const q = useQuery({
    queryKey: ["pag-indices-receitas", exercicio],
    queryFn: () => api.pagamentos.receitasIndices(exercicio),
  });
  const tipos = q.data?.tipos ?? [];

  // O formulário mostra o que já está gravado no mês escolhido.
  useEffect(() => {
    const doMes: Record<string, string> = {};
    for (const l of q.data?.lancamentos ?? []) {
      if (l.mes === mes) doMes[l.tipo] = String(Number(l.valor));
    }
    setValores(doMes);
  }, [q.data, mes]);

  const porMes = useMemo(() => {
    const total = new Map<number, number>();
    for (const l of q.data?.lancamentos ?? []) total.set(l.mes, (total.get(l.mes) ?? 0) + Number(l.valor));
    return [...total.entries()].sort((a, b) => a[0] - b[0]);
  }, [q.data]);

  const salvarM = useMutation({
    mutationFn: () => {
      const gravados = new Set(
        (q.data?.lancamentos ?? []).filter((l) => l.mes === mes).map((l) => l.tipo),
      );
      const payload: Record<string, string | null> = {};
      for (const t of tipos) {
        const v = (valores[t.chave] ?? "").trim();
        if (v !== "") payload[t.chave] = v;
        else if (gravados.has(t.chave)) payload[t.chave] = null; // apagou o campo: apaga o lançamento
      }
      return api.pagamentos.gravarReceitasIndices(exercicio, mes, payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pag-indices-receitas"] });
      qc.invalidateQueries({ queryKey: ["pag-indices"] });
      toast.success(`Receitas de ${MESES[mes - 1].toLowerCase()} gravadas.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const invalido = Object.values(valores).some((v) => v.trim() !== "" && !(Number(v) >= 0));
  const totalDoMes = tipos.reduce((s, t) => s + (Number(valores[t.chave]) || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Scale}
        title="Índices constitucionais"
        description="Saúde (mínimo de 15%) e Educação (mínimo de 25%) sobre a receita de impostos e transferências do município."
      />

      <IndicesConstitucionais semAtalho />

      <section className="space-y-4 rounded-card border border-border bg-surface-1 p-5 shadow-card">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-foreground">
              Quanto a prefeitura arrecadou
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-foreground-muted">
              Informe o que entrou de cada imposto no mês. <strong>Não é gasto</strong>: é sobre esse
              total que a lei calcula os 15% da Saúde e os 25% da Educação. Quanto mais a prefeitura
              arrecada, maior o mínimo que ela precisa gastar.
            </p>
            <p className="mt-1 max-w-2xl text-xs text-foreground-subtle">
              Use o valor <strong>bruto</strong>, antes dos 20% do Fundeb (o banco credita FPM, ICMS e
              IPVA já descontados), copiado do relatório da contabilidade. Taxas, SUS, convênios e
              Fundeb recebido não entram.
            </p>
          </div>
          <div className="flex gap-3">
            <FormField label="Exercício">
              <Select
                aria-label="Exercício"
                value={String(exercicio)}
                onChange={(e) => setExercicio(Number(e.target.value))}
                className="w-auto"
              >
                {[anoAtual, anoAtual - 1].map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Mês">
              <Select
                aria-label="Mês"
                value={String(mes)}
                onChange={(e) => setMes(Number(e.target.value))}
                className="w-auto"
              >
                {MESES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        </div>

        <Table>
          <THead>
            <TR>
              <TH>Receita</TH>
              <TH>Usada para calcular o mínimo de</TH>
              <TH className="w-56 text-right">Valor bruto no mês</TH>
            </TR>
          </THead>
          <TBody>
            {tipos.map((t) => (
              <TR key={t.chave}>
                <TD>{t.rotulo}</TD>
                <TD className="text-xs text-foreground-muted">{ondeEntra(t)}</TD>
                <TD className="text-right">
                  <CampoComUnidade
                    id={`receita-${t.chave}`}
                    aria-label={`${t.rotulo}, valor bruto`}
                    prefixo="R$"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    disabled={!podeLancar}
                    value={valores[t.chave] ?? ""}
                    onChange={(e) => setValores((v) => ({ ...v, [t.chave]: e.target.value }))}
                    placeholder="0,00"
                  />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground-muted">
            Total de {MESES[mes - 1].toLowerCase()}:{" "}
            <strong className="tabular-nums text-foreground">{fmtMoeda(totalDoMes)}</strong>
          </p>
          {podeLancar ? (
            <Button onClick={() => salvarM.mutate()} loading={salvarM.isPending} disabled={invalido}>
              Gravar {MESES[mes - 1].toLowerCase()}
            </Button>
          ) : (
            <p className="text-xs text-foreground-muted">
              Só quem cadastra na Despesa lança receitas. Você pode consultar.
            </p>
          )}
        </div>

        {porMes.length > 0 && (
          <div className="border-t border-border pt-4">
            <h3 className="text-sm font-semibold text-foreground">Meses lançados em {exercicio}</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {porMes.map(([m, total]) => (
                <li key={m}>
                  <button
                    type="button"
                    onClick={() => setMes(m)}
                    className="rounded-full border border-border px-3 py-1 text-xs tabular-nums text-foreground-muted transition-colors duration-fast hover:border-brand hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {MESES[m - 1]}: {fmtMoeda(total)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
