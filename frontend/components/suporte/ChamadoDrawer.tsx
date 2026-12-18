"use client";

/**
 * Ver chamado — uma janela de conversa que entra pela direita, por cima da
 * lista, com tudo o que importa em volta (mesmo desenho do Atendimento do
 * IAnalisys):
 *
 *   topo     · nº + assunto, os detalhes numa linha com ícones, a barra de
 *              andamento (Aberto → Em atendimento → Resolvido) e, à direita,
 *              de quem é a vez — o que se precisa entender primeiro
 *   esquerda · a conversa sobre o papel de parede (rola só ela), separada por
 *              dia, com a caixa de resposta flutuando no pé, sempre à vista
 *   direita  · equipe: "Resolver com o Claude" no topo e o atendimento (status,
 *              responsável); todos: pessoas, arquivos, tela e contexto técnico
 *
 * Minha mensagem à direita; a da equipe com a etiqueta "Equipe de suporte";
 * nota interna em âmbar (o backend nem manda para o servidor); mudança de
 * status como linha de evento.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  CheckCircle2,
  FileText,
  Link2,
  Loader2,
  Lock,
  MonitorSmartphone,
  Paperclip,
  Plus,
  Trash2,
  User,
  UserCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";

import { ResolverComClaude } from "@/components/suporte/ResolverComClaude";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  ApiError,
  suporteApi,
  type SuporteChamadoDetalhe,
  type SuporteMensagem,
  type SuporteStatus,
} from "@/lib/api";
import { fmtDataHora, fmtHora } from "@/lib/datas";
import {
  ACEITA_ANEXO,
  ETAPAS,
  STATUS_ROTULO,
  TIPO_ROTULO,
  enterEnvia,
  iniciais,
  juntarArquivos,
  printsColados,
  resumoDaVez,
  rotuloDia,
  tamanhoLegivel,
  tempoDesde,
} from "@/lib/suporte";
import { cn } from "@/lib/utils";

const CONTEXTO_ROTULO: Record<string, string> = {
  url: "Endereço",
  rota: "Rota",
  titulo: "Título da tela",
  modulo: "Módulo",
  build: "Versão",
  navegador: "Navegador",
};

interface Props {
  /** Chamado aberto na gaveta; `null` fecha. */
  id: number | null;
  onClose: () => void;
}

export function ChamadoDrawer({ id, onClose }: Props) {
  const toast = useToast();
  const q = useQuery({
    queryKey: ["suporte", "chamado", id],
    queryFn: () => suporteApi.detalhe(id as number),
    enabled: id != null,
    refetchInterval: 20_000,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });

  // Chamado que não existe mais (excluído, link antigo, de outra pessoa):
  // fecha a gaveta e avisa, em vez de ficar aberta no erro.
  const sumiu = id != null && q.error instanceof ApiError && q.error.status === 404;
  useEffect(() => {
    if (!sumiu) return;
    toast.info(`Chamado #${id} não existe ou não é seu.`);
    onClose();
  }, [sumiu]); // eslint-disable-line react-hooks/exhaustive-deps

  const c = q.data;
  return (
    <Dialog
      open={id != null && !sumiu}
      onClose={onClose}
      title={id != null ? `Chamado #${id}` : "Chamado"}
      size="gaveta"
      semCabecalho
    >
      <Cabecalho id={id} c={c} onClose={onClose} />
      {q.isError && !sumiu ? (
        <p className="m-6 rounded-md bg-danger-soft p-3 text-sm text-danger-soft-foreground">
          {q.error instanceof Error ? q.error.message : "Não foi possível abrir o chamado."}
        </p>
      ) : !c ? (
        <div className="grid flex-1 gap-5 p-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Skeleton className="h-[60vh]" />
          <Skeleton className="h-[60vh]" />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          <Conversa c={c} />
          <Lateral c={c} onExcluido={onClose} />
        </div>
      )}
    </Dialog>
  );
}

// ── topo: assunto, detalhes, andamento e de quem é a vez ─────────────────────

function Cabecalho({ id, c, onClose }: { id: number | null; c: SuporteChamadoDetalhe | undefined; onClose: () => void }) {
  const toast = useToast();
  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/suporte/${id}`);
      toast.success("Link copiado");
    } catch {
      toast.error("Não foi possível copiar o link");
    }
  }
  const botao =
    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-foreground-muted transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <header className="shrink-0 space-y-4 border-b border-border px-6 pb-4 pt-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="font-display text-xl font-semibold leading-7 tracking-tight text-titulo">
            <span className="mr-2 font-medium tabular-nums text-foreground-muted">#{id}</span>
            {c?.assunto ?? "Carregando…"}
          </h2>
          {c && (
            <ul aria-label="Detalhes do chamado" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-foreground-muted">
              <Detalhe Icon={CheckCircle2}>{TIPO_ROTULO[c.tipo]}</Detalhe>
              {c.tela_rotulo && <Detalhe Icon={MonitorSmartphone}>{c.tela_rotulo}</Detalhe>}
              <Detalhe Icon={User}>aberto por {c.solicitante_nome ?? "—"}</Detalhe>
            </ul>
          )}
        </div>
        {id != null && (
          <button type="button" onClick={() => void copiarLink()} aria-label="Copiar link do chamado" title="Copiar link" className={botao}>
            <Link2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={onClose} aria-label="Fechar" title="Fechar" className={botao}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      {c && <Andamento c={c} />}
    </header>
  );
}

function Detalhe({ Icon, children }: { Icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </li>
  );
}

function Andamento({ c }: { c: SuporteChamadoDetalhe }) {
  const atual = ETAPAS.indexOf(c.status);
  const vezDoLeitor = c.equipe
    ? c.status !== "resolvido" && c.ultima_msg_lado === "usuario"
    : c.status !== "resolvido" && c.ultima_msg_lado === "equipe";
  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
      <ol aria-label="Andamento do chamado" className="flex min-w-[18rem] max-w-[32rem] flex-1 gap-1.5">
        {ETAPAS.map((e, i) => {
          const feito = i < atual;
          const agora = i === atual;
          return (
            <li key={e} aria-current={agora ? "step" : undefined} className="flex flex-1 flex-col gap-1.5">
              <span className={cn("h-1 rounded-full", feito || agora ? "bg-primary" : "bg-border")} />
              <span
                className={cn(
                  "whitespace-nowrap text-xs",
                  agora ? "font-semibold text-primary" : feito ? "font-medium text-foreground-muted" : "font-medium text-foreground-muted/60",
                )}
              >
                {STATUS_ROTULO[e]}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="ml-auto text-right">
        <p className={cn("flex items-center justify-end gap-1.5 text-[13px] font-semibold", vezDoLeitor ? "text-primary" : "text-foreground")}>
          {vezDoLeitor && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />}
          {resumoDaVez(c)}
        </p>
        <p className="text-xs text-foreground-muted">
          aberto em {fmtDataHora(c.criado_em)} · última mensagem {tempoDesde(c.ultima_msg_em)}
        </p>
      </div>
    </div>
  );
}

// ── conversa ─────────────────────────────────────────────────────────────────

/** O papel de parede: desenhos de traço com o degradê da cor da marca DENTRO
 *  dos traços, mais claro no alto e mais forte embaixo — como o fundo de
 *  conversa do Telegram. O desenho é só a máscara; a cor vem do tema. */
const PAPEL_DE_PAREDE: React.CSSProperties = {
  background: "linear-gradient(155deg, hsl(var(--brand) / 0.55) 0%, hsl(var(--brand) / 0.8) 50%, hsl(var(--brand)) 100%)",
  WebkitMaskImage: "url(/brand/suporte-fundo-conversa.svg)",
  maskImage: "url(/brand/suporte-fundo-conversa.svg)",
  WebkitMaskSize: "440px 440px",
  maskSize: "440px 440px",
  opacity: 0.18,
};

function Conversa({ c }: { c: SuporteChamadoDetalhe }) {
  const fim = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    fim.current?.scrollIntoView({ block: "end" });
  }, [c.mensagens.length]);

  return (
    <section
      aria-label="Conversa"
      className="relative flex min-h-[75vh] min-w-0 flex-1 flex-col bg-surface-2 lg:min-h-0 lg:border-r lg:border-border"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={PAPEL_DE_PAREDE} />

      {!c.equipe && c.status === "resolvido" && (
        <div className="relative flex items-center gap-3 border-b border-success/30 bg-success-soft px-5 py-3">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-success-soft-foreground">
            A equipe marcou como <strong>resolvido</strong>. Se não deu certo, é só responder aqui embaixo: o
            chamado reabre.
          </p>
        </div>
      )}

      <div className="relative flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        <ol className="space-y-4">
          {c.mensagens.map((m, i) => {
            const dia = rotuloDia(m.criado_em);
            const novoDia = i === 0 || dia !== rotuloDia(c.mensagens[i - 1].criado_em);
            return (
              <Fragment key={m.id}>
                {novoDia && dia && (
                  <li className="flex justify-center">
                    <span className="rounded-full bg-card px-3 py-0.5 text-[11px] font-medium text-foreground-muted ring-1 ring-border">
                      {dia}
                    </span>
                  </li>
                )}
                <ItemConversa m={m} />
              </Fragment>
            );
          })}
        </ol>
        <div ref={fim} />
      </div>

      {c.acoes.responder && <Composer c={c} />}
    </section>
  );
}

function ItemConversa({ m }: { m: SuporteMensagem }) {
  if (m.tipo === "evento") {
    return (
      <li className="flex justify-center">
        <span className="max-w-full rounded-full bg-card px-3 py-1 text-center text-[11px] text-foreground-muted ring-1 ring-border">
          <strong className="font-medium text-foreground">{m.autor_nome ?? "Sistema"}</strong> · {m.corpo} ·{" "}
          {fmtHora(m.criado_em)}
        </span>
      </li>
    );
  }
  const daEquipe = m.lado === "equipe";
  return (
    <li className={cn("flex items-end gap-2.5", m.minha && "flex-row-reverse")}>
      <Avatar nome={m.autor_nome} equipe={daEquipe} />
      <div
        className={cn(
          "min-w-0 max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm ring-1",
          m.minha ? "rounded-br-md" : "rounded-bl-md",
          m.interna ? "bg-warning-soft ring-warning/40" : m.minha ? "bg-primary/10 ring-primary/20" : "bg-card ring-border",
        )}
      >
        <div className="mb-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-[13px] font-semibold text-foreground">{m.minha ? "Você" : (m.autor_nome ?? "—")}</span>
          {daEquipe && !m.interna && !m.minha && <Badge intent="brand">Equipe de suporte</Badge>}
          {m.interna && (
            <Badge intent="warning" icon={Lock}>
              Nota interna · só a equipe vê
            </Badge>
          )}
          <span className="ml-auto text-[11px] text-foreground-muted">{fmtHora(m.criado_em)}</span>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{m.corpo}</p>
        {m.anexos.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Anexos">
            {m.anexos.map((a) => (
              <li key={a.id}>
                <a
                  href={suporteApi.anexoUrl(a.id)}
                  className="group flex items-center gap-2 rounded-lg bg-card p-1.5 pr-3 text-xs ring-1 ring-border hover:bg-muted"
                >
                  {a.mime.startsWith("image/") ? (
                    <img src={suporteApi.anexoUrl(a.id)} alt="" className="h-14 w-20 rounded object-cover" />
                  ) : (
                    <FileText className="h-5 w-5 text-foreground-muted" aria-hidden="true" />
                  )}
                  <span className="max-w-[12rem] truncate text-foreground group-hover:underline">{a.nome}</span>
                  <span className="text-foreground-muted">{tamanhoLegivel(a.bytes)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function Avatar({ nome, equipe }: { nome: string | null; equipe: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
        equipe ? "bg-primary text-primary-foreground" : "bg-card text-foreground ring-1 ring-border",
      )}
    >
      {iniciais(nome)}
    </span>
  );
}

/** A caixa de resposta flutua no pé da conversa: o texto em cima e, embaixo,
 *  o + (anexar), o tipo de mensagem e o status depois de enviar (equipe) e a
 *  seta de enviar. Enter envia; Shift+Enter quebra a linha; Ctrl+V cola print. */
function Composer({ c }: { c: SuporteChamadoDetalhe }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [texto, setTexto] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [modo, setModo] = useState<"resposta" | "nota">("resposta");
  const [depois, setDepois] = useState<"manter" | "resolvido">("manter");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const caixa = useRef<HTMLTextAreaElement | null>(null);
  // A conversa chega depois que a gaveta abriu (o foco já foi para o topo):
  // quem abre um chamado quer responder, então o foco vem para a caixa.
  useEffect(() => {
    caixa.current?.focus({ preventScroll: true });
  }, [c.id]);
  const nota = c.acoes.nota_interna && modo === "nota";
  const vazio = !texto.trim();
  const rotuloEnviar = enviando ? "Enviando…" : nota ? "Salvar nota" : "Enviar";
  const reabre = !c.equipe && c.status === "resolvido";

  function anexar(novos: File[]) {
    const r = juntarArquivos(arquivos, novos);
    setArquivos(r.arquivos);
    setErro(r.erro);
  }

  function colar(ev: React.ClipboardEvent) {
    const prints = printsColados(ev.clipboardData.items);
    if (!prints.length) return;
    ev.preventDefault();
    anexar(prints);
  }

  async function enviar() {
    if (vazio || enviando) return;
    setEnviando(true);
    try {
      let novo = await suporteApi.responder(c.id, { corpo: texto.trim(), interna: nota, arquivos });
      if (c.equipe && !nota && depois === "resolvido" && novo.status !== "resolvido") {
        novo = (await suporteApi.alterar(c.id, { status: "resolvido" })) ?? novo;
      }
      qc.setQueryData(["suporte", "chamado", c.id], novo);
      qc.invalidateQueries({ queryKey: ["suporte", "lista"] });
      qc.invalidateQueries({ queryKey: ["suporte", "contexto"] });
      setTexto("");
      setArquivos([]);
      setDepois("manter");
      setErro(null);
      if (c.equipe && !nota) toast.success("Resposta enviada. Quem abriu é avisado no sino.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível enviar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="relative px-5 pb-5 pt-1 sm:px-6">
      <div
        className={cn(
          "flex flex-col gap-2 rounded-[20px] px-3 pb-2.5 pt-3 shadow-lg",
          nota ? "border border-dashed border-warning/60 bg-warning-soft" : "border border-border bg-card",
        )}
      >
        <textarea
          ref={caixa}
          rows={2}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onPaste={colar}
          aria-label={nota ? "Nota interna" : "Responder"}
          placeholder={
            nota
              ? "Nota só para a equipe — o servidor não vê. Entra no pacote do Claude."
              : c.equipe
                ? "Responder ao servidor…"
                : reabre
                  ? "Escreva o que ainda não funciona — o chamado reabre…"
                  : "Escreva sua resposta… (Ctrl+V cola um print)"
          }
          onKeyDown={(e) => {
            if (enterEnvia(e)) {
              e.preventDefault();
              void enviar();
            }
          }}
          className="max-h-60 min-h-[44px] w-full resize-none border-0 bg-transparent px-1 text-sm leading-relaxed text-foreground outline-none placeholder:text-foreground-muted"
        />
        {arquivos.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Arquivos a enviar">
            {arquivos.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-1.5 rounded-md bg-muted py-1 pl-2 pr-1 text-xs">
                <Paperclip className="h-3 w-3 text-foreground-muted" aria-hidden="true" />
                <span className="max-w-[12rem] truncate">{f.name}</span>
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
        {erro && <p className="px-1 text-xs text-danger-texto">{erro}</p>}
        <div className="flex items-center gap-2">
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept={ACEITA_ANEXO}
            onChange={(e) => {
              anexar(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            aria-label="Anexar arquivo"
            title="Anexar print ou arquivo"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground-muted hover:bg-muted hover:text-foreground"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          {c.acoes.nota_interna && (
            <div role="radiogroup" aria-label="Tipo de mensagem" className="inline-flex rounded-full bg-muted p-0.5">
              {(
                [
                  ["resposta", "Servidor"],
                  ["nota", "Nota interna"],
                ] as const
              ).map(([v, r]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={modo === v}
                  onClick={() => setModo(v)}
                  className={cn(
                    "h-[26px] rounded-full px-2.5 text-xs font-medium transition-colors",
                    modo === v
                      ? v === "nota"
                        ? "bg-warning-soft text-warning-soft-foreground shadow-sm"
                        : "bg-card text-foreground shadow-sm"
                      : "text-foreground-muted hover:text-foreground",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {c.equipe && !nota && c.status !== "resolvido" && (
              <select
                aria-label="Status depois de enviar"
                value={depois}
                onChange={(e) => setDepois(e.target.value as "manter" | "resolvido")}
                className="h-8 rounded-md border-0 bg-transparent px-2 text-xs text-foreground-muted hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="manter">Manter status</option>
                <option value="resolvido">Enviar e marcar resolvido</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={vazio || enviando}
              aria-label={rotuloEnviar}
              title={`${rotuloEnviar} (Enter)`}
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-40",
                nota ? "bg-warning text-warning-foreground hover:bg-warning/90" : "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
            >
              {enviando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-4 w-4" strokeWidth={2.4} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── lateral ──────────────────────────────────────────────────────────────────

function Lateral({ c, onExcluido }: { c: SuporteChamadoDetalhe; onExcluido: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [ocupado, setOcupado] = useState(false);
  const anexos = c.mensagens.flatMap((m) => m.anexos.map((a) => ({ ...a, interna: m.interna })));

  async function alterar(d: { status?: SuporteStatus; assumir?: boolean; excluir?: boolean }, ok?: string) {
    setOcupado(true);
    try {
      const novo = await suporteApi.alterar(c.id, d);
      qc.invalidateQueries({ queryKey: ["suporte", "lista"] });
      qc.invalidateQueries({ queryKey: ["suporte", "contexto"] });
      if (d.excluir) {
        toast.success(`Chamado #${c.id} excluído.`);
        onExcluido();
        return;
      }
      if (novo) qc.setQueryData(["suporte", "chamado", c.id], novo);
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível alterar.");
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    const msgs = c.mensagens.filter((m) => m.tipo === "mensagem").length;
    const sim = await confirm({
      title: `Excluir o chamado #${c.id}?`,
      message: `"${c.assunto}" some da fila e da lista de quem abriu, com ${msgs === 1 ? "1 mensagem" : `${msgs} mensagens`} e ${
        anexos.length === 1 ? "1 arquivo" : `${anexos.length} arquivos`
      }. Use para chamado duplicado ou aberto por engano.`,
      intent: "danger",
      confirmLabel: "Excluir",
    });
    if (sim) await alterar({ excluir: true });
  }

  return (
    <aside className="shrink-0 space-y-5 border-t border-border px-5 py-5 lg:w-[20rem] lg:overflow-y-auto lg:border-t-0">
      {c.acoes.pacote_claude && <ResolverComClaude chamadoId={c.id} temAnexos={anexos.length > 0} />}

      {c.acoes.mudar_status && (
        <Secao titulo="Atendimento" primeira={!c.acoes.pacote_claude}>
          <label className="block">
            <span className="mb-1 block text-[11px] text-foreground-muted">Status</span>
            <Select
              aria-label="Status"
              value={c.status}
              disabled={ocupado}
              onChange={(e) => {
                const s = e.target.value as SuporteStatus;
                if (s !== c.status) void alterar({ status: s }, `Status: ${STATUS_ROTULO[s]}`);
              }}
              className="h-9 text-sm"
            >
              {ETAPAS.map((s) => (
                <option key={s} value={s}>
                  {STATUS_ROTULO[s]}
                </option>
              ))}
            </Select>
          </label>
          <div>
            <span className="mb-1 block text-[11px] text-foreground-muted">Responsável</span>
            <div className="flex items-center gap-2">
              <Pessoa nome={c.responsavel_nome} vazio="Ninguém assumiu" equipe />
              {c.acoes.assumir && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="ml-auto h-8 px-2.5"
                  disabled={ocupado}
                  onClick={() => void alterar({ assumir: true }, 'Agora o chamado é seu — está em "Comigo".')}
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Assumir
                </Button>
              )}
            </div>
          </div>
          {c.acoes.excluir && (
            <button
              type="button"
              onClick={() => void excluir()}
              disabled={ocupado}
              className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-danger-texto disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir chamado
            </button>
          )}
        </Secao>
      )}

      <Secao titulo="Pessoas" primeira={!c.equipe}>
        <div className="space-y-2.5">
          <div>
            <span className="mb-1 block text-[11px] text-foreground-muted">Aberto por</span>
            <Pessoa nome={c.solicitante_nome} />
          </div>
          {!c.equipe && (
            <div>
              <span className="mb-1 block text-[11px] text-foreground-muted">Atendido por</span>
              <Pessoa nome={c.responsavel_nome} vazio="Ainda na fila da equipe" equipe />
            </div>
          )}
        </div>
      </Secao>

      <Secao titulo={`Arquivos · ${anexos.length}`}>
        {anexos.length === 0 ? (
          <p className="text-xs text-foreground-muted">Nenhum arquivo neste chamado.</p>
        ) : (
          <ul className="-mx-1.5 space-y-0.5">
            {anexos.map((a) => (
              <li key={a.id}>
                <a
                  href={suporteApi.anexoUrl(a.id)}
                  className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs text-primary hover:bg-muted"
                >
                  {a.interna ? (
                    <Lock className="h-3 w-3 shrink-0 text-warning" aria-label="Da nota interna" />
                  ) : (
                    <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{a.nome}</span>
                  <span className="ml-auto shrink-0 text-foreground-muted">{tamanhoLegivel(a.bytes)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Secao>

      <Secao titulo="Tela">
        {c.tela_rota ? (
          <Link href={c.tela_rota} className="text-[13px] text-primary hover:underline">
            {c.tela_rotulo ?? c.tela_rota}
          </Link>
        ) : (
          <p className="text-[13px] text-foreground-muted">{c.tela_rotulo ?? "Aberto pela página de Atendimento."}</p>
        )}
        {c.contexto && Object.keys(c.contexto).length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer select-none text-[11px] font-semibold uppercase tracking-wider text-foreground-muted hover:text-foreground">
              Contexto técnico
            </summary>
            <dl className="mt-2 space-y-1.5">
              {Object.entries(c.contexto).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[10px] uppercase tracking-wider text-foreground-muted">{CONTEXTO_ROTULO[k] ?? k}</dt>
                  <dd className="break-all font-mono text-[11px] text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </Secao>
    </aside>
  );
}

/** Seção da coluna da direita: separada por uma linha fina, sem cartão em volta. */
function Secao({ titulo, children, primeira }: { titulo: string; children: React.ReactNode; primeira?: boolean }) {
  return (
    <section className={cn("space-y-3", !primeira && "border-t border-border pt-4")}>
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground-muted">{titulo}</h3>
      {children}
    </section>
  );
}

function Pessoa({ nome, vazio = "—", equipe }: { nome: string | null | undefined; vazio?: string; equipe?: boolean }) {
  if (!nome) return <span className="text-[13px] text-foreground-muted">{vazio}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar nome={nome} equipe={!!equipe} />
      <span className="truncate text-[13px] font-medium text-foreground">{nome}</span>
    </span>
  );
}
