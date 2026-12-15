"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Megaphone, Reply, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { EnviarCircularDialog } from "@/components/protocolo/EnviarCircularDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api, type CircularDestino } from "@/lib/api";

function dataHora(s: string): string {
  return new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Link do formulário de abertura já preenchido para responder (SI-97). */
export function hrefResposta(
  d: CircularDestino,
  circular: { numero: string | null; id_assunto: number | null; id_manifestante: number | null },
): string {
  const q = new URLSearchParams({ circular: String(d.id), unidade: String(d.id_unidade) });
  if (circular.id_assunto) q.set("assunto", String(circular.id_assunto));
  if (circular.id_manifestante) q.set("manifestante", String(circular.id_manifestante));
  if (circular.numero) q.set("numero", circular.numero);
  return `/m/protocolo/processos/novo?${q.toString()}`;
}

/**
 * SI-97 (RF-07) — ofício circular no detalhe do processo.
 *
 * - Quem enviou vê, por unidade, quem deu ciência e quem respondeu.
 * - Quem é lotado numa unidade que recebeu vê um aviso com "Dar ciência"
 *   (uma vez por unidade) e "Responder" (abre um processo novo ligado).
 * - Quem pode editar o processo envia (ou envia a mais unidades).
 *
 * Some quando não há circular e quem consulta não pode enviar.
 */
export function OficioCircular({
  processoId,
  podeEnviar,
  rascunho,
  numero,
  idAssunto,
  idManifestante,
}: {
  processoId: number;
  podeEnviar: boolean;
  rascunho: boolean;
  numero: string | null;
  idAssunto: number | null;
  idManifestante: number | null;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [enviando, setEnviando] = useState(false);

  const painelQ = useQuery({
    queryKey: ["circular", processoId],
    queryFn: () => api.circular.painel(processoId),
  });
  const ciencia = useMutation({
    mutationFn: (linhaId: number) => api.circular.darCiencia(processoId, linhaId),
    onSuccess: (painel) => {
      qc.setQueryData(["circular", processoId], painel);
      // A caixa "Ciência pendente" e o contador da lateral mudam.
      qc.invalidateQueries({ queryKey: ["processos"] });
      qc.invalidateQueries({ queryKey: ["processos-caixas"] });
      toast.success("Ciência registrada em nome da unidade.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const p = painelQ.data;
  if (!p || (p.total === 0 && !podeEnviar)) return null;

  const ativos = p.destinos.filter((d) => d.ativo);
  const minhasPendentes = ativos.filter((d) => p.minhas_pendentes.includes(d.id));
  const minhas = ativos.filter((d) => p.minhas_unidades.includes(d.id));
  const contexto = { numero, id_assunto: idAssunto, id_manifestante: idManifestante };

  return (
    <div className="space-y-3 text-sm">
      {minhas.map((d) => {
        const pendente = minhasPendentes.some((m) => m.id === d.id);
        return (
          <div
            key={d.id}
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 ${
              pendente
                ? "border-warning/40 bg-warning-soft text-warning-soft-foreground"
                : "border-border bg-muted/40"
            }`}
          >
            <span>
              <Megaphone aria-hidden className="mr-1.5 inline h-4 w-4" />
              {pendente ? (
                <>
                  <b>{d.unidade}</b> recebeu este ofício circular e ainda não deu ciência.
                </>
              ) : (
                <>
                  <b>{d.unidade}</b> deu ciência
                  {d.nome_ciencia ? ` (${d.nome_ciencia}` : " ("}
                  {d.ciencia_em ? `, ${dataHora(d.ciencia_em)})` : ")"}.
                </>
              )}
            </span>
            <span className="flex gap-2">
              {pendente && (
                <Button
                  size="sm"
                  disabled={ciencia.isPending}
                  onClick={() => ciencia.mutate(d.id)}
                >
                  <CheckCircle2 aria-hidden className="mr-1 h-4 w-4" />
                  Dar ciência
                </Button>
              )}
              {d.id_processo_resposta ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/m/protocolo/processos/${d.id_processo_resposta}`}>
                    Ver resposta {d.numero_resposta ?? ""}
                  </Link>
                </Button>
              ) : (
                <Button asChild size="sm" variant="secondary">
                  <Link href={hrefResposta(d, contexto)}>
                    <Reply aria-hidden className="mr-1 h-4 w-4" />
                    Responder
                  </Link>
                </Button>
              )}
            </span>
          </div>
        );
      })}

      {p.total > 0 ? (
        <>
          <p className="text-foreground-muted">
            <b className="text-foreground">{p.com_ciencia}</b> de {p.total} unidade(s) deram
            ciência · <b className="text-foreground">{p.com_resposta}</b> responderam.
          </p>
          <ul className="divide-y divide-border rounded-md border border-border">
            {ativos.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span>
                  <b className="text-foreground">{d.unidade ?? `Unidade #${d.id_unidade}`}</b>
                  <span className="block text-xs text-foreground-muted">
                    Enviado por {d.nome_enviou ?? "—"} em {dataHora(d.enviado_em)}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  {d.ciencia_em ? (
                    <Badge intent="success" icon={CheckCircle2}>
                      Ciência de {d.nome_ciencia ?? "—"} em {dataHora(d.ciencia_em)}
                    </Badge>
                  ) : (
                    <Badge intent="warning" icon={Clock}>
                      Ciência pendente
                    </Badge>
                  )}
                  {d.id_processo_resposta && (
                    <Link
                      className="text-primary underline-offset-2 hover:underline"
                      href={`/m/protocolo/processos/${d.id_processo_resposta}`}
                    >
                      Resposta {d.numero_resposta ?? `#${d.id_processo_resposta}`}
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-foreground-muted">
          Envie este processo de uma vez para várias unidades, como as secretarias. Cada uma
          dá ciência e pode responder num processo próprio. O processo continua com você.
        </p>
      )}

      {podeEnviar && (
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={rascunho}
            title={rascunho ? "Abra o processo antes de enviar como circular." : undefined}
            onClick={() => setEnviando(true)}
          >
            <Send aria-hidden className="mr-1 h-4 w-4" />
            {p.total > 0 ? "Enviar a mais unidades" : "Enviar como circular"}
          </Button>
          <EnviarCircularDialog
            processoId={processoId}
            open={enviando}
            onClose={() => setEnviando(false)}
          />
        </>
      )}
    </div>
  );
}
