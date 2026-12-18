"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Minus, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type CatalogoAcessos,
  type NivelAcesso,
  type PerfilAcesso,
  type PerfilAcessoInput,
  type PreviaPerfil,
} from "@/lib/api";
import { cn } from "@/lib/utils";

import { ControleNivel } from "./ControleNivel";
import { CORES_PERFIL, agruparPorModulo, corDoPerfil, incluidasPorDependencia } from "./niveis";

type Passo = "editar" | "revisar" | "excluir";

/**
 * Criar ou editar um perfil. Editar passa por "O que muda" antes de gravar:
 * a prévia vem do servidor (`POST /acessos/perfis/{id}/previa`), que não grava
 * nada — é o mesmo cálculo que o salvar vai fazer.
 *
 * Administrador: só um administrador liga, desliga ou mexe num perfil
 * administrador (o servidor recusa com 403 de qualquer jeito; aqui a tela só
 * não oferece o que vai ser recusado).
 */
export function PerfilDialog({
  open,
  perfil,
  catalogo,
  perfis,
  souAdministrador,
  onClose,
}: {
  open: boolean;
  /** `null` = novo perfil. */
  perfil: PerfilAcesso | null;
  catalogo: CatalogoAcessos | undefined;
  perfis: PerfilAcesso[];
  souAdministrador: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [passo, setPasso] = useState<Passo>("editar");
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [cor, setCor] = useState<string>(CORES_PERFIL[0]);
  const [administrador, setAdministrador] = useState(false);
  const [acessos, setAcessos] = useState<Record<string, NivelAcesso>>({});
  const [previa, setPrevia] = useState<PreviaPerfil | null>(null);
  const [moverPara, setMoverPara] = useState<number | "">("");
  const [erro, setErro] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPasso("editar");
    setPrevia(null);
    setErro(null);
    setTentou(false);
    setMoverPara("");
    setNome(perfil?.nome ?? "");
    setDescricao(perfil?.descricao ?? "");
    setCor(perfil ? corDoPerfil(perfil) : CORES_PERFIL[0]);
    setAdministrador(perfil?.administrador ?? false);
    setAcessos({ ...(perfil?.acessos ?? {}) });
  }, [open, perfil]);

  const areas = catalogo?.areas ?? [];
  const modulos = useMemo(() => agruparPorModulo(areas), [areas]);
  const incluidas = useMemo(() => incluidasPorDependencia(areas, acessos), [areas, acessos]);
  // Perfil administrador (ou que vai virar) só se mexe sendo administrador.
  const bloqueado = !souAdministrador && (perfil?.administrador ?? false);
  const erroNome = !nome.trim() ? "Dê um nome ao perfil." : undefined;

  /** Só as áreas do catálogo: o que o servidor não mostra, ele não muda. */
  const acessosParaEnviar = () =>
    Object.fromEntries(areas.map((a) => [a.chave, acessos[a.chave] ?? "sem_acesso"])) as Record<
      string,
      NivelAcesso
    >;

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: ["acessos"] });
    qc.invalidateQueries({ queryKey: ["usuarios"] });
    qc.invalidateQueries({ queryKey: ["grupos"] });
  };

  const salvarM = useMutation({
    mutationFn: () => {
      const dados: PerfilAcessoInput = {
        nome: nome.trim(),
        descricao: descricao.trim() || null,
        cor,
        administrador,
        // Administrador vê tudo: as áreas ficam como estavam.
        ...(administrador ? {} : { acessos: acessosParaEnviar() }),
      };
      return perfil
        ? api.acessos.alterarPerfil(perfil.id, dados)
        : api.acessos.criarPerfil({ ...dados, nome: nome.trim() });
    },
    onSuccess: (salvo) => {
      invalidar();
      toast.success(perfil ? `Perfil “${salvo.nome}” atualizado.` : `Perfil “${salvo.nome}” criado.`);
      onClose();
    },
    onError: (e: Error) => {
      setPasso("editar");
      setErro(e.message);
    },
  });

  const previaM = useMutation({
    mutationFn: () =>
      api.acessos.previa(perfil!.id, {
        administrador,
        ...(administrador ? {} : { acessos: acessosParaEnviar() }),
      }),
    onSuccess: (p) => {
      setPrevia(p);
      setPasso("revisar");
    },
    onError: (e: Error) => setErro(e.message),
  });

  const excluirM = useMutation({
    mutationFn: () => api.acessos.excluirPerfil(perfil!.id, moverPara === "" ? undefined : moverPara),
    onSuccess: () => {
      invalidar();
      toast.success(`Perfil “${perfil!.nome}” excluído.`);
      onClose();
    },
    onError: (e: Error) => setErro(e.message),
  });

  async function alternarAdministrador(ligar: boolean) {
    if (ligar) {
      const ok = await confirm({
        title: "Tornar este perfil Administrador?",
        message:
          "Quem tiver este perfil vai ver e fazer tudo nos módulos contratados, inclusive dar e tirar acesso de outras pessoas.",
        confirmLabel: "Tornar Administrador",
        intent: "danger",
      });
      if (!ok) return;
    }
    setAdministrador(ligar);
  }

  function avancar() {
    setErro(null);
    setTentou(true);
    if (erroNome) return;
    if (perfil) previaM.mutate();
    else salvarM.mutate();
  }

  const outros = perfis.filter((p) => p.id !== perfil?.id);
  const titulo =
    passo === "excluir" ? "Excluir perfil" : passo === "revisar" ? "O que muda" : perfil ? "Editar perfil" : "Novo perfil";

  const rodape =
    passo === "revisar" ? (
      <>
        <Button variant="ghost" onClick={() => setPasso("editar")}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar
        </Button>
        <Button onClick={() => salvarM.mutate()} loading={salvarM.isPending}>
          Confirmar e salvar
        </Button>
      </>
    ) : passo === "excluir" ? (
      <>
        <Button variant="ghost" onClick={() => setPasso("editar")}>
          Cancelar
        </Button>
        <Button
          variant="danger"
          disabled={perfil!.pessoas > 0 && moverPara === ""}
          loading={excluirM.isPending}
          onClick={() => excluirM.mutate()}
        >
          Excluir perfil
        </Button>
      </>
    ) : (
      <div className="flex w-full items-center justify-between gap-2">
        <div>
          {perfil && !bloqueado && (
            <Button variant="ghost" className="text-danger" onClick={() => { setErro(null); setPasso("excluir"); }}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Excluir perfil
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {!bloqueado && (
            <Button onClick={avancar} loading={previaM.isPending || salvarM.isPending}>
              {perfil ? "Revisar e salvar" : "Criar perfil"}
            </Button>
          )}
        </div>
      </div>
    );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={titulo}
      description={
        passo === "editar"
          ? "O perfil define o que cada pessoa vê e faz. Quem tem mais de um perfil fica com a soma."
          : perfil?.nome
      }
      size="lg"
      footer={rodape}
    >
      {erro && (
        <div role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
          {erro}
        </div>
      )}

      {passo === "revisar" && previa && <RevisaoPrevia previa={previa} />}

      {passo === "excluir" && perfil && (
        <div className="space-y-4 text-sm">
          {perfil.pessoas === 0 ? (
            <p className="text-foreground-muted">
              Ninguém tem este perfil. Ele sai da lista; o histórico de auditoria continua guardado.
            </p>
          ) : (
            <>
              <p className="text-foreground-muted">
                {perfil.pessoas === 1 ? "1 pessoa tem" : `${perfil.pessoas} pessoas têm`} este perfil.
                Escolha para qual perfil elas vão antes de excluir.
              </p>
              <FormField label="Mover as pessoas para" required>
                <Select
                  value={moverPara === "" ? "" : String(moverPara)}
                  onChange={(e) => setMoverPara(e.target.value ? Number(e.target.value) : "")}
                >
                  <option value="">Escolha um perfil…</option>
                  {outros
                    .filter((p) => souAdministrador || !p.administrador)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome}
                      </option>
                    ))}
                </Select>
              </FormField>
            </>
          )}
        </div>
      )}

      {passo === "editar" && (
        <div className="space-y-6">
          {bloqueado && (
            <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info-soft-foreground">
              Só um Administrador pode alterar um perfil de Administrador.
            </p>
          )}
          <section className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <FormField label="Nome do perfil" required error={tentou ? erroNome : undefined}>
                <Input
                  value={nome}
                  disabled={bloqueado}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex.: Atendimento do protocolo"
                  maxLength={255}
                />
              </FormField>
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-foreground">Cor</legend>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {CORES_PERFIL.map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={bloqueado}
                      aria-label={`Cor ${c}`}
                      aria-pressed={cor === c}
                      onClick={() => setCor(c)}
                      className={cn(
                        "grid h-6 w-6 place-items-center rounded-full ring-offset-2 ring-offset-background transition",
                        cor === c && "ring-2 ring-ring",
                      )}
                      style={{ backgroundColor: c }}
                    >
                      {cor === c && <Check className="h-3.5 w-3.5 text-white" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <FormField label="Descrição" opcional hint="Para quem é este perfil, em uma frase.">
              <Textarea
                value={descricao}
                disabled={bloqueado}
                onChange={(e) => setDescricao(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Ex.: Servidores do balcão que abrem e tramitam processos."
              />
            </FormField>
          </section>

          <div
            className={cn(
              "flex items-start gap-3 rounded-lg border px-3 py-2.5",
              administrador ? "border-warning bg-warning-soft/40" : "border-border",
            )}
          >
            <Checkbox
              id="perfil-administrador"
              checked={administrador}
              disabled={!souAdministrador}
              onChange={(e) => alternarAdministrador(e.target.checked)}
              aria-describedby="perfil-administrador-dica"
              className="mt-0.5"
            />
            <div>
              <label htmlFor="perfil-administrador" className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Administrador da prefeitura
              </label>
              <p id="perfil-administrador-dica" className="text-xs text-foreground-muted">
                {souAdministrador
                  ? "Vê e faz tudo nos módulos contratados, inclusive gerir pessoas e acessos."
                  : "Só um Administrador pode criar ou alterar perfis de Administrador."}
              </p>
            </div>
          </div>

          {administrador ? (
            <p className="text-sm text-foreground-muted">
              Com o perfil de Administrador não há áreas a escolher: ele vê e faz tudo.
            </p>
          ) : (
            <section aria-label="O que este perfil vê" className="space-y-5">
              {!catalogo && <p className="text-sm text-foreground-muted">Carregando áreas…</p>}
              {modulos.map((m) => (
                <div key={m.modulo}>
                  <h3 className="border-b border-border pb-1.5 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">
                    {m.nome}
                  </h3>
                  <div className="divide-y divide-border">
                    {m.areas.map((a) => (
                      <ControleNivel
                        key={a.chave}
                        area={a}
                        valor={acessos[a.chave] ?? "sem_acesso"}
                        incluidaPor={incluidas[a.chave]}
                        disabled={bloqueado}
                        onChange={(n) => setAcessos((s) => ({ ...s, [a.chave]: n }))}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** "O que muda": a frase final e o que entra e sai, para quantas pessoas. */
export function RevisaoPrevia({ previa }: { previa: PreviaPerfil }) {
  const nada = previa.ganha.length === 0 && previa.perde.length === 0;
  return (
    <div className="space-y-4 text-sm">
      <p className="rounded-md border border-border bg-surface-1 px-3 py-2 text-foreground">{previa.resumo}</p>
      {nada ? (
        <p className="text-foreground-muted">Nenhum acesso muda. Só nome, cor ou descrição serão salvos.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <ListaMudanca titulo="Passa a ter" itens={previa.ganha} icone="ganha" />
          <ListaMudanca titulo="Deixa de ter" itens={previa.perde} icone="perde" />
        </div>
      )}
      <p className="text-foreground-muted">
        {previa.pessoas === 0
          ? "Ninguém tem este perfil hoje."
          : previa.pessoas === 1
            ? "Vale para 1 pessoa."
            : `Vale para ${previa.pessoas} pessoas.`}
      </p>
    </div>
  );
}

function ListaMudanca({ titulo, itens, icone }: { titulo: string; itens: string[]; icone: "ganha" | "perde" }) {
  const Icone = icone === "ganha" ? Plus : Minus;
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">{titulo}</p>
      {itens.length === 0 ? (
        <p className="text-foreground-muted">Nada.</p>
      ) : (
        <ul className="space-y-1">
          {itens.map((t) => (
            <li key={t} className="flex items-start gap-1.5">
              <Icone
                className={cn(
                  "mt-0.5 h-3.5 w-3.5 shrink-0",
                  icone === "ganha" ? "text-success" : "text-danger",
                )}
                aria-hidden="true"
              />
              {t}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
