"use client";

import { useQuery } from "@tanstack/react-query";
import { Headset, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { ChamadoDrawer } from "@/components/suporte/ChamadoDrawer";
import { NovoChamadoDrawer } from "@/components/suporte/NovoChamadoDrawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Carregando } from "@/components/ui/carregando";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TRLink } from "@/components/ui/table";
import { TabList, Tabs } from "@/components/ui/tabs";
import { suporteApi, type SuporteEscopo, type SuporteStatus } from "@/lib/api";
import { fmtDataHora } from "@/lib/datas";
import { STATUS_INTENT, STATUS_ROTULO, TIPO_ROTULO } from "@/lib/suporte";

const ABAS_EQUIPE: { value: SuporteEscopo; label: string }[] = [
  { value: "fila", label: "Fila" },
  { value: "comigo", label: "Comigo" },
  { value: "todos", label: "Todos" },
  { value: "meus", label: "Abertos por mim" },
];

const PAGE_SIZE = 20;

/**
 * Atendimento — a lista de chamados. O servidor vê os que abriu; a equipe de
 * suporte (`suporte_equipe`) vê a fila: chamados sem responsável ou esperando
 * resposta dela.
 */
function ListaChamados() {
  const router = useRouter();
  const params = useSearchParams();
  const ctx = useQuery({ queryKey: ["suporte", "contexto"], queryFn: () => suporteApi.contexto() });
  const equipe = ctx.data?.equipe ?? false;

  const pedido = params.get("escopo") as SuporteEscopo | null;
  // Fora da equipe o backend força "meus" de qualquer jeito; aqui é só a aba.
  const escopo: SuporteEscopo = equipe ? (pedido ?? "fila") : "meus";
  // O chamado aberto na gaveta mora na URL: o link do sino, o "copiar link" e
  // o voltar do navegador funcionam sem tela própria.
  const aberto = Number(params.get("chamado")) || null;
  const [status, setStatus] = useState<SuporteStatus | "">("");
  const [busca, setBusca] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [novo, setNovo] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(busca.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busca]);

  const lista = useQuery({
    queryKey: ["suporte", "lista", escopo, status, q, page],
    queryFn: () =>
      suporteApi.listar({ escopo, status: status || undefined, q: q || undefined, page, page_size: PAGE_SIZE }),
    enabled: !ctx.isLoading,
    refetchInterval: 60_000,
  });

  function trocarEscopo(v: string) {
    setPage(1);
    router.replace(`/suporte?escopo=${v}`);
  }

  function hrefDoChamado(id: number): string {
    return pedido ? `/suporte?escopo=${pedido}&chamado=${id}` : `/suporte?chamado=${id}`;
  }

  function fecharChamado() {
    router.replace(pedido ? `/suporte?escopo=${pedido}` : "/suporte", { scroll: false });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Headset}
        title="Atendimento"
        description={
          equipe
            ? "Chamados de suporte do município. Responda por aqui; quem abriu é avisado no sino."
            : "Seus chamados com a equipe do Aprimora. A resposta chega no sino e aparece aqui."
        }
        actions={
          <Button onClick={() => setNovo(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Abrir chamado
          </Button>
        }
        tabs={
          equipe ? (
            <Tabs value={escopo} onChange={trocarEscopo}>
              <TabList tabs={ABAS_EQUIPE} variant="pill" aria-label="Escopo dos chamados" />
            </Tabs>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted"
            aria-hidden="true"
          />
          <Input
            aria-label="Buscar chamado"
            placeholder="Buscar por assunto, tela ou #número"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as SuporteStatus | "");
            setPage(1);
          }}
          className="w-auto"
        >
          <option value="">Todos os status</option>
          {(Object.keys(STATUS_ROTULO) as SuporteStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_ROTULO[s]}
            </option>
          ))}
        </Select>
      </div>

      {lista.isLoading || ctx.isLoading ? (
        <Carregando className="py-12 text-center text-sm text-foreground-muted" />
      ) : (lista.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={Headset}
          title={q || status ? "Nenhum chamado com esses filtros" : equipe && escopo === "fila" ? "Fila vazia" : "Nenhum chamado ainda"}
          description={
            equipe && escopo === "fila" && !q && !status
              ? "Nenhum chamado esperando a equipe agora."
              : "Algo não funciona ou ficou com dúvida? Abra um chamado de qualquer tela pelo headset do cabeçalho."
          }
        />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <TH className="w-20">#</TH>
                <TH>Assunto</TH>
                {equipe && <TH>Aberto por</TH>}
                <TH>Status</TH>
                {equipe && <TH>Responsável</TH>}
                <TH>Última mensagem</TH>
              </tr>
            </THead>
            <TBody>
              {lista.data!.items.map((c) => (
                <TRLink key={c.id} href={hrefDoChamado(c.id)} highlighted={c.id === aberto}>
                  <TD className="font-mono text-xs text-foreground-muted">#{c.id}</TD>
                  <TD>
                    <div className="flex items-center gap-2">
                      {c.sua_vez && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Aguardando você" />
                      )}
                      <Link
                        href={hrefDoChamado(c.id)}
                        scroll={false}
                        className={c.sua_vez ? "font-semibold text-foreground hover:underline" : "text-foreground hover:underline"}
                      >
                        {c.assunto}
                      </Link>
                    </div>
                    <div className="mt-0.5 text-xs text-foreground-muted">
                      {TIPO_ROTULO[c.tipo]}
                      {c.tela_rotulo ? ` · ${c.tela_rotulo}` : ""}
                    </div>
                  </TD>
                  {equipe && <TD>{c.solicitante_nome ?? "—"}</TD>}
                  <TD>
                    <Badge intent={STATUS_INTENT[c.status]} className="whitespace-nowrap">{STATUS_ROTULO[c.status]}</Badge>
                  </TD>
                  {equipe && <TD>{c.responsavel_nome ?? <span className="text-foreground-muted">ninguém</span>}</TD>}
                  <TD className="whitespace-nowrap text-xs text-foreground-muted">
                    {fmtDataHora(c.ultima_msg_em)}
                    <div>{c.ultima_msg_lado === "equipe" ? "da equipe" : "do servidor"}</div>
                  </TD>
                </TRLink>
              ))}
            </TBody>
          </Table>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={lista.data!.total}
            onPageChange={setPage}
          />
        </>
      )}

      <NovoChamadoDrawer open={novo} onClose={() => setNovo(false)} tela={null} />
      <ChamadoDrawer id={aberto} onClose={fecharChamado} />
    </div>
  );
}

export default function SuportePage() {
  return (
    <Suspense fallback={null}>
      <ListaChamados />
    </Suspense>
  );
}
