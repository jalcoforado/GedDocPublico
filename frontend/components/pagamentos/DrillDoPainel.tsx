"use client";

import { useQuery } from "@tanstack/react-query";

import { DrillDespesas, DrillParcelas, parcelaDoItem } from "@/components/pagamentos/DrillDespesas";
import { DrillContas } from "@/components/pagamentos/DrillContas";
import { DrillMovimentacoes } from "@/components/pagamentos/DrillMovimentacoes";
import {
  api,
  type FiltrosDespesa,
  type ItemConta,
  type ItensEtapaPanorama,
  type ItensMovimentacao,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";

/**
 * Drill-down da aba Indicadores (SI-85). Um modal só atende todos os números
 * da tela: cada um diz o que é (`PedidoPainel`) e o número que mostrou, e a
 * rota do backend usa o MESMO filtro desse número — a conferência compara a
 * lista com ele.
 */

export type TipoParcelaPainel = "comprometido" | "a_vencer_30d" | "vencidas";
export type TipoDespesaPainel = "aguardando_aprovacao" | "aguardando_autorizacao";

export type PedidoPainel =
  /** "Saldo total" ou "Disponível": as contas ativas que o cartão soma. */
  | { tipo: "contas"; medida: "saldo" | "disponivel"; valor: number }
  | { tipo: "parcelas"; qual: TipoParcelaPainel; valor: number; conta?: { id: number; nome: string } }
  | { tipo: "despesas"; qual: TipoDespesaPainel; qtd: number }
  | { tipo: "pago_no_mes"; valor: number }
  /** O total dos gráficos de despesa paga, com o recorte ativo. `origem` diz
   *  de onde veio o número ("o recorte", "o gráfico"). */
  | { tipo: "pago_no_periodo"; valor: number; origem: string; grafico?: string }
  | { tipo: "fluxo"; mes: string; rotulo: string; serie: "ENTRADA" | "SAIDA"; valor: number };

const PARCELAS: Record<TipoParcelaPainel, { titulo: string; descricao: string }> = {
  comprometido: {
    titulo: "Comprometido",
    descricao: "Parcelas em aberto de despesas autorizadas, reservadas nas contas pagadoras ativas.",
  },
  a_vencer_30d: {
    titulo: "A vencer em 30 dias",
    descricao: "Parcelas em aberto de despesas autorizadas que vencem de hoje até 30 dias.",
  },
  vencidas: {
    titulo: "Parcelas vencidas",
    descricao: "Parcelas de despesas autorizadas que já venceram e continuam em aberto.",
  },
};

const DESPESAS: Record<TipoDespesaPainel, { titulo: string; descricao: string; href: string; rotulo: string }> = {
  aguardando_aprovacao: {
    titulo: "Aguardando aprovação",
    descricao: "Despesas com o gestor ou em validação.",
    href: "/m/pagamentos/solicitacoes",
    rotulo: "Abrir as solicitações",
  },
  aguardando_autorizacao: {
    titulo: "Aguardando autorização",
    descricao: "Despesas validadas que esperam a autorização da autoridade.",
    href: "/m/pagamentos/solicitacoes/autoridade",
    rotulo: "Abrir a fila de autorização",
  },
};

function buscar(
  p: PedidoPainel,
  meses: number,
  filtros: FiltrosDespesa,
): Promise<ItensEtapaPanorama | ItensMovimentacao | { itens: ItemConta[] }> {
  const d = api.pagamentos.dashboardDrill;
  switch (p.tipo) {
    case "contas":
      return d.contas();
    // A secretaria (SI-95) vai junto onde o cartão a aplica; o comprometido
    // é da conta e não a recebe.
    case "parcelas":
      return d.parcelas(p.qual, p.conta?.id, p.qual === "comprometido" ? undefined : filtros.unidade);
    case "despesas":
      return d.despesas(p.qual, filtros.unidade);
    case "pago_no_mes":
      return d.pagoNoMes(filtros.unidade);
    case "pago_no_periodo":
      return d.pagoNoPeriodo(meses, filtros);
    case "fluxo":
      // SI-107: a secretaria recorta as saídas (o backend ignora nas entradas).
      return d.fluxo(p.mes, p.serie, meses, filtros.unidade);
  }
}

export function DrillDoPainel({
  pedido,
  meses,
  filtros,
  onFechar,
}: {
  pedido: PedidoPainel | null;
  meses: number;
  filtros: FiltrosDespesa;
  onFechar: () => void;
}) {
  const q = useQuery({
    queryKey: ["pag-dashboard-drill", pedido, meses, filtros],
    queryFn: () => buscar(pedido!, meses, filtros),
    enabled: !!pedido,
  });
  // O link de cada conta leva ao caixa, que pede `pagamento_cadastro`.
  const { can } = useAuth();
  if (!pedido) return null;
  const estado = {
    aberto: true,
    onFechar,
    carregando: q.isLoading,
    erro: q.isError ? "Não foi possível carregar os itens deste número." : null,
  };
  const dados = q.data;

  if (pedido.tipo === "contas") {
    const saldo = pedido.medida === "saldo";
    return (
      <DrillContas
        {...estado}
        titulo={saldo ? "Saldo total" : "Disponível"}
        descricao={
          saldo
            ? "Saldo bancário de cada conta ativa."
            : "O que sobra em cada conta ativa depois do comprometido e dos bloqueios."
        }
        itens={dados ? (dados.itens as ItemConta[]) : undefined}
        medida={pedido.medida}
        podeAbrirConta={can("pagamento_cadastro")}
        conferencia={{ valorNoCartao: pedido.valor, medida: "valor" }}
      />
    );
  }

  if (pedido.tipo === "parcelas") {
    const cfg = PARCELAS[pedido.qual];
    return (
      <DrillParcelas
        {...estado}
        titulo={pedido.conta ? `Comprometido em ${pedido.conta.nome}` : cfg.titulo}
        descricao={
          pedido.conta
            ? "Parcelas de despesas autorizadas que reservam saldo desta conta até serem pagas."
            : cfg.descricao
        }
        itens={dados && "tipo" in dados ? dados.itens.map(parcelaDoItem) : undefined}
        conferencia={{ valorNoCartao: pedido.valor, medida: "valor" }}
      />
    );
  }

  if (pedido.tipo === "despesas") {
    const cfg = DESPESAS[pedido.qual];
    return (
      <DrillDespesas
        {...estado}
        titulo={cfg.titulo}
        descricao={cfg.descricao}
        itens={dados && "tipo" in dados ? dados.itens : undefined}
        comParada
        conferencia={{ valorNoCartao: pedido.qtd, medida: "quantidade" }}
        verTudo={{ href: cfg.href, rotulo: cfg.rotulo }}
      />
    );
  }

  const movimentacoes = dados && !("tipo" in dados) ? (dados.itens as ItensMovimentacao["itens"]) : undefined;
  if (pedido.tipo === "fluxo") {
    const entrada = pedido.serie === "ENTRADA";
    return (
      <DrillMovimentacoes
        {...estado}
        titulo={`${entrada ? "Entradas" : "Saídas"} de ${pedido.rotulo}`}
        descricao={
          entrada
            ? "Tudo o que entrou nas contas no mês: aportes, receitas, estornos e ajustes."
            : filtros.unidade !== undefined
              ? "Pagamentos das despesas desta secretaria que saíram das contas no mês."
              : "Tudo o que saiu das contas no mês: pagamentos e ajustes."
        }
        itens={movimentacoes}
        unidade={["movimentação", "movimentações"]}
        conferencia={{ valorNoCartao: pedido.valor, medida: "valor", origem: "o gráfico" }}
        verTudo={{ href: "/m/pagamentos/caixa", rotulo: "Abrir o caixa" }}
      />
    );
  }

  if (pedido.tipo === "pago_no_mes") {
    return (
      <DrillMovimentacoes
        {...estado}
        titulo="Pago no mês"
        descricao="Pagamentos que saíram das contas no mês corrente."
        itens={movimentacoes}
        conferencia={{ valorNoCartao: pedido.valor, medida: "valor" }}
      />
    );
  }

  const comRecorte = Object.keys(filtros).length > 0;
  return (
    <DrillMovimentacoes
      {...estado}
      titulo={comRecorte ? "Pago no recorte" : "Pago no período"}
      descricao={
        (pedido.grafico ? `${pedido.grafico}: ` : "") +
        (comRecorte
          ? "pagamentos do período dentro do recorte ativo."
          : "pagamentos do período escolhido no painel.")
      }
      itens={movimentacoes}
      conferencia={{ valorNoCartao: pedido.valor, medida: "valor", origem: pedido.origem }}
    />
  );
}
