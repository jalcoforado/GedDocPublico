"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen } from "lucide-react";

import { CrudPage } from "@/components/CrudPage";
import { BadgeAtivo } from "@/components/protocolo/BadgeAtivo";
import {
  DocumentosExigidosCelula,
  DocumentosExigidosDialog,
  useRegrasDocumentos,
} from "@/components/protocolo/DocumentosExigidos";
import { api, NIVEL_SIGILO_LABEL, nivelMinimoDoAssunto, type Assunto } from "@/lib/api";
import { OPCOES_SIGILO_MINIMO } from "@/lib/sigilo-minimo";
import { useAssuntosAll } from "@/lib/assuntos";

export default function AssuntosPage() {
  const [q, setQ] = useState("");
  const tiposQ = useQuery({
    queryKey: ["tipos-processo"],
    queryFn: () => api.tiposProcesso.list(),
  });
  // E2 (benchmark SUiTE) — mesmo cache que Processos/Balcão/Relatórios usam
  // (lib/assuntos.ts), reaproveitado aqui pra montar o seletor de pai. Um
  // assunto poder ser pai de si mesmo já é barrado pelo backend (400); não
  // duplicamos a checagem de ciclo aqui.
  const assuntosQ = useAssuntosAll();
  const assuntoPorId = new Map((assuntosQ.data ?? []).map((a) => [a.id, a.assunto]));
  // SI-65 — documentos exigidos: outra tabela, gravada item a item num
  // diálogo próprio, aberto pela coluna "Documentos".
  const regrasQ = useRegrasDocumentos();
  const [documentosDe, setDocumentosDe] = useState<Assunto | null>(null);

  return (
    <>
    <CrudPage<Assunto>
      title="Assuntos"
      icon={BookOpen}
      description="Assuntos que classificam os processos, em árvore e por tipo de processo."
      novoLabel="Novo assunto"
      queryKey={["assuntos", q]}
      fetchList={({ page }) => api.assuntos.list({ q: q || undefined, page, page_size: 50 })}
      createFn={api.assuntos.create}
      updateFn={api.assuntos.update}
      deleteFn={api.assuntos.remove}
      searchable
      onSearchChange={setQ}
      dialogSize="lg"
      emptyForm={{
        assunto: "",
        id_tipo_processo: tiposQ.data?.[0]?.id ?? null,
        exige_processo_pai: false,
        nivel_sigilo_minimo: null,
        ativo: true,
        id_assunto_pai: null,
        codigo: "",
      }}
      columns={[
        { header: "Assunto", render: (r) => r.assunto },
        {
          header: "Assunto pai",
          render: (r) =>
            r.id_assunto_pai !== null ? assuntoPorId.get(r.id_assunto_pai) ?? "—" : "—",
        },
        { header: "Nível", render: (r) => String(r.nivel), className: "w-16" },
        {
          header: "Tipo de Processo",
          render: (r) =>
            tiposQ.data?.find((t) => t.id === r.id_tipo_processo)?.tipo_processo ?? "—",
        },
        {
          // O que vale na abertura: o do assunto ou, se ele não tiver, o do tipo.
          header: "Sigilo mínimo",
          render: (r) => {
            const vale = nivelMinimoDoAssunto(r, tiposQ.data);
            if (!vale) return "—";
            return r.nivel_sigilo_minimo ? NIVEL_SIGILO_LABEL[vale] : `${NIVEL_SIGILO_LABEL[vale]} (do tipo)`;
          },
          className: "w-36",
        },
        {
          header: "Documentos",
          render: (r) => (
            <DocumentosExigidosCelula assunto={r} regras={regrasQ.data} onAbrir={setDocumentosDe} />
          ),
          className: "w-40",
        },
        { header: "Situação", render: (r) => <BadgeAtivo ativo={r.ativo} />, className: "w-24" },
      ]}
      fields={[
        {
          name: "assunto",
          label: "Assunto",
          type: "textarea",
          required: true,
          colSpan: 2,
          placeholder: "Ex.: Poda de árvore",
        },
        {
          name: "id_assunto_pai",
          label: "Assunto pai",
          type: "select",
          colSpan: 2,
          dica: "Em branco, o assunto fica na raiz da lista.",
          options: (assuntosQ.data ?? []).map((a) => ({
            value: a.id,
            label: `${"—".repeat(a.nivel - 1)} ${a.assunto}`.trim(),
          })),
        },
        { name: "codigo", label: "Código", type: "text", placeholder: "Ex.: 1.02", dica: "Opcional. Código interno do assunto, se houver." },
        {
          name: "id_tipo_processo",
          label: "Tipo de Processo",
          type: "select",
          required: true,
          options: tiposQ.data?.map((t) => ({ value: t.id, label: t.tipo_processo })),
        },
        {
          name: "exige_processo_pai",
          label: "Exige processo pai",
          type: "checkbox",
          dica: "Só pode ser aberto vinculado a outro processo.",
        },
        {
          name: "nivel_sigilo_minimo",
          label: "Sigilo mínimo",
          type: "select",
          options: OPCOES_SIGILO_MINIMO,
          dica: "Quem abre um processo deste assunto não pode escolher nível abaixo. Em branco, vale o do tipo.",
        },
        { name: "ativo", label: "Ativo", type: "checkbox" },
      ]}
    />
    <DocumentosExigidosDialog assunto={documentosDe} onClose={() => setDocumentosDe(null)} />
    </>
  );
}
