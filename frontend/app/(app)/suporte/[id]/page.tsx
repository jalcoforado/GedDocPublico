"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, Headset, Lock, RotateCcw, Send, Trash2, UserCheck } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { CampoArquivos } from "@/components/suporte/CampoArquivos";
import { ResolverComClaude } from "@/components/suporte/ResolverComClaude";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Carregando } from "@/components/ui/carregando";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirm } from "@/components/ui/confirm";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  ApiError,
  suporteApi,
  type SuporteChamadoDetalhe,
  type SuporteMensagem,
  type SuporteStatus,
} from "@/lib/api";
import { fmtDataHora } from "@/lib/datas";
import { STATUS_INTENT, STATUS_ROTULO, TIPO_ROTULO, tamanhoLegivel } from "@/lib/suporte";
import { cn } from "@/lib/utils";

const CONTEXTO_ROTULO: Record<string, string> = {
  url: "Endereço",
  rota: "Rota",
  titulo: "Título da tela",
  modulo: "Módulo",
  build: "Versão",
  navegador: "Navegador",
};

function Mensagem({ m }: { m: SuporteMensagem }) {
  if (m.tipo === "evento") {
    return (
      <li className="flex items-center gap-3 py-1 text-xs text-foreground-muted">
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <span>
          {m.corpo} · {m.autor_nome ?? "sistema"} · {fmtDataHora(m.criado_em)}
        </span>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </li>
    );
  }
  const daEquipe = m.lado === "equipe";
  return (
    <li
      className={cn(
        "rounded-lg border p-4",
        m.interna
          ? "border-warning/40 bg-warning-soft/60"
          : daEquipe
            ? "border-primary/20 bg-primary/5"
            : "border-border bg-surface-1",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-semibold text-foreground">{m.autor_nome ?? "—"}</span>
        {daEquipe && !m.interna && <Badge intent="brand">Equipe de suporte</Badge>}
        {m.interna && (
          <Badge intent="warning" icon={Lock}>
            Nota interna · só a equipe vê
          </Badge>
        )}
        <span className="text-foreground-muted">{fmtDataHora(m.criado_em)}</span>
      </div>
      <div className="mt-2 whitespace-pre-wrap break-words text-sm text-foreground">{m.corpo}</div>
      {m.anexos.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Anexos">
          {m.anexos.map((a) => (
            <li key={a.id}>
              <a
                href={suporteApi.anexoUrl(a.id)}
                className="group flex items-center gap-2 rounded-md border border-border bg-surface-1 p-1.5 pr-3 text-xs hover:bg-muted"
              >
                {a.mime.startsWith("image/") ? (
                  <img src={suporteApi.anexoUrl(a.id)} alt="" className="h-12 w-16 rounded object-cover" />
                ) : (
                  <FileText className="h-5 w-5 text-foreground-muted" aria-hidden="true" />
                )}
                <span className="max-w-[12rem] truncate text-foreground group-hover:underline">{a.nome}</span>
                <span className="text-foreground-muted">{tamanhoLegivel(a.bytes)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Responder({ c, onAtualizado }: { c: SuporteChamadoDetalhe; onAtualizado: (c: SuporteChamadoDetalhe) => void }) {
  const toast = useToast();
  const [corpo, setCorpo] = useState("");
  const [interna, setInterna] = useState(false);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!corpo.trim()) return;
    setEnviando(true);
    try {
      const novo = await suporteApi.responder(c.id, { corpo: corpo.trim(), interna, arquivos });
      setCorpo("");
      setArquivos([]);
      setInterna(false);
      onAtualizado(novo);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  }

  const reabre = !c.equipe && c.status === "resolvido";
  return (
    <form
      onSubmit={enviar}
      className={cn(
        "space-y-3 rounded-lg border p-4",
        interna ? "border-warning/40 bg-warning-soft/40" : "border-border bg-surface-1",
      )}
    >
      <label htmlFor="resposta" className="text-sm font-semibold text-foreground">
        {interna ? "Nota interna" : "Responder"}
      </label>
      <Textarea
        id="resposta"
        rows={4}
        value={corpo}
        onChange={(e) => setCorpo(e.target.value)}
        placeholder={
          interna
            ? "Só a equipe vê. Entra no pacote do Claude."
            : c.equipe
              ? "Quem abriu é avisado no sino."
              : "Escreva para a equipe de suporte."
        }
      />
      {reabre && (
        <p className="text-xs text-foreground-muted">Este chamado está resolvido. Responder reabre o chamado.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <CampoArquivos arquivos={arquivos} onChange={setArquivos} onErro={toast.error} />
          {c.acoes.nota_interna && (
            <label className="flex items-center gap-2 text-xs text-foreground">
              <Checkbox checked={interna} onChange={(e) => setInterna(e.target.checked)} />
              Nota interna (o servidor não vê)
            </label>
          )}
        </div>
        <Button type="submit" loading={enviando} disabled={!corpo.trim()}>
          <Send className="h-4 w-4" aria-hidden="true" />
          {interna ? "Salvar nota" : reabre ? "Responder e reabrir" : "Enviar"}
        </Button>
      </div>
    </form>
  );
}

function PainelEquipe({ c, onAtualizado }: { c: SuporteChamadoDetalhe; onAtualizado: (c: SuporteChamadoDetalhe) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function alterar(chave: string, d: { status?: SuporteStatus; assumir?: boolean; excluir?: boolean }) {
    setOcupado(chave);
    try {
      const novo = await suporteApi.alterar(c.id, d);
      if (d.excluir) {
        qc.invalidateQueries({ queryKey: ["suporte"] });
        toast.success(`Chamado #${c.id} excluído.`);
        router.push("/suporte?escopo=fila");
        return;
      }
      if (novo) onAtualizado(novo);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível alterar.");
    } finally {
      setOcupado(null);
    }
  }

  async function excluir() {
    const ok = await confirm({
      title: `Excluir o chamado #${c.id}?`,
      message: "Ele some da fila e da lista de quem abriu. Use para chamado duplicado ou aberto por engano.",
      intent: "danger",
    });
    if (ok) await alterar("excluir", { excluir: true });
  }

  return (
    <section aria-label="Ações da equipe" className="space-y-2 rounded-lg border border-border bg-surface-1 p-4">
      <h2 className="font-display text-sm font-semibold text-foreground">Atendimento</h2>
      <div className="flex flex-col gap-2">
        {c.status !== "resolvido" ? (
          <Button
            variant="secondary"
            size="sm"
            loading={ocupado === "resolver"}
            onClick={() => alterar("resolver", { status: "resolvido" })}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Marcar como resolvido
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            loading={ocupado === "reabrir"}
            onClick={() => alterar("reabrir", { status: "em_atendimento" })}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reabrir
          </Button>
        )}
        {c.acoes.assumir && (
          <Button
            variant="secondary"
            size="sm"
            loading={ocupado === "assumir"}
            onClick={() => alterar("assumir", { assumir: true })}
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            {c.responsavel_nome ? "Assumir no lugar de " + c.responsavel_nome : "Assumir"}
          </Button>
        )}
        {c.acoes.excluir && (
          <Button variant="ghost" size="sm" loading={ocupado === "excluir"} onClick={excluir}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Excluir
          </Button>
        )}
      </div>
    </section>
  );
}

export default function ChamadoPage() {
  const { id } = useParams<{ id: string }>();
  const chamadoId = Number(id);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["suporte", "chamado", chamadoId],
    queryFn: () => suporteApi.detalhe(chamadoId),
    enabled: Number.isFinite(chamadoId),
    refetchInterval: 30_000,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });

  function atualizado(c: SuporteChamadoDetalhe) {
    qc.setQueryData(["suporte", "chamado", chamadoId], c);
    qc.invalidateQueries({ queryKey: ["suporte", "lista"] });
    qc.invalidateQueries({ queryKey: ["suporte", "contexto"] });
  }

  if (q.isLoading) return <Carregando className="py-12 text-center text-sm text-foreground-muted" />;
  if (!q.data) {
    return (
      <EmptyState
        icon={Headset}
        title="Chamado não encontrado"
        description="Ele não existe, foi excluído ou não é seu."
        action={
          <Button variant="secondary" asChild>
            <Link href="/suporte">Voltar para o Atendimento</Link>
          </Button>
        }
      />
    );
  }

  const c = q.data;
  const temAnexos = c.mensagens.some((m) => m.anexos.length > 0);
  return (
    <div className="space-y-4">
      <PageHeader
        breadcrumbs={[{ label: "Atendimento", href: c.equipe ? "/suporte?escopo=fila" : "/suporte" }, { label: `#${c.id}` }]}
        icon={Headset}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span>
              <span className="text-foreground-muted">#{c.id}</span> {c.assunto}
            </span>
            <Badge intent={STATUS_INTENT[c.status]}>{STATUS_ROTULO[c.status]}</Badge>
          </span>
        }
        description={
          <>
            {TIPO_ROTULO[c.tipo]} · aberto por {c.solicitante_nome ?? "—"} em {fmtDataHora(c.criado_em)}
            {c.responsavel_nome ? ` · com ${c.responsavel_nome}` : ""}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <ol className="space-y-3" aria-label="Conversa">
            {c.mensagens.map((m) => (
              <Mensagem key={m.id} m={m} />
            ))}
          </ol>
          {c.acoes.responder && <Responder c={c} onAtualizado={atualizado} />}
        </div>

        <aside className="space-y-4">
          {c.equipe && <PainelEquipe c={c} onAtualizado={atualizado} />}
          {c.acoes.pacote_claude && <ResolverComClaude chamadoId={c.id} temAnexos={temAnexos} />}
          <section aria-label="Tela" className="rounded-lg border border-border bg-surface-1 p-4 text-sm">
            <h2 className="font-display text-sm font-semibold text-foreground">Tela</h2>
            {c.tela_rotulo || c.tela_rota ? (
              <p className="mt-1 text-foreground">
                {c.tela_rota ? (
                  <Link href={c.tela_rota} className="text-primary hover:underline">
                    {c.tela_rotulo ?? c.tela_rota}
                  </Link>
                ) : (
                  c.tela_rotulo
                )}
              </p>
            ) : (
              <p className="mt-1 text-foreground-muted">Aberto pela página de Atendimento.</p>
            )}
            {c.contexto && (
              <dl className="mt-3 space-y-1.5 text-xs">
                {Object.entries(c.contexto).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-foreground-muted">{CONTEXTO_ROTULO[k] ?? k}</dt>
                    <dd className="break-all text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
