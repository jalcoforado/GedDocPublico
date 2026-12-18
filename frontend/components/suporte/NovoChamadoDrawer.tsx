"use client";

/**
 * Abrir chamado — o formulário em perguntas, na ordem em que a pessoa pensa:
 *   O que aconteceu? → Onde foi? → Conte os detalhes
 * À direita, a prévia do chamado como a equipe vai recebê-lo e o que ainda
 * falta. Entra pela direita, por cima da tela em que a pessoa estava.
 *
 * O que a pessoa NÃO precisa digitar a tela preenche sozinha: "onde foi" vem
 * da página em que ela estava ao clicar no headset; o endereço, a versão e o
 * navegador vão no contexto técnico (só a equipe vê).
 */

import { useQueryClient } from "@tanstack/react-query";
import {
  Bug,
  Check,
  Circle,
  HelpCircle,
  KeyRound,
  Lightbulb,
  MonitorSmartphone,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { suporteApi, type SuporteTipo } from "@/lib/api";
import {
  ACEITA_ANEXO,
  MAX_ANEXOS,
  MAX_ANEXO_MB,
  TIPO_ROTULO,
  juntarArquivos,
  printsColados,
  tamanhoLegivel,
  type TelaCapturada,
} from "@/lib/suporte";
import { cn } from "@/lib/utils";

const TIPOS: { valor: SuporteTipo; Icon: React.ComponentType<{ className?: string }>; dica: string }[] = [
  { valor: "erro", Icon: Bug, dica: "Algo deu errado ou não abre" },
  { valor: "duvida", Icon: HelpCircle, dica: "Como faço para…" },
  { valor: "acesso", Icon: KeyRound, dica: "Senha, usuário, permissão" },
  { valor: "melhoria", Icon: Lightbulb, dica: "Uma ideia para o sistema" },
];

interface Props {
  open: boolean;
  onClose: () => void;
  /** Tela de onde a pessoa pediu ajuda (capturada no clique do headset). */
  tela: TelaCapturada | null;
}

export function NovoChamadoDrawer({ open, onClose, tela }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const ids = useId();
  const arquivoRef = useRef<HTMLInputElement | null>(null);
  const [tipo, setTipo] = useState<SuporteTipo>("erro");
  const [assunto, setAssunto] = useState("");
  const [onde, setOnde] = useState("");
  const [descricao, setDescricao] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [erroArquivo, setErroArquivo] = useState<string | null>(null);
  const [tentou, setTentou] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Cada abertura começa de onde a pessoa está agora.
  useEffect(() => {
    if (open) setOnde(tela?.rotulo ?? "");
  }, [open, tela]);

  function limpar() {
    setTipo("erro");
    setAssunto("");
    setDescricao("");
    setArquivos([]);
    setErroArquivo(null);
    setTentou(false);
  }

  function anexar(novos: File[]) {
    const r = juntarArquivos(arquivos, novos);
    setArquivos(r.arquivos);
    setErroArquivo(r.erro);
  }

  function colar(ev: React.ClipboardEvent) {
    const prints = printsColados(ev.clipboardData.items);
    if (!prints.length) return;
    ev.preventDefault();
    anexar(prints);
  }

  const faltaAssunto = !assunto.trim();
  const faltaDescricao = !descricao.trim();
  const pronto = !faltaAssunto && !faltaDescricao;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setTentou(true);
    if (!pronto) return;
    setEnviando(true);
    try {
      const c = await suporteApi.abrir({
        assunto: assunto.trim(),
        descricao: descricao.trim(),
        tipo,
        tela_rotulo: onde.trim() || null,
        tela_rota: tela?.rota,
        contexto: tela?.contexto,
        arquivos,
      });
      qc.invalidateQueries({ queryKey: ["suporte"] });
      toast.success(`Chamado #${c.id} aberto. A equipe responde por aqui e você é avisado no sino.`);
      limpar();
      onClose();
      router.push(`/suporte?chamado=${c.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível abrir o chamado.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Abrir chamado" size="gaveta" semCabecalho>
      <form onSubmit={enviar} noValidate className="flex min-h-0 flex-1 flex-col">
        <header className="flex shrink-0 items-start gap-3 border-b border-border px-6 pb-4 pt-5">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-semibold tracking-tight text-titulo">Abrir chamado</h2>
            <p className="mt-0.5 text-sm text-foreground-muted">
              Fale com a equipe do Aprimora. A resposta chega no sino e em Atendimento.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <div className="min-w-0 flex-1 space-y-8 px-6 py-6 lg:overflow-y-auto">
            <Pergunta n={1} titulo="O que aconteceu?">
              <div role="radiogroup" aria-label="Tipo" className="grid gap-2 sm:grid-cols-2">
                {TIPOS.map(({ valor, Icon, dica }) => {
                  const ativo = tipo === valor;
                  return (
                    <button
                      key={valor}
                      type="button"
                      role="radio"
                      aria-checked={ativo}
                      onClick={() => setTipo(valor)}
                      className={cn(
                        "flex items-start gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        ativo ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-card hover:bg-muted",
                      )}
                    >
                      <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", ativo ? "text-primary" : "text-foreground-muted")} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-foreground">{TIPO_ROTULO[valor]}</span>
                        <span className="block text-xs text-foreground-muted">{dica}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between">
                  <label htmlFor={`${ids}-assunto`} className="text-sm font-medium text-foreground">
                    Assunto <span className="text-danger">*</span>
                  </label>
                  <span className="text-xs tabular-nums text-foreground-muted">{assunto.length}/160</span>
                </div>
                <Input
                  id={`${ids}-assunto`}
                  value={assunto}
                  maxLength={160}
                  onChange={(e) => setAssunto(e.target.value)}
                  placeholder="Ex.: o botão Encaminhar não responde"
                  aria-invalid={tentou && faltaAssunto}
                />
                {tentou && faltaAssunto && (
                  <p className="text-xs text-danger-texto">Diga em poucas palavras o que é.</p>
                )}
              </div>
            </Pergunta>

            <Pergunta n={2} titulo="Onde foi?">
              <div className="space-y-1.5">
                <label htmlFor={`${ids}-onde`} className="text-sm font-medium text-foreground">
                  Tela do sistema
                </label>
                <div className="relative">
                  <MonitorSmartphone
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted"
                    aria-hidden="true"
                  />
                  <Input
                    id={`${ids}-onde`}
                    value={onde}
                    maxLength={160}
                    onChange={(e) => setOnde(e.target.value)}
                    placeholder="Ex.: Protocolo › Caixas de trabalho"
                    className="pl-9"
                  />
                </div>
                <p className="text-xs text-foreground-muted">
                  {tela?.rotulo
                    ? "Preenchido com a tela em que você estava. Troque se foi em outra."
                    : "Se souber, diga em que tela foi."}
                </p>
              </div>
            </Pergunta>

            <Pergunta n={3} titulo="Conte os detalhes">
              <div className="space-y-1.5">
                <label htmlFor={`${ids}-descricao`} className="text-sm font-medium text-foreground">
                  Descrição <span className="text-danger">*</span>
                </label>
                <Textarea
                  id={`${ids}-descricao`}
                  rows={7}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  onPaste={colar}
                  placeholder="O que você fez, o que esperava e o que apareceu."
                  aria-invalid={tentou && faltaDescricao}
                />
                <p className="text-xs text-foreground-muted">Dica: cole um print direto aqui com Ctrl+V.</p>
                {tentou && faltaDescricao && <p className="text-xs text-danger-texto">Conte o que aconteceu.</p>}
              </div>
              <div className="space-y-2">
                <input
                  ref={arquivoRef}
                  type="file"
                  multiple
                  hidden
                  accept={ACEITA_ANEXO}
                  onChange={(e) => {
                    anexar(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => arquivoRef.current?.click()}>
                  <Paperclip className="h-4 w-4" aria-hidden="true" />
                  Anexar print ou arquivo
                </Button>
                <span className="ml-3 text-xs text-foreground-muted">
                  até {MAX_ANEXOS}, {MAX_ANEXO_MB} MB cada
                </span>
                {arquivos.length > 0 && (
                  <ul className="flex flex-wrap gap-2" aria-label="Arquivos a enviar">
                    {arquivos.map((f, i) => (
                      <li key={`${f.name}-${i}`} className="flex items-center gap-1.5 rounded-md bg-muted py-1 pl-2 pr-1 text-xs">
                        <Paperclip className="h-3 w-3 text-foreground-muted" aria-hidden="true" />
                        <span className="max-w-[14rem] truncate">{f.name}</span>
                        <span className="text-foreground-muted">{tamanhoLegivel(f.size)}</span>
                        <button
                          type="button"
                          aria-label={`Tirar ${f.name}`}
                          onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))}
                          className="rounded p-0.5 text-foreground-muted hover:bg-surface-2"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {erroArquivo && <p className="text-xs text-danger-texto">{erroArquivo}</p>}
                <p className="text-xs text-foreground-muted">
                  Não anexe documento sigiloso: os arquivos do chamado ficam com você e com a equipe de suporte.
                </p>
              </div>
            </Pergunta>
          </div>

          <aside className="shrink-0 space-y-5 border-t border-border bg-surface-2 px-6 py-6 lg:w-[22rem] lg:overflow-y-auto lg:border-l lg:border-t-0">
            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-muted">
                Como a equipe vai receber
              </h3>
              <div className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium tabular-nums text-foreground-muted">#novo</span>
                  <Badge intent="info">Aberto</Badge>
                </div>
                <p className={cn("text-sm font-semibold", assunto.trim() ? "text-foreground" : "text-foreground-muted")}>
                  {assunto.trim() || "Assunto do chamado"}
                </p>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex gap-2">
                    <dt className="w-14 shrink-0 text-foreground-muted">Tipo</dt>
                    <dd className="text-foreground">{TIPO_ROTULO[tipo]}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-14 shrink-0 text-foreground-muted">Tela</dt>
                    <dd className="min-w-0 truncate text-foreground">{onde.trim() || "—"}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="w-14 shrink-0 text-foreground-muted">Arquivos</dt>
                    <dd className="text-foreground">{arquivos.length || "nenhum"}</dd>
                  </div>
                </dl>
                {descricao.trim() && (
                  <p className="line-clamp-5 whitespace-pre-wrap border-t border-border pt-3 text-xs text-foreground-muted">
                    {descricao.trim()}
                  </p>
                )}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-muted">O que falta</h3>
              <ul className="space-y-1.5 text-sm">
                <Item feito={!faltaAssunto}>Assunto</Item>
                <Item feito={!faltaDescricao}>Descrição do que aconteceu</Item>
                <Item feito={arquivos.length > 0} opcional>
                  Um print {tipo === "erro" ? "(ajuda muito em erro)" : ""}
                </Item>
              </ul>
            </section>
          </aside>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-6 py-3 pb-safe">
          <Button type="button" variant="secondary" onClick={onClose} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" loading={enviando}>
            <Send className="h-4 w-4" aria-hidden="true" />
            Abrir chamado
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}

function Pergunta({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2.5 font-display text-base font-semibold text-foreground">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
          {n}
        </span>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function Item({ feito, opcional, children }: { feito: boolean; opcional?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      {feito ? (
        <Check className="h-4 w-4 shrink-0 text-success" aria-label="Feito" />
      ) : (
        <Circle className="h-4 w-4 shrink-0 text-foreground-muted" aria-label="Falta" />
      )}
      <span className={feito ? "text-foreground-muted line-through" : "text-foreground"}>{children}</span>
      {opcional && !feito && <span className="text-xs text-foreground-muted">opcional</span>}
    </li>
  );
}
