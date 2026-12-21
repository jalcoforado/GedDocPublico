"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCheck, Hourglass, Landmark, PiggyBank } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { CartaoTendencia } from "@/components/home/graficos";
import { comSecretaria } from "@/components/pagamentos/FiltroSecretaria";
import { MarcaPrioridade } from "@/components/pagamentos/PedirPrioridade";
import { fmtData, fmtMoeda } from "@/components/pagamentos/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ColunaDrillDown, DrillDown, useDrillDown } from "@/components/ui/drill-down";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import {
  api,
  type ContaTopo,
  type FonteTopo,
  type ItemAguardandoTopo,
  type ItemAutorizadoTopo,
  type TopoVisaoGeral,
} from "@/lib/api";
import * as datas from "@/lib/datas";

/**
 * Os 4 cards grandes do topo da Visão geral da Despesa (SI-105), pedido do
 * Ramom para a tela do prefeito: o que tem nas contas, o que já foi
 * autorizado e não saiu, o que sobra livre e o que espera a autorização.
 * A informação veio do protótipo "Painel do prefeito"; o desenho é o nosso
 * (`CartaoTendencia` + o modal de drill-down do SI-84).
 *
 * Uma consulta traz os quatro números e as linhas de cada detalhe, e o
 * número do card é a soma das linhas: o "Ver detalhes" confere com o card
 * por construção (e a faixa verde do modal mostra isso).
 *
 * A secretaria (SI-95) recorta só os cards de despesa (2 e 4). Saldo e não
 * comprometido são da conta bancária e ficam consolidados.
 */

/** Passou disto, o número pede atenção: extrato velho, autorização parada. */
export const DIAS_ALERTA = 7;

const n = (v: string | number) => Number(v);
const hrefDespesa = (id: number) => `/m/pagamentos/solicitacoes/${id}`;

function plural(qtd: number, um: string, varios: string) {
  return `${qtd.toLocaleString("pt-BR")} ${qtd === 1 ? um : varios}`;
}

function fonteDe(i: { fonte_codigo: string | null; fonte_descricao: string | null }) {
  if (!i.fonte_codigo) return "—";
  return i.fonte_descricao ? `${i.fonte_codigo} · ${i.fonte_descricao}` : i.fonte_codigo;
}

function ContaIdentificada({ c }: { c: ContaTopo }) {
  return (
    <>
      <span className="block font-medium text-foreground">{c.nome}</span>
      <span className="block text-xs text-foreground-muted">
        {c.banco} · ag. {c.agencia} · conta {c.conta}
      </span>
    </>
  );
}

/** Data e hora do último extrato, em hora de Brasília. A data é a do
 *  extrato (fim do período); a hora é a da importação, a única que o arquivo
 *  tem. Se a importação foi noutro dia, ela aparece por extenso. Destaque
 *  quando falta extrato ou ele passou de 7 dias. */
export function UltimoExtrato({ c }: { c: ContaTopo }) {
  if (!c.ultimo_extrato) return <Badge intent="warning">sem extrato</Badge>;
  const dias = c.dias_sem_extrato ?? 0;
  const imp = c.ultimo_extrato_importado_em;
  const mesmoDia = imp !== null && datas.diaEmBrasilia(imp) === c.ultimo_extrato;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span className="tabular-nums">
        {fmtData(c.ultimo_extrato)}
        {mesmoDia && imp && ` às ${datas.fmtHora(imp)}`}
      </span>
      {imp && !mesmoDia && (
        <span className="text-xs tabular-nums text-foreground-muted">
          importado em {datas.fmtDataHora(imp, { anoCurto: true, separador: " às " })}
        </span>
      )}
      {dias > DIAS_ALERTA && <Badge intent="warning">há {plural(dias, "dia", "dias")}</Badge>}
    </span>
  );
}

/** "hoje", "há 1 dia", "há 12 dias" — em vermelho depois de 7 dias. */
export function AutorizadoHa({ dias }: { dias: number | null }) {
  if (dias === null) return <span className="text-foreground-subtle">—</span>;
  const texto = dias === 0 ? "hoje" : `há ${plural(dias, "dia", "dias")}`;
  if (dias > DIAS_ALERTA) return <Badge intent="danger">{texto}</Badge>;
  return <span className="tabular-nums">{texto}</span>;
}

/* ------------------------------------------------------------ detalhes -- */

type Card = "saldo" | "autorizado" | "nao_comprometido" | "aguardando";

const COLUNAS_SALDO: ColunaDrillDown<ContaTopo>[] = [
  { titulo: "Fonte", celula: (c) => fonteDe(c) },
  { titulo: "Conta", celula: (c) => <ContaIdentificada c={c} /> },
  { titulo: "Último extrato", celula: (c) => <UltimoExtrato c={c} /> },
  { titulo: "Saldo", celula: (c) => fmtMoeda(c.saldo_atual), alinhar: "direita" },
];

function colunasAutorizado(
  acao?: (i: ItemAutorizadoTopo) => ReactNode,
): ColunaDrillDown<ItemAutorizadoTopo>[] {
  const colunas: ColunaDrillDown<ItemAutorizadoTopo>[] = [
    { titulo: "Fonte", celula: (i) => fonteDe(i) },
    { titulo: "Secretaria", celula: (i) => i.secretaria ?? "—" },
    {
      titulo: "Credor",
      celula: (i) => (
        <>
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            {i.nome_fornecedor}
            {i.urgente && <Badge intent="danger">urgente</Badge>}
            {/* SI-109: a marca vale para todos; o texto, só para quem pode. */}
            {i.prioridade && <MarcaPrioridade prioridade={i.prioridade} />}
          </span>
          <span className="block text-xs text-foreground-muted">
            {i.descricao}
            {i.qtd_parcelas > 1 ? ` · parcela ${i.parcela_numero}/${i.qtd_parcelas}` : ""}
          </span>
          {i.prioridade?.mensagem && (
            <span className="block text-xs italic text-foreground-muted">“{i.prioridade.mensagem}”</span>
          )}
        </>
      ),
    },
    { titulo: "Autorizado", celula: (i) => <AutorizadoHa dias={i.dias_autorizado} /> },
    { titulo: "Valor", celula: (i) => fmtMoeda(i.valor), alinhar: "direita" },
  ];
  // A linha já tem lugar para a ação do card "Pedir prioridade" (SI-109).
  if (acao) colunas.push({ titulo: "Ação", celula: acao, alinhar: "direita" });
  return colunas;
}

const COLUNAS_AGUARDANDO: ColunaDrillDown<ItemAguardandoTopo>[] = [
  { titulo: "Fonte", celula: (i) => fonteDe(i) },
  { titulo: "Secretaria", celula: (i) => i.secretaria ?? "—" },
  {
    titulo: "Credor",
    celula: (i) => (
      <>
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          {i.nome_fornecedor}
          {i.urgente && <Badge intent="danger">urgente</Badge>}
        </span>
        <span className="block text-xs text-foreground-muted">{i.descricao}</span>
      </>
    ),
  },
  {
    titulo: "Valor",
    alinhar: "direita",
    // SI-106: o valor desta despesa, sozinho, passa do que está livre na
    // fonte dela (o mesmo não comprometido do card 3, consolidado).
    celula: (i) => (
      <span className="inline-flex flex-col items-end gap-0.5">
        <span className="tabular-nums">{fmtMoeda(i.valor)}</span>
        {i.acima_do_nao_comprometido && (
          <Badge intent="warning">acima do saldo não comprometido</Badge>
        )}
      </span>
    ),
  },
  {
    // SI-106: para autorizar uma só, direto. Abre a despesa (conta pagadora,
    // documentos e a ação de autorizar estão lá), como o "Aprovar" da fila.
    titulo: "Ação",
    alinhar: "direita",
    celula: (i) => (
      <Button asChild size="sm" variant="secondary">
        <Link href={hrefDespesa(i.id_debito)} aria-label={`Autorizar ${i.nome_fornecedor} — ${i.descricao}`}>
          Autorizar
        </Link>
      </Button>
    ),
  },
];

/** A fila de destino do "Abrir para autorizar" (SI-106), com a secretaria. */
export const hrefAbrirParaAutorizar = (unidade?: number) =>
  comSecretaria("/m/pagamentos/solicitacoes/autoridade", unidade);

/** Card 3: as contas agrupadas por fonte, com o que aguarda autorização em
 *  cada fonte e o aviso quando isso passa do que está livre. */
function ContasPorFonte({ contas, fontes }: { contas: ContaTopo[]; fontes: FonteTopo[] }) {
  const total = contas.reduce((s, c) => s + n(c.nao_comprometido), 0);
  return (
    <Table variant="flat">
      <THead>
        <tr>
          <TH>Conta</TH>
          <TH>Último extrato</TH>
          <TH className="text-right">Saldo</TH>
          <TH className="text-right">Autorizado e não pago</TH>
          <TH className="text-right">Bloqueado</TH>
          <TH className="text-right">Não comprometido</TH>
        </tr>
      </THead>
      <TBody>
        {fontes.map((f) => {
          const daFonte = contas.filter((c) => c.id_fonte === f.id_fonte);
          return (
            <Fragment key={f.id_fonte}>
              <TR>
                <TD colSpan={6} className="bg-surface-2/60">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="font-semibold text-foreground">
                      Fonte {f.codigo} · {f.descricao}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground-muted">
                      <span>
                        Não comprometido{" "}
                        <strong className="tabular-nums text-foreground">{fmtMoeda(f.nao_comprometido)}</strong>
                      </span>
                      <span>
                        Aguardando autorização{" "}
                        <strong className="tabular-nums text-foreground">{fmtMoeda(f.aguardando_autorizacao)}</strong>
                        {f.qtd_aguardando > 0 && ` (${plural(f.qtd_aguardando, "despesa", "despesas")})`}
                      </span>
                    </span>
                  </div>
                  {f.excede && (
                    <p
                      role="alert"
                      className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-medium text-danger-soft-foreground"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      O que aguarda autorização passa do não comprometido em{" "}
                      {fmtMoeda(n(f.aguardando_autorizacao) - Math.max(n(f.nao_comprometido), 0))}
                    </p>
                  )}
                </TD>
              </TR>
              {daFonte.length === 0 ? (
                <TR>
                  <TD colSpan={6} className="text-xs text-foreground-muted">
                    Nenhuma conta ativa nesta fonte.
                  </TD>
                </TR>
              ) : (
                daFonte.map((c) => (
                  <TR key={c.id_conta}>
                    <TD>
                      <ContaIdentificada c={c} />
                    </TD>
                    <TD>
                      <UltimoExtrato c={c} />
                    </TD>
                    <TD className="text-right tabular-nums">{fmtMoeda(c.saldo_atual)}</TD>
                    <TD className="text-right tabular-nums">{fmtMoeda(c.comprometido)}</TD>
                    <TD className="text-right tabular-nums">{fmtMoeda(c.bloqueado)}</TD>
                    <TD className="text-right font-medium tabular-nums">{fmtMoeda(c.nao_comprometido)}</TD>
                  </TR>
                ))
              )}
            </Fragment>
          );
        })}
      </TBody>
      <tfoot className="border-t-2 border-border font-semibold">
        <tr>
          <TD colSpan={5}>Total · {plural(contas.length, "conta", "contas")}</TD>
          <TD className="text-right tabular-nums" data-testid="drill-total">
            {fmtMoeda(total)}
          </TD>
        </tr>
      </tfoot>
    </Table>
  );
}

function Detalhe({
  card,
  topo,
  onFechar,
  acaoAutorizado,
  unidade,
}: {
  card: Card;
  topo: TopoVisaoGeral;
  onFechar: () => void;
  acaoAutorizado?: (i: ItemAutorizadoTopo) => ReactNode;
  unidade?: number;
}) {
  const comum = { aberto: true, onFechar, tamanho: "xl" as const };
  if (card === "saldo") {
    return (
      <DrillDown
        {...comum}
        titulo="Saldo nas contas"
        descricao="O saldo de cada conta ativa, com a fonte e a data do último extrato importado."
        itens={topo.contas}
        chave={(c) => c.id_conta}
        colunas={COLUNAS_SALDO}
        valorItem={(c) => n(c.saldo_atual)}
        unidade={["conta", "contas"]}
        destaque={(cs) => {
          const velhas = cs.filter((c) => c.dias_sem_extrato === null || c.dias_sem_extrato > DIAS_ALERTA).length;
          return velhas ? `${velhas} sem extrato recente` : null;
        }}
        conferencia={{ valorNoCartao: n(topo.saldo_total), medida: "valor" }}
        verTudo={{ href: "/m/pagamentos/caixa", rotulo: "Abrir o caixa" }}
      />
    );
  }
  if (card === "autorizado") {
    return (
      <DrillDown
        {...comum}
        titulo="Autorizado e não pago"
        descricao="Parcelas de despesas já autorizadas que ainda não foram pagas. As autorizadas há mais tempo vêm primeiro."
        itens={topo.autorizado_nao_pago}
        chave={(i) => i.id}
        hrefItem={(i) => hrefDespesa(i.id_debito)}
        colunas={colunasAutorizado(acaoAutorizado)}
        valorItem={(i) => n(i.valor)}
        unidade={["parcela", "parcelas"]}
        destaque={(is) => {
          const paradas = is.filter((i) => (i.dias_autorizado ?? 0) > DIAS_ALERTA).length;
          return paradas ? `${paradas} autorizada${paradas === 1 ? "" : "s"} há mais de ${DIAS_ALERTA} dias` : null;
        }}
        conferencia={{ valorNoCartao: n(topo.autorizado_nao_pago_total), medida: "valor" }}
        verTudo={{ href: "/m/pagamentos/tesouraria", rotulo: "Abrir a tesouraria" }}
      />
    );
  }
  if (card === "nao_comprometido") {
    return (
      <DrillDown
        {...comum}
        titulo="Saldo não comprometido"
        descricao="O que sobra em cada conta: saldo − autorizado e não pago − bloqueado. Por fonte, ao lado do que ainda aguarda autorização nela."
        itens={topo.contas}
        chave={(c) => c.id_conta}
        colunas={COLUNAS_SALDO}
        valorItem={(c) => n(c.nao_comprometido)}
        unidade={["conta", "contas"]}
        destaque={() =>
          topo.fontes_excedidas
            ? `${plural(topo.fontes_excedidas, "fonte", "fontes")} com mais aguardando do que livre`
            : null
        }
        conferencia={{ valorNoCartao: n(topo.nao_comprometido_total), medida: "valor" }}
        corpo={(contas) => <ContasPorFonte contas={contas} fontes={topo.fontes} />}
        verTudo={{ href: "/m/pagamentos/caixa", rotulo: "Abrir o caixa" }}
      />
    );
  }
  return (
    <DrillDown
      {...comum}
      titulo="Aguardando autorização"
      descricao="Despesas que já passaram pelo gestor e pela validação e esperam a autorização. Urgentes primeiro."
      itens={topo.aguardando_autorizacao}
      chave={(i) => i.id}
      hrefItem={(i) => hrefDespesa(i.id_debito)}
      colunas={COLUNAS_AGUARDANDO}
      valorItem={(i) => n(i.valor)}
      unidade={["despesa", "despesas"]}
      destaque={(is) => {
        const urgentes = is.filter((i) => i.urgente).length;
        const acima = is.filter((i) => i.acima_do_nao_comprometido).length;
        const partes = [
          urgentes ? plural(urgentes, "urgente", "urgentes") : null,
          acima ? `${acima} acima do saldo não comprometido` : null,
        ].filter(Boolean);
        return partes.length ? partes.join(" · ") : null;
      }}
      conferencia={{ valorNoCartao: n(topo.aguardando_total), medida: "valor" }}
      // SI-106: leva à fila (não autoriza aqui), já com a secretaria do painel.
      verTudo={{ href: hrefAbrirParaAutorizar(unidade), rotulo: "Abrir para autorizar" }}
    />
  );
}

/* --------------------------------------------------------------- cards -- */

export function CardsDoTopo({
  unidade,
  acaoAutorizado,
}: {
  unidade?: number;
  /** A ação de cada linha do "Autorizado e não pago" (SI-109). */
  acaoAutorizado?: (i: ItemAutorizadoTopo) => ReactNode;
}) {
  const q = useQuery({
    queryKey: ["pag-panorama-topo", unidade],
    queryFn: () => api.pagamentos.panoramaTopo(unidade),
    placeholderData: (anterior) => anterior,
  });
  const drill = useDrillDown<Card>();
  const topo = q.data;
  const carregando = !topo;

  if (q.isError) {
    return (
      <p role="alert" className="rounded-card border border-border bg-surface-1 px-5 py-4 text-sm text-foreground-muted">
        Não foi possível carregar os saldos e as autorizações.
      </p>
    );
  }

  const contas = topo?.contas ?? [];
  const semExtratoRecente = contas.filter(
    (c) => c.dias_sem_extrato === null || c.dias_sem_extrato > DIAS_ALERTA,
  ).length;
  const autorizadas = topo?.autorizado_nao_pago ?? [];
  const paradas = autorizadas.filter((i) => (i.dias_autorizado ?? 0) > DIAS_ALERTA).length;
  const urgentes = (topo?.aguardando_autorizacao ?? []).filter((i) => i.urgente).length;
  const abrir = (c: Card) => (topo ? () => drill.abrir(c) : undefined);
  const comum = { grande: true, rotuloAcao: "Ver detalhes", carregando };

  return (
    <section aria-label="Resumo do caixa e das autorizações" className="space-y-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <CartaoTendencia
          {...comum}
          rotulo="Saldo nas contas"
          icone={Landmark}
          valor={topo ? fmtMoeda(topo.saldo_total) : "—"}
          aoAbrir={abrir("saldo")}
          dica={
            <>
              {plural(contas.length, "conta ativa", "contas ativas")}
              {semExtratoRecente > 0 && (
                <span className="text-warning-soft-foreground"> · {semExtratoRecente} sem extrato recente</span>
              )}
            </>
          }
        />
        <CartaoTendencia
          {...comum}
          rotulo="Autorizado e não pago"
          icone={CheckCheck}
          valor={topo ? fmtMoeda(topo.autorizado_nao_pago_total) : "—"}
          aoAbrir={abrir("autorizado")}
          dica={
            <>
              {plural(topo?.autorizado_nao_pago_qtd ?? 0, "parcela", "parcelas")}
              {paradas > 0 && (
                <span className="text-danger-soft-foreground">
                  {" "}
                  · {paradas} há mais de {DIAS_ALERTA} dias
                </span>
              )}
            </>
          }
        />
        <CartaoTendencia
          {...comum}
          rotulo="Saldo não comprometido"
          icone={PiggyBank}
          valor={topo ? fmtMoeda(topo.nao_comprometido_total) : "—"}
          aoAbrir={abrir("nao_comprometido")}
          dica={
            topo && topo.fontes_excedidas > 0 ? (
              <span className="inline-flex items-center gap-1 text-danger-soft-foreground">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {plural(topo.fontes_excedidas, "fonte", "fontes")} com mais aguardando autorização do que livre
              </span>
            ) : (
              "saldo − autorizado e não pago − bloqueado"
            )
          }
        />
        <CartaoTendencia
          {...comum}
          rotulo="Aguardando autorização"
          icone={Hourglass}
          valor={topo ? fmtMoeda(topo.aguardando_total) : "—"}
          aoAbrir={abrir("aguardando")}
          dica={
            <>
              {plural(topo?.aguardando_qtd ?? 0, "despesa", "despesas")}
              {urgentes > 0 && (
                <span className="text-danger-soft-foreground"> · {plural(urgentes, "urgente", "urgentes")}</span>
              )}
            </>
          }
        />
      </div>
      {unidade !== undefined && (
        <p className="text-xs text-foreground-subtle">
          A secretaria escolhida vale para “Autorizado e não pago” e “Aguardando autorização”. Os saldos são das
          contas bancárias e mostram a prefeitura inteira.
        </p>
      )}
      {topo && drill.pedido && (
        <Detalhe card={drill.pedido} topo={topo} onFechar={drill.fechar} acaoAutorizado={acaoAutorizado} unidade={unidade} />
      )}
    </section>
  );
}
