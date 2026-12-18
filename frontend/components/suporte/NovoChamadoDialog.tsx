"use client";

import { useQueryClient } from "@tanstack/react-query";
import { MonitorSmartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { CampoArquivos } from "@/components/suporte/CampoArquivos";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { suporteApi, type SuporteTipo } from "@/lib/api";
import { TIPO_ROTULO, type TelaCapturada } from "@/lib/suporte";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Tela de onde o servidor pediu ajuda (capturada no clique do headset). */
  tela: TelaCapturada | null;
}

/** "Abrir chamado" — assunto, tipo, o que aconteceu e os prints. */
export function NovoChamadoDialog({ open, onClose, tela }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [assunto, setAssunto] = useState("");
  const [tipo, setTipo] = useState<SuporteTipo>("erro");
  const [descricao, setDescricao] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [erros, setErros] = useState<{ assunto?: string; descricao?: string }>({});
  const [enviando, setEnviando] = useState(false);

  function limpar() {
    setAssunto("");
    setTipo("erro");
    setDescricao("");
    setArquivos([]);
    setErros({});
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const novos = {
      assunto: assunto.trim() ? undefined : "Diga em poucas palavras o que é.",
      descricao: descricao.trim() ? undefined : "Conte o que aconteceu.",
    };
    setErros(novos);
    if (novos.assunto || novos.descricao) return;
    setEnviando(true);
    try {
      const c = await suporteApi.abrir({
        assunto: assunto.trim(),
        descricao: descricao.trim(),
        tipo,
        tela_rotulo: tela?.rotulo,
        tela_rota: tela?.rota,
        contexto: tela?.contexto,
        arquivos,
      });
      qc.invalidateQueries({ queryKey: ["suporte"] });
      toast.success(`Chamado #${c.id} aberto. A equipe vai responder por aqui.`);
      limpar();
      onClose();
      router.push(`/suporte/${c.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível abrir o chamado.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Abrir chamado"
      description="Fale com a equipe do Aprimora. A resposta chega no sino e em Atendimento."
      size="md"
    >
      <form onSubmit={enviar} className="space-y-4" noValidate>
        {tela?.rotulo && (
          <p className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs text-foreground-muted">
            <MonitorSmartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Tela: <span className="font-medium text-foreground">{tela.rotulo}</span>
            </span>
          </p>
        )}
        <FormField label="Assunto" required error={erros.assunto}>
          <Input
            value={assunto}
            maxLength={160}
            onChange={(e) => setAssunto(e.target.value)}
            placeholder="Ex.: o botão Encaminhar não responde"
          />
        </FormField>
        <FormField label="Tipo" required>
          <Select value={tipo} onChange={(e) => setTipo(e.target.value as SuporteTipo)}>
            {(Object.keys(TIPO_ROTULO) as SuporteTipo[]).map((t) => (
              <option key={t} value={t}>
                {TIPO_ROTULO[t]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField
          label="O que aconteceu?"
          required
          error={erros.descricao}
          hint="O que você fez, o que esperava e o que apareceu. Um print ajuda muito."
        >
          <Textarea rows={5} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </FormField>
        <CampoArquivos arquivos={arquivos} onChange={setArquivos} onErro={toast.error} />
        <p className="text-xs text-foreground-muted">
          Não anexe documento sigiloso: os arquivos do chamado ficam com você e com a equipe de suporte.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" loading={enviando}>
            Abrir chamado
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
