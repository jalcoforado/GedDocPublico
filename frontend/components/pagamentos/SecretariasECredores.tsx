"use client";

import { useQuery } from "@tanstack/react-query";

import { QuadroGrafico } from "@/components/home/graficos";
import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { Badge } from "@/components/ui/badge";
import { type ColunaDrillDown, DrillDown, useDrillDown } from "@/components/ui/drill-down";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import {
  api,
  type CredorVisaoGeral,
  type ItemSecretariaCredor,
  type SecretariaVisaoGeral,
  type SituacaoSecretariaCredor,
} from "@/lib/api";
import { GRAFICO } from "@/lib/chart-theme";
import { soDigitos } from "@/lib/mascaras";

/**
 * Secretarias e maiores credores na Visão geral da Despesa (SI-108), pedido
 * do Ramom (17/12): a "ordem de grandeza" por secretaria e quem são os
 * maiores credores — o que está a caminho, não só o que já foi pago.
 *
 * As três partes de cada barra usam a régua que a tela já usa em outro
 * lugar: "autorizado e não pago" é o card 2 do topo e "pago no mês" é o
 * cartão dos Indicadores. "Em tramitação" conta também as despesas
 * devolvidas para ajuste (decisão do usuário), e por isso é mais do que o
 * gráfico "Há quanto tempo as despesas esperam?".
 *
 * O clique numa barra ou num credor abre o modal de drill-down (SI-84) com
 * as mesmas linhas que o backend somou: o total do modal confere com a barra.
 */

const n = (v: string | number) => Number(v);

export const PARTES: { chave: SituacaoSecretariaCredor; rotulo: string; cor: string }[] = [
  { chave: "tramitando", rotulo: "Em tramitação", cor: GRAFICO.neutro },
  { chave: "autorizado", rotulo: "Autorizado e não pago", cor: GRAFICO.alerta },
  { chave: "pago_mes", rotulo: "Pago no mês", cor: GRAFICO.positivo },
];

const ROTULO_PARTE = Object.fromEntries(PARTES.map((p) => [p.chave, p.rotulo])) as Record<
  SituacaoSecretariaCredor,
  string
>;

function valorDaParte(s: SecretariaVisaoGeral, parte: SituacaoSecretariaCredor) {
  if (parte === "tramitando") return n(s.em_tramitacao);
  if (parte === "autorizado") return n(s.autorizado_nao_pago);
  return n(s.pago_no_mes);
}

/** CNPJ por extenso; CPF (MEI, autônomo) mascarado, como manda a LGPD. */
export function fmtDocumento(doc: string | null): string {
  if (!doc) return "—";
  const d = soDigitos(doc);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
  return doc;
}

const plural = (qtd: number, um: string, varios: string) =>
  `${qtd.toLocaleString("pt-BR")} ${qtd === 1 ? um : varios}`;

/* ------------------------------------------------------------- detalhe -- */

const COLUNAS_DETALHE: ColunaDrillDown<ItemSecretariaCredor>[] = [
  {
    titulo: "Situação",
    celula: (i) => (
      <span className="inline-flex flex-col items-start gap-0.5">
        <span>{ROTULO_PARTE[i.situacao]}</span>
        {i.situacao_tramitacao?.startsWith("AJUSTE") && <Badge intent="warning">em ajuste</Badge>}
      </span>
    ),
  },
  { titulo: "Secretaria", celula: (i) => i.secretaria ?? "—" },
  {
    titulo: "Credor",
    celula: (i) => (
      <>
        <span className="block font-medium text-foreground">{i.nome_fornecedor}</span>
        <span className="block text-xs text-foreground-muted">
          {i.descricao}
          {i.qtd_parcelas && i.qtd_parcelas > 1 ? ` · parcela ${i.parcela_numero}/${i.qtd_parcelas}` : ""}
        </span>
      </>
    ),
  },
  {
    titulo: "Data",
    celula: (i) => (
      <span className="tabular-nums">
        {i.situacao === "autorizado" ? "vence " : i.situacao === "pago_mes" ? "pago em " : "desde "}
        {fmtData(i.data)}
      </span>
    ),
  },
  { titulo: "Valor", celula: (i) => fmtMoeda(i.valor), alinhar: "direita" },
];

type Alvo =
  | { tipo: "secretaria"; s: SecretariaVisaoGeral }
  | { tipo: "credor"; c: CredorVisaoGeral };

function Detalhe({ alvo, unidade, onFechar }: { alvo: Alvo; unidade?: number; onFechar: () => void }) {
  const params =
    alvo.tipo === "secretaria"
      ? { unidade, id_unidade: alvo.s.id_unidade ?? undefined }
      : { unidade, id_fornecedor: alvo.c.id_fornecedor ?? undefined };
  const q = useQuery({
    queryKey: ["pag-secretarias-credores-detalhe", params],
    queryFn: () => api.pagamentos.detalheSecretariaCredor(params),
  });
  const total = alvo.tipo === "secretaria" ? n(alvo.s.total) : n(alvo.c.em_aberto) + n(alvo.c.pago_no_mes);
  return (
    <DrillDown
      aberto
      onFechar={onFechar}
      tamanho="xl"
      titulo={alvo.tipo === "secretaria" ? alvo.s.nome : alvo.c.nome}
      descricao={
        alvo.tipo === "secretaria"
          ? "Os processos da secretaria: em tramitação (inclusive em ajuste), autorizados e não pagos (por parcela) e pagos no mês."
          : `${fmtDocumento(alvo.c.cnpj_cpf)} · em aberto (em tramitação + autorizado e não pago) e pago no mês, sem folha nem benefício a pessoa física.`
      }
      itens={q.data?.itens}
      carregando={q.isLoading}
      erro={q.isError ? "Não foi possível carregar os processos." : null}
      chave={(i) => i.chave}
      hrefItem={(i) => `/m/pagamentos/solicitacoes/${i.id_debito}`}
      colunas={COLUNAS_DETALHE}
      valorItem={(i) => n(i.valor)}
      unidade={["lançamento", "lançamentos"]}
      destaque={(is) => {
        const ajuste = is.filter((i) => i.situacao_tramitacao?.startsWith("AJUSTE")).length;
        return ajuste ? `${ajuste.toLocaleString("pt-BR")} em ajuste` : null;
      }}
      conferencia={{ valorNoCartao: total, medida: "valor" }}
    />
  );
}

/* ---------------------------------------------------------- secretarias -- */

function Legenda() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted" aria-label="Legenda">
      {PARTES.map((p) => (
        <li key={p.chave} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.cor }} aria-hidden="true" />
          {p.rotulo}
        </li>
      ))}
    </ul>
  );
}

function BarrasPorSecretaria({
  secretarias,
  abrir,
}: {
  secretarias: SecretariaVisaoGeral[];
  abrir: (s: SecretariaVisaoGeral) => void;
}) {
  if (secretarias.length === 0) {
    return <p className="py-6 text-center text-sm text-foreground-muted">Nenhuma despesa em andamento.</p>;
  }
  const max = Math.max(...secretarias.map((s) => n(s.total))) || 1;
  return (
    <div className="space-y-3">
      <Legenda />
      <ol className="space-y-1">
        {secretarias.map((s) => (
          <li key={s.id_unidade ?? "sem"}>
            <button
              type="button"
              onClick={() => abrir(s)}
              aria-label={`${s.nome}: ${fmtMoeda(s.total)} — ver os processos`}
              className="-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1.5 text-left transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium text-foreground" title={s.nome}>
                  {s.nome}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  {fmtMoeda(s.total)}
                  <span className="ml-1.5 text-xs font-normal text-foreground-subtle">
                    {plural(s.qtd_processos, "processo", "processos")}
                  </span>
                </span>
              </span>
              <span
                className="mt-1 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted"
                style={{ width: `${Math.max(2, (n(s.total) / max) * 100)}%` }}
                aria-hidden="true"
              >
                {PARTES.map((p) =>
                  valorDaParte(s, p.chave) > 0 ? (
                    <span
                      key={p.chave}
                      className="h-full first:rounded-l-full last:rounded-r-full"
                      style={{ flexGrow: valorDaParte(s, p.chave), backgroundColor: p.cor }}
                    />
                  ) : null,
                )}
              </span>
              {/* Os três valores escritos, como o card pede. */}
              <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-foreground-muted">
                {PARTES.map((p) => (
                  <span key={p.chave} className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: p.cor }} aria-hidden="true" />
                    {p.rotulo}{" "}
                    <strong className="tabular-nums text-foreground">{fmtMoeda(valorDaParte(s, p.chave))}</strong>
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------- credores -- */

function TabelaCredores({
  credores,
  abrir,
}: {
  credores: CredorVisaoGeral[];
  abrir: (c: CredorVisaoGeral) => void;
}) {
  if (credores.length === 0) {
    return <p className="py-6 text-center text-sm text-foreground-muted">Nenhum credor com valor em aberto ou pago no mês.</p>;
  }
  return (
    <Table variant="flat">
      <THead>
        <tr>
          <TH>Credor</TH>
          <TH className="text-right">Pedidos</TH>
          <TH className="text-right">Em aberto</TH>
          <TH className="text-right">Pago no mês</TH>
          <TH className="text-right">Participação</TH>
        </tr>
      </THead>
      <TBody>
        {credores.map((c) => (
          <TR key={c.id_fornecedor ?? "demais"}>
            <TD>
              {c.id_fornecedor !== null ? (
                <button
                  type="button"
                  onClick={() => abrir(c)}
                  className="text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {c.nome}
                </button>
              ) : (
                <span className="font-medium text-foreground-muted">{c.nome}</span>
              )}
              {c.cnpj_cpf && (
                <span className="block text-xs tabular-nums text-foreground-muted">{fmtDocumento(c.cnpj_cpf)}</span>
              )}
            </TD>
            <TD className="text-right tabular-nums">{c.qtd_pedidos.toLocaleString("pt-BR")}</TD>
            <TD className="text-right tabular-nums">{fmtMoeda(c.em_aberto)}</TD>
            <TD className="text-right tabular-nums">{fmtMoeda(c.pago_no_mes)}</TD>
            <TD className="text-right tabular-nums">
              {n(c.participacao).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/* ---------------------------------------------------------------- seção -- */

export function SecretariasECredores({ unidade }: { unidade?: number }) {
  const q = useQuery({
    queryKey: ["pag-secretarias-credores", unidade],
    queryFn: () => api.pagamentos.secretariasCredores(unidade),
    placeholderData: (anterior) => anterior,
  });
  const drill = useDrillDown<Alvo>();
  const dados = q.data;

  if (q.isError) {
    return (
      <p role="alert" className="rounded-card border border-border bg-surface-1 px-5 py-4 text-sm text-foreground-muted">
        Não foi possível carregar as secretarias e os credores.
      </p>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <QuadroGrafico
          pergunta="Quanto cada secretaria tem a caminho?"
          resposta={
            dados
              ? `${fmtMoeda(dados.total_em_tramitacao)} em tramitação · ${fmtMoeda(dados.total_autorizado_nao_pago)} autorizados e não pagos · ${fmtMoeda(dados.total_pago_no_mes)} pagos no mês`
              : "Carregando…"
          }
        >
          {dados && (
            <BarrasPorSecretaria secretarias={dados.secretarias} abrir={(s) => drill.abrir({ tipo: "secretaria", s })} />
          )}
        </QuadroGrafico>
        <QuadroGrafico
          pergunta="Quem são os maiores credores?"
          resposta={
            dados
              ? `Em aberto (em tramitação + autorizado e não pago) e pago no mês. Sem folha de pagamento nem benefícios a pessoa física${
                  n(dados.fora_dos_credores) > 0 ? ` (${fmtMoeda(dados.fora_dos_credores)} fora da tabela)` : ""
                }.`
              : "Carregando…"
          }
        >
          {dados && <TabelaCredores credores={dados.credores} abrir={(c) => drill.abrir({ tipo: "credor", c })} />}
        </QuadroGrafico>
      </div>
      {drill.pedido && (
        <Detalhe alvo={drill.pedido} unidade={unidade} onFechar={drill.fechar} />
      )}
    </>
  );
}
