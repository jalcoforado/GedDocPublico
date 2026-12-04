"use client";

import { useQuery } from "@tanstack/react-query";
import { Building2, Clock, ListChecks, Search, Star, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ListaDocumentos } from "@/components/cidadao/ListaDocumentos";
import { useNaMolduraPublica } from "@/components/login/FundoDaCidade";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, SkeletonLine } from "@/components/ui/skeleton";
import { portalApi, type ServicoPublico } from "@/lib/api";
import { cn } from "@/lib/utils";

function fmtPrazo(dias: number): string {
  return dias === 1 ? "até 1 dia" : `até ${dias} dias`;
}

/** Minúsculas e sem acento: "iluminacao" acha "Iluminação". */
function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Abaixo disso a lista cabe na tela e a busca só ocupa espaço.
const MIN_PARA_BUSCA = 7;

export default function ServicosPublicosPage() {
  const servicosQ = useQuery({
    queryKey: ["portal-servicos"],
    queryFn: () => portalApi.servicos(),
  });
  const [busca, setBusca] = useState("");

  const todos = servicosQ.data ?? [];
  const visiveis = useMemo(() => {
    const q = normalizar(busca.trim());
    if (!q) return todos;
    return todos.filter((s) =>
      normalizar([s.nome, s.categoria, s.descricao_curta].filter(Boolean).join(" ")).includes(q),
    );
  }, [todos, busca]);

  // Visitante (sem sessão): a página vive no painel da moldura pública
  // (`PainelPublico`, no layout) — título e busca na mesma linha, busca em
  // pílula e cartões mais baixos. Com sessão, o layout do portal de sempre.
  const naMoldura = useNaMolduraPublica();

  const campoBusca = todos.length >= MIN_PARA_BUSCA && (
    <div role="search" className={cn("relative", naMoldura ? "w-full sm:w-80 sm:shrink-0" : "max-w-md")}>
      <Search
        className={cn(
          "pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted",
          naMoldura ? "left-4" : "left-3",
        )}
        aria-hidden="true"
      />
      <Input
        type="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        aria-label="Procurar serviço"
        placeholder="Procure: certidão, alvará, iluminação…"
        className={cn("pl-9 pr-11", naMoldura && "h-11 rounded-full border-border-strong bg-transparent pl-11")}
      />
      {busca && (
        <button
          type="button"
          onClick={() => setBusca("")}
          aria-label="Limpar busca"
          className={cn(
            "absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground",
            naMoldura ? "rounded-full" : "rounded-md",
          )}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {naMoldura ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-foreground">
              Carta de serviços
            </h1>
            <p className="mt-1 text-sm text-foreground-muted">
              O que a prefeitura oferece, o que levar e quanto tempo leva.
            </p>
          </div>
          {campoBusca}
        </div>
      ) : (
        <>
          <PageHeader
            icon={ListChecks}
            title="Carta de Serviços"
            description="O que a prefeitura oferece, o que você precisa levar e quanto tempo costuma levar. Escolha um serviço para pedir."
          />
          {campoBusca}
        </>
      )}

      {servicosQ.isLoading && (
        <div
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          data-testid="servicos-loading"
        >
          {Array.from({ length: 4 }).map((_, i) => (
            <ServicoCardSkeleton key={i} />
          ))}
        </div>
      )}

      {servicosQ.data?.length === 0 && (
        <EmptyState
          icon={Search}
          title="Nenhum serviço disponível no momento"
          description="A prefeitura ainda não publicou serviços para solicitação online. Tente novamente em breve."
        />
      )}

      {todos.length > 0 && visiveis.length === 0 && (
        <EmptyState
          icon={Search}
          title={`Nenhum serviço com “${busca.trim()}”`}
          description="Tente outra palavra, ou abra um processo contando o que você precisa."
          action={
            <Button variant="secondary" onClick={() => setBusca("")}>
              Limpar a busca
            </Button>
          }
        />
      )}

      {visiveis.length > 0 && (
        <div className={cn("grid grid-cols-1 sm:grid-cols-2", naMoldura ? "gap-3" : "gap-4")}>
          {visiveis.map((s) =>
            naMoldura ? <ServicoCompacto key={s.slug} servico={s} /> : <ServicoCard key={s.slug} servico={s} />,
          )}
        </div>
      )}
    </div>
  );
}

const CHIP = "inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-0.5 text-xs text-foreground-muted";

/**
 * O cartão do serviço na moldura pública: prazo e quem atende viram etiquetas
 * e os documentos cabem numa linha. Mesmo conteúdo do `ServicoCard`, metade
 * da altura.
 */
function ServicoCompacto({ servico: s }: { servico: ServicoPublico }) {
  return (
    <article className="flex flex-col gap-1.5 rounded-2xl border border-border bg-background/50 p-4 transition-colors duration-fast hover:border-border-strong">
      {(s.categoria || s.destaque) && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-foreground-subtle">{s.categoria}</p>
          {s.destaque && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-accent-dark">
              <Star className="h-3.5 w-3.5" aria-hidden="true" />
              Destaque
            </span>
          )}
        </div>
      )}
      <h2 className="font-display text-base font-semibold text-foreground">{s.nome}</h2>
      {s.descricao_curta && <p className="text-sm text-foreground-muted">{s.descricao_curta}</p>}

      {(s.prazo_estimado_dias != null || s.unidade_responsavel) && (
        <dl className="mt-0.5 flex flex-wrap gap-1.5">
          {s.prazo_estimado_dias != null && (
            <div className={CHIP}>
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <dt className="sr-only">Prazo estimado</dt>
              <dd>{fmtPrazo(s.prazo_estimado_dias)}</dd>
            </div>
          )}
          {s.unidade_responsavel && (
            <div className={CHIP}>
              <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <dt className="sr-only">Quem atende</dt>
              <dd>{s.unidade_responsavel}</dd>
            </div>
          )}
        </dl>
      )}

      <ListaDocumentos documentos={s.documentos_exigidos ?? []} emLinha className="mt-0.5" />

      <div className="mt-auto pt-2">
        {s.solicitar_habilitado ? (
          <Link
            href={`/cidadao/servicos/${s.slug}`}
            className="inline-flex h-10 w-full items-center justify-center rounded-full bg-primary px-5 font-display text-sm font-medium text-primary-foreground shadow-sm transition-all duration-fast hover:opacity-90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:w-auto"
          >
            Solicitar serviço
          </Link>
        ) : (
          <button
            type="button"
            disabled
            title="O atendimento online deste serviço está pausado pela prefeitura."
            className="inline-flex h-10 w-full cursor-not-allowed items-center justify-center rounded-full border border-border px-5 font-display text-sm font-medium text-foreground-muted sm:w-auto"
          >
            Solicitação indisponível
          </button>
        )}
      </div>
    </article>
  );
}

function ServicoCardSkeleton() {
  return (
    <div className="rounded-card border border-border bg-card p-4 shadow-xs">
      <SkeletonLine width="60%" className="h-5" />
      <SkeletonLine width="35%" className="mt-2 h-3" />
      <SkeletonLine width="80%" className="mt-3 h-3" />
      <SkeletonLine width="50%" className="mt-1.5 h-3" />
      <Skeleton className="mt-4 h-11 w-full sm:w-36" />
    </div>
  );
}

function ServicoCard({ servico: s }: { servico: ServicoPublico }) {
  return (
    <article
      className="
        flex flex-col rounded-card border border-border bg-card p-4 shadow-xs
        transition-[border-color,box-shadow] duration-fast
        hover:border-border-strong hover:shadow-md
      "
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {s.categoria && (
            <p className="text-xs font-medium uppercase tracking-wide text-foreground-subtle">
              {s.categoria}
            </p>
          )}
          <h2 className="text-base font-semibold text-foreground">{s.nome}</h2>
        </div>
        {s.destaque && (
          <Badge intent="brand" icon={Star}>
            Destaque
          </Badge>
        )}
      </div>

      {s.descricao_curta && (
        <p className="mt-2 text-sm text-foreground-muted">{s.descricao_curta}</p>
      )}

      {(s.prazo_estimado_dias != null || s.unidade_responsavel) && (
        <dl className="mt-3 space-y-1.5 text-sm">
          {s.prazo_estimado_dias != null && (
            <div className="flex items-center gap-2 text-foreground-muted">
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <dt className="sr-only">Prazo</dt>
              <dd>Prazo estimado: {fmtPrazo(s.prazo_estimado_dias)}</dd>
            </div>
          )}
          {s.unidade_responsavel && (
            <div className="flex items-center gap-2 text-foreground-muted">
              <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <dt className="sr-only">Quem atende</dt>
              <dd>{s.unidade_responsavel}</dd>
            </div>
          )}
        </dl>
      )}

      <ListaDocumentos documentos={s.documentos_exigidos ?? []} compacta className="mt-3" />

      {/* Botão no pé do cartão, largura toda no celular (alvo de toque). */}
      <div className="mt-auto pt-4">
        {s.solicitar_habilitado ? (
          <Button asChild className="w-full sm:w-auto">
            <Link href={`/cidadao/servicos/${s.slug}`}>Solicitar serviço</Link>
          </Button>
        ) : (
          <Button
            variant="secondary"
            disabled
            className="w-full sm:w-auto"
            title="O atendimento online deste serviço está pausado pela prefeitura."
          >
            Solicitação indisponível
          </Button>
        )}
      </div>
    </article>
  );
}
