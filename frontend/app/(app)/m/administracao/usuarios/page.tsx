"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  ImageOff,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { PerfilDialog } from "@/components/acessos/PerfilDialog";
import {
  SITUACAO,
  contar,
  corDoPerfil,
  passaNoContador,
  semAcento,
  ultimoAcesso,
  type FiltroContador,
} from "@/components/acessos/niveis";
import { CampoCpf } from "@/components/admin/CampoCpf";
import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { AcoesDaLinha } from "@/components/ui/acoes-da-linha";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField, GradeCampos, focarPrimeiroInvalido } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { PasswordInput } from "@/components/ui/password-input";
import { Select } from "@/components/ui/select";
import { SkeletonRow } from "@/components/ui/skeleton";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { UnidadePicker } from "@/components/UnidadePicker";
import {
  api,
  NIVEL_SIGILO_LABEL,
  type NivelSigilo,
  type PerfilAcesso,
  type PessoaAcesso,
  type ResetSenhaResponse,
  type UsuarioDetail,
  type UsuarioInput,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useBranding } from "@/lib/branding";
import { aplicarMascara, emailValido } from "@/lib/mascaras";
import { cn } from "@/lib/utils";

const NIVEIS_SIGILO: NivelSigilo[] = [
  "ostensivo",
  "interno",
  "restrito",
  "reservado",
  "secreto",
  "ultrassecreto",
];

/** Piso do backend para senha temporária (`UsuarioCreate.senha`, min_length=4). */
const SENHA_TEMPORARIA_MINIMA = 4;

/** Acima disso a lista de perfis ganha uma caixa de busca. */
const PERFIS_COM_BUSCA = 8;

type CampoValidado = "nome" | "email" | "cpf" | "senha";

/**
 * Erros do formulário de usuário. Mesmas regras do backend (`UsuarioBase`):
 * nome e e-mail obrigatórios, CPF com 11 dígitos, senha temporária com 4+
 * caracteres. O formato do e-mail só é conferido quando ele foi digitado
 * agora — um cadastro antigo com e-mail fora do padrão não pode travar a
 * edição do cargo.
 */
function validarUsuario(
  form: UsuarioInput,
  ctx: { emailOriginal: string; exigeSenha: boolean },
): Partial<Record<CampoValidado, string>> {
  const erros: Partial<Record<CampoValidado, string>> = {};
  if (!form.nome.trim()) erros.nome = "Informe o nome completo.";
  const email = form.email.trim();
  if (!email) erros.email = "Informe o e-mail.";
  else if (email !== ctx.emailOriginal && !emailValido(email))
    erros.email = "Confira o e-mail: use o formato nome@prefeitura.gov.br.";
  const cpf = form.cpf ?? "";
  if (!cpf) erros.cpf = "Informe o CPF.";
  else if (cpf.length !== 11)
    erros.cpf = `O CPF tem 11 dígitos — falta${11 - cpf.length > 1 ? "m" : ""} ${11 - cpf.length}.`;
  const senha = form.senha ?? "";
  if (ctx.exigeSenha && !senha)
    erros.senha = "Defina a senha temporária que você vai repassar ao usuário.";
  else if (senha && senha.length < SENHA_TEMPORARIA_MINIMA)
    erros.senha = `Use pelo menos ${SENHA_TEMPORARIA_MINIMA} caracteres.`;
  return erros;
}

const EMPTY_FORM: UsuarioInput = {
  nome: "",
  email: "",
  cpf: "",
  id_unidade_trabalho: null,
  cargo: "",
  ativo: true,
  senha: "",
  grupos: [],
};

export default function UsuariosPage() {
  const { can, perms } = useAuth();
  const contaPorEmail = useBranding()?.conta_por_email ?? false;
  const isSuper = perms?.is_super_usuario ?? false;
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState("");
  // Filtros da lista: um perfil (coluna da esquerda) e um contador (topo).
  const [perfilAtivo, setPerfilAtivo] = useState<number | null>(null);
  const [contador, setContador] = useState<FiltroContador>("todas");
  const [perfilAberto, setPerfilAberto] = useState<PerfilAcesso | null>(null);
  const [perfilDialog, setPerfilDialog] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<UsuarioDetail | null>(null);
  const [form, setForm] = useState<UsuarioInput>(EMPTY_FORM);
  const [err, setErr] = useState<string | null>(null);
  // Erro só depois da tentativa: campo tocado (saiu dele) ou envio tentado.
  const [tocados, setTocados] = useState<Set<CampoValidado>>(new Set());
  const [tentouEnviar, setTentouEnviar] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [resetResult, setResetResult] = useState<ResetSenhaResponse | null>(null);
  const [resetNome, setResetNome] = useState("");
  const [senhaCopiada, setSenhaCopiada] = useState(false);

  const pessoasQ = useQuery({ queryKey: ["acessos", "pessoas"], queryFn: api.acessos.pessoas });
  const perfisQ = useQuery({ queryKey: ["acessos", "perfis"], queryFn: api.acessos.perfis });
  const catalogoQ = useQuery({ queryKey: ["acessos", "catalogo"], queryFn: api.acessos.catalogo });
  const perfis = useMemo(() => perfisQ.data ?? [], [perfisQ.data]);
  const perfilPorId = useMemo(() => new Map(perfis.map((p) => [p.id, p])), [perfis]);
  const pessoas = useMemo(() => pessoasQ.data ?? [], [pessoasQ.data]);
  const contagem = useMemo(() => contar(pessoas), [pessoas]);
  const filtradas = useMemo(() => {
    const termo = semAcento(q.trim());
    return pessoas.filter(
      (p) =>
        (perfilAtivo === null || p.perfis.includes(perfilAtivo)) &&
        passaNoContador(p, contador) &&
        (!termo ||
          semAcento(p.nome).includes(termo) ||
          semAcento(p.email ?? "").includes(termo) ||
          semAcento(p.lotacao ?? "").includes(termo)),
    );
  }, [pessoas, perfilAtivo, contador, q]);
  const perfilSelecionado = perfilAtivo === null ? null : (perfilPorId.get(perfilAtivo) ?? null);

  const exigeSenha = !editing && !contaPorEmail;
  const erros = validarUsuario(form, { emailOriginal: editing?.email ?? "", exigeSenha });
  const erroVisivel = (c: CampoValidado) =>
    tentouEnviar || tocados.has(c) ? erros[c] : undefined;
  const tocar = (c: CampoValidado) => () =>
    setTocados((s) => (s.has(c) ? s : new Set(s).add(c)));

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: ["acessos"] });
    qc.invalidateQueries({ queryKey: ["usuarios"] });
  };

  const createM = useMutation({
    mutationFn: (data: UsuarioInput) => api.usuarios.create(data),
    onSuccess: (criado) => {
      invalidar();
      toast.success(
        contaPorEmail ? `Pessoa cadastrada. Enviamos o convite para ${criado.email}.` : "Pessoa cadastrada.",
      );
      closeDialog();
    },
    onError: (e: Error) => setErr(e.message),
  });
  const updateM = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<UsuarioInput> }) => {
      const { grupos, ...dados } = data;
      await api.usuarios.update(id, dados);
      // Perfis pela API nova: valida, audita e recusa escalada (só um
      // Administrador dá perfil de Administrador; ninguém mexe nos próprios).
      const antes = editing?.grupos ?? [];
      const mudou =
        grupos !== undefined &&
        (grupos.length !== antes.length || grupos.some((g) => !antes.includes(g)));
      if (mudou) await api.acessos.definirPerfis(id, grupos);
    },
    onSuccess: () => {
      invalidar();
      toast.success("Alterações salvas.");
      closeDialog();
    },
    onError: (e: Error) => {
      invalidar();
      setErr(e.message);
    },
  });
  const deleteM = useMutation({
    mutationFn: (id: number) => api.usuarios.remove(id),
    onSuccess: () => {
      invalidar();
      toast.success("Pessoa excluída.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const conviteM = useMutation({
    mutationFn: (u: { id: number; email: string }) => api.usuarios.reenviarConvite(u.id),
    onSuccess: (_r, u) => {
      invalidar();
      toast.success(`Convite reenviado para ${u.email}.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  // SI-93 — foto imprópria: o administrador tira (não troca) a foto de alguém.
  const fotoM = useMutation({
    mutationFn: (id: number) => api.usuarios.removerFoto(id),
    onSuccess: () => {
      toast.success("Foto removida.");
      invalidar();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const resetM = useMutation({
    mutationFn: (id: number) => api.usuarios.resetarSenha(id),
    onSuccess: (res) => {
      setSenhaCopiada(false);
      setResetResult(res);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function limparValidacao() {
    setErr(null);
    setTocados(new Set());
    setTentouEnviar(false);
  }

  function openNew() {
    setEditing(null);
    // Filtrando por um perfil, a pessoa nova já nasce nele.
    setForm({ ...EMPTY_FORM, grupos: perfilAtivo !== null ? [perfilAtivo] : [] });
    limparValidacao();
    setDialogOpen(true);
  }

  async function openEdit(id: number) {
    limparValidacao();
    const detail = await api.usuarios.get(id);
    setEditing(detail);
    setForm({
      nome: detail.nome,
      email: detail.email,
      cpf: detail.cpf,
      id_unidade_trabalho: detail.id_unidade_trabalho,
      cargo: detail.cargo ?? "",
      ativo: detail.ativo,
      senha: "",
      grupos: detail.grupos,
      nivel_acesso_sigilo: detail.nivel_acesso_sigilo,
    });
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditing(null);
    setForm(EMPTY_FORM);
  }

  function abrirPerfil(p: PerfilAcesso | null) {
    setPerfilAberto(p);
    setPerfilDialog(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (Object.keys(erros).length > 0) {
      // flushSync: o aria-invalid precisa estar no DOM antes de procurar o
      // primeiro inválido para focar.
      flushSync(() => setTentouEnviar(true));
      focarPrimeiroInvalido(formRef.current ?? document);
      return;
    }
    if (editing) {
      const payload: Partial<UsuarioInput> = { ...form };
      if (!payload.senha) delete payload.senha;
      // Só super-usuário altera credencial de sigilo (backend bloqueia com 403).
      if (!isSuper) delete payload.nivel_acesso_sigilo;
      updateM.mutate({ id: editing.id, data: payload });
    } else if (contaPorEmail) {
      // 0137 — sem senha: o backend cria por convite e manda o e-mail; a
      // própria pessoa escolhe a senha ao ativar a conta.
      const { senha: _semSenha, ...semSenha } = form;
      createM.mutate(semSenha);
    } else {
      // Conta por e-mail desligada: o admin define a senha temporária.
      createM.mutate(form);
    }
  }

  function toggleGrupo(id: number) {
    setForm((f) => {
      const has = f.grupos?.includes(id);
      return {
        ...f,
        grupos: has ? f.grupos!.filter((x) => x !== id) : [...(f.grupos ?? []), id],
      };
    });
  }

  const podeEditarAcessos = can("usuario", "atualizar");
  const carregando = pessoasQ.isLoading;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Users}
        title="Usuários e acessos"
        description="O perfil define o que cada pessoa vê e faz. Uma pessoa pode ter mais de um perfil: vale a soma."
        actions={
          <div className="flex flex-wrap gap-2">
            {podeEditarAcessos && (
              <Button variant="secondary" onClick={() => abrirPerfil(null)}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Novo perfil
              </Button>
            )}
            {can("usuario", "inserir") && (
              <Button onClick={openNew}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Nova pessoa
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Filtrar pessoas">
        <Contador
          rotulo="Pessoas"
          valor={contagem.todas}
          ativo={contador === "todas"}
          onClick={() => setContador("todas")}
        />
        <Contador
          rotulo="Administradores"
          valor={contagem.administradores}
          ativo={contador === "administradores"}
          onClick={() => setContador(contador === "administradores" ? "todas" : "administradores")}
        />
        <Contador
          rotulo="Convites pendentes"
          valor={contagem.convites}
          ativo={contador === "convites"}
          destaque={contagem.convites > 0}
          onClick={() => setContador(contador === "convites" ? "todas" : "convites")}
        />
        <Contador
          rotulo="Nunca acessaram"
          valor={contagem.nunca}
          ativo={contador === "nunca"}
          onClick={() => setContador(contador === "nunca" ? "todas" : "nunca")}
        />
      </div>

      <div className="grid gap-4 min-[1440px]:grid-cols-[15rem_minmax(0,1fr)]">
        <ListaPerfis
          perfis={perfis}
          carregando={perfisQ.isLoading}
          total={pessoas.length}
          ativo={perfilAtivo}
          onEscolher={setPerfilAtivo}
        />

        <div className="min-w-0 space-y-3">
          {perfilSelecionado && (
            <div className="flex flex-col gap-3 rounded-card border border-border bg-surface-1 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="flex items-center gap-2 font-medium text-foreground">
                  <BolinhaCor cor={corDoPerfil(perfilSelecionado)} />
                  {perfilSelecionado.nome}
                  {perfilSelecionado.administrador && <Badge intent="warning">Administrador</Badge>}
                </p>
                {perfilSelecionado.descricao && (
                  <p className="mt-0.5 text-sm text-foreground-muted">{perfilSelecionado.descricao}</p>
                )}
                <p className="mt-2 text-sm text-foreground">{perfilSelecionado.resumo}</p>
              </div>
              {podeEditarAcessos && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  onClick={() => abrirPerfil(perfilSelecionado)}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Editar perfil
                </Button>
              )}
            </div>
          )}

          <div className="relative w-full max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-subtle"
              aria-hidden="true"
            />
            <Input
              placeholder="Buscar por nome, e-mail ou lotação…"
              aria-label="Buscar pessoas"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>

          <Table>
            <THead>
              <TR>
                <TH>Pessoa</TH>
                <TH>Perfis</TH>
                <TH>Lotação</TH>
                <TH>Situação</TH>
                <TH className="text-right">Ações</TH>
              </TR>
            </THead>
            <TBody>
              {carregando && Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} cols={5} />)}
              {!carregando && filtradas.length === 0 && (
                <TR>
                  <TD colSpan={5} className="p-0">
                    <EmptyState
                      icon={Users}
                      title={pessoas.length === 0 ? "Ninguém cadastrado ainda" : "Ninguém nesse filtro"}
                      description={
                        pessoas.length === 0
                          ? "Use “Nova pessoa” para dar acesso ao primeiro servidor."
                          : "Confira a busca, o perfil escolhido à esquerda ou o contador marcado no topo."
                      }
                      className="border-0 bg-transparent"
                    />
                  </TD>
                </TR>
              )}
              {filtradas.map((u) => (
                <LinhaPessoa
                  key={u.id}
                  pessoa={u}
                  perfilPorId={perfilPorId}
                  onAbrir={can("usuario", "atualizar") ? () => openEdit(u.id) : undefined}
                  acoes={[
                    {
                      label: "Editar",
                      icon: Pencil,
                      oculta: !can("usuario", "atualizar"),
                      onClick: () => openEdit(u.id),
                    },
                    {
                      label: "Reenviar convite",
                      icon: Mail,
                      oculta: !(
                        can("usuario", "atualizar") &&
                        contaPorEmail &&
                        u.situacao.startsWith("convite_") &&
                        !!u.email
                      ),
                      disabled: conviteM.isPending,
                      onClick: () => conviteM.mutate({ id: u.id, email: u.email ?? "" }),
                    },
                    // Sem e-mail, o "Resetar senha" é a saída de quem ficou com
                    // convite pendente: o reset também ativa a conta.
                    {
                      label: "Resetar senha",
                      icon: KeyRound,
                      oculta: !(
                        can("usuario", "atualizar") &&
                        (!u.situacao.startsWith("convite_") || !contaPorEmail)
                      ),
                      disabled: resetM.isPending,
                      onClick: async () => {
                        const ok = await confirm({
                          title: "Resetar senha",
                          message: `Gerar uma senha temporária para ${u.nome}? A senha atual deixa de funcionar na hora. A nova aparece uma única vez, para você repassar.`,
                          confirmLabel: "Gerar senha temporária",
                        });
                        if (ok) {
                          setResetNome(u.nome);
                          resetM.mutate(u.id);
                        }
                      },
                    },
                    {
                      label: "Remover foto",
                      icon: ImageOff,
                      oculta: !(can("usuario", "atualizar") && u.foto_url),
                      disabled: fotoM.isPending,
                      onClick: async () => {
                        const ok = await confirm({
                          title: "Remover foto",
                          message: `Remover a foto de perfil de ${u.nome}? O avatar volta às iniciais. A pessoa pode enviar outra foto depois.`,
                          confirmLabel: "Remover foto",
                          intent: "danger",
                        });
                        if (ok) fotoM.mutate(u.id);
                      },
                    },
                    {
                      label: "Excluir",
                      icon: Trash2,
                      perigo: true,
                      oculta: !can("usuario", "excluir"),
                      onClick: async () => {
                        const ok = await confirm({
                          title: "Excluir pessoa",
                          message: `Excluir ${u.nome}? Esta ação não pode ser desfeita.`,
                          confirmLabel: "Excluir",
                          intent: "danger",
                        });
                        if (ok) deleteM.mutate(u.id);
                      },
                    },
                  ]}
                />
              ))}
            </TBody>
          </Table>
          {!carregando && pessoas.length > 0 && (
            <p className="text-sm text-foreground-muted" aria-live="polite">
              {filtradas.length === pessoas.length
                ? `${pessoas.length} pessoas`
                : `${filtradas.length} de ${pessoas.length} pessoas`}
            </p>
          )}
          <p className="text-xs text-foreground-muted">
            Ninguém consegue tirar o próprio acesso de Administrador nem deixar a prefeitura sem
            Administrador ativo.
          </p>
        </div>
      </div>

      <PerfilDialog
        open={perfilDialog}
        perfil={perfilAberto}
        catalogo={catalogoQ.data}
        perfis={perfis}
        souAdministrador={isSuper}
        onClose={() => setPerfilDialog(false)}
      />

      <Dialog
        open={dialogOpen}
        onClose={closeDialog}
        title={editing ? "Editar pessoa" : "Nova pessoa"}
        description={
          editing
            ? editing.nome
            : "Quem é, onde trabalha e o que pode fazer no sistema."
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={closeDialog}>
              Cancelar
            </Button>
            <Button onClick={submit} loading={createM.isPending || updateM.isPending}>
              {createM.isPending || updateM.isPending
                ? "Salvando…"
                : editing
                  ? "Salvar alterações"
                  : contaPorEmail
                    ? "Cadastrar e enviar convite"
                    : "Cadastrar pessoa"}
            </Button>
          </>
        }
      >
        <form ref={formRef} onSubmit={submit} noValidate className="space-y-6">
          {err && (
            <div
              role="alert"
              className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
            >
              {err}
            </div>
          )}

          <BlocoFormulario titulo="Quem é">
            <FormField label="Nome completo" required error={erroVisivel("nome")}>
              <Input
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                onBlur={tocar("nome")}
                autoComplete="off"
                placeholder="Ex.: Maria da Silva Souza"
              />
            </FormField>
            <GradeCampos>
              <FormField
                label="E-mail"
                required
                error={erroVisivel("email")}
                hint={
                  !editing && contaPorEmail
                    ? "O convite de acesso vai para este endereço."
                    : "É com ele que a pessoa entra no sistema."
                }
              >
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  onBlur={tocar("email")}
                  autoComplete="off"
                  inputMode="email"
                  placeholder="Ex.: maria.souza@prefeitura.gov.br"
                />
              </FormField>
              <FormField label="CPF" required error={erroVisivel("cpf")}>
                <CampoCpf
                  value={form.cpf}
                  onValor={(cpf) => setForm({ ...form, cpf })}
                  onBlur={tocar("cpf")}
                />
              </FormField>
            </GradeCampos>
          </BlocoFormulario>

          <BlocoFormulario titulo="Onde trabalha">
            <GradeCampos>
              <FormField
                label="Unidade de trabalho"
                opcional
                hint="Onde a pessoa está lotada: é a caixa em que ela recebe os processos."
              >
                <UnidadePicker
                  value={form.id_unidade_trabalho ?? null}
                  onChange={(v) => setForm({ ...form, id_unidade_trabalho: v })}
                  placeholder="Buscar pelo nome ou pela sigla"
                />
              </FormField>
              <FormField label="Cargo" opcional>
                <Input
                  value={form.cargo ?? ""}
                  onChange={(e) => setForm({ ...form, cargo: e.target.value })}
                  placeholder="Ex.: Assistente administrativo"
                />
              </FormField>
            </GradeCampos>
          </BlocoFormulario>

          <BlocoFormulario titulo="Acesso">
            <EscolhaPerfis
              perfis={perfis}
              carregando={perfisQ.isLoading}
              selecionados={form.grupos ?? []}
              onAlternar={toggleGrupo}
              souAdministrador={isSuper}
            />

            {editing && isSuper && (
              <FormField
                label="Credencial de sigilo"
                hint="Até qual grau de sigilo este servidor pode ver processos e documentos."
              >
                <Select
                  value={form.nivel_acesso_sigilo ?? "interno"}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      nivel_acesso_sigilo: e.target.value as NivelSigilo,
                    })
                  }
                >
                  {NIVEIS_SIGILO.map((n) => (
                    <option key={n} value={n}>
                      {NIVEL_SIGILO_LABEL[n]}
                    </option>
                  ))}
                </Select>
              </FormField>
            )}

            {!editing && contaPorEmail ? (
              // Conta por e-mail ligada: sem senha no cadastro (0137). O
              // backend cria por convite e manda o e-mail.
              <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-1 px-3 py-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
                <div className="text-sm">
                  <p className="font-medium text-foreground">Acesso por convite</p>
                  <p className="mt-0.5 text-xs text-foreground-muted">
                    A pessoa recebe um convite no e-mail acima e escolhe a própria senha ao
                    ativar a conta. Até lá, aparece na lista como &quot;Convite pendente&quot;.
                  </p>
                </div>
              </div>
            ) : (
              // Conta por e-mail desligada (o padrão): no cadastro o admin
              // define a senha temporária. Na edição o campo é opcional.
              <FormField
                label={editing ? "Nova senha temporária" : "Senha temporária"}
                required={!editing}
                opcional={!!editing}
                error={erroVisivel("senha")}
                hint={
                  editing
                    ? "Deixe em branco para manter a senha atual. Se preencher, o usuário será obrigado a alterá-la no próximo acesso."
                    : "Repasse ao usuário por um canal seguro. Ele será obrigado a alterá-la no próximo acesso."
                }
              >
                <PasswordInput
                  value={form.senha ?? ""}
                  onChange={(e) => setForm({ ...form, senha: e.target.value })}
                  onBlur={tocar("senha")}
                  autoComplete="new-password"
                />
              </FormField>
            )}

            <div className="flex items-start gap-3 rounded-lg border border-border px-3 py-2.5">
              <Checkbox
                id="usuario-ativo"
                checked={form.ativo}
                onChange={(e) => setForm({ ...form, ativo: e.target.checked })}
                aria-describedby="usuario-ativo-dica"
                className="mt-0.5"
              />
              <div>
                <label htmlFor="usuario-ativo" className="text-sm font-medium text-foreground">
                  Usuário ativo
                </label>
                <p id="usuario-ativo-dica" className="text-xs text-foreground-muted">
                  {form.ativo
                    ? "Pode entrar no sistema."
                    : "Não consegue entrar. O cadastro e o histórico continuam guardados."}
                </p>
              </div>
            </div>
          </BlocoFormulario>
        </form>
      </Dialog>

      <Dialog
        open={resetResult !== null}
        onClose={() => setResetResult(null)}
        title="Senha temporária gerada"
        description={resetNome ? `Para ${resetNome}.` : undefined}
        footer={<Button onClick={() => setResetResult(null)}>Fechar</Button>}
      >
        {resetResult && (
          <div className="space-y-3">
            <p className="text-sm text-foreground-muted">{resetResult.aviso}</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all rounded-md border border-border bg-surface-1 px-3 py-2 font-mono text-base">
                {resetResult.senha_temporaria}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(resetResult.senha_temporaria);
                    setSenhaCopiada(true);
                    toast.success("Senha copiada.");
                  } catch {
                    toast.error("Não foi possível copiar — selecione e copie manualmente.");
                  }
                }}
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                {senhaCopiada ? "Copiada" : "Copiar"}
              </Button>
            </div>
            <ol className="list-decimal space-y-0.5 pl-5 text-xs text-foreground-muted">
              <li>Copie a senha.</li>
              <li>Repasse ao usuário por um canal seguro (pessoalmente ou por telefone).</li>
              <li>No primeiro acesso, o sistema pede que ele escolha uma senha nova.</li>
            </ol>
            <p
              role="alert"
              className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground"
            >
              Anote ou copie agora: esta senha não será exibida novamente.
            </p>
          </div>
        )}
      </Dialog>
    </div>
  );
}

/** Subtítulo de um bloco do formulário (quem é → onde trabalha → acesso). */
function BlocoFormulario({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="border-b border-border pb-1.5 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">
        {titulo}
      </h3>
      {children}
    </section>
  );
}


/** Contador do topo: mostra um número e, clicado, filtra a lista por ele. */
function Contador({
  rotulo,
  valor,
  ativo,
  destaque,
  onClick,
}: {
  rotulo: string;
  valor: number;
  ativo: boolean;
  destaque?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      onClick={onClick}
      className={cn(
        "rounded-card border bg-surface-1 px-4 py-3 text-left shadow-card transition-colors duration-fast",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ativo ? "border-primary ring-1 ring-primary" : "border-border hover:border-border-strong",
      )}
    >
      <span className="block text-[11px] font-medium uppercase tracking-wider text-foreground-muted">
        {rotulo}
      </span>
      <span
        className={cn(
          "mt-1 block text-2xl font-semibold tabular-nums text-foreground",
          destaque && "text-warning-soft-foreground",
        )}
      >
        {valor}
      </span>
    </button>
  );
}

function BolinhaCor({ cor }: { cor: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: cor }}
    />
  );
}

/** Coluna da esquerda: os perfis, cada um com quantas pessoas tem. */
function ListaPerfis({
  perfis,
  carregando,
  total,
  ativo,
  onEscolher,
}: {
  perfis: PerfilAcesso[];
  carregando: boolean;
  total: number;
  ativo: number | null;
  onEscolher: (id: number | null) => void;
}) {
  const item = (marcado: boolean) =>
    cn(
      "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-fast min-[1440px]:w-full",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      marcado ? "bg-primary/10 font-medium text-foreground" : "text-foreground-muted hover:bg-muted hover:text-foreground",
    );
  return (
    <nav aria-label="Perfis" className="rounded-card border border-border bg-surface-1 p-2 min-[1440px]:self-start">
      <p className="px-2.5 pb-1.5 pt-1 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">
        Perfis
      </p>
      {/* Estreito: os perfis viram uma faixa de chips acima da tabela. */}
      <ul className="flex flex-wrap gap-1 min-[1440px]:block min-[1440px]:space-y-0.5">
        <li>
          <button type="button" aria-current={ativo === null ? "true" : undefined} className={item(ativo === null)} onClick={() => onEscolher(null)}>
            <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate min-[1440px]:flex-1">Todas as pessoas</span>
            <span className="tabular-nums text-xs">{total}</span>
          </button>
        </li>
        {carregando && <li className="px-2.5 py-1.5 text-sm text-foreground-muted">Carregando…</li>}
        {perfis.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-current={ativo === p.id ? "true" : undefined}
              className={item(ativo === p.id)}
              onClick={() => onEscolher(ativo === p.id ? null : p.id)}
              title={p.resumo}
            >
              <BolinhaCor cor={corDoPerfil(p)} />
              <span className="max-w-[14rem] truncate min-[1440px]:max-w-none min-[1440px]:flex-1">{p.nome}</span>
              {p.administrador && <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-warning-soft-foreground" aria-label="Administrador" />}
              <span className="tabular-nums text-xs">{p.pessoas}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function LinhaPessoa({
  pessoa: u,
  perfilPorId,
  acoes,
  onAbrir,
}: {
  pessoa: PessoaAcesso;
  perfilPorId: Map<number, PerfilAcesso>;
  /** Clicar no nome abre o cadastro (o mesmo que "Editar" no ⋯). */
  onAbrir?: () => void;
  acoes: React.ComponentProps<typeof AcoesDaLinha>["acoes"];
}) {
  const sit = SITUACAO[u.situacao];
  return (
    <TR>
      <TD>
        <span className="flex items-center gap-2.5">
          <AvatarUsuario nome={u.nome} fotoUrl={u.foto_url} tamanho="sm" />
          <span className="min-w-0 max-w-[14rem]">
            {onAbrir ? (
              <button
                type="button"
                onClick={onAbrir}
                className="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {u.nome}
              </button>
            ) : (
              <span className="block truncate font-medium">{u.nome}</span>
            )}
            <span className="block truncate text-xs text-foreground-muted" title={u.email ?? undefined}>
              {u.email ?? "sem e-mail"}
            </span>
          </span>
        </span>
      </TD>
      <TD>
        {u.perfis.length === 0 ? (
          <span className="text-sm text-foreground-muted" title="Sem perfil a pessoa entra, mas não vê nenhuma área.">
            Nenhum perfil
          </span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {u.perfis.map((id) => {
              const p = perfilPorId.get(id);
              if (!p) return null;
              return (
                <span
                  key={id}
                  title={p.resumo}
                  className="inline-flex max-w-[11rem] items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-xs text-foreground"
                >
                  <BolinhaCor cor={corDoPerfil(p)} />
                  <span className="truncate">{p.nome}</span>
                </span>
              );
            })}
          </span>
        )}
      </TD>
      <TD className="text-sm text-foreground-muted">
        <span className="block max-w-[10rem] truncate" title={u.lotacao ?? undefined}>
          {u.lotacao ?? "—"}
        </span>
      </TD>
      <TD>
        <Badge intent={sit.intent} title={sit.dica}>
          {sit.rotulo}
        </Badge>
        <span className="mt-1 block whitespace-nowrap text-xs text-foreground-muted">
          Último acesso: {ultimoAcesso(u.ultimo_acesso_em).toLowerCase()}
        </span>
      </TD>
      <TD className="text-right">
        <AcoesDaLinha acoes={acoes} visiveis={0} />
      </TD>
    </TR>
  );
}

/**
 * Perfis da pessoa: lista de marcar com a frase de cada perfil (o que ele
 * deixa ver) e, quando a lista é longa, uma busca. Perfil de Administrador só
 * aparece habilitado para quem é Administrador — o servidor recusa o resto.
 */
function EscolhaPerfis({
  perfis,
  carregando,
  selecionados,
  onAlternar,
  souAdministrador,
}: {
  perfis: PerfilAcesso[];
  carregando: boolean;
  selecionados: number[];
  onAlternar: (id: number) => void;
  souAdministrador: boolean;
}) {
  const [busca, setBusca] = useState("");
  const ordenados = useMemo(
    () => [...perfis].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [perfis],
  );
  const termo = semAcento(busca.trim());
  const visiveis = termo ? ordenados.filter((g) => semAcento(g.nome).includes(termo)) : ordenados;
  const n = selecionados.length;

  return (
    <fieldset aria-describedby="perfis-dica">
      <legend className="mb-1 flex w-full items-baseline justify-between gap-3 text-sm font-medium text-foreground">
        Perfis
        <span className="text-xs font-normal text-foreground-muted" aria-live="polite">
          {n === 0 ? "nenhum marcado" : n === 1 ? "1 marcado" : `${n} marcados`}
        </span>
      </legend>
      <p id="perfis-dica" className="mb-2 text-xs text-foreground-muted">
        O perfil decide o que a pessoa vê e faz. Com mais de um, vale a soma.
      </p>
      {perfis.length > PERFIS_COM_BUSCA && (
        <div className="relative mb-2">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-subtle"
            aria-hidden="true"
          />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Filtrar perfis…"
            aria-label="Filtrar perfis"
            className="pl-9"
          />
        </div>
      )}
      <div className="max-h-64 space-y-0.5 overflow-y-auto rounded-md border border-border p-1.5">
        {carregando && <p className="px-2 py-1.5 text-sm text-foreground-muted">Carregando perfis…</p>}
        {!carregando && perfis.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-foreground-muted">Nenhum perfil cadastrado ainda.</p>
        )}
        {!carregando && perfis.length > 0 && visiveis.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-foreground-muted">Nenhum perfil com esse nome.</p>
        )}
        {visiveis.map((g) => {
          const marcado = selecionados.includes(g.id);
          const travado = g.administrador && !souAdministrador;
          return (
            <label
              key={g.id}
              title={travado ? "Só um Administrador dá ou tira o perfil de Administrador." : undefined}
              className={cn(
                "flex items-start gap-2 rounded px-2 py-1.5 text-sm transition-colors duration-fast",
                travado ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted",
              )}
            >
              <Checkbox
                checked={marcado}
                disabled={travado}
                onChange={() => onAlternar(g.id)}
                className="mt-0.5"
                aria-label={g.nome}
              />
              <span className="min-w-0">
                <span className={cn("flex items-center gap-1.5", marcado && "font-medium text-foreground")}>
                  <BolinhaCor cor={corDoPerfil(g)} />
                  {g.nome}
                </span>
                <span className="block text-xs text-foreground-muted">{g.resumo}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
