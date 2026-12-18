"use client";

import { Check, ClipboardCopy, Download } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { suporteApi } from "@/lib/api";

/**
 * "Resolver com o Claude" — só para a equipe. Junta o chamado inteiro (conversa,
 * notas internas, tela, versão e as regras do repositório) num texto para colar
 * no Claude Code, ou num .zip com os prints. Nada disso chama IA: o texto é
 * montado no backend (`services/suporte_pacote.py`), e quem gasta é o dev que
 * cola, no plano dele.
 */
export function ResolverComClaude({ chamadoId, temAnexos }: { chamadoId: number; temAnexos: boolean }) {
  const toast = useToast();
  const [copiando, setCopiando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    setCopiando(true);
    try {
      const md = await suporteApi.pacoteMarkdown(chamadoId);
      await navigator.clipboard.writeText(md);
      setCopiado(true);
      toast.success("Copiado. Cole no Claude Code, na pasta do repositório.");
      setTimeout(() => setCopiado(false), 2500);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível copiar.");
    } finally {
      setCopiando(false);
    }
  }

  return (
    <section aria-labelledby="claude-titulo" className="rounded-lg border border-border bg-surface-1 p-4">
      <div className="flex items-center gap-2">
        <img src="/brand/claude.svg" alt="" className="h-5 w-5" />
        <h2 id="claude-titulo" className="font-display text-sm font-semibold text-foreground">
          Resolver com o Claude
        </h2>
      </div>
      <p className="mt-1.5 text-xs text-foreground-muted">
        Leva o chamado inteiro, com as notas internas e as regras do Aprimora (worktree, PR para a sprint,
        nunca para a main). O Claude devolve um PR em rascunho e um rascunho de resposta.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" onClick={copiar} loading={copiando}>
          {copiado ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="h-4 w-4" aria-hidden="true" />
          )}
          {copiado ? "Copiado" : "Copiar para o Claude"}
        </Button>
        <Button size="sm" variant="secondary" asChild>
          <a href={suporteApi.pacoteZipUrl(chamadoId)} download>
            <Download className="h-4 w-4" aria-hidden="true" />
            {temAnexos ? "Baixar pacote com os prints (.zip)" : "Baixar pacote (.zip)"}
          </a>
        </Button>
      </div>
    </section>
  );
}
