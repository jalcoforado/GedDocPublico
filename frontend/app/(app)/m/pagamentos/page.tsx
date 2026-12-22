"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  GitBranch,
  Inbox,
  LockOpen,
  type LucideIcon,
  MessageSquareWarning,
  Stamp,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CartaoTendencia } from "@/components/home/graficos";
import { CardsDoTopo } from "@/components/pagamentos/CardsDoTopo";
import { DisponibilidadeContas } from "@/components/pagamentos/DisponibilidadeContas";
import { DrillDespesas, DrillParcelas } from "@/components/pagamentos/DrillDespesas";
import { DrillDoPainel, type PedidoPainel } from "@/components/pagamentos/DrillDoPainel";
import { FiltroSecretaria, useSecretariaDaUrl } from "@/components/pagamentos/FiltroSecretaria";
import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { FluxoCaixaMensal } from "@/components/pagamentos/FluxoCaixaMensal";
import { NavVisaoFinanceiro } from "@/components/pagamentos/NavVisaoFinanceiro";
import { PanoramaVisaoGeral } from "@/components/pagamentos/PanoramaVisaoGeral";
import { PedirPrioridade } from "@/components/pagamentos/PedirPrioridade";
import { IndicesConstitucionais } from "@/components/pagamentos/IndicesConstitucionais";
import { SecretariasECredores } from "@/components/pagamentos/SecretariasECredores";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDrillDown } from "@/components/ui/drill-down";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SetaClique } from "@/components/ui/sinal-clique";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Debito, type FiltrosDespesa, type ParcelaFila, type PendenciaAjuste } from "@/lib/api";
import { useAuth } from "@/lib/auth";

/**
 * Visão geral de Pagamentos — o que espera pela pessoa, do pedido ao
 * pagamento (redesenho de 2026-11-06).
 *
 * Antes eram sete cartões do mesmo peso, metade deles dizendo "Nada
 * pendente", cada linha um link colorido cortado no meio, e a régua do rito
 * logo acima repetindo as etapas sem número nenhum. Agora a régua É o resumo
 * — cada etapa traz a contagem e leva à fila dela — e embaixo vem uma lista
 * só, com as filas que têm o que fazer.
 */

/** Por fila na lista: o resto está a um clique, na tela da fila. */
const MAX_POR_FILA = 5;

type Fila =
  | { tipo: "debito"; titulo: string; href: string; itens: Debito[] | null }
  | { tipo: "parcela"; titulo: string; href: string; itens: ParcelaFila[] | null };

/** Os cinco atos do rito (Lei 4.320/64), cada um somando as filas dele. */
const ETAPAS: { rotulo: string; legenda: string; icone: LucideIcon; filas: string[] }[] = [
  { rotulo: "Solicitar", legenda: "rascunhos seus", icone: FilePlus2, filas: ["Meus rascunhos"] },
  {
    rotulo: "Aprovar",
    legenda: "a validar ou decidir",
    icone: ClipboardCheck,
    filas: ["Aguardando minha validação", "Aguardando decisão do gestor"],
  },
  { rotulo: "Autorizar despesa", legenda: "a autorizar", icone: Stamp, filas: ["Aguardando autorização"] },
  { rotulo: "Liberar pagamento", legenda: "parcelas a liberar", icone: LockOpen, filas: ["Pagamentos a liberar"] },
  { rotulo: "Pagar", legenda: "parcelas a pagar", icone: Banknote, filas: ["Tesouraria — a pagar"] },
];

type Etapa = (typeof ETAPAS)[number];

/** O que cada cartão de etapa abre (SI-84 no "Autorizar despesa", SI-85 nos
 *  demais). */
const DRILL_CARTAO: Record<string, { titulo: string; descricao: string; verTudo: string }> = {
  Solicitar: {
    titulo: "Meus rascunhos",
    descricao: "Despesas que você começou e ainda não enviou ao gestor.",
    verTudo: "Abrir as solicitações",
  },
  Aprovar: {
    titulo: "Despesas a aprovar",
    descricao: "Despesas que esperam a sua validação ou a sua decisão como gestor.",
    verTudo: "Abrir a fila",
  },
  "Autorizar despesa": {
    titulo: "Despesas a autorizar",
    descricao: "Despesas que já passaram pelo gestor e pela validação e esperam a sua autorização.",
    verTudo: "Abrir a fila de autorização",
  },
  "Liberar pagamento": {
    titulo: "Parcelas a liberar",
    descricao: "Parcelas de despesas autorizadas que esperam a sua liberação.",
    verTudo: "Abrir a fila de liberação",
  },
  Pagar: {
    titulo: "Parcelas a pagar",
    descricao: "Parcelas liberadas que esperam o pagamento pela tesouraria.",
    verTudo: "Abrir a tesouraria",
  },
};

/** O valor em R$ de uma fila: o da despesa, ou o da parcela nas etapas de
 *  parcela (é a parcela que anda depois de autorizada). */
function valorDaFila(f: Fila): number {
  if (f.tipo === "parcela") return (f.itens ?? []).reduce((s, p) => s + Number(p.valor), 0);
  return (f.itens ?? []).reduce((s, d) => s + Number(d.valor_total), 0);
}

/** O número do cartão da etapa. Um lugar só: o cartão e a conferência do
 *  drill-down leem daqui, senão a conferência conferiria a lista com ela mesma.
 *  `valor` (SI-95) soma os mesmos itens que a quantidade conta. */
function totalDaEtapa(e: Etapa, filas: Fila[]) {
  const minhas = filas.filter((f) => e.filas.includes(f.titulo) && f.itens !== null);
  // Leva à primeira fila da etapa que tem algo; senão, à primeira dela.
  const destino = minhas.find((f) => (f.itens?.length ?? 0) > 0) ?? minhas[0];
  return {
    minhas,
    destino,
    total: minhas.reduce((s, f) => s + (f.itens?.length ?? 0), 0),
    valor: minhas.reduce((s, f) => s + valorDaFila(f), 0),
  };
}

/** "R$ 206 mil" — compacto como no rótulo do gráfico; o exato vai no modal. */
function fmtMoedaCompacta(v: number): string {
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

/** O drill-down de um cartão: os itens já vieram com a fila, sem fetch. Uma
 *  etapa é toda de débito ou toda de parcela ("Aprovar" junta duas filas de
 *  débito). */
function DrillDoCartao({ etapa, filas, onFechar }: { etapa: Etapa; filas: Fila[]; onFechar: () => void }) {
  const { minhas, destino, total } = totalDaEtapa(etapa, filas);
  const cfg = DRILL_CARTAO[etapa.rotulo];
  if (!cfg || !destino) return null;
  const comum = {
    aberto: true,
    onFechar,
    titulo: cfg.titulo,
    descricao: cfg.descricao,
    conferencia: { valorNoCartao: total, medida: "quantidade" as const },
    verTudo: { href: destino.href, rotulo: cfg.verTudo },
  };
  if (destino.tipo === "parcela") {
    const itens = minhas.flatMap((f) => (f.tipo === "parcela" ? (f.itens ?? []) : []));
    return <DrillParcelas {...comum} itens={itens} />;
  }
  const itens = minhas.flatMap((f) => (f.tipo === "debito" ? (f.itens ?? []) : []));
  return <DrillDespesas {...comum} itens={itens} />;
}

/**
 * As etapas no mesmo cartão do Painel de controle do protocolo
 * (`CartaoTendencia`, SI-82). Antes as cinco dividiam um retângulo só,
 * recortado por divisórias — a "borda quadrada" que destoava do resto do
 * sistema — com o rótulo pequeno demais ("Liberar pagamento").
 */
function Etapas({ filas }: { filas: Fila[] }) {
  const drill = useDrillDown<Etapa>();
  return (
    <nav aria-label="Etapas do pagamento" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {ETAPAS.map((e) => {
        const { destino, total, valor } = totalDaEtapa(e, filas);
        const comDrill = !!destino && e.rotulo in DRILL_CARTAO;
        return (
          <CartaoTendencia
            key={e.rotulo}
            rotulo={e.rotulo}
            icone={e.icone}
            href={destino?.href}
            aoAbrir={comDrill ? () => drill.abrir(e) : undefined}
            valor={destino ? total : "—"}
            // SI-95: o volume em R$ ao lado da quantidade ("R$ 206 mil ·
            // 4 processos", pedido do Ramom).
            desenho={
              destino ? (
                <span className="text-sm font-medium tabular-nums text-foreground" title={fmtMoeda(valor)}>
                  {fmtMoedaCompacta(valor)} · {total} {total === 1 ? "processo" : "processos"}
                </span>
              ) : undefined
            }
            dica={destino ? e.legenda : "sem acesso"}
          />
        );
      })}
      {drill.pedido && <DrillDoCartao etapa={drill.pedido} filas={filas} onFechar={drill.fechar} />}
    </nav>
  );
}

/**
 * O caixa na Visão geral (SI-107, pedido do Ramom): o fluxo de caixa dos
 * últimos 12 meses, com a frase do mês corrente, e a disponibilidade por
 * conta — os dois trazidos da aba Indicadores, que continua com eles. A
 * disponibilidade tomou o lugar da antiga tabela "Caixa", que repetia os
 * mesmos números sem a fonte e o bloqueado.
 *
 * Mesma consulta da aba Indicadores no período padrão (mesma chave): quem
 * troca de aba não espera de novo. A secretaria recorta só as saídas do
 * fluxo; a disponibilidade é da conta e segue consolidada.
 */
const MESES_DO_FLUXO = 12;

function CaixaDaVisaoGeral({ unidade }: { unidade?: number }) {
  const filtros: FiltrosDespesa = unidade !== undefined ? { unidade } : {};
  const q = useQuery({
    queryKey: ["pag-dashboard", MESES_DO_FLUXO, filtros],
    queryFn: () => api.pagamentos.dashboard(MESES_DO_FLUXO, filtros),
    placeholderData: (anterior) => anterior,
  });
  const drill = useDrillDown<PedidoPainel>();
  if (q.isLoading) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">Carregando o caixa…</span>
        <Skeleton aria-hidden="true" role="presentation" className="h-72 rounded-card" variant="shimmer" />
      </div>
    );
  }
  // Sem o caixa, o resto da Visão geral segue de pé: nada de erro em tela cheia.
  if (q.isError || !q.data) return null;
  const d = q.data;
  return (
    <>
      <FluxoCaixaMensal
        itens={d.fluxo_mensal}
        comSecretaria={unidade !== undefined}
        leituraDoMes
        aoAbrir={(p) => drill.abrir({ tipo: "fluxo", ...p })}
      />
      <section aria-label="Disponibilidade por conta" className="space-y-2">
        {unidade !== undefined && (
          <p className="text-xs text-foreground-subtle">
            A disponibilidade não se recorta por secretaria: saldo, disponível e comprometido são da conta
            bancária.
          </p>
        )}
        <DisponibilidadeContas
          itens={d.disponibilidade_contas ?? []}
          aoAbrirComprometido={(c) =>
            drill.abrir({
              tipo: "parcelas",
              qual: "comprometido",
              valor: Number(c.comprometido),
              conta: { id: c.id_conta, nome: c.nome },
            })
          }
        />
      </section>
      <DrillDoPainel pedido={drill.pedido} meses={MESES_DO_FLUXO} filtros={filtros} onFechar={drill.fechar} />
    </>
  );
}

function Linha({
  href,
  titulo,
  detalhe,
  valor,
  extra,
}: {
  href: string;
  titulo: string;
  detalhe: string;
  valor: string;
  extra?: ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex items-center gap-4 px-5 py-3 transition-colors duration-fast hover:bg-surface-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{titulo}</span>
          <span className="block truncate text-xs text-foreground-muted">{detalhe}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="text-sm font-medium tabular-nums text-foreground">{valor}</span>
          {extra}
        </span>
        <SetaClique />
      </Link>
    </li>
  );
}

function BlocoDaFila({ fila }: { fila: Fila }) {
  const total = fila.itens?.length ?? 0;
  return (
    <section aria-label={fila.titulo}>
      <div className="flex items-center gap-3 border-b border-border bg-surface-2/60 px-5 py-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">{fila.titulo}</h3>
        <Badge intent="warning">{total}</Badge>
        <Link
          href={fila.href}
          className="-mx-1.5 ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground"
        >
          {total > MAX_POR_FILA ? `ver as ${total}` : "abrir a fila"}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
      <ul className="divide-y divide-border">
        {fila.tipo === "debito"
          ? (fila.itens ?? []).slice(0, MAX_POR_FILA).map((d) => (
              <Linha
                key={d.id}
                href={`/m/pagamentos/solicitacoes/${d.id}`}
                titulo={d.nome_fornecedor}
                detalhe={d.descricao}
                valor={fmtMoeda(d.valor_total)}
              />
            ))
          : (fila.itens ?? []).slice(0, MAX_POR_FILA).map((p) => (
              <Linha
                key={p.id}
                href={`/m/pagamentos/solicitacoes/${p.id_debito}`}
                titulo={p.nome_fornecedor}
                detalhe={`${p.descricao_debito} · parcela ${p.numero}`}
                valor={fmtMoeda(p.valor)}
                extra={
                  p.vencida ? (
                    <Badge intent="danger">venceu {fmtData(p.vencimento)}</Badge>
                  ) : (
                    <span className="text-xs tabular-nums text-foreground-subtle">
                      vence {fmtData(p.vencimento)}
                    </span>
                  )
                }
              />
            ))}
      </ul>
    </section>
  );
}

function Pendencias({ itens }: { itens: PendenciaAjuste[] }) {
  return (
    <section
      aria-labelledby="pendencias-ajuste"
      className="overflow-hidden rounded-card border border-border bg-surface-1 shadow-card"
    >
      {/* A cor do alerta fica no ícone; uma faixa inteira em âmbar pesava
          demais, sobretudo no tema escuro. */}
      <div className="flex items-center gap-3 border-b border-border px-5 py-3">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-warning-soft text-warning-soft-foreground">
          <MessageSquareWarning className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <h2 id="pendencias-ajuste" className="font-display text-base font-semibold text-foreground">
          Pendências para você responder
        </h2>
        <Badge intent="warning">{itens.length}</Badge>
      </div>
      <ul className="divide-y divide-border">
        {itens.slice(0, MAX_POR_FILA).map((p) => (
          <li key={p.id_pedido}>
            <Link
              href={`/m/pagamentos/solicitacoes/${p.id_debito}`}
              title={p.motivo}
              className="group flex items-center gap-4 px-5 py-3 transition-colors duration-fast hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{p.descricao_debito}</span>
                <span className="block truncate text-xs text-foreground-muted">{p.motivo}</span>
              </span>
              {p.prazo && (
                <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-foreground-muted">
                  até {fmtData(p.prazo)}
                </span>
              )}
              <SetaClique />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PagamentosHomePage() {
  // SI-95: a secretaria (na URL) recorta os gráficos, os cartões e a fila;
  // a disponibilidade não, porque saldo é da conta bancária. No fluxo de
  // caixa ela recorta só as saídas (SI-107).
  const [unidade, setUnidade] = useSecretariaDaUrl();
  // SI-109: quem autoriza ganha, em cada linha do "Autorizado e não pago", o
  // "Pedir prioridade". A marca de quem já pediu fica na coluna do credor.
  const autoriza = useAuth().can("pagamento_autorizar");
  const filaQ = useQuery({
    queryKey: ["pag-fila", unidade],
    queryFn: () => api.pagamentos.minhaFila(unidade),
    placeholderData: (anterior) => anterior,
  });
  const fila = filaQ.data;

  // `null` numa fila = o perfil não alcança aquela etapa: ela some da lista
  // e a etapa aparece como "sem acesso".
  const filas: Fila[] = fila
    ? [
        { tipo: "debito", titulo: "Meus rascunhos", href: "/m/pagamentos/solicitacoes", itens: fila.solicitar },
        { tipo: "debito", titulo: "Aguardando minha validação", href: "/m/pagamentos/solicitacoes/validacao", itens: fila.validar },
        { tipo: "debito", titulo: "Aguardando decisão do gestor", href: "/m/pagamentos/solicitacoes/gestor", itens: fila.encaminhar },
        { tipo: "debito", titulo: "Aguardando autorização", href: "/m/pagamentos/solicitacoes/autoridade", itens: fila.autorizar },
        { tipo: "parcela", titulo: "Pagamentos a liberar", href: "/m/pagamentos/autorizacao?tab=pagamento", itens: fila.liberar },
        { tipo: "parcela", titulo: "Tesouraria — a pagar", href: "/m/pagamentos/tesouraria", itens: fila.pagar },
      ]
    : [];
  const comItens = filas.filter((f) => (f.itens?.length ?? 0) > 0);
  const pendencias = fila?.pendencias_ajuste ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Inbox}
        title="Visão geral"
        description="O que espera por você em Despesa, do pedido ao pagamento."
        actions={
          <>
            <FiltroSecretaria valor={unidade} onChange={setUnidade} />
            <Button asChild variant="secondary">
              <Link href="/m/pagamentos/fluxo">
                <GitBranch className="h-4 w-4" aria-hidden="true" />
                Fluxo do processo
              </Link>
            </Button>
          </>
        }
      />
      <NavVisaoFinanceiro />

      {/* SI-105: os 4 números que o prefeito olha primeiro (saldo,
          autorizado e não pago, não comprometido, aguardando autorização),
          cada um com o seu "Ver detalhes". */}
      <CardsDoTopo
        unidade={unidade}
        acaoAutorizado={
          autoriza
            ? (i) =>
                i.prioridade ? null : (
                  <PedirPrioridade
                    idDebito={i.id_debito}
                    rotulo={`${i.nome_fornecedor} — ${i.descricao}`}
                    prioridade={null}
                    podePedir
                  />
                )
            : undefined
        }
      />

      {/* Os gráficos vêm ANTES das filas de propósito: quem abre esta tela
          quer saber "como está" em dois segundos, e as filas logo abaixo
          dizem "o que me cabe fazer".
          SI-107 (ordem pedida pelo Ramom em 17/12): cards → Despesas por
          etapa → fluxo de caixa → disponibilidade por conta → (secretarias e
          credores, SI-108) → espera e ritmo semanal → filas. */}
      <PanoramaVisaoGeral
        unidade={unidade}
        depoisDasEtapas={
          <>
            <CaixaDaVisaoGeral unidade={unidade} />
            {/* Item 4 da ordem do Ramom (SI-107): depois da disponibilidade e
                antes dos gráficos de espera e ritmo. SI-108: secretarias
                (tramitando, autorizado e não pago, pago no mês) e maiores
                credores. */}
            <SecretariasECredores unidade={unidade} />
            {/* SI-114/SI-115: índices constitucionais de Saúde (15%) e
                Educação (25%), aplicado × mínimo. É do município: não
                recorta por secretaria. */}
            <IndicesConstitucionais />
          </>
        }
      />

      {!fila ? (
        <div role="status" className="space-y-6 animate-aparece-depois motion-reduce:animate-none">
          <span className="sr-only">Carregando…</span>
          <Skeleton aria-hidden="true" role="presentation" className="h-28 rounded-card" variant="shimmer" />
          <Skeleton aria-hidden="true" role="presentation" className="h-64 rounded-card" variant="shimmer" />
        </div>
      ) : (
        <>
          <Etapas filas={filas} />

          {pendencias.length > 0 && <Pendencias itens={pendencias} />}

          <section
            data-tutorial="na-sua-mesa"
            aria-labelledby="na-sua-mesa"
            className="overflow-hidden rounded-card border border-border bg-surface-1 shadow-card"
          >
            <h2
              id="na-sua-mesa"
              className="border-b border-border px-5 py-4 font-display text-base font-semibold text-foreground"
            >
              Na sua mesa
            </h2>
            {comItens.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="Nada esperando por você"
                description={
                  unidade !== undefined
                    ? "Nenhuma despesa desta secretaria está numa etapa sua."
                    : "Quando um débito chegar a uma etapa sua, ele aparece aqui."
                }
                className="rounded-none border-0"
              />
            ) : (
              comItens.map((f) => <BlocoDaFila key={f.titulo} fila={f} />)
            )}
          </section>
        </>
      )}
    </div>
  );
}
