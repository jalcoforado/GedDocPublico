"use client";

import { Paperclip, X } from "lucide-react";
import { useId, useRef } from "react";

import { ACEITA_ANEXO, MAX_ANEXOS, MAX_ANEXO_MB, tamanhoLegivel } from "@/lib/suporte";

interface Props {
  arquivos: File[];
  onChange: (arquivos: File[]) => void;
  /** Recusa feita aqui (quantidade/tamanho) — o backend confere de novo. */
  onErro: (msg: string) => void;
}

/** Prints e arquivos do chamado: até 5 por envio, 10 MB cada. */
export function CampoArquivos({ arquivos, onChange, onErro }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement | null>(null);

  function adicionar(lista: FileList | null) {
    const novos = Array.from(lista ?? []);
    const grandes = novos.filter((f) => f.size > MAX_ANEXO_MB * 1024 * 1024);
    if (grandes.length) onErro(`${grandes[0].name} passa de ${MAX_ANEXO_MB} MB.`);
    const juntos = [...arquivos, ...novos.filter((f) => !grandes.includes(f))];
    if (juntos.length > MAX_ANEXOS) onErro(`No máximo ${MAX_ANEXOS} arquivos por envio.`);
    onChange(juntos.slice(0, MAX_ANEXOS));
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        id={id}
        type="file"
        multiple
        accept={ACEITA_ANEXO}
        className="sr-only"
        onChange={(e) => adicionar(e.target.files)}
      />
      <label
        htmlFor={id}
        className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
      >
        <Paperclip className="h-4 w-4" aria-hidden="true" />
        Anexar print ou arquivo
      </label>
      {arquivos.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Arquivos a enviar">
          {arquivos.map((f, i) => (
            <li
              key={`${f.name}-${i}`}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs"
            >
              <span className="truncate">{f.name}</span>
              <span className="shrink-0 text-foreground-muted">{tamanhoLegivel(f.size)}</span>
              <button
                type="button"
                aria-label={`Tirar ${f.name}`}
                onClick={() => onChange(arquivos.filter((_, j) => j !== i))}
                className="rounded p-0.5 text-foreground-muted hover:bg-surface-1 hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
