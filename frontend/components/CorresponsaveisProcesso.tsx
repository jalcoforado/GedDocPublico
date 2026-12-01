"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, UserMinus, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { useToast } from "@/components/ui/toast";
import { api, type Corresponsavel, type CorresponsavelOpcao } from "@/lib/api";

/**
 * Corresponsáveis pelo processo (SI-76, RF-09).
 *
 * O processo continua com UM responsável (cabeçalho, `ResponsavelProcesso`).
 * Corresponsável é quem acompanha junto: o processo aparece no "Meus" dele, e
 * só isso — não ganha poder de encaminhar nem arquivar (o texto abaixo diz
 * isso na tela, para ninguém adicionar alguém achando que delegou trabalho).
 *
 * Quem pode atualizar o processo adiciona e remove; o próprio corresponsável
 * pode sair. O seletor só oferece quem o backend aceitaria (mesmo município,
 * credencial que alcança o sigilo): ninguém escolhe alguém que daria 422.
 * Remover não apaga: o histórico (recolhido) diz quem adicionou e quem tirou.
 */
export function CorresponsaveisProcesso({
  processoId,
  podeEditar,
  usuarioAtualId,
  rascunho,
}: {
  processoId: number;
  podeEditar: boolean;
  usuarioAtualId: number | null;
  rascunho: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [termo, setTermo] = useState("");
  const [escolhido, setEscolhido] = useState<ComboboxOption<CorresponsavelOpcao> | null>(null);

  const chave = ["corresponsaveis", processoId];
  const listaQ = useQuery({
    queryKey: chave,
    queryFn: () => api.corresponsaveis.doProcesso(processoId),
  });
  const candidatosQ = useQuery({
    queryKey: ["corresponsaveis-candidatos", processoId, termo],
    queryFn: () => api.corresponsaveis.candidatos(processoId, termo || undefined),
    enabled: podeEditar && !rascunho,
  });

  const aposMudar = (lista: Corresponsavel[]) => {
    qc.setQueryData(chave, lista);
    qc.invalidateQueries({ queryKey: ["corresponsaveis-candidatos", processoId] });
    qc.invalidateQueries({ queryKey: ["processos"] });
  };

  const adicionar = useMutation({
    mutationFn: (idUsuario: number) => api.corresponsaveis.adicionar(processoId, idUsuario),
    onSuccess: (lista) => {
      aposMudar(lista);
      setEscolhido(null);
      toast.success("Corresponsável adicionado");
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível adicionar"),
  });

  const remover = useMutation({
    mutationFn: (idUsuario: number) => api.corresponsaveis.remover(processoId, idUsuario),
    onSuccess: (lista, idUsuario) => {
      aposMudar(lista);
      toast.success(idUsuario === usuarioAtualId ? "Você saiu da lista" : "Corresponsável removido");
    },
    onError: (e: unknown) =>
      toast.error(e instanceof Error ? e.message : "Não foi possível remover"),
  });

  const linhas = listaQ.data ?? [];
  const atuais = linhas.filter((l) => l.ativo);
  const historico = linhas;
  const opcoes: ComboboxOption<CorresponsavelOpcao>[] = (candidatosQ.data ?? []).map((u) => ({
    value: u.id,
    label: u.nome,
    hint: [u.unidade, u.cargo].filter(Boolean).join(" · ") || undefined,
    data: u,
  }));

  return (
    <div className="space-y-4 text-sm">
      <p className="text-foreground-muted">
        Corresponsáveis acompanham o processo junto com o responsável: ele aparece em
        &quot;Meus&quot; para cada um. Ser corresponsável não permite encaminhar nem arquivar.
      </p>

      {listaQ.isLoading ? (
        <p className="text-foreground-muted">Carregando…</p>
      ) : listaQ.isError ? (
        <p className="text-danger-soft-foreground">
          Não foi possível carregar os corresponsáveis: {(listaQ.error as Error).message}
        </p>
      ) : atuais.length === 0 ? (
        <p className="text-foreground-muted">Nenhum corresponsável.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {atuais.map((c) => {
            const souEu = c.id_usuario === usuarioAtualId;
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <Users aria-hidden className="mr-1.5 inline h-4 w-4 text-foreground-muted" />
                  <b className="text-foreground">{c.nome ?? `#${c.id_usuario}`}</b>
                  {c.unidade && <span className="text-foreground-muted"> · {c.unidade}</span>}
                  <span className="block text-xs text-foreground-muted">
                    Adicionado por {c.nome_adicionou ?? "—"} em {dataHora(c.adicionado_em)}
                  </span>
                </span>
                {(podeEditar || souEu) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={remover.isPending}
                    onClick={() => remover.mutate(c.id_usuario)}
                    aria-label={souEu ? "Sair da lista" : `Remover ${c.nome ?? "corresponsável"}`}
                  >
                    <UserMinus aria-hidden className="mr-1 h-4 w-4" />
                    {souEu ? "Sair" : "Remover"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {podeEditar &&
        (rascunho ? (
          <p className="text-xs text-foreground-subtle">
            Abra o processo para adicionar corresponsáveis.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[16rem] flex-1">
              <Combobox<CorresponsavelOpcao>
                options={opcoes}
                value={escolhido?.value ?? null}
                selectedOption={escolhido}
                onChange={(_, opt) => setEscolhido(opt)}
                onQueryChange={setTermo}
                loading={candidatosQ.isFetching}
                placeholder="Escolha um servidor…"
                searchPlaceholder="Buscar pelo nome"
                emptyText="Nenhum servidor disponível"
              />
            </div>
            <Button
              size="sm"
              disabled={escolhido === null || adicionar.isPending}
              onClick={() => escolhido && adicionar.mutate(Number(escolhido.value))}
            >
              <UserPlus aria-hidden className="mr-1 h-4 w-4" />
              Adicionar
            </Button>
          </div>
        ))}

      {historico.length > 0 && (
        <details className="rounded-md border border-border px-3 py-2">
          <summary className="cursor-pointer text-foreground-muted">
            <History aria-hidden className="mr-1.5 inline h-4 w-4" />
            Histórico ({historico.length})
          </summary>
          <ul className="mt-2 space-y-1 text-xs">
            {historico.map((c) => (
              <li key={c.id}>
                <b className="text-foreground">{c.nome ?? `#${c.id_usuario}`}</b>: adicionado por{" "}
                {c.nome_adicionou ?? "—"} em {dataHora(c.adicionado_em)}
                {c.removido_em && (
                  <>
                    ; {c.id_usuario_removeu === c.id_usuario ? "saiu" : "removido"}
                    {c.id_usuario_removeu !== c.id_usuario && <> por {c.nome_removeu ?? "—"}</>}{" "}
                    em {dataHora(c.removido_em)}
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function dataHora(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
