"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import { api, type Assunto, type AssuntoTipoAnexo } from "@/lib/api";
import { usePermissao } from "@/lib/auth";

/** Mesma chave para o cadastro e para o aviso na abertura do processo. */
export const CHAVE_REGRAS_DOCUMENTOS = ["assunto-tipo-anexo"] as const;

export function useRegrasDocumentos() {
  return useQuery({
    queryKey: CHAVE_REGRAS_DOCUMENTOS,
    queryFn: () => api.assuntoTipoAnexo.list(),
  });
}

/**
 * Regras que valem para um assunto: as dele e as do tipo de processo dele
 * (regra legada "do tipo inteiro"). Espelha
 * `services/documentos_obrigatorios.tipos_obrigatorios` no backend.
 */
export function regrasDoAssunto(
  regras: AssuntoTipoAnexo[] | undefined,
  assunto: Pick<Assunto, "id" | "id_tipo_processo"> | undefined,
): { doAssunto: AssuntoTipoAnexo[]; doTipo: AssuntoTipoAnexo[] } {
  if (!regras || !assunto) return { doAssunto: [], doTipo: [] };
  return {
    doAssunto: regras.filter((r) => r.id_assunto === assunto.id),
    doTipo: regras.filter(
      (r) => r.id_assunto === null && r.id_tipo_processo === assunto.id_tipo_processo,
    ),
  };
}

/**
 * Coluna "Documentos" da lista de assuntos (SI-65): quantos o assunto exige,
 * e o botão que abre o cadastro deles. Fica fora do `CrudPage` porque a regra
 * é outra tabela, gravada item a item — não cabe no formulário do assunto.
 */
export function DocumentosExigidosCelula({
  assunto,
  regras,
  onAbrir,
}: {
  assunto: Assunto;
  regras: AssuntoTipoAnexo[] | undefined;
  onAbrir: (a: Assunto) => void;
}) {
  const { doAssunto, doTipo } = regrasDoAssunto(regras, assunto);
  const exigidos = new Set(
    [...doAssunto, ...doTipo].filter((r) => r.obrigatorio).map((r) => r.id_tipo_anexo),
  ).size;
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => onAbrir(assunto)}
      aria-label={`Documentos exigidos de ${assunto.assunto}`}
    >
      <FileCheck2 className="h-4 w-4" aria-hidden="true" />
      {exigidos === 0 ? "Nenhum" : exigidos === 1 ? "1 obrigatório" : `${exigidos} obrigatórios`}
    </Button>
  );
}

export function DocumentosExigidosDialog({
  assunto,
  onClose,
}: {
  assunto: Assunto | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const podeEditar = usePermissao("assunto", "atualizar");
  const regrasQ = useRegrasDocumentos();
  const tiposQ = useQuery({ queryKey: ["tipos-anexo"], queryFn: () => api.tiposAnexo.list() });
  const [novoTipo, setNovoTipo] = useState<number | "">("");
  const [novoObrigatorio, setNovoObrigatorio] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const nomeDoTipo = new Map((tiposQ.data ?? []).map((t) => [t.id, t.tipo_anexo]));
  const { doAssunto, doTipo } = regrasDoAssunto(regrasQ.data, assunto ?? undefined);
  const jaVinculados = new Set(doAssunto.map((r) => r.id_tipo_anexo));
  const disponiveis = (tiposQ.data ?? []).filter((t) => !jaVinculados.has(t.id));

  function recarregar() {
    qc.invalidateQueries({ queryKey: CHAVE_REGRAS_DOCUMENTOS });
  }
  function falhou(e: Error) {
    setErr(e.message);
  }

  const adicionarM = useMutation({
    mutationFn: () =>
      api.assuntoTipoAnexo.create({
        id_assunto: assunto!.id,
        id_tipo_processo: null,
        id_tipo_anexo: novoTipo as number,
        obrigatorio: novoObrigatorio,
        opcional: !novoObrigatorio,
      }),
    onSuccess: () => {
      setErr(null);
      setNovoTipo("");
      setNovoObrigatorio(true);
      recarregar();
    },
    onError: falhou,
  });

  const alternarM = useMutation({
    mutationFn: (r: AssuntoTipoAnexo) =>
      api.assuntoTipoAnexo.update(r.id, { obrigatorio: !r.obrigatorio, opcional: r.obrigatorio }),
    onSuccess: () => {
      setErr(null);
      recarregar();
    },
    onError: falhou,
  });

  async function remover(r: AssuntoTipoAnexo) {
    const ok = await confirm({
      title: "Tirar o documento do assunto?",
      message: `"${nomeDoTipo.get(r.id_tipo_anexo) ?? "Documento"}" deixa de ser pedido nos processos deste assunto, inclusive nos já abertos.`,
      confirmLabel: "Tirar",
      intent: "danger",
      onConfirm: () => api.assuntoTipoAnexo.remove(r.id),
    });
    if (ok) {
      recarregar();
      toast.success("Documento retirado do assunto.");
    }
  }

  return (
    <Dialog
      open={assunto !== null}
      onClose={() => {
        setErr(null);
        onClose();
      }}
      title="Documentos exigidos"
      description={assunto?.assunto}
      size="md"
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Quem abre um processo deste assunto vê o aviso dos documentos obrigatórios que ainda não
          foram anexados com o tipo certo. A abertura não é bloqueada.
        </p>

        {err && <Alert intent="danger">{err}</Alert>}

        {regrasQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando…</p>
        ) : doAssunto.length === 0 && doTipo.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
            Nenhum documento cadastrado para este assunto.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border" aria-label="Documentos do assunto">
            {doAssunto.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2">
                <span className="flex-1 text-sm">{nomeDoTipo.get(r.id_tipo_anexo) ?? "—"}</span>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={r.obrigatorio}
                    disabled={!podeEditar || alternarM.isPending}
                    onChange={() => alternarM.mutate(r)}
                  />
                  Obrigatório
                </label>
                {podeEditar && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => remover(r)}
                    aria-label={`Tirar ${nomeDoTipo.get(r.id_tipo_anexo) ?? "documento"}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
            {doTipo.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2 text-muted-foreground">
                <span className="flex-1 text-sm">
                  {nomeDoTipo.get(r.id_tipo_anexo) ?? "—"}
                  <span className="ml-2 text-xs">(do tipo de processo)</span>
                </span>
                <span className="text-sm">{r.obrigatorio ? "Obrigatório" : "Opcional"}</span>
              </li>
            ))}
          </ul>
        )}

        {podeEditar && (
          <form
            className="flex flex-wrap items-end gap-3 border-t pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (novoTipo !== "") adicionarM.mutate();
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="novo-documento-exigido">Tipo de anexo</Label>
              <Select
                id="novo-documento-exigido"
                value={novoTipo}
                onChange={(e) => setNovoTipo(e.target.value === "" ? "" : Number(e.target.value))}
              >
                <option value="">Escolha…</option>
                {disponiveis.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.tipo_anexo}
                  </option>
                ))}
              </Select>
            </div>
            <label className="flex h-[var(--density-row-h)] items-center gap-2 text-sm">
              <Checkbox
                checked={novoObrigatorio}
                onChange={(e) => setNovoObrigatorio(e.target.checked)}
              />
              Obrigatório
            </label>
            <Button type="submit" disabled={novoTipo === "" || adicionarM.isPending}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Adicionar
            </Button>
          </form>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Nomes dos documentos obrigatórios de um assunto (os dele e os do tipo de
 * processo), sem repetir, em ordem alfabética. Usado no aviso da abertura,
 * antes de existir processo — depois, quem diz o que falta é o backend
 * (`documentos_obrigatorios_pendentes` no detalhe).
 */
export function nomesObrigatorios(
  regras: AssuntoTipoAnexo[] | undefined,
  assunto: Pick<Assunto, "id" | "id_tipo_processo"> | undefined,
  tipos: { id: number; tipo_anexo: string }[] | undefined,
): string[] {
  const { doAssunto, doTipo } = regrasDoAssunto(regras, assunto);
  const nomes = new Map((tipos ?? []).map((t) => [t.id, t.tipo_anexo]));
  const ids = new Set([...doAssunto, ...doTipo].filter((r) => r.obrigatorio).map((r) => r.id_tipo_anexo));
  return [...ids]
    .map((id) => nomes.get(id))
    .filter((n): n is string => !!n)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export function ListaDeDocumentos({ nomes }: { nomes: (string | null)[] }) {
  return (
    <ul className="mt-1 list-disc pl-5">
      {nomes.map((n, i) => (
        <li key={`${n}-${i}`}>{n ?? "Documento sem nome"}</li>
      ))}
    </ul>
  );
}

/**
 * Aviso da tela do processo (SI-65): documentos que o assunto exige e ainda
 * não foram anexados com o tipo certo. Não bloqueia nada — some quando o
 * último é anexado.
 */
export function AvisoDocumentosPendentes({
  pendentes,
  onIrParaDocumentos,
}: {
  pendentes: { id_tipo_anexo: number; tipo_anexo: string | null }[] | undefined;
  onIrParaDocumentos?: () => void;
}) {
  if (!pendentes || pendentes.length === 0) return null;
  return (
    <Alert
      intent="warning"
      title={
        pendentes.length === 1
          ? "Falta 1 documento obrigatório"
          : `Faltam ${pendentes.length} documentos obrigatórios`
      }
    >
      <p>
        O assunto deste processo exige os documentos abaixo. Anexe cada um escolhendo o tipo
        correspondente.
      </p>
      <ListaDeDocumentos nomes={pendentes.map((d) => d.tipo_anexo)} />
      {onIrParaDocumentos && (
        <Button variant="secondary" size="sm" className="mt-2" onClick={onIrParaDocumentos}>
          Ir para Documentos
        </Button>
      )}
    </Alert>
  );
}
