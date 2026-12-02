"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardCheck, Eye, FileUp, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Carregando } from "@/components/ui/carregando";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  anexoInlineUrl,
  api,
  type AvaliacaoItem,
  type AvaliacaoPedido,
  type DecisaoDocumentoInput,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  dataCurta,
  INTENT_SITUACAO,
  prazoVencido,
  ROTULO_SITUACAO,
  rotaDoPedido,
} from "@/lib/avaliacoes";
import { cn } from "@/lib/utils";

type Escolha = "aprovado" | "devolvido";

function dataHora(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  return `${d.toLocaleDateString("pt-BR")} ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

/**
 * SI-74 (RF-04 V3) — um pedido de avaliação. O avaliador designado aprova ou
 * devolve cada documento (devolver exige justificativa) e envia tudo de uma
 * vez: um envio = um aviso a quem pediu. Quem tramita vê a situação e, no
 * devolvido que já ganhou versão nova, reenvia a versão corrigida.
 *
 * A tela só oferece o que o backend aceitaria; a regra (avaliador designado,
 * sigilo, versão exata) está em `services/avaliacoes.py`.
 */
export default function AvaliacaoPedidoPage() {
  const { id } = useParams<{ id: string }>();
  const pedidoId = Number(id);
  const qc = useQueryClient();
  const toast = useToast();
  const { user, can } = useAuth();

  const q = useQuery({
    queryKey: ["avaliacao", pedidoId],
    queryFn: () => api.avaliacoes.obter(pedidoId),
    enabled: !!pedidoId,
  });

  const [escolhas, setEscolhas] = useState<Record<number, Escolha>>({});
  const [justificativas, setJustificativas] = useState<Record<number, string>>({});
  const [tentou, setTentou] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function atualizar(p: AvaliacaoPedido) {
    qc.setQueryData(["avaliacao", pedidoId], p);
    qc.invalidateQueries({ queryKey: ["avaliacoes"] });
    qc.invalidateQueries({ queryKey: ["avaliacoes-processo", p.id_processo] });
    qc.invalidateQueries({ queryKey: ["processo", p.id_processo] });
  }

  const decidirM = useMutation({
    mutationFn: (decisoes: DecisaoDocumentoInput[]) => api.avaliacoes.decidir(pedidoId, decisoes),
    onSuccess: (p, decisoes) => {
      atualizar(p);
      setEscolhas({});
      setJustificativas({});
      setTentou(false);
      toast.success(
        `${decisoes.length} decisão(ões) enviada(s). ${p.nome_solicitante ?? "Quem pediu"} foi avisado(a).`,
      );
    },
    onError: (e: Error) => setErr(e.message),
  });

  const reenviarM = useMutation({
    mutationFn: (itemId: number) => api.avaliacoes.reenviar(pedidoId, itemId),
    onSuccess: (p) => {
      atualizar(p);
      toast.success("Versão corrigida reenviada ao avaliador.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (q.isLoading) return <Carregando />;
  if (q.isError || !q.data) {
    return (
      <div className="space-y-4">
        <PageHeader
          icon={ClipboardCheck}
          breadcrumbs={[{ label: "Avaliações", href: "/m/protocolo/avaliacoes" }, { label: "Pedido" }]}
          title="Pedido de avaliação"
        />
        <div role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
          {(q.error as Error | null)?.message ?? "Pedido de avaliação não encontrado"}
        </div>
      </div>
    );
  }

  const p = q.data;
  const souAvaliador = !!user && user.id === p.id_usuario_avaliador && can("documento_avaliar");
  const podeReenviar = can("processo", "atualizar");
  const aguardando = p.itens.filter((i) => i.situacao === "aguardando");
  const escolhidos = aguardando.filter((i) => escolhas[i.id]);
  const semJustificativa = escolhidos.filter(
    (i) => escolhas[i.id] === "devolvido" && !(justificativas[i.id] ?? "").trim(),
  );
  const porId = new Map(p.itens.map((i) => [i.id, i]));
  const vencido = p.situacao === "pendente" && prazoVencido(p.prazo);
  const rotaProcesso = `/m/protocolo/processos/${p.id_processo}`;

  function enviar() {
    setErr(null);
    setTentou(true);
    if (escolhidos.length === 0) {
      setErr("Escolha Aprovar ou Devolver em pelo menos um documento.");
      return;
    }
    if (semJustificativa.length > 0) {
      document.getElementById(`justificativa-${semJustificativa[0].id}`)?.focus();
      return;
    }
    decidirM.mutate(
      escolhidos.map((i) => ({
        id_item: i.id,
        resultado: escolhas[i.id],
        justificativa:
          escolhas[i.id] === "devolvido" ? (justificativas[i.id] ?? "").trim() : null,
      })),
    );
  }

  function escolher(item: AvaliacaoItem, e: Escolha) {
    setEscolhas((s) => {
      const n = { ...s };
      if (n[item.id] === e) delete n[item.id]; // clicar de novo desfaz
      else n[item.id] = e;
      return n;
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ClipboardCheck}
        breadcrumbs={[
          { label: "Avaliações", href: "/m/protocolo/avaliacoes" },
          { label: p.numero_processo ?? `Processo #${p.id_processo}` },
        ]}
        title="Avaliação de documentos"
        description={
          <>
            Processo{" "}
            <Link href={rotaProcesso} className="font-mono text-primary hover:underline">
              {p.numero_processo ?? `#${p.id_processo}`}
            </Link>{" "}
            · pedida por {p.nome_solicitante ?? "—"} a {p.nome_avaliador ?? "—"} em{" "}
            {dataHora(p.criado_em)}
          </>
        }
        actions={
          p.situacao === "pendente" ? (
            <Badge intent="warning">pendente</Badge>
          ) : (
            <Badge intent="success">concluída em {dataCurta(p.concluido_em)}</Badge>
          )
        }
      />

      <section className="grid gap-3 rounded-md border border-border bg-card p-4 text-sm sm:grid-cols-[10rem_1fr]">
        <div className="text-foreground-muted">Prazo</div>
        <div className={vencido ? "font-medium text-danger-soft-foreground" : undefined}>
          {p.prazo ? dataCurta(p.prazo) : "sem prazo"}
          {vencido && " (vencido)"}
        </div>
        <div className="text-foreground-muted">Orientação</div>
        <div className="whitespace-pre-wrap">{p.orientacao ?? "—"}</div>
      </section>

      <section aria-labelledby="docs-titulo" className="space-y-2">
        <h2 id="docs-titulo" className="text-sm font-semibold text-foreground">
          Documentos ({p.itens.filter((i) => i.id_avaliacao_reenvio == null).length})
        </h2>
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {p.itens.map((item) => {
            // O devolvido e a correção podem estar em pedidos diferentes (SI-74:
            // pedido novo com a versão corrigida conta como reenvio).
            const reenviado = item.id_avaliacao_reenvio != null;
            const versaoReenvio =
              item.versao_reenvio ?? porId.get(item.id_avaliacao_reenvio ?? -1)?.versao;
            const pedidoReenvio =
              item.id_pedido_reenvio != null && item.id_pedido_reenvio !== p.id
                ? item.id_pedido_reenvio
                : null;
            const anteriorNoPedido = porId.get(item.id_avaliacao_anterior ?? -1);
            const corrige =
              item.id_avaliacao_anterior != null
                ? {
                    versao: item.versao_anterior ?? anteriorNoPedido?.versao,
                    justificativa: item.justificativa_anterior ?? anteriorNoPedido?.justificativa,
                    pedido:
                      item.id_pedido_anterior != null && item.id_pedido_anterior !== p.id
                        ? item.id_pedido_anterior
                        : null,
                  }
                : null;
            const decidindo = souAvaliador && item.situacao === "aguardando";
            const escolha = escolhas[item.id];
            const faltaJust =
              tentou && escolha === "devolvido" && !(justificativas[item.id] ?? "").trim();
            return (
              <li
                key={item.id}
                className={cn("space-y-2 px-3 py-3", reenviado && "bg-muted/40")}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "text-sm font-medium",
                          reenviado ? "text-muted-foreground" : "text-foreground",
                        )}
                      >
                        {item.descricao_anexo ?? `Anexo #${item.id_anexo}`}
                      </span>
                      {item.versao > 1 && <Badge intent="neutral">versão {item.versao}</Badge>}
                      <Badge intent={INTENT_SITUACAO[item.situacao]}>
                        {ROTULO_SITUACAO[item.situacao]}
                      </Badge>
                    </div>
                    {corrige && (
                      <div className="text-xs text-foreground-muted">
                        versão corrigida da {corrige.versao ?? "anterior"}, devolvida
                        {corrige.justificativa ? `: ${corrige.justificativa}` : ""}
                        {corrige.pedido != null && (
                          <>
                            {" "}
                            (
                            <Link href={rotaDoPedido(corrige.pedido)} className="text-brand hover:underline">
                              ver o pedido anterior
                            </Link>
                            )
                          </>
                        )}
                      </div>
                    )}
                    {item.situacao === "devolvido" && item.justificativa && (
                      <div className="text-xs text-danger-soft-foreground">
                        justificativa: {item.justificativa}
                      </div>
                    )}
                    {item.decidido_em && (
                      <div className="text-xs text-foreground-muted">
                        decidido em {dataHora(item.decidido_em)}
                      </div>
                    )}
                    {reenviado && (
                      <div className="text-xs text-foreground-muted">
                        reenviado como versão {versaoReenvio ?? "nova"}
                        {pedidoReenvio != null && (
                          <>
                            {" "}
                            em outro pedido (
                            <Link href={rotaDoPedido(pedidoReenvio)} className="text-brand hover:underline">
                              ver
                            </Link>
                            )
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:justify-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        window.open(anexoInlineUrl(item.id_anexo), "_blank", "noopener,noreferrer")
                      }
                      aria-label={`Abrir ${item.descricao_anexo ?? `anexo ${item.id_anexo}`}`}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Abrir
                    </Button>
                    {decidindo && (
                      <div role="group" aria-label={`Decisão sobre ${item.descricao_anexo ?? "o documento"}`} className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant={escolha === "aprovado" ? "primary" : "secondary"}
                          aria-pressed={escolha === "aprovado"}
                          onClick={() => escolher(item, "aprovado")}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Aprovar
                        </Button>
                        <Button
                          size="sm"
                          variant={escolha === "devolvido" ? "danger" : "secondary"}
                          aria-pressed={escolha === "devolvido"}
                          onClick={() => escolher(item, "devolvido")}
                        >
                          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Devolver
                        </Button>
                      </div>
                    )}
                    {podeReenviar && item.pode_reenviar && (
                      <Button
                        size="sm"
                        onClick={() => reenviarM.mutate(item.id)}
                        loading={reenviarM.isPending && reenviarM.variables === item.id}
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        Reenviar para avaliação
                      </Button>
                    )}
                    {podeReenviar &&
                      item.situacao === "devolvido" &&
                      !item.pode_reenviar &&
                      !reenviado && (
                        <Link
                          href={`${rotaProcesso}?tab=documentos`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                        >
                          <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                          Enviar a versão corrigida no processo
                        </Link>
                      )}
                  </div>
                </div>
                {decidindo && escolha === "devolvido" && (
                  <div className="space-y-1">
                    <label
                      htmlFor={`justificativa-${item.id}`}
                      className="text-xs font-medium text-foreground"
                    >
                      Justificativa da devolução
                      <span className="ml-0.5 text-danger" aria-hidden="true">
                        *
                      </span>
                    </label>
                    <Textarea
                      id={`justificativa-${item.id}`}
                      rows={2}
                      maxLength={2000}
                      value={justificativas[item.id] ?? ""}
                      onChange={(e) =>
                        setJustificativas((s) => ({ ...s, [item.id]: e.target.value }))
                      }
                      aria-invalid={faltaJust || undefined}
                      aria-describedby={faltaJust ? `justificativa-${item.id}-erro` : undefined}
                      placeholder="O que precisa ser corrigido"
                    />
                    {faltaJust && (
                      <p
                        id={`justificativa-${item.id}-erro`}
                        role="alert"
                        className="text-xs font-medium text-danger-soft-foreground"
                      >
                        Diga o que precisa ser corrigido.
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {souAvaliador && aguardando.length > 0 && (
        <div className="flex flex-col items-end gap-2">
          {err && (
            <div role="alert" className="w-full rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
              {err}
            </div>
          )}
          <p className="text-xs text-foreground-muted">
            Pode decidir parte agora e o resto depois. {p.nome_solicitante ?? "Quem pediu"} recebe um
            aviso por envio.
          </p>
          <Button onClick={enviar} loading={decidirM.isPending}>
            {escolhidos.length > 0
              ? `Enviar ${escolhidos.length} ${escolhidos.length === 1 ? "decisão" : "decisões"}`
              : "Enviar decisões"}
          </Button>
        </div>
      )}
    </div>
  );
}
