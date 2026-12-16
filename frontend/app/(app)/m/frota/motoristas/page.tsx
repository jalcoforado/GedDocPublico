"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  IdCard,
  Inbox,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  UserRound,
  UserX,
} from "lucide-react";
import { useState } from "react";

import { useErrosDoFormulario } from "@/components/frota/formulario";
import { fmtData } from "@/components/pagamentos/format";
import { AcoesDaLinha } from "@/components/ui/acoes-da-linha";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { EscolhaSegmentada, type OpcaoEscolha } from "@/components/ui/escolha-segmentada";
import { FormField, GradeCampos } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { SectionCard } from "@/components/ui/section-card";
import { Select } from "@/components/ui/select";
import { TBody, TD, TH, THead, TR, Table } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  api,
  type CnhCategoria,
  type Motorista,
  type MotoristaSituacao,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { hojeEmBrasilia } from "@/lib/datas";
import { aplicarMascara, soDigitos, telefoneParaExibir } from "@/lib/mascaras";

const SITUACOES: {
  value: MotoristaSituacao;
  label: string;
  intent: "success" | "warning" | "neutral";
}[] = [
  { value: "ativo", label: "Ativo", intent: "success" },
  { value: "afastado", label: "Afastado", intent: "warning" },
  { value: "inativo", label: "Inativo", intent: "neutral" },
];
// A letra sozinha obriga a lembrar o que cada categoria dirige.
const CATEGORIAS: { valor: CnhCategoria; rotulo: string }[] = [
  { valor: "A", rotulo: "A — moto" },
  { valor: "B", rotulo: "B — carro" },
  { valor: "AB", rotulo: "AB — moto e carro" },
  { valor: "C", rotulo: "C — caminhão" },
  { valor: "D", rotulo: "D — ônibus e micro-ônibus" },
  { valor: "E", rotulo: "E — carreta" },
  { valor: "AC", rotulo: "AC — moto e caminhão" },
  { valor: "AD", rotulo: "AD — moto e ônibus" },
  { valor: "AE", rotulo: "AE — moto e carreta" },
];
const SITUACAO_POR_VALOR = Object.fromEntries(SITUACOES.map((s) => [s.value, s]));
// No formulário, as três situações ficam à vista com a consequência de cada
// uma: só o motorista ativo aparece para ser designado numa solicitação.
const SITUACOES_ESCOLHA: OpcaoEscolha<MotoristaSituacao>[] = [
  { valor: "ativo", rotulo: "Ativo", descricao: "Pode ser designado para as viagens." },
  { valor: "afastado", rotulo: "Afastado", descricao: "Fica fora das designações até voltar." },
  { valor: "inativo", rotulo: "Inativo", descricao: "Deixa de constar como condutor da frota." },
];

// Formato do e-mail como o backend confere (schemas/frota.py::EMAIL_PATTERN)
// — nem mais nem menos exigente, para não recusar o que o servidor aceita.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface MotoristaForm {
  nome: string;
  cpf: string;
  matricula: string;
  cnh_numero: string;
  cnh_categoria: CnhCategoria;
  cnh_validade: string;
  telefone: string;
  email: string;
  id_unidade: number | null;
  id_usuario: number | null;
  situacao: MotoristaSituacao;
  observacoes: string;
}

const EMPTY: MotoristaForm = {
  nome: "",
  cpf: "",
  matricula: "",
  cnh_numero: "",
  cnh_categoria: "B",
  cnh_validade: "",
  telefone: "",
  email: "",
  id_unidade: null,
  id_usuario: null,
  situacao: "ativo",
  observacoes: "",
};

function nullify(v: string): string | null {
  const t = v.trim();
  return t === "" ? null : t;
}

/** CPF gravado só com dígitos → 000.000.000-00; o que veio digitado de outro jeito fica como está. */
function cpfParaExibir(cpf: string): string {
  return /^\d{11}$/.test(cpf) ? aplicarMascara("cpf", cpf).valor : cpf;
}

function cnhVencida(validade: string): boolean {
  if (!validade) return false;
  // Hoje no dia de Brasília: `toISOString()` virava o dia às 21h (SI-41).
  return validade < hojeEmBrasilia();
}

// As mesmas exigências do backend (11 dígitos no CPF e na CNH, validade
// obrigatória), ditas sob o campo e com o jeito de consertar.
function validar(form: MotoristaForm): Record<string, string | undefined> {
  const cpf = soDigitos(form.cpf);
  const cnh = soDigitos(form.cnh_numero);
  const email = form.email.trim();
  return {
    nome: form.nome.trim() ? undefined : "Informe o nome do motorista.",
    cpf: !cpf ? "Informe o CPF." : cpf.length !== 11 ? "O CPF tem 11 dígitos: 000.000.000-00." : undefined,
    cnh_numero: !cnh
      ? "Informe o número da CNH."
      : cnh.length !== 11
        ? "O número da CNH tem 11 dígitos."
        : undefined,
    cnh_validade: form.cnh_validade ? undefined : "Informe a validade da CNH.",
    email:
      email && !EMAIL.test(email) ? "Confira o e-mail — ex.: nome@prefeitura.gov.br." : undefined,
  };
}

export default function MotoristasPage() {
  const { can } = useAuth();
  const canCreate = can("frota", "inserir");
  const canEdit = can("frota", "atualizar");
  const canDelete = can("frota", "excluir");
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Motorista | null>(null);
  const [form, setForm] = useState<MotoristaForm>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const campos = useErrosDoFormulario(validar(form));

  const motoristasQ = useQuery({
    queryKey: ["frota-motoristas"],
    queryFn: () => api.motoristas.listAll(),
  });
  const unidadesQ = useQuery({
    queryKey: ["unidades-all"],
    queryFn: () => api.unidades.list({ page_size: 200 }),
  });
  const unidades = unidadesQ.data?.items ?? [];
  const unidadeNome = (id: number | null) =>
    unidades.find((u) => u.id === id)?.unidade_trabalho ?? "—";

  const invalidate = () => qc.invalidateQueries({ queryKey: ["frota-motoristas"] });

  const saveM = useMutation({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mutationFn: (data: any) =>
      editing ? api.motoristas.update(editing.id, data) : api.motoristas.create(data),
    onSuccess: () => {
      invalidate();
      toast.success(editing ? "Motorista atualizado." : "Motorista cadastrado.");
      closeDialog();
    },
    onError: (e: Error) => setErr(e.message),
  });
  const situacaoM = useMutation({
    mutationFn: ({ id, inativar }: { id: number; inativar: boolean }) =>
      inativar ? api.motoristas.inativar(id) : api.motoristas.reativar(id),
    onSuccess: () => {
      invalidate();
      toast.success("Situação atualizada.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const deleteM = useMutation({
    mutationFn: (id: number) => api.motoristas.remove(id),
    onSuccess: () => {
      invalidate();
      toast.success("Motorista excluído.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function set<K extends keyof MotoristaForm>(key: K, value: MotoristaForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function openNew() {
    setEditing(null);
    setForm(EMPTY);
    setErr(null);
    campos.limpar();
    setDialogOpen(true);
  }

  function openEdit(m: Motorista) {
    setEditing(m);
    setForm({
      nome: m.nome,
      cpf: cpfParaExibir(m.cpf),
      matricula: m.matricula ?? "",
      cnh_numero: m.cnh_numero,
      cnh_categoria: m.cnh_categoria,
      cnh_validade: m.cnh_validade ?? "",
      telefone: telefoneParaExibir(m.telefone),
      email: m.email ?? "",
      id_unidade: m.id_unidade,
      id_usuario: m.id_usuario,
      situacao: m.situacao,
      observacoes: m.observacoes ?? "",
    });
    setErr(null);
    campos.limpar();
    setDialogOpen(true);
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditing(null);
    setForm(EMPTY);
  }

  function salvar() {
    setErr(null);
    if (!campos.podeEnviar()) return;
    const payload = {
      nome: form.nome.trim(),
      // O backend guarda só os dígitos; a máscara é da tela.
      cpf: soDigitos(form.cpf),
      matricula: nullify(form.matricula),
      cnh_numero: form.cnh_numero.trim(),
      cnh_categoria: form.cnh_categoria,
      cnh_validade: form.cnh_validade,
      telefone: nullify(form.telefone),
      email: nullify(form.email),
      id_unidade: form.id_unidade ?? null,
      id_usuario: form.id_usuario ?? null,
      situacao: form.situacao,
      observacoes: nullify(form.observacoes),
    };
    saveM.mutate(payload);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={IdCard}
        title="Motoristas"
        description="Cadastro de condutores da frota municipal."
        breadcrumbs={[{ label: "Frota Pública", href: "/m/frota" }, { label: "Motoristas" }]}
        actions={
          canCreate ? (
            <Button onClick={openNew}>
              <Plus className="mr-1 h-4 w-4" />
              Novo motorista
            </Button>
          ) : undefined
        }
      />

      {!motoristasQ.isLoading && (motoristasQ.data?.length ?? 0) === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Nenhum motorista cadastrado"
          description="Cadastre o primeiro condutor da frota."
          action={
            canCreate ? (
              <Button onClick={openNew}>
                <Plus className="mr-1 h-4 w-4" />
                Novo motorista
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>Nome</TH>
              <TH>CPF</TH>
              <TH>CNH</TH>
              <TH>Validade</TH>
              <TH>Unidade</TH>
              <TH>Situação</TH>
              <TH className="text-right">Ações</TH>
            </TR>
          </THead>
          <TBody>
            {motoristasQ.isLoading && (
              <TR>
                <TD colSpan={7} className="text-center text-muted-foreground">
                  Carregando motoristas...
                </TD>
              </TR>
            )}
            {motoristasQ.data?.map((m) => (
              <TR key={m.id}>
                <TD className="font-medium">{m.nome}</TD>
                <TD className="whitespace-nowrap font-mono text-xs">{cpfParaExibir(m.cpf)}</TD>
                <TD>
                  <span className="font-mono text-xs">{m.cnh_numero}</span>
                  <Badge intent="neutral" className="ml-2">
                    {m.cnh_categoria}
                  </Badge>
                </TD>
                <TD>
                  {/* A data fica à vista mesmo vencida: o selo diz que venceu,
                      a data diz desde quando. */}
                  <span className="whitespace-nowrap tabular-nums">{fmtData(m.cnh_validade)}</span>
                  {cnhVencida(m.cnh_validade) && (
                    <Badge intent="danger" className="ml-2">
                      Vencida
                    </Badge>
                  )}
                </TD>
                <TD className="text-muted-foreground">{unidadeNome(m.id_unidade)}</TD>
                <TD>
                  <Badge intent={SITUACAO_POR_VALOR[m.situacao]?.intent ?? "neutral"}>
                    {SITUACAO_POR_VALOR[m.situacao]?.label ?? m.situacao}
                  </Badge>
                </TD>
                <TD className="text-right">
                  <AcoesDaLinha
                    visiveis={1}
                    acoes={[
                      {
                        label: "Editar",
                        icon: Pencil,
                        oculta: !canEdit,
                        onClick: () => openEdit(m),
                      },
                      {
                        // Reativar não é destrutivo; inativar é (o condutor some
                        // das designações), por isso só ele vai em vermelho.
                        label: m.situacao !== "inativo" ? "Inativar" : "Reativar",
                        icon: m.situacao !== "inativo" ? UserX : RotateCcw,
                        perigo: m.situacao !== "inativo",
                        oculta: !canEdit,
                        disabled: situacaoM.isPending,
                        onClick: async () => {
                          const inativar = m.situacao !== "inativo";
                          const ok = await confirm({
                            title: inativar ? "Inativar motorista" : "Reativar motorista",
                            message: inativar
                              ? `Inativar "${m.nome}"? Ele deixa de constar como condutor ativo.`
                              : `Reativar "${m.nome}"?`,
                            confirmLabel: inativar ? "Inativar" : "Reativar",
                          });
                          if (ok) situacaoM.mutate({ id: m.id, inativar });
                        },
                      },
                      {
                        label: "Excluir",
                        icon: Trash2,
                        perigo: true,
                        oculta: !canDelete,
                        disabled: deleteM.isPending,
                        onClick: async () => {
                          const ok = await confirm({
                            title: "Excluir motorista",
                            message: `Excluir "${m.nome}"? Esta ação não pode ser desfeita.`,
                            confirmLabel: "Excluir",
                            intent: "danger",
                          });
                          if (ok) deleteM.mutate(m.id);
                        },
                      },
                    ]}
                  />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      <Dialog
        open={dialogOpen}
        onClose={closeDialog}
        title={editing ? "Editar motorista" : "Novo motorista"}
        description={editing ? editing.nome : undefined}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={closeDialog}>
              Cancelar
            </Button>
            <Button type="submit" form="form-motorista" loading={saveM.isPending}>
              {editing ? "Salvar alterações" : "Cadastrar motorista"}
            </Button>
          </>
        }
      >
        <form
          id="form-motorista"
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            salvar();
          }}
        >
          <SectionCard icon={UserRound} title="Quem é" description="Identificação do condutor.">
            <div className="space-y-4">
              <FormField label="Nome completo" required error={campos.erro("nome")}>
                <Input
                  id="nome"
                  value={form.nome}
                  onChange={(e) => set("nome", e.target.value)}
                  onBlur={campos.tocar("nome")}
                  placeholder="Ex.: Francisco das Chagas Lima"
                  maxLength={150}
                  autoComplete="off"
                />
              </FormField>
              <GradeCampos>
                <FormField label="CPF" required error={campos.erro("cpf")}>
                  <Input
                    id="cpf"
                    value={form.cpf}
                    onChange={(e) => set("cpf", aplicarMascara("cpf", e.target.value).valor)}
                    onBlur={campos.tocar("cpf")}
                    inputMode="numeric"
                    className="font-mono"
                    placeholder="000.000.000-00"
                    autoComplete="off"
                  />
                </FormField>
                <FormField label="Matrícula" opcional hint="Se for servidor do município.">
                  <Input
                    id="matricula"
                    value={form.matricula}
                    onChange={(e) => set("matricula", e.target.value)}
                    placeholder="Ex.: 20231045"
                    maxLength={40}
                  />
                </FormField>
              </GradeCampos>
            </div>
          </SectionCard>

          <SectionCard
            icon={IdCard}
            title="Habilitação"
            description="Os dados da CNH, para saber o que ele pode dirigir e até quando."
          >
            <div className="space-y-4">
              <FormField
                label="Número da CNH"
                required
                hint="O número de registro: 11 dígitos."
                error={campos.erro("cnh_numero")}
              >
                <Input
                  id="cnh_numero"
                  value={form.cnh_numero}
                  onChange={(e) => set("cnh_numero", e.target.value)}
                  onBlur={campos.tocar("cnh_numero")}
                  inputMode="numeric"
                  className="font-mono"
                  placeholder="Ex.: 01234567890"
                  maxLength={14}
                  autoComplete="off"
                />
              </FormField>
              <GradeCampos>
                <FormField label="Categoria" required>
                  <Select
                    id="cnh_categoria"
                    value={form.cnh_categoria}
                    onChange={(e) => set("cnh_categoria", e.target.value as CnhCategoria)}
                  >
                    {CATEGORIAS.map((c) => (
                      <option key={c.valor} value={c.valor}>
                        {c.rotulo}
                      </option>
                    ))}
                  </Select>
                </FormField>
                <FormField
                  label="Validade"
                  required
                  hint={
                    cnhVencida(form.cnh_validade) ? (
                      // Não é erro (o backend aceita: o cadastro pode ser de quem
                      // está renovando), mas é a informação que mais importa ali.
                      <span className="font-medium text-warning-soft-foreground">
                        CNH vencida — renove antes de designar este motorista.
                      </span>
                    ) : (
                      "Data impressa na CNH."
                    )
                  }
                  error={campos.erro("cnh_validade")}
                >
                  <Input
                    id="cnh_validade"
                    type="date"
                    value={form.cnh_validade}
                    onChange={(e) => set("cnh_validade", e.target.value)}
                    onBlur={campos.tocar("cnh_validade")}
                  />
                </FormField>
              </GradeCampos>
            </div>
          </SectionCard>

          <SectionCard
            icon={Settings2}
            title="Contato e lotação"
            description="Como falar com ele, onde está lotado e se pode ser designado."
          >
            <div className="space-y-4">
              <GradeCampos>
                <FormField label="Telefone" opcional>
                  <Input
                    id="telefone"
                    type="tel"
                    inputMode="numeric"
                    value={form.telefone}
                    onChange={(e) => set("telefone", aplicarMascara("telefone", e.target.value).valor)}
                    placeholder="(00) 00000-0000"
                  />
                </FormField>
                <FormField label="E-mail" opcional error={campos.erro("email")}>
                  <Input
                    id="email"
                    type="email"
                    value={form.email}
                    onChange={(e) => set("email", e.target.value)}
                    onBlur={campos.tocar("email")}
                    placeholder="Ex.: nome@prefeitura.gov.br"
                    maxLength={255}
                  />
                </FormField>
              </GradeCampos>
              <FormField label="Unidade de lotação" opcional>
                <Select
                  id="unidade"
                  value={form.id_unidade ?? ""}
                  onChange={(e) => set("id_unidade", e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Nenhuma</option>
                  {unidades.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.unidade_trabalho}
                    </option>
                  ))}
                </Select>
              </FormField>
              <EscolhaSegmentada
                nome="situacao_motorista"
                titulo="Situação"
                moldura={false}
                valor={form.situacao}
                opcoes={SITUACOES_ESCOLHA}
                onChange={(s) => set("situacao", s)}
              />
              <FormField label="Observações" opcional>
                <Textarea
                  id="obs"
                  rows={3}
                  value={form.observacoes}
                  onChange={(e) => set("observacoes", e.target.value)}
                  placeholder="Ex.: dirige só no turno da manhã"
                />
              </FormField>
            </div>
          </SectionCard>

          {err && (
            <Alert intent="danger" title="Não foi possível salvar">
              {err}
            </Alert>
          )}
        </form>
      </Dialog>
    </div>
  );
}
