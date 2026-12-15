"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, History, UserMinus, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Combobox, type ComboboxOption } from "@/components/ui/combobox";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type Corresponsavel,
  type CorresponsavelOpcao,
  type PapelAcompanhante,
} from "@/lib/api";

export const ROTULO_PAPEL: Record<PapelAcompanhante, string> = {
  corresponsavel: "Corresponsável",
  copia: "Em cópia",
};

type TipoAlvo = "pessoa" | "unidade";

/**
 * Quem acompanha o processo: corresponsáveis (SI-76, RF-09) e cópias para
 * pessoas e unidades (SI-96, RF-08), no estilo "compartilhar" do Google —
 * escolhe-se quem e com que papel.
 *
 * O processo continua com UM responsável (cabeçalho, `ResponsavelProcesso`).
 * - Corresponsável (só pessoa): o processo aparece no "Meus" dela.
 * - Em cópia (pessoa ou unidade): só acompanha; vê o processo, é avisado e
 *   ele aparece com o selo "Em cópia" na lista.
 * Nenhum dos dois ganha poder de encaminhar nem arquivar (o texto abaixo diz
 * isso na tela, para ninguém adicionar alguém achando que delegou trabalho).
 *
 * Quem pode atualizar o processo adiciona, troca o papel e remove; a própria
 * pessoa pode sair, e quem é lotado na unidade em cópia pode tirá-la. O
 * seletor só oferece quem o backend aceitaria: ninguém escolhe alguém que
 * daria 422. Remover não apaga: o histórico (recolhido) diz quem fez.
 */
export function CorresponsaveisProcesso({
  processoId,
  podeEditar,
  usuarioAtualId,
  minhasUnidades = [],
  rascunho,
}: {
  processoId: number;
  podeEditar: boolean;
  usuarioAtualId: number | null;
  /** Lotações de quem consulta: pode tirar a própria unidade da cópia. */
  minhasUnidades?: number[];
  rascunho: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [papel, setPapel] = useState<PapelAcompanhante>("corresponsavel");
  const [tipo, setTipo] = useState<TipoAlvo>("pessoa");
  const [termo, setTermo] = useState("");
  const [escolhido, setEscolhido] = useState<ComboboxOption<CorresponsavelOpcao> | null>(null);
  // Corresponsável é sempre uma pessoa.
  const tipoEfetivo: TipoAlvo = papel === "corresponsavel" ? "pessoa" : tipo;

  const chave = ["corresponsaveis", processoId];
  const listaQ = useQuery({
    queryKey: chave,
    queryFn: () => api.corresponsaveis.doProcesso(processoId),
  });
  const candidatosQ = useQuery({
    queryKey: ["corresponsaveis-candidatos", processoId, tipoEfetivo, termo],
    queryFn: () => api.corresponsaveis.candidatos(processoId, termo || undefined, tipoEfetivo),
    enabled: podeEditar && !rascunho,
  });

  const aposMudar = (lista: Corresponsavel[]) => {
    qc.setQueryData(chave, lista);
    qc.invalidateQueries({ queryKey: ["corresponsaveis-candidatos", processoId] });
    qc.invalidateQueries({ queryKey: ["processos"] });
    qc.invalidateQueries({ queryKey: ["processo", processoId] });
  };
  const erro = (padrao: string) => (e: unknown) =>
    toast.error(e instanceof Error ? e.message : padrao);

  const adicionar = useMutation({
    mutationFn: (opt: CorresponsavelOpcao) =>
      api.corresponsaveis.adicionar(
        processoId,
        opt.tipo === "unidade"
          ? { id_unidade: opt.id, papel: "copia" }
          : { id_usuario: opt.id, papel },
      ),
    onSuccess: (lista, opt) => {
      aposMudar(lista);
      setEscolhido(null);
      toast.success(
        papel === "copia" ? `${opt.nome} em cópia` : "Corresponsável adicionado",
      );
    },
    onError: erro("Não foi possível adicionar"),
  });

  const trocar = useMutation({
    mutationFn: ({ linha, novo }: { linha: Corresponsavel; novo: PapelAcompanhante }) =>
      api.corresponsaveis.trocarPapel(processoId, linha.id, novo),
    onSuccess: (lista, { novo }) => {
      aposMudar(lista);
      toast.success(`Papel alterado para ${ROTULO_PAPEL[novo].toLowerCase()}`);
    },
    onError: erro("Não foi possível trocar o papel"),
  });

  const remover = useMutation({
    mutationFn: (linha: Corresponsavel) => api.corresponsaveis.removerLinha(processoId, linha.id),
    onSuccess: (lista, linha) => {
      aposMudar(lista);
      toast.success(
        linha.id_usuario === usuarioAtualId
          ? "Você saiu da lista"
          : linha.tipo_alvo === "unidade"
            ? "Cópia retirada"
            : "Removido da lista",
      );
    },
    onError: erro("Não foi possível remover"),
  });

  const linhas = listaQ.data ?? [];
  const atuais = linhas.filter((l) => l.ativo);
  const opcoes: ComboboxOption<CorresponsavelOpcao>[] = (candidatosQ.data ?? []).map((u) => ({
    value: u.id,
    label: u.nome,
    hint: [u.unidade, u.cargo].filter(Boolean).join(" · ") || undefined,
    data: u,
  }));

  const mudarPapel = (v: PapelAcompanhante) => {
    setPapel(v);
    setEscolhido(null);
  };
  const mudarTipo = (v: TipoAlvo) => {
    setTipo(v);
    setEscolhido(null);
  };

  return (
    <div className="space-y-4 text-sm">
      <p className="text-foreground-muted">
        <b className="text-foreground">Corresponsáveis</b> acompanham junto com o responsável: o
        processo aparece em &quot;Meus&quot; para cada um.{" "}
        <b className="text-foreground">Em cópia</b> (pessoa ou unidade) só acompanha: vê o
        processo, é avisado e ele aparece com o selo &quot;Em cópia&quot;. Nenhum dos dois permite
        encaminhar nem arquivar.
      </p>

      {listaQ.isLoading ? (
        <p className="text-foreground-muted">Carregando…</p>
      ) : listaQ.isError ? (
        <p className="text-danger-soft-foreground">
          Não foi possível carregar quem acompanha: {(listaQ.error as Error).message}
        </p>
      ) : atuais.length === 0 ? (
        <p className="text-foreground-muted">Ninguém acompanha este processo.</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {atuais.map((c) => {
            const eUnidade = c.tipo_alvo === "unidade";
            const souEu = !eUnidade && c.id_usuario === usuarioAtualId;
            const minhaUnidade = eUnidade && c.id_unidade !== null && minhasUnidades.includes(c.id_unidade);
            const Icone = eUnidade ? Building2 : Users;
            const nome = c.nome ?? (eUnidade ? `Unidade #${c.id_unidade}` : `#${c.id_usuario}`);
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <Icone aria-hidden className="mr-1.5 inline h-4 w-4 text-foreground-muted" />
                  <b className="text-foreground">{nome}</b>
                  {c.unidade && <span className="text-foreground-muted"> · {c.unidade}</span>}
                  <span className="block text-xs text-foreground-muted">
                    Adicionado por {c.nome_adicionou ?? "—"} em {dataHora(c.adicionado_em)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {podeEditar && !eUnidade ? (
                    <Select
                      aria-label={`Papel de ${nome}`}
                      className="h-8 w-auto py-0 text-sm"
                      value={c.papel}
                      disabled={trocar.isPending}
                      onChange={(e) =>
                        trocar.mutate({ linha: c, novo: e.target.value as PapelAcompanhante })
                      }
                    >
                      <option value="corresponsavel">{ROTULO_PAPEL.corresponsavel}</option>
                      <option value="copia">{ROTULO_PAPEL.copia}</option>
                    </Select>
                  ) : (
                    <Badge intent={c.papel === "copia" ? "info" : "neutral"}>
                      {c.circular ? "Ofício circular" : ROTULO_PAPEL[c.papel]}
                    </Badge>
                  )}
                  {/* SI-97 — a unidade não sai sozinha de uma circular: dá ciência. */}
                  {(podeEditar || souEu || (minhaUnidade && !c.circular)) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={remover.isPending}
                      onClick={() => remover.mutate(c)}
                      aria-label={
                        souEu
                          ? "Sair da lista"
                          : minhaUnidade && !podeEditar
                            ? `Tirar ${nome} da cópia`
                            : `Remover ${nome}`
                      }
                    >
                      <UserMinus aria-hidden className="mr-1 h-4 w-4" />
                      {souEu ? "Sair" : minhaUnidade && !podeEditar ? "Sair da cópia" : "Remover"}
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {podeEditar &&
        (rascunho ? (
          <p className="text-xs text-foreground-subtle">
            Abra o processo para adicionar quem acompanha.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Papel"
              className="w-auto"
              value={papel}
              onChange={(e) => mudarPapel(e.target.value as PapelAcompanhante)}
            >
              <option value="corresponsavel">{ROTULO_PAPEL.corresponsavel}</option>
              <option value="copia">{ROTULO_PAPEL.copia}</option>
            </Select>
            {papel === "copia" && (
              <Select
                aria-label="Enviar cópia para"
                className="w-auto"
                value={tipo}
                onChange={(e) => mudarTipo(e.target.value as TipoAlvo)}
              >
                <option value="pessoa">Pessoa</option>
                <option value="unidade">Unidade</option>
              </Select>
            )}
            <div className="min-w-[16rem] flex-1">
              <Combobox<CorresponsavelOpcao>
                options={opcoes}
                value={escolhido?.value ?? null}
                selectedOption={escolhido}
                onChange={(_, opt) => setEscolhido(opt)}
                onQueryChange={setTermo}
                loading={candidatosQ.isFetching}
                placeholder={tipoEfetivo === "unidade" ? "Escolha uma unidade…" : "Escolha um servidor…"}
                searchPlaceholder="Buscar pelo nome"
                emptyText={
                  tipoEfetivo === "unidade" ? "Nenhuma unidade disponível" : "Nenhum servidor disponível"
                }
              />
            </div>
            <Button
              size="sm"
              disabled={escolhido?.data === undefined || adicionar.isPending}
              onClick={() => escolhido?.data && adicionar.mutate(escolhido.data)}
            >
              <UserPlus aria-hidden className="mr-1 h-4 w-4" />
              Adicionar
            </Button>
          </div>
        ))}

      {linhas.length > 0 && (
        <details className="rounded-md border border-border px-3 py-2">
          <summary className="cursor-pointer text-foreground-muted">
            <History aria-hidden className="mr-1.5 inline h-4 w-4" />
            Histórico ({linhas.length})
          </summary>
          <ul className="mt-2 space-y-1 text-xs">
            {linhas.map((c) => {
              const saiu =
                c.tipo_alvo === "pessoa" && c.id_usuario_removeu === c.id_usuario;
              return (
                <li key={c.id}>
                  <b className="text-foreground">{c.nome ?? `#${c.id_usuario ?? c.id_unidade}`}</b>{" "}
                  ({ROTULO_PAPEL[c.papel].toLowerCase()}): adicionado por {c.nome_adicionou ?? "—"} em{" "}
                  {dataHora(c.adicionado_em)}
                  {c.removido_em && (
                    <>
                      ; {saiu ? "saiu" : "removido"}
                      {!saiu && <> por {c.nome_removeu ?? "—"}</>} em {dataHora(c.removido_em)}
                    </>
                  )}
                </li>
              );
            })}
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
