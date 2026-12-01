"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { SkeletonRow } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR, TRLink } from "@/components/ui/table";
import { TabList, TabPanel, Tabs } from "@/components/ui/tabs";
import { api, type AvaliacaoPedido, type FiltrosAvaliacao } from "@/lib/api";
import {
  contagemDosDocumentos,
  dataCurta,
  INTENT_SITUACAO,
  prazoVencido,
  rotaDoPedido,
  rotulosDaContagem,
} from "@/lib/avaliacoes";

type Aba = "para-avaliar" | "solicitadas";
const PAPEL: Record<Aba, "avaliador" | "solicitante"> = {
  "para-avaliar": "avaliador",
  solicitadas: "solicitante",
};
const PAGE_SIZE = 20;

type Situacao = "pendente" | "concluida" | "todas";

interface Filtros {
  situacao: Situacao;
  numero: string;
  precisaCorrigir: boolean;
  prazoVencido: boolean;
  criadoDe: string;
  criadoAte: string;
  prazoDe: string;
  prazoAte: string;
}

// Abre em Todas (decisão do usuário, 2026-11-28): a caixa é também o
// histórico; o contador da aba já diz quantos estão pendentes.
const FILTROS_INICIAIS: Filtros = {
  situacao: "todas",
  numero: "",
  precisaCorrigir: false,
  prazoVencido: false,
  criadoDe: "",
  criadoAte: "",
  prazoDe: "",
  prazoAte: "",
};

/** Filtros da tela → parâmetros do `GET /avaliacoes` (vazio/falso não vai). */
function paraConsulta(f: Filtros): FiltrosAvaliacao {
  return {
    situacao: f.situacao === "todas" ? undefined : f.situacao,
    numero: f.numero.trim() || undefined,
    precisa_corrigir: f.precisaCorrigir || undefined,
    prazo_vencido: f.prazoVencido || undefined,
    criado_de: f.criadoDe || undefined,
    criado_ate: f.criadoAte || undefined,
    prazo_de: f.prazoDe || undefined,
    prazo_ate: f.prazoAte || undefined,
  };
}

function ComContagem({ rotulo, n }: { rotulo: string; n: number | undefined }) {
  return (
    <span className="flex items-center gap-2">
      {rotulo}
      {n ? (
        <span
          aria-hidden
          className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground group-aria-selected:bg-primary/10"
        >
          {n}
        </span>
      ) : null}
    </span>
  );
}

/**
 * SI-74 (RF-04 V3) — as duas caixas da avaliação de documentos, como abas de
 * uma tela só (regra do menu: o menu lista telas; caixas são abas):
 *
 * - "Para avaliar": pedidos em que eu sou o avaliador designado;
 * - "Avaliações solicitadas": pedidos que eu fiz.
 *
 * O contador de cada aba é o de pedidos PENDENTES. Cada aba tem os próprios
 * filtros; a lista traz pendentes primeiro, prazo mais próximo primeiro.
 */
export default function AvaliacoesPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const aba: Aba = sp.get("aba") === "solicitadas" ? "solicitadas" : "para-avaliar";

  function trocarAba(v: string) {
    router.replace(v === "solicitadas" ? "?aba=solicitadas" : "?", { scroll: false });
  }

  const pendentesAvaliar = useQuery({
    queryKey: ["avaliacoes", "avaliador", "pendente", "contagem"],
    queryFn: () => api.avaliacoes.minhas({ papel: "avaliador", situacao: "pendente", page_size: 1 }),
  });
  const pendentesSolicitadas = useQuery({
    queryKey: ["avaliacoes", "solicitante", "pendente", "contagem"],
    queryFn: () =>
      api.avaliacoes.minhas({ papel: "solicitante", situacao: "pendente", page_size: 1 }),
  });
  const nAvaliar = pendentesAvaliar.data?.total;
  const nSolicitadas = pendentesSolicitadas.data?.total;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ClipboardCheck}
        breadcrumbs={[{ label: "Processos", href: "/m/protocolo/processos" }, { label: "Avaliações" }]}
        title="Avaliações de documentos"
        description="Documentos que pediram a sua avaliação e as avaliações que você pediu. Avaliar não é assinar."
      />
      <Tabs value={aba} onChange={trocarAba}>
        <TabList
          aria-label="Caixas de avaliação"
          tabs={[
            {
              value: "para-avaliar",
              label: <ComContagem rotulo="Para avaliar" n={nAvaliar} />,
              nomeAcessivel: nAvaliar ? `Para avaliar (${nAvaliar} pendentes)` : "Para avaliar",
            },
            {
              value: "solicitadas",
              label: <ComContagem rotulo="Avaliações solicitadas" n={nSolicitadas} />,
              nomeAcessivel: nSolicitadas
                ? `Avaliações solicitadas (${nSolicitadas} pendentes)`
                : "Avaliações solicitadas",
            },
          ]}
        />
        {(["para-avaliar", "solicitadas"] as Aba[]).map((a) => (
          <TabPanel key={a} value={a} className="pt-4">
            <CaixaDeAvaliacoes aba={a} />
          </TabPanel>
        ))}
      </Tabs>
    </div>
  );
}

/** Histórico completo do pedido: a devolução já corrigida fica em cinza (é
 *  registro), a que ainda pede correção em vermelho. */
function SelosDosDocumentos({ p }: { p: AvaliacaoPedido }) {
  const intent = { ...INTENT_SITUACAO, corrigido: "neutral" as const };
  return (
    <span className="flex flex-wrap gap-1">
      {rotulosDaContagem(contagemDosDocumentos(p)).map(({ chave, rotulo }) => (
        <Badge key={chave} intent={intent[chave]}>
          {rotulo}
        </Badge>
      ))}
    </span>
  );
}

function CaixaDeAvaliacoes({ aba }: { aba: Aba }) {
  const papel = PAPEL[aba];
  const solicitadas = aba === "solicitadas";
  const [f, setF] = useState<Filtros>(FILTROS_INICIAIS);
  const [page, setPage] = useState(1);
  // O nº do processo vai ao servidor quando a digitação para.
  const [numero, setNumero] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      setF((s) => (s.numero === numero ? s : { ...s, numero }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [numero]);

  function mudar(p: Partial<Filtros>) {
    setF((s) => ({ ...s, ...p }));
    setPage(1);
  }
  function limpar() {
    setNumero("");
    setF(FILTROS_INICIAIS);
    setPage(1);
  }

  const consulta = paraConsulta(f);
  const q = useQuery({
    queryKey: ["avaliacoes", papel, page, consulta],
    queryFn: () => api.avaliacoes.minhas({ papel, page, page_size: PAGE_SIZE, ...consulta }),
  });
  const itens = q.data?.items ?? [];
  const filtrado = JSON.stringify(f) !== JSON.stringify(FILTROS_INICIAIS);
  const pre = `filtro-${aba}`;

  return (
    <div className="space-y-3">
      <FilterBar ariaLabel={`Filtros de ${solicitadas ? "avaliações solicitadas" : "para avaliar"}`}>
        <FilterBar.Group label="Situação">
          <Select
            aria-label="Situação"
            value={f.situacao}
            onChange={(e) => mudar({ situacao: e.target.value as Situacao })}
          >
            <option value="pendente">Pendentes</option>
            <option value="concluida">Concluídas</option>
            <option value="todas">Todas</option>
          </Select>
        </FilterBar.Group>
        <FilterBar.Group label="Nº do processo">
          <Input
            type="search"
            aria-label="Nº do processo"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            placeholder="Ex.: 2026"
            className="w-40"
          />
        </FilterBar.Group>
        <FilterBar.Group label="Pedido entre">
          <span className="flex items-center gap-1">
            <Input id={`${pre}-criado-de`} type="date" aria-label="Pedido a partir de" value={f.criadoDe}
              onChange={(e) => mudar({ criadoDe: e.target.value })} />
            <span className="text-xs text-foreground-muted">e</span>
            <Input id={`${pre}-criado-ate`} type="date" aria-label="Pedido até" value={f.criadoAte}
              onChange={(e) => mudar({ criadoAte: e.target.value })} />
          </span>
        </FilterBar.Group>
        <FilterBar.Group label="Prazo entre">
          <span className="flex items-center gap-1">
            <Input id={`${pre}-prazo-de`} type="date" aria-label="Prazo a partir de" value={f.prazoDe}
              onChange={(e) => mudar({ prazoDe: e.target.value })} />
            <span className="text-xs text-foreground-muted">e</span>
            <Input id={`${pre}-prazo-ate`} type="date" aria-label="Prazo até" value={f.prazoAte}
              onChange={(e) => mudar({ prazoAte: e.target.value })} />
          </span>
        </FilterBar.Group>
        <FilterBar.Group>
          <span className="flex flex-col gap-1 text-sm">
            {solicitadas && (
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox
                  className="h-4 w-4"
                  checked={f.precisaCorrigir}
                  // Devolvido costuma estar em pedido CONCLUÍDO: marcar este
                  // filtro sobre "Pendentes" não mostraria nada.
                  onChange={(e) =>
                    mudar({
                      precisaCorrigir: e.target.checked,
                      ...(e.target.checked && f.situacao === "pendente"
                        ? { situacao: "todas" as Situacao }
                        : {}),
                    })
                  }
                />
                Precisa corrigir
              </label>
            )}
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox
                className="h-4 w-4"
                checked={f.prazoVencido}
                onChange={(e) => mudar({ prazoVencido: e.target.checked })}
              />
              Prazo vencido
            </label>
          </span>
        </FilterBar.Group>
        {filtrado && (
          <FilterBar.Actions>
            <Button variant="ghost" size="sm" onClick={limpar}>
              Limpar filtros
            </Button>
          </FilterBar.Actions>
        )}
      </FilterBar>

      {q.isError ? (
        <div role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
          Não foi possível carregar: {(q.error as Error).message}
        </div>
      ) : !q.isLoading && itens.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title={
            filtrado
              ? "Nenhum pedido com esses filtros"
              : solicitadas
                ? "Você ainda não pediu avaliações"
                : "Ninguém pediu a sua avaliação ainda"
          }
          description={
            filtrado
              ? "Mude ou limpe os filtros para ver outros pedidos."
              : solicitadas
                ? "Peça a avaliação na aba Documentos de um processo; o pedido aparece aqui para acompanhar."
                : "Quando alguém pedir a sua avaliação de documentos, o pedido aparece aqui."
          }
        />
      ) : (
        <>
          <Table>
            <THead>
              <TR>
                <TH>Processo</TH>
                <TH>{solicitadas ? "Avaliador" : "Pedido por"}</TH>
                <TH>Documentos</TH>
                <TH>Prazo</TH>
                <TH>Situação</TH>
                <TH>Pedido em</TH>
              </TR>
            </THead>
            <TBody>
              {q.isLoading && Array.from({ length: 3 }).map((_, i) => <SkeletonRow key={i} cols={6} />)}
              {itens.map((p) => {
                const vencido = p.situacao === "pendente" && prazoVencido(p.prazo);
                return (
                  <TRLink key={p.id} href={rotaDoPedido(p.id)}>
                    <TD>
                      <Link
                        href={rotaDoPedido(p.id)}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {p.numero_processo ?? `#${p.id_processo}`}
                      </Link>
                    </TD>
                    <TD>{solicitadas ? p.nome_avaliador : p.nome_solicitante}</TD>
                    <TD>
                      <SelosDosDocumentos p={p} />
                    </TD>
                    <TD className={vencido ? "font-medium text-danger-soft-foreground" : undefined}>
                      {dataCurta(p.prazo)}
                      {vencido && " (vencido)"}
                    </TD>
                    <TD>
                      <span className="flex flex-wrap gap-1">
                        {p.situacao === "pendente" ? (
                          <Badge intent="warning">pendente</Badge>
                        ) : (
                          <Badge intent="success">concluída</Badge>
                        )}
                        {/* Só para quem pediu: é quem corrige e reenvia. */}
                        {solicitadas && p.precisa_corrigir && (
                          <Badge intent="danger" icon={AlertTriangle}>
                            precisa corrigir
                          </Badge>
                        )}
                      </span>
                    </TD>
                    <TD className="text-sm text-foreground-muted">{dataCurta(p.criado_em)}</TD>
                  </TRLink>
                );
              })}
            </TBody>
          </Table>
          {q.data && q.data.total > PAGE_SIZE && (
            <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} onPageChange={setPage} />
          )}
        </>
      )}
    </div>
  );
}
