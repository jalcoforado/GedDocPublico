"use client";

import { Camera } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/lib/auth";

/*
 * SI-93 — foto de perfil, na aba Conta do modal Meu perfil.
 *
 * O recorte é feito AQUI, no navegador: a pessoa enquadra o rosto num círculo
 * (arrastar e zoom) e o que sobe é um quadrado de 256 px em WebP. O backend
 * não tem biblioteca de imagem e não precisa: ele só confere tipo e tamanho.
 */

export const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];
export const MAX_FOTO_MB = 5;
const LADO = 440; // lado do canvas de recorte, em px de desenho (2× o de tela)
const SAIDA = 256; // lado da foto enviada

interface Recorte {
  img: HTMLImageElement;
  zoom: number;
  x: number;
  y: number;
}

/** Erro de arquivo antes de abrir o recorte; `null` se o arquivo serve. */
export function erroDoArquivo(arquivo: File): string | null {
  if (!TIPOS_FOTO.includes(arquivo.type)) return "Use uma imagem JPG, PNG ou WebP.";
  if (arquivo.size > MAX_FOTO_MB * 1024 * 1024) return `A imagem passa de ${MAX_FOTO_MB} MB. Escolha uma menor.`;
  return null;
}

/** Mantém a imagem cobrindo o quadro inteiro (sem fundo vazio no círculo). */
function encaixar(r: Recorte): [number, number] {
  const escala = (LADO / Math.min(r.img.width, r.img.height)) * r.zoom;
  const w = r.img.width * escala;
  const h = r.img.height * escala;
  r.x = Math.min(0, Math.max(LADO - w, r.x));
  r.y = Math.min(0, Math.max(LADO - h, r.y));
  return [w, h];
}

export function FotoPerfil() {
  const { user, atualizarFoto } = useAuth();
  const toast = useToast();
  const entradaRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trocarRef = useRef<HTMLButtonElement>(null);
  const [recorte, setRecorte] = useState<Recorte | null>(null);
  const [zoom, setZoom] = useState(1);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const desenhar = useCallback(() => {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx || !recorte) return;
    const [w, h] = encaixar(recorte);
    ctx.clearRect(0, 0, LADO, LADO);
    ctx.drawImage(recorte.img, recorte.x, recorte.y, w, h);
    // Escurece fora do círculo: é o que vai aparecer no avatar.
    ctx.beginPath();
    ctx.rect(0, 0, LADO, LADO);
    ctx.arc(LADO / 2, LADO / 2, LADO / 2 - 6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.fill("evenodd");
    ctx.beginPath();
    ctx.arc(LADO / 2, LADO / 2, LADO / 2 - 6, 0, Math.PI * 2);
    // Guia branca sobre o véu escuro: não segue o tema (o véu também não).
    ctx.strokeStyle = "white";
    ctx.lineWidth = 3;
    ctx.stroke();
  }, [recorte]);

  useEffect(desenhar, [desenhar, zoom]);

  if (!user) return null;

  function escolher(arquivo: File | undefined) {
    setErro(null);
    if (!arquivo) return;
    const problema = erroDoArquivo(arquivo);
    if (problema) {
      setErro(problema);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const escala = LADO / Math.min(img.width, img.height);
      setZoom(1);
      setRecorte({ img, zoom: 1, x: (LADO - img.width * escala) / 2, y: (LADO - img.height * escala) / 2 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErro("Não foi possível abrir essa imagem.");
    };
    img.src = url;
  }

  function mudarZoom(z: number) {
    if (!recorte) return;
    // Zoom em torno do centro do quadro, não do canto.
    const r = z / recorte.zoom;
    recorte.x = LADO / 2 - (LADO / 2 - recorte.x) * r;
    recorte.y = LADO / 2 - (LADO / 2 - recorte.y) * r;
    recorte.zoom = z;
    setZoom(z);
  }

  function arrastar(e: React.PointerEvent<HTMLCanvasElement>) {
    const cv = e.currentTarget;
    if (!recorte) return;
    cv.setPointerCapture(e.pointerId);
    let ultimo = { x: e.clientX, y: e.clientY };
    const mover = (ev: PointerEvent) => {
      const k = LADO / cv.getBoundingClientRect().width;
      recorte.x += (ev.clientX - ultimo.x) * k;
      recorte.y += (ev.clientY - ultimo.y) * k;
      ultimo = { x: ev.clientX, y: ev.clientY };
      desenhar();
    };
    const soltar = () => {
      cv.removeEventListener("pointermove", mover);
      cv.removeEventListener("pointerup", soltar);
    };
    cv.addEventListener("pointermove", mover);
    cv.addEventListener("pointerup", soltar);
  }

  // Setas também movem o recorte: quem não usa mouse enquadra pelo teclado.
  function teclado(e: React.KeyboardEvent) {
    if (!recorte) return;
    const passo = 16;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [passo, 0], ArrowRight: [-passo, 0], ArrowUp: [0, passo], ArrowDown: [0, -passo],
    };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    recorte.x += m[0];
    recorte.y += m[1];
    desenhar();
  }

  async function salvar() {
    if (!recorte) return;
    const [w, h] = encaixar(recorte);
    const k = SAIDA / LADO;
    const saida = document.createElement("canvas");
    saida.width = saida.height = SAIDA;
    saida.getContext("2d")?.drawImage(recorte.img, recorte.x * k, recorte.y * k, w * k, h * k);
    const blob = await new Promise<Blob | null>((ok) => saida.toBlob(ok, "image/webp", 0.85));
    if (!blob) {
      setErro("Não foi possível preparar a foto.");
      return;
    }
    setSalvando(true);
    try {
      await atualizarFoto(blob);
      setRecorte(null);
      toast.success("Foto atualizada.");
      requestAnimationFrame(() => trocarRef.current?.focus());
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  async function remover() {
    setErro(null);
    setSalvando(true);
    try {
      await atualizarFoto(null);
      toast.success("Foto removida.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  const entrada = (
    <input
      ref={entradaRef}
      type="file"
      accept={TIPOS_FOTO.join(",")}
      className="sr-only"
      tabIndex={-1}
      aria-label="Escolher foto"
      onChange={(e) => {
        escolher(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  if (recorte) {
    return (
      <div className="flex flex-wrap items-center gap-5">
        <canvas
          ref={canvasRef}
          width={LADO}
          height={LADO}
          tabIndex={0}
          role="img"
          aria-label="Prévia do recorte. Arraste ou use as setas para posicionar."
          onPointerDown={arrastar}
          onKeyDown={teclado}
          className="h-[220px] w-[220px] shrink-0 cursor-grab touch-none rounded-lg bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="min-w-[12rem] flex-1 space-y-3">
          <label className="block text-sm font-medium text-foreground">
            Zoom
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={zoom}
              onChange={(e) => mudarZoom(Number(e.target.value))}
              className="mt-1 block h-10 w-full accent-brand"
            />
          </label>
          <p className="text-sm text-foreground-muted">Arraste a foto para enquadrar o rosto no círculo.</p>
          {erro && (
            <p role="alert" className="text-sm text-danger-soft-foreground">
              {erro}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={salvar} loading={salvando}>
              {salvando ? "Salvando…" : "Salvar foto"}
            </Button>
            <Button variant="secondary" onClick={() => setRecorte(null)} disabled={salvando}>
              Cancelar
            </Button>
          </div>
        </div>
        {entrada}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <AvatarUsuario nome={user.nome} fotoUrl={user.foto_url} tamanho="xl" />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button ref={trocarRef} variant="secondary" onClick={() => entradaRef.current?.click()} disabled={salvando}>
            <Camera className="h-4 w-4" aria-hidden="true" />
            {user.foto_url ? "Trocar foto" : "Enviar foto"}
          </Button>
          {user.foto_url && (
            <Button variant="secondary" onClick={remover} loading={salvando}>
              Remover
            </Button>
          )}
        </div>
        {erro && (
          <p role="alert" className="text-sm text-danger-soft-foreground">
            {erro}
          </p>
        )}
      </div>
      {entrada}
    </div>
  );
}

/** Abre o seletor de arquivo da foto a partir de outro botão (o avatar do modal). */
export function abrirSeletorDeFoto(raiz: ParentNode = document) {
  raiz.querySelector<HTMLInputElement>('input[type="file"][aria-label="Escolher foto"]')?.click();
}
