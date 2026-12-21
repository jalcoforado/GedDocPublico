"use client";

import { useQuery } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { QuadroGrafico } from "@/components/home/graficos";
import { DrillDespesas, DrillParcelas, parcelaDoItem } from "@/components/pagamentos/DrillDespesas";
import { DrillAtalhos, DrillBotaoNaFrase, indiceDaBarra, useDrillDown } from "@/components/ui/drill-down";
import { SetaClique, SinalClique } from "@/components/ui/sinal-clique";
import { api } from "@/lib/api";
import { EIXO, GRAFICO } from "@/lib/chart-theme";

/**
 * Os três gráficos da Visão geral.
 *
 * A tela já contava QUANTAS despesas estão em cada etapa. Estes respondem o
 * que a contagem não responde, e por isso não repetem a aba Indicadores:
 *
 * - **Valor parado por etapa** — cinco despesas de R$ 2 mil e cinco de R$ 2
 *   milhões dão a mesma contagem e pedem urgências opostas.
 * - **Envelhecimento** — dez itens parados há 2 dias é saudável; os mesmos dez
 *   parados há 40 dias é um problema, e os dois aparecem como "10".
 * - **Ritmo semanal** — a fila cresce, encolhe ou está estável? Duas colunas
 *   por semana (entraram × autorizadas, SI-83). Sem isso não
 *   dá para saber se o acúmulo é pontual ou tendência.
 *
 * `unidade` (SI-95) recorta os três — e os drills — pela secretaria de origem
 * da despesa; o backend aplica o mesmo filtro no número e na lista.
 */

const fmtBRL = (v: number | string) =>
  Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** `unknown` e não `number`: o `LabelList` do recharts entrega `RenderableText`
 *  (string | number | undefined), e tipar como number quebra a build. Mesmo
 *  padrão do `fmtBRLCompacto` da tela de Indicadores. */
function fmtCompacto(v: unknown): string {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  if (Number.isNaN(n)) return "—";
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    // Sem o mínimo zero, a moeda força uma casa: "R$ 206,0 mil" (SI-95).
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

/** Faixa de envelhecimento → cor. Quanto mais velho, mais quente: a escala é
 *  a própria mensagem, e cor única faria o gráfico só repetir a tabela. */
const COR_FAIXA = [
  GRAFICO.positivo,
  GRAFICO.principal,
  GRAFICO.secundaria,
  GRAFICO.alerta,
  GRAFICO.negativo,
];

function TooltipValor({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { rotulo?: string; faixa?: string; qtd: number; valor: number } }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-surface-1 px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-foreground">{p.rotulo ?? p.faixa}</p>
      <p className="tabular-nums text-foreground-muted">
        {fmtBRL(p.valor)} · {p.qtd} {p.qtd === 1 ? "despesa" : "despesas"}
      </p>
    </div>
  );
}

/** As duas colunas do "A fila está crescendo ou encolhendo?" (SI-83). A
 *  `dica` repete, por coluna, a regra que a nota sob o gráfico resume. */
const SERIES_FLUXO = {
  entraram: {
    nome: "Entraram",
    cor: GRAFICO.principal,
    dica: "despesas criadas nesta semana",
  },
  autorizadas: {
    nome: "Autorizadas",
    cor: GRAFICO.positivo,
    dica: "autorizações realizadas nesta semana",
  },
} as const;

export function TooltipFluxo({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: { rotulo: string; entraram: number; autorizadas: number } }[];
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="max-w-64 rounded-md border border-border bg-surface-1 px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-foreground">Semana de {p.rotulo}</p>
      {(["entraram", "autorizadas"] as const).map((k) => (
        <p key={k} className="mt-1 text-foreground-muted">
          <span
            aria-hidden
            className="mr-1.5 inline-block h-2 w-2 rounded-sm align-middle"
            style={{ background: SERIES_FLUXO[k].cor }}
          />
          <span className="font-semibold tabular-nums text-foreground">
            {SERIES_FLUXO[k].nome}: {p[k]}
          </span>{" "}
          — {SERIES_FLUXO[k].dica}
        </p>
      ))}
    </div>
  );
}

/**
 * Moldura do Painel de controle do protocolo (`QuadroGrafico`, SI-82): o
 * título é a PERGUNTA que o gráfico responde e o contexto vem logo abaixo.
 * A leitura derivada do dado — o que o antigo `GraficoCard` punha no rodapé —
 * continua no rodapé, para não se perder na troca.
 */
function Quadro({
  leitura,
  children,
  ...props
}: ComponentProps<typeof QuadroGrafico> & { leitura?: ReactNode }) {
  return (
    <QuadroGrafico {...props}>
      {children}
      {leitura && (
        <p className="mt-3 border-t border-border pt-3 text-xs text-foreground-muted">{leitura}</p>
      )}
    </QuadroGrafico>
  );
}

/** Uma barra do "Despesas por etapa", como o gráfico a mostrou. */
interface EtapaClicada {
  chave: string;
  rotulo: string;
  qtd: number;
  valor: number;
}

/** Qual número do panorama foi clicado (SI-85). Um modal só atende os três
 *  gráficos: cada um diz o que é e o número que mostrou. */
type PedidoPanorama =
  | ({ tipo: "etapa" } & EtapaClicada)
  | { tipo: "faixa"; indices: number[]; faixa: string; qtd: number; valor: number }
  | { tipo: "semana"; semana: string; rotulo: string; serie: "entraram" | "autorizadas"; qtd: number };

/** O que cada barra abre (SI-85). As duas últimas são de PARCELA: depois de
 *  autorizada, o que anda é a parcela, e é ela que a barra soma. */
const DRILL_ETAPA: Record<string, { titulo: string; descricao: string; fila: { href: string; rotulo: string } }> = {
  gestor: {
    titulo: "Despesas com o gestor",
    descricao: "Enviadas pelo solicitante, esperando a decisão do gestor.",
    fila: { href: "/m/pagamentos/solicitacoes/gestor", rotulo: "Abrir a fila do gestor" },
  },
  validacao: {
    titulo: "Despesas em validação",
    descricao: "Aprovadas pelo gestor, esperando a validação.",
    fila: { href: "/m/pagamentos/solicitacoes/validacao", rotulo: "Abrir a fila de validação" },
  },
  autoridade: {
    titulo: "Despesas a autorizar",
    descricao: "Validadas, esperando a autorização da autoridade.",
    fila: { href: "/m/pagamentos/solicitacoes/autoridade", rotulo: "Abrir a fila de autorização" },
  },
  liberar: {
    titulo: "Parcelas a liberar",
    descricao: "Parcelas de despesas autorizadas, esperando a liberação do pagamento.",
    fila: { href: "/m/pagamentos/autorizacao?tab=pagamento", rotulo: "Abrir a fila de liberação" },
  },
  pagar: {
    titulo: "Parcelas na tesouraria",
    descricao: "Parcelas liberadas, esperando o pagamento pela tesouraria.",
    fila: { href: "/m/pagamentos/tesouraria", rotulo: "Abrir a tesouraria" },
  },
};
const ETAPAS_DE_PARCELA = new Set(["liberar", "pagar"]);
const VER_DESPESAS = { href: "/m/pagamentos/solicitacoes", rotulo: "Ver todas as despesas" };

function buscarItens(p: PedidoPanorama, unidade: number | undefined) {
  if (p.tipo === "etapa") return api.pagamentos.itensDaEtapa(p.chave, unidade);
  if (p.tipo === "faixa") {
    // Várias faixas juntas (a frase "há mais de 7 dias"): uma chamada por faixa,
    // cada uma com o filtro do gráfico, e as listas somadas.
    return Promise.all(p.indices.map((i) => api.pagamentos.itensDaFaixa(i, unidade))).then((rs) => ({
      chave: p.indices.join(","),
      rotulo: p.faixa,
      tipo: "debito" as const,
      itens: rs.flatMap((r) => r.itens),
    }));
  }
  return api.pagamentos.itensDaSemana(p.semana, p.serie, unidade);
}

/**
 * O drill-down de um número do panorama (SI-85). Busca os itens só quando
 * abre, por uma rota que usa o MESMO filtro do gráfico; a conferência compara
 * a lista com o número que o gráfico mostrou.
 */
function DrillDoPanorama({
  pedido,
  unidade,
  onFechar,
}: {
  pedido: PedidoPanorama | null;
  unidade: number | undefined;
  onFechar: () => void;
}) {
  const q = useQuery({
    queryKey: ["pag-panorama-drill", pedido, unidade],
    queryFn: () => buscarItens(pedido!, unidade),
    enabled: !!pedido,
  });
  if (!pedido) return null;
  const estado = {
    aberto: true,
    onFechar,
    carregando: q.isLoading,
    erro: q.isError ? "Não foi possível carregar os itens deste número." : null,
  };
  const itens = q.data?.itens;

  if (pedido.tipo === "etapa") {
    const cfg = DRILL_ETAPA[pedido.chave];
    const comum = {
      ...estado,
      titulo: cfg?.titulo ?? pedido.rotulo,
      descricao: cfg?.descricao,
      conferencia: { valorNoCartao: pedido.valor, medida: "valor" as const, origem: "o gráfico" },
      verTudo: cfg?.fila,
    };
    return ETAPAS_DE_PARCELA.has(pedido.chave) ? (
      <DrillParcelas {...comum} itens={itens?.map(parcelaDoItem)} />
    ) : (
      <DrillDespesas {...comum} itens={itens} comParada />
    );
  }

  if (pedido.tipo === "faixa") {
    const faixa = pedido.faixa.toLowerCase();
    return (
      <DrillDespesas
        {...estado}
        titulo={`Esperando há ${faixa}`}
        descricao={`Despesas em tramitação cuja última movimentação foi há ${faixa}.`}
        itens={itens}
        comParada
        conferencia={{ valorNoCartao: pedido.valor, medida: "valor", origem: "o gráfico" }}
        verTudo={VER_DESPESAS}
      />
    );
  }

  const autorizadas = pedido.serie === "autorizadas";
  return (
    <DrillDespesas
      {...estado}
      titulo={`${autorizadas ? "Autorizadas" : "Entraram"} na semana de ${pedido.rotulo}`}
      descricao={
        autorizadas
          ? "Autorizações realizadas nesta semana, independente de quando a despesa foi criada."
          : "Despesas criadas nesta semana, em qualquer etapa em que estejam hoje."
      }
      itens={itens}
      data={autorizadas ? { titulo: "Autorizada em", de: (d) => d.autorizado_em } : undefined}
      conferencia={{ valorNoCartao: pedido.qtd, medida: "quantidade", origem: "o gráfico" }}
      verTudo={VER_DESPESAS}
    />
  );
}

export function PanoramaVisaoGeral({
  unidade,
  depoisDasEtapas,
}: {
  unidade?: number;
  /** SI-107: o que vem logo abaixo de "Despesas por etapa do processo" e
   *  antes dos gráficos de espera e de ritmo (o fluxo de caixa e a
   *  disponibilidade por conta). Aparece mesmo com o panorama vazio,
   *  carregando ou com erro — o caixa não depende das despesas em curso. */
  depoisDasEtapas?: ReactNode;
} = {}) {
  const drill = useDrillDown<PedidoPanorama>();
  const q = useQuery({
    queryKey: ["pag-panorama", unidade],
    queryFn: () => api.pagamentos.panorama(unidade),
    // Ao trocar de secretaria, mantém os gráficos anteriores até chegar o
    // novo recorte, em vez de piscar a tela inteira.
    placeholderData: (anterior) => anterior,
  });

  /** Toda saída tem a MESMA moldura — [topo, encaixe, resto] —, para o
   *  encaixe ficar sempre na mesma posição da árvore. Se ele mudasse de
   *  lugar entre "carregando" e "carregado", o React o remontaria, e um
   *  drill aberto no fluxo de caixa fecharia sozinho. */
  const moldura = (topo: ReactNode, resto: ReactNode = null) =>
    !topo && !resto && !depoisDasEtapas ? null : (
      <div className="space-y-4">
        {topo}
        {depoisDasEtapas}
        {resto}
      </div>
    );

  if (q.isLoading) return moldura(<div className="h-64 animate-pulse rounded-card bg-surface-2/40" />);
  if (q.isError || !q.data) return moldura(null);
  const d = q.data;

  const etapas: EtapaClicada[] = d.etapas.map((e) => ({
    chave: e.chave,
    rotulo: e.rotulo,
    qtd: e.qtd,
    valor: Number(e.valor),
  }));
  const totalParado = etapas.reduce((a, e) => a + e.valor, 0);
  const qtdEmAndamento = etapas.reduce((a, e) => a + e.qtd, 0);
  const maiorEtapa = [...etapas].sort((a, b) => b.valor - a.valor)[0];

  const idades = d.envelhecimento.map((e) => ({
    faixa: e.faixa,
    qtd: e.qtd,
    valor: Number(e.valor),
  }));
  const velhos = idades
    .slice(2)
    .reduce((a, e) => ({ qtd: a.qtd + e.qtd, valor: a.valor + e.valor }), { qtd: 0, valor: 0 });

  const fluxo = d.fluxo_semanal.map((f) => ({
    semana: f.semana,
    rotulo: f.rotulo,
    entraram: f.entraram,
    autorizadas: f.autorizadas,
  }));
  const totalEntraram = fluxo.reduce((a, f) => a + f.entraram, 0);
  const totalAutorizadas = fluxo.reduce((a, f) => a + f.autorizadas, 0);
  const saldoFila = totalEntraram - totalAutorizadas;

  if (d.em_curso_qtd === 0 && totalParado === 0) {
    // Sem filtro, painel vazio some (tenant novo). Com secretaria, dizer que
    // ela não tem nada em andamento é a resposta — sumir pareceria erro.
    return moldura(
      unidade !== undefined ? (
        <p className="rounded-card border border-border bg-surface-1 px-5 py-4 text-sm text-foreground-muted shadow-card">
          Nenhuma despesa em andamento nesta secretaria.
        </p>
      ) : null,
    );
  }

  const abrirFaixa = (i: number) =>
    idades[i] && drill.abrir({ tipo: "faixa", indices: [i], ...idades[i] });
  const abrirSemana = (i: number, serie: "entraram" | "autorizadas") =>
    fluxo[i] &&
    drill.abrir({ tipo: "semana", semana: fluxo[i].semana, rotulo: fluxo[i].rotulo, serie, qtd: fluxo[i][serie] });

  return (
    <div className="space-y-4">
      <Quadro
        pergunta="Despesas por etapa do processo"
        acao={{ href: "/m/pagamentos/solicitacoes", label: "Ver despesas" }}
        sinal={<SinalClique discreto>Clique nas barras para ver os processos da etapa</SinalClique>}
        resposta={`${fmtBRL(totalParado)} em ${qtdEmAndamento} ${qtdEmAndamento === 1 ? "processo de pagamento" : "processos de pagamento"} em andamento, do pedido ao pagamento`}
        leitura={
          maiorEtapa && maiorEtapa.valor > 0 ? (
            <>
              A maior concentração está em{" "}
              <DrillBotaoNaFrase onClick={() => drill.abrir({ tipo: "etapa", ...maiorEtapa })}>
                {maiorEtapa.rotulo}
              </DrillBotaoNaFrase>:{" "}
              {fmtBRL(maiorEtapa.valor)}
              {totalParado > 0
                ? `, ${((maiorEtapa.valor / totalParado) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% do valor em andamento.`
                : "."}
            </>
          ) : null
        }
      >
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={etapas} margin={{ top: 18, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} vertical={false} />
              <XAxis dataKey="rotulo" {...EIXO} interval={0} />
              <YAxis {...EIXO} tickFormatter={fmtCompacto} width={70} />
              <Tooltip content={<TooltipValor />} cursor={false} />
              {/* Clicar na barra abre o drill-down (SI-85). Pelo teclado, o
                  mesmo drill abre pelas contagens logo abaixo do gráfico. */}
              <Bar
                className="barra-clicavel"
                dataKey="valor"
                radius={[6, 6, 0, 0]}
                barSize={46}
                cursor="pointer"
                onClick={(b) => {
                  const e = etapas[indiceDaBarra(etapas, b)];
                  if (e) drill.abrir({ tipo: "etapa", ...e });
                }}
              >
                {etapas.map((e, i) => (
                  <Cell
                    key={e.rotulo}
                    fill={i >= 3 ? GRAFICO.positivo : GRAFICO.principal}
                    fillOpacity={0.55 + i * 0.1}
                  />
                ))}
                <LabelList
                  dataKey="valor"
                  position="top"
                  formatter={fmtCompacto}
                  style={{ fill: GRAFICO.texto, fontSize: 11, fontWeight: 600 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {/* Tracejado entre as etapas (SI-82): sem ele, "Com o gestor" e "Em
            validação" com a mesma contagem liam como um número repetido. E a
            unidade é o processo de pagamento, não um "item" genérico. Com duas
            colunas (celular) o tracejado só vale entre as da mesma linha. */}
        <ul data-tutorial="etapas" aria-label="Abrir uma etapa" className="mt-3 grid grid-cols-2 gap-y-2 sm:grid-cols-5">
          {etapas.map((e) => (
            <li
              key={e.rotulo}
              className="border-dashed border-border px-3 text-xs even:border-l sm:border-l sm:first:border-l-0"
            >
              {/* Botão (SI-85): a barra do recharts não recebe foco, então é
                  por aqui que o drill-down abre pelo teclado. */}
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => drill.abrir({ tipo: "etapa", ...e })}
                className="group -mx-1.5 block w-[calc(100%+0.75rem)] rounded px-1.5 py-0.5 text-left transition-colors duration-fast hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center justify-between gap-1 text-foreground-subtle">
                  <span className="truncate">{e.rotulo}</span>
                  <SetaClique />
                </span>
                {/* SI-95: valor E quantidade, como o Ramom pediu ("R$ 206 mil ·
                    4 processos"). O valor exato fica no tooltip e no modal. */}
                <span className="block text-foreground">
                  <span className="font-semibold tabular-nums">{fmtCompacto(e.valor)}</span>
                  {" · "}
                  <span className="tabular-nums">{e.qtd}</span>{" "}
                  {e.qtd === 1 ? "processo" : "processos"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <DrillDoPanorama pedido={drill.pedido} unidade={unidade} onFechar={drill.fechar} />
      </Quadro>

      {depoisDasEtapas}

      <div className="grid gap-4 lg:grid-cols-2">
        <Quadro
          pergunta="Há quanto tempo as despesas esperam?"
          resposta="Despesas em tramitação, desde a última movimentação"
          sinal={idades.some((e) => e.qtd > 0) && <SinalClique discreto>Clique nas barras para ver as despesas</SinalClique>}
          leitura={
            velhos.qtd > 0 ? (
              <>
                <DrillBotaoNaFrase
                  onClick={() =>
                    drill.abrir({
                      tipo: "faixa",
                      indices: idades.map((_, i) => i).slice(2),
                      faixa: "mais de 7 dias",
                      qtd: velhos.qtd,
                      valor: velhos.valor,
                    })
                  }
                >
                  {velhos.qtd} {velhos.qtd === 1 ? "despesa aguarda" : "despesas aguardam"} há mais de 7
                  dias
                </DrillBotaoNaFrase>
                , somando {fmtBRL(velhos.valor)}. A mais antiga espera há {d.mais_antigo_dias}{" "}
                {d.mais_antigo_dias === 1 ? "dia" : "dias"}.
              </>
            ) : (
              <>
                Nenhuma despesa aguarda há mais de 7 dias — o fluxo está em dia. A espera mais
                longa é de{" "}
                {d.mais_antigo_dias} {d.mais_antigo_dias === 1 ? "dia" : "dias"}.
              </>
            )
          }
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={idades}
                layout="vertical"
                margin={{ top: 5, right: 56, left: 8, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} horizontal={false} />
                <XAxis type="number" hide />
                <YAxis
                  dataKey="faixa"
                  type="category"
                  width={110}
                  tick={EIXO.tick}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip content={<TooltipValor />} cursor={false} />
                <Bar
                  className="barra-clicavel"
                  dataKey="qtd"
                  radius={[0, 5, 5, 0]}
                  barSize={20}
                  cursor="pointer"
                  onClick={(b) => abrirFaixa(indiceDaBarra(idades, b))}
                >
                  {idades.map((e, i) => (
                    <Cell key={e.faixa} fill={COR_FAIXA[i] ?? GRAFICO.principal} />
                  ))}
                  <LabelList
                    dataKey="valor"
                    position="right"
                    formatter={fmtCompacto}
                    style={{ fill: GRAFICO.texto, fontSize: 11 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DrillAtalhos
            rotulo="Abrir uma faixa de espera"
            itens={idades.map((e, i) => ({
              nome: `${e.faixa}: ${e.qtd} ${e.qtd === 1 ? "despesa" : "despesas"}`,
              abrir: () => abrirFaixa(i),
            }))}
          />
        </Quadro>

        <Quadro
          pergunta="A fila está crescendo ou encolhendo?"
          resposta="Por semana: despesas que entraram ao lado das despesas autorizadas"
          sinal={
            totalEntraram + totalAutorizadas > 0 && (
              <SinalClique discreto>Clique nas barras para ver as despesas da semana</SinalClique>
            )
          }
          leitura={
            saldoFila > 0 ? (
              <>
                Entraram <strong className="font-semibold text-foreground">{saldoFila}</strong>{" "}
                {saldoFila === 1 ? "despesa a mais do que foi autorizada" : "despesas a mais do que foram autorizadas"}{" "}
                no período: a fila está crescendo.
              </>
            ) : saldoFila < 0 ? (
              <>
                Foram autorizadas{" "}
                <strong className="font-semibold text-foreground">{Math.abs(saldoFila)}</strong> a
                mais do que entraram: a fila está encolhendo.
              </>
            ) : (
              <>Entradas e autorizações empataram no período: a fila está estável.</>
            )
          }
        >
          {/* SI-83: duas colunas lado a lado por semana. A linha de autorizações
              sobre as barras de entrada era difícil de comparar. */}
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={fluxo}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                barGap={3}
                barCategoryGap="22%"
              >
                <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} vertical={false} />
                <XAxis dataKey="rotulo" {...EIXO} />
                <YAxis {...EIXO} allowDecimals={false} width={32} />
                <Tooltip content={<TooltipFluxo />} cursor={false} />
                {/* itemSorter null: o recharts 3 ordena a legenda por nome
                    (alfabética), o que punha "Autorizadas" antes de "Entraram". */}
                <Legend wrapperStyle={{ fontSize: 12 }} itemSorter={null} />
                <Bar
                  className="barra-clicavel"
                  dataKey="entraram"
                  name={SERIES_FLUXO.entraram.nome}
                  fill={SERIES_FLUXO.entraram.cor}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={18}
                  cursor="pointer"
                  onClick={(b) => abrirSemana(indiceDaBarra(fluxo, b), "entraram")}
                />
                <Bar
                  className="barra-clicavel"
                  dataKey="autorizadas"
                  name={SERIES_FLUXO.autorizadas.nome}
                  fill={SERIES_FLUXO.autorizadas.cor}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={18}
                  cursor="pointer"
                  onClick={(b) => abrirSemana(indiceDaBarra(fluxo, b), "autorizadas")}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <DrillAtalhos
            rotulo="Abrir uma coluna do fluxo semanal"
            itens={fluxo.flatMap((s, i) =>
              (["entraram", "autorizadas"] as const).map((serie) => ({
                nome: `Semana de ${s.rotulo}, ${SERIES_FLUXO[serie].nome.toLowerCase()}: ${s[serie]}`,
                abrir: () => abrirSemana(i, serie),
              })),
            )}
          />
          {/* A autorização conta na semana em que FOI AUTORIZADA, não na semana
              em que a despesa entrou (decisão da squad, 01/12). O Ramom achou
              isso confuso, então a regra fica escrita no próprio gráfico. */}
          <p className="mt-2 text-xs text-foreground-subtle">
            As autorizações são contadas na semana em que foram realizadas, independente de quando a despesa foi criada.
          </p>
        </Quadro>
      </div>
    </div>
  );
}
