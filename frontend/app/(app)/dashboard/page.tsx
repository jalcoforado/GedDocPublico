"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Inbox,
  Layers,
  ShieldAlert,
  TimerOff,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";

import { PageHeader } from "@/components/ui/page-header";
import { UnidadePicker } from "@/components/UnidadePicker";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { KpiCard } from "@/components/ui/kpi-card";
import { Select } from "@/components/ui/select";
import { SectionCard } from "@/components/ui/section-card";
import { SkeletonKpi } from "@/components/ui/skeleton";
import {
  dashboardApi,
  dashboardExportCsvUrl,
  dashboardExportPdfUrl,
  servicosApi,
  type ApiError,
  type DashboardKpis,
} from "@/lib/api";
import { BARRA_ATIVA, EIXO, GRAFICO, SERIES } from "@/lib/chart-theme";
import { cn } from "@/lib/utils";
import { fmtDataIntl } from "@/lib/datas";

const PERIODOS = [
  { value: 7, label: "7 dias" },
  { value: 30, label: "30 dias" },
  { value: 90, label: "90 dias" },
  { value: 365, label: "1 ano" },
];

const PIE_COLORS = SERIES;

// Caixa do tooltip do recharts no tema (o padrão é branca, fixa, e no escuro
// virava um bloco claro sobre o gráfico).
const DICA = {
  contentStyle: {
    background: "hsl(var(--surface-1))",
    border: `1px solid ${GRAFICO.grade}`,
    borderRadius: 8,
    color: GRAFICO.texto,
    fontSize: 12,
  },
  labelStyle: { color: GRAFICO.texto },
  cursor: { fill: GRAFICO.cursor, stroke: GRAFICO.grade },
} as const;

function fmtNum(n: number | null | undefined, decimals = 0): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

/** Rótulo do ponto da série. `dia` é o balde do `date_trunc('day')` do
 *  backend (`2026-12-16T00:00:00`): um DIA, não um instante — converter de
 *  fuso o jogaria para a véspera. Lido como data civil. */
function fmtDia(s: string): string {
  return fmtDataIntl(s.slice(0, 10), { day: "2-digit", month: "short" });
}


export default function DashboardPage() {
  const [periodo, setPeriodo] = useState<number>(30);
  const [idUnidade, setIdUnidade] = useState<number | null>(null);
  // PR 5a — filtros novos
  const [idServico, setIdServico] = useState<number | null>(null);
  const [incluirLegado, setIncluirLegado] = useState<boolean>(true);

  const servicosQ = useQuery({
    queryKey: ["dashboard-servicos-filter"],
    queryFn: () => servicosApi.list(false),
    staleTime: 5 * 60_000,
  });

  const exportParams = {
    periodo,
    id_unidade: idUnidade ?? undefined,
    id_servico: idServico ?? undefined,
    incluir_legado: incluirLegado,
  };

  const q = useQuery({
    queryKey: [
      "dashboard-kpis",
      { periodo, idUnidade, idServico, incluirLegado },
    ],
    queryFn: () =>
      dashboardApi.kpis({
        periodo,
        id_unidade: idUnidade ?? undefined,
        id_servico: idServico ?? undefined,
        incluir_legado: incluirLegado,
      }),
    refetchInterval: 60_000,
    retry: (failureCount, error) => {
      // 403 não tem retry — usuário sem permissão precisa ver feedback agora.
      if ((error as ApiError)?.status === 403) return false;
      return failureCount < 2;
    },
  });

  if (q.isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-xl bg-surface-2/40" />
        {/* FilterBar skeleton (UX-1 Fase E). */}
        <div className="h-16 animate-pulse rounded-lg bg-surface-2/40" />
        {/* 3 grids x 4 KpiSkeletons = 12 placeholders alinhados com as
            3 SectionCards renderizadas no estado normal. */}
        {Array.from({ length: 3 }).map((_, g) => (
          <div
            key={g}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonKpi key={i} />
            ))}
          </div>
        ))}
        <div className="h-64 animate-pulse rounded-lg bg-surface-2/40" />
        {/* PR 5a — skeleton do ranking por serviço */}
        <div
          className="h-48 animate-pulse rounded-lg bg-surface-2/40"
          data-testid="dashboard-ranking-skeleton"
        />
      </div>
    );
  }

  // PR 5a — D-PERMISSAO: 403 explícito.
  if (q.error && (q.error as ApiError)?.status === 403) {
    return (
      <div
        className="rounded-lg border border-danger/40 bg-danger-soft p-6 text-sm text-danger-soft-foreground"
        data-testid="dashboard-403"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 flex-none" aria-hidden="true" />
          <div>
            <p className="font-semibold">Sem permissão para o dashboard</p>
            <p className="mt-1 text-xs opacity-90">
              Solicite ao administrador municipal a permissão{" "}
              <code className="rounded bg-surface-1 px-1 py-0.5">dashboard</code>{" "}
              no seu grupo de acesso.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (q.error || !q.data) {
    return (
      <div className="rounded-lg border border-danger/40 bg-danger-soft p-4 text-sm text-danger-soft-foreground">
        Erro ao carregar dashboard: {(q.error as Error)?.message ?? "sem dados"}
      </div>
    );
  }

  const d: DashboardKpis = q.data;

  return (
    // data-full-width: dashboard usa a largura toda (opt-out do max-w-7xl do layout, spec §12.2)
    <div data-full-width className="space-y-6">
      <PageHeader
        variant="hero"
        icon={TrendingUp}
        title="Dashboard executivo"
        description="Visão consolidada da operação. Filtre por unidade, serviço e período; compare com o período anterior e exporte quando precisar."
      />

      {/* UX-1 Fase E: FilterBar separada do PageHeader. Lógica, query
          params e chamadas de API preservados byte-a-byte. */}
      <FilterBar ariaLabel="Filtros do dashboard">
        <FilterBar.Group label="Unidade" className="w-full sm:w-64">
          <UnidadePicker
            value={idUnidade}
            onChange={setIdUnidade}
            placeholder="Todas as unidades"
          />
        </FilterBar.Group>
        <FilterBar.Group label="Serviço" className="w-full sm:w-64">
          <Select
            value={idServico ?? ""}
            onChange={(e) =>
              setIdServico(e.target.value ? Number(e.target.value) : null)
            }
            aria-label="Filtrar por serviço"
            data-testid="dashboard-filtro-servico"
          >
            <option value="">Todos os serviços</option>
            {(servicosQ.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.nome}
              </option>
            ))}
          </Select>
        </FilterBar.Group>
        <FilterBar.Group label="Legado">
          <label
            className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-1 px-3 text-xs text-foreground"
            title="Processos sem serviço vinculado (anteriores ao Catálogo). Quando há filtro de serviço, este toggle não tem efeito."
          >
            <Checkbox
              checked={incluirLegado}
              onChange={(e) => setIncluirLegado(e.target.checked)}
              disabled={idServico !== null}
              data-testid="dashboard-toggle-legado"
              aria-label="Incluir processos legados (sem serviço)"
            />
            <span>Incluir legado</span>
          </label>
        </FilterBar.Group>
        <FilterBar.Group label="Período">
          <div className="flex rounded-md border border-border bg-surface-1 p-0.5">
            {PERIODOS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => setPeriodo(p.value)}
                className={cn(
                  "h-10 rounded px-3 text-xs font-medium transition-colors duration-fast",
                  periodo === p.value
                    ? "bg-brand text-primary-foreground shadow-sm"
                    : "text-foreground-muted hover:bg-muted",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </FilterBar.Group>
        {/* Exportações como Button, na mesma régua (h-11) dos filtros e com o
            rótulo no mesmo estilo dos outros grupos. */}
        <FilterBar.Actions>
          <FilterBar.Group label="Exportar">
            <div className="flex gap-2">
              <Button asChild variant="secondary">
                <a
                  href={dashboardExportPdfUrl(exportParams, false)}
                  target="_blank"
                  rel="noreferrer"
                  title="Baixar PDF"
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  PDF
                </a>
              </Button>
              <Button asChild variant="secondary">
                <a
                  href={dashboardExportCsvUrl(exportParams)}
                  target="_blank"
                  rel="noreferrer"
                  title="Baixar CSV"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  CSV
                </a>
              </Button>
            </div>
          </FilterBar.Group>
        </FilterBar.Actions>
      </FilterBar>

      {/* UX-1 Fase E: SectionCard agrupando KPIs por tema. Tooltips
          (via `title`) explicam termos potencialmente confusos sem
          sobrecarregar o card visualmente. Dados e cálculos
          preservados byte-a-byte. */}

      <SectionCard
        icon={TrendingUp}
        title="Visão geral"
        description="Volume, conclusão e SLA do workflow no período."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            label="Abertos no período"
            value={fmtNum(d.volume.abertos_periodo)}
            hint={`${d.volume.externos_periodo} externos · ${d.volume.sigilosos_periodo} sigilosos`}
            icon={FileText}
            current={d.volume.abertos_periodo}
            previous={d.comparativo.abertos_anterior}
          />
          <KpiCard
            label="Ativos agora"
            value={fmtNum(d.volume.ativos_hoje)}
            hint="snapshot hoje (sem comparativo)"
            icon={TrendingUp}
          />
          <KpiCard
            label="Concluídos no período"
            value={fmtNum(d.conclusao.arquivados_periodo)}
            hint={
              d.conclusao.taxa_conclusao_pct !== null
                ? `Taxa: ${fmtPct(d.conclusao.taxa_conclusao_pct)}`
                : undefined
            }
            icon={CheckCircle2}
            intent="success"
            current={d.conclusao.arquivados_periodo}
            previous={d.comparativo.arquivados_anterior}
          />
          <KpiCard
            label="Tempo médio"
            value={
              d.conclusao.tempo_medio_dias !== null
                ? `${fmtNum(d.conclusao.tempo_medio_dias, 1)}d`
                : "—"
            }
            hint="abertura → conclusão"
            icon={Clock}
            current={d.conclusao.tempo_medio_dias}
            previous={d.comparativo.tempo_medio_dias_anterior}
            lowerIsBetter
          />
          <div
            title="Alertas de SLA por etapa do workflow (PR pré-5b). Difere do prazo end-to-end por serviço, exibido na seção 'Prazos por serviço' abaixo."
          >
            <KpiCard
              label="SLA pendentes"
              value={fmtNum(d.sla.pendentes)}
              hint="alertas de etapa não resolvidos"
              icon={AlertTriangle}
              intent={d.sla.pendentes > 0 ? "warning" : "default"}
            />
          </div>
          <KpiCard
            label="SLA resolvidos"
            value={fmtNum(d.sla.resolvidos_periodo)}
            hint="no período"
            icon={CheckCircle2}
            intent="success"
            current={d.sla.resolvidos_periodo}
            previous={d.comparativo.sla_resolvidos_anterior}
          />
        </div>
      </SectionCard>

      {/* PR 5a — KPIs documental + complementação. PR 5a-fix: card extra
          para `sem_documentos_exigidos`, separado de `checklist_completo`. */}
      <SectionCard
        icon={Layers}
        title="Documentação e complementações"
        description="Estado dos checklists obrigatórios e pedidos de complementação documental."
      >
        <div
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="dashboard-pr5a-kpis"
        >
          <KpiCard
            label="Checklist pendente"
            value={fmtNum(d.documental.checklist_pendente)}
            hint="nenhum obrigatório enviado"
            icon={Layers}
            intent={d.documental.checklist_pendente > 0 ? "warning" : "default"}
          />
          <KpiCard
            label="Checklist completo"
            value={fmtNum(d.documental.checklist_completo)}
            hint="todos os obrigatórios enviados"
            icon={CheckCircle2}
            intent="success"
          />
          <div
            title="Processos cujo serviço não exige documentos obrigatórios. Não entra no cálculo de checklist pendente/completo."
          >
            <KpiCard
              label="Sem documentos exigidos"
              value={fmtNum(d.documental.sem_documentos_exigidos)}
              hint="serviço sem obrigatórios aplicáveis"
              icon={Layers}
            />
          </div>
          <KpiCard
            label="Complementações abertas"
            value={fmtNum(d.complementacao.abertas_agora)}
            hint={`${d.complementacao.processos_com_aberta_agora} processo(s)`}
            icon={AlertTriangle}
            intent={d.complementacao.abertas_agora > 0 ? "warning" : "default"}
          />
          <div
            title="Tempo médio entre o pedido do servidor e a resposta do cidadão, no período."
          >
            <KpiCard
              label="Tempo médio de resposta"
              value={
                d.complementacao.tempo_medio_resposta_dias !== null
                  ? `${fmtNum(d.complementacao.tempo_medio_resposta_dias, 1)}d`
                  : "—"
              }
              hint="cidadão → respondida"
              icon={Clock}
            />
          </div>
        </div>
      </SectionCard>

      {/* PR 5b — Bloco prazos end-to-end. D-NOME: NÃO é "sla" (workflow). */}
      <SectionCard
        icon={Clock}
        title="Prazos por serviço"
        description="Prazo end-to-end por serviço (PR 5b). Difere do SLA de etapa do workflow."
      >
        <div
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="dashboard-pr5b-prazos"
        >
          <KpiCard
            label="Dentro do prazo"
            value={fmtNum(d.prazos.dentro_do_prazo)}
            hint="snapshot — em andamento"
            icon={Clock}
            intent={d.prazos.dentro_do_prazo > 0 ? "success" : "default"}
          />
          <div title="Em andamento, com folga restante ≤ 20% do prazo do serviço.">
            <KpiCard
              label="Vencendo"
              value={fmtNum(d.prazos.vencendo)}
              hint="restam ≤ 20% do prazo"
              icon={AlertTriangle}
              intent={d.prazos.vencendo > 0 ? "warning" : "default"}
            />
          </div>
          <KpiCard
            label="Atrasado"
            value={fmtNum(d.prazos.atrasado)}
            hint="snapshot — em andamento"
            icon={AlertCircle}
            intent={d.prazos.atrasado > 0 ? "danger" : "default"}
          />
          <div
            title="Processos sem prazo cadastrado (legado ou serviço sem prazo definido). NÃO entra no cálculo de % no prazo."
          >
            <KpiCard
              label="Sem prazo"
              value={fmtNum(d.prazos.sem_prazo)}
              hint="legado ou serviço sem prazo"
              icon={TimerOff}
            />
          </div>
          <KpiCard
            label="% no prazo"
            value={fmtPct(d.prazos.percentual_no_prazo)}
            hint="snapshot — exclui sem prazo"
            icon={TrendingUp}
            intent={
              d.prazos.percentual_no_prazo !== null &&
              d.prazos.percentual_no_prazo >= 80
                ? "success"
                : d.prazos.percentual_no_prazo !== null &&
                    d.prazos.percentual_no_prazo < 50
                  ? "danger"
                  : "default"
            }
          />
          <KpiCard
            label="Concluídos no prazo"
            value={fmtNum(d.prazos.concluido_no_prazo_periodo)}
            hint="arquivados no período"
            icon={CheckCircle2}
            intent="success"
          />
          <div title="Processos arquivados no período cujo arquivamento ocorreu após a data prevista do serviço.">
            <KpiCard
              label="Concluídos com atraso"
              value={fmtNum(d.prazos.concluido_atrasado_periodo)}
              hint="arquivados no período"
              icon={CheckCircle2}
              intent={
                d.prazos.concluido_atrasado_periodo > 0 ? "warning" : "default"
              }
            />
          </div>
          <KpiCard
            label="Tempo médio de atraso"
            value={
              d.prazos.tempo_medio_atraso_dias !== null
                ? `${fmtNum(d.prazos.tempo_medio_atraso_dias, 1)}d`
                : "—"
            }
            hint="andamento + concluídos atrasados"
            icon={CalendarClock}
          />
        </div>
      </SectionCard>

      {/* Série temporal */}
      <Card>
        <CardHeader>
          <CardTitle>Processos abertos por dia</CardTitle>
        </CardHeader>
        <CardContent>
          {d.serie_temporal.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="Sem processos no período"
              description="Tente um período maior ou remova filtros."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={d.serie_temporal.map((s) => ({
                    dia: fmtDia(s.dia),
                    count: s.count,
                  }))}
                  margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} />
                  <XAxis dataKey="dia" {...EIXO} />
                  <YAxis allowDecimals={false} {...EIXO} />
                  <Tooltip {...DICA} />
                  <Line
                    type="monotone"
                    dataKey="count"
                    stroke={GRAFICO.principal}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Breakdowns lado a lado */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Por tipo de processo (top 5)</CardTitle>
          </CardHeader>
          <CardContent>
            {d.por_tipo.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="Sem dados no período"
                description="Tente um período maior ou remova filtros."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={d.por_tipo}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label={(props: { name?: string | number }) =>
                        String(props.name ?? "")
                      }
                    >
                      {d.por_tipo.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip {...DICA} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Por unidade (top 10)</CardTitle>
          </CardHeader>
          <CardContent>
            {d.por_unidade.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="Sem dados no período"
                description="Tente um período maior ou remova filtros."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={d.por_unidade}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 80, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} />
                    <XAxis type="number" allowDecimals={false} {...EIXO} />
                    <YAxis
                      dataKey="label"
                      type="category"
                      width={120}
                      {...EIXO}
                    />
                    <Tooltip {...DICA} cursor={false} />
                    <Bar activeBar={BARRA_ATIVA} dataKey="count" fill={GRAFICO.principal} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Por assunto (top 10)</CardTitle>
        </CardHeader>
        <CardContent>
          {d.por_assunto.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="Sem dados no período"
              description="Tente um período maior ou remova filtros."
            />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={d.por_assunto}
                  layout="vertical"
                  margin={{ top: 5, right: 20, left: 80, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={GRAFICO.grade} />
                  <XAxis type="number" allowDecimals={false} {...EIXO} />
                  <YAxis
                    dataKey="label"
                    type="category"
                    width={160}
                    {...EIXO}
                  />
                  <Tooltip {...DICA} cursor={false} />
                  <Bar activeBar={BARRA_ATIVA} dataKey="count" fill={GRAFICO.secundaria} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* PR 5a — ranking por serviço */}
      <Card data-testid="dashboard-ranking-servicos">
        <CardHeader>
          <CardTitle>Por serviço (top 10)</CardTitle>
        </CardHeader>
        <CardContent>
          {d.por_servico.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="Sem dados no período"
              description="Tente um período maior ou remova filtros."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-left text-xs uppercase tracking-wide text-foreground-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Serviço</th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Processos
                    </th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Compl. abertas
                    </th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Compl. respondidas
                    </th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Pendente
                    </th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Parcial
                    </th>
                    <th className="py-2 pr-4 text-right font-medium tabular-nums">
                      Completo
                    </th>
                    {/* PR 5a-fix */}
                    <th
                      className="py-2 pr-4 text-right font-medium tabular-nums"
                      title="Processos sem obrigatórios aplicáveis"
                    >
                      S/Docs
                    </th>
                    {/* PR 5b */}
                    <th
                      className="py-2 text-right font-medium tabular-nums"
                      title="Processos NÃO concluídos com prazo vencido"
                    >
                      Atrasados
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.por_servico.map((it) => {
                    const legado = it.id_servico === null;
                    return (
                      <tr
                        key={`${it.id_servico ?? "legado"}`}
                        className={cn(
                          "border-b border-border/60 last:border-0",
                          legado && "bg-warning-soft/30",
                        )}
                        data-testid={
                          legado
                            ? "dashboard-ranking-legado"
                            : "dashboard-ranking-item"
                        }
                      >
                        <td className="py-2 pr-4">
                          {legado ? (
                            <span className="italic text-warning-soft-foreground">
                              {it.nome} — legado
                            </span>
                          ) : (
                            it.nome
                          )}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.count)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.complementacoes_abertas)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.complementacoes_respondidas_periodo)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.checklist_pendente)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.checklist_parcial)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.checklist_completo)}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {fmtNum(it.sem_documentos_exigidos)}
                        </td>
                        {/* PR 5b */}
                        <td
                          className={cn(
                            "py-2 text-right tabular-nums",
                            it.atrasados > 0 && "font-semibold text-danger",
                          )}
                        >
                          {fmtNum(it.atrasados)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
