"use client";

/**
 * "Pedir prioridade" à tesouraria (SI-109).
 *
 * Quem autoriza vê o que autorizou e ainda não foi pago (card "Autorizado e
 * não pago" da Visão geral e detalhe da solicitação) e pede prioridade pelo
 * sistema, com uma mensagem opcional. O pedido vale para a despesa inteira;
 * pedir de novo não duplica (o backend devolve o que já existia).
 *
 * A mensagem só chega aqui para a tesouraria e para quem pediu: para os
 * demais a API manda `mensagem: null` e a marca diz só "prioridade pedida".
 * Esconder no front seria UX; quem protege o texto é o backend.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Flag } from "lucide-react";
import { useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { type PrioridadePedida, api } from "@/lib/api";
import { fmtDataHora } from "@/lib/datas";

export const MAX_MENSAGEM = 500;

function quemEQuando(p: PrioridadePedida): string {
  const por = p.pedida_por ? ` por ${p.pedida_por}` : "";
  return `Prioridade pedida${por} em ${fmtDataHora(p.pedida_em, { anoCurto: true, separador: " às " })}`;
}

/** A marca da linha. `comMensagem` mostra o texto embaixo (quando a API o
 *  mandou), para a fila da tesouraria e o detalhe da solicitação. */
export function MarcaPrioridade({
  prioridade,
  comMensagem = false,
}: {
  prioridade: PrioridadePedida;
  comMensagem?: boolean;
}) {
  const titulo = quemEQuando(prioridade) + (prioridade.mensagem ? `: “${prioridade.mensagem}”` : "");
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <span title={titulo}>
        <Badge intent="warning" icon={Flag}>prioridade pedida</Badge>
      </span>
      {comMensagem && prioridade.mensagem && (
        <span className="max-w-xs text-xs italic text-foreground-muted">“{prioridade.mensagem}”</span>
      )}
      <span className="sr-only">{titulo}</span>
    </span>
  );
}

/**
 * O botão (para quem autoriza) ou, se já foi pedida, a marca. `rotulo` vai no
 * aria-label e no título do diálogo para dizer DE QUAL despesa se trata.
 */
export function PedirPrioridade({
  idDebito,
  rotulo,
  prioridade,
  podePedir,
  comMensagem = false,
}: {
  idDebito: number;
  rotulo: string;
  prioridade: PrioridadePedida | null | undefined;
  /** Quem chama decide: a página pelo `can("pagamento_autorizar")`, o
   *  detalhe pelo `pode_pedir_prioridade` da API. Sem hook de auth aqui, para
   *  o componente rodar também onde não há `<AuthProvider>`. */
  podePedir: boolean;
  comMensagem?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const qc = useQueryClient();
  const toast = useToast();
  const campoId = useId();

  const pedir = useMutation({
    mutationFn: () => api.pagamentos.debitos.pedirPrioridade(idDebito, mensagem.trim() || null),
    onSuccess: () => {
      toast.success("Prioridade pedida. A tesouraria foi avisada.");
      setAberto(false);
      setMensagem("");
      qc.invalidateQueries({ queryKey: ["pag-panorama-topo"] });
      qc.invalidateQueries({ queryKey: ["pag-debito", idDebito] });
      qc.invalidateQueries({ queryKey: ["pag-fila-liberacao"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (prioridade) return <MarcaPrioridade prioridade={prioridade} comMensagem={comMensagem} />;
  if (!podePedir) return null;

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setAberto(true)}
        aria-label={`Pedir prioridade — ${rotulo}`}
      >
        <Flag className="h-4 w-4" aria-hidden="true" />
        Pedir prioridade
      </Button>
      <Dialog
        open={aberto}
        onClose={() => setAberto(false)}
        title="Pedir prioridade à tesouraria"
        description={rotulo}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setAberto(false)}>
              Cancelar
            </Button>
            <Button onClick={() => pedir.mutate()} loading={pedir.isPending}>
              Pedir prioridade
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm">
          <p className="text-foreground-muted">
            Vale para a despesa inteira (todas as parcelas). A tesouraria recebe um aviso e vê a
            marca na fila dela.
          </p>
          <label htmlFor={campoId} className="block font-medium text-foreground">
            Mensagem para a tesouraria <span className="font-normal text-foreground-muted">(opcional)</span>
          </label>
          <Textarea
            id={campoId}
            rows={4}
            maxLength={MAX_MENSAGEM}
            value={mensagem}
            onChange={(e) => setMensagem(e.target.value)}
            placeholder="Ex.: o fornecedor ameaça suspender a entrega."
          />
          <p className="text-xs text-foreground-muted">
            Só a tesouraria e você veem a mensagem. {mensagem.length}/{MAX_MENSAGEM}
          </p>
        </div>
      </Dialog>
    </>
  );
}
