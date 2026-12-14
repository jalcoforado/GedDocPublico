"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

/** "Ana Lúcia Ribeiro" → "AR"; um nome só → as duas primeiras letras. */
export function iniciais(nome: string | null | undefined): string {
  if (!nome) return "?";
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

const TAMANHOS = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-lg",
  xl: "h-24 w-24 text-3xl",
} as const;

/**
 * O avatar do usuário: a foto de perfil (SI-93) ou, sem ela, as iniciais
 * sobre a marca. É decorativo — quem o usa já mostra o nome ao lado ou no
 * rótulo do botão. Foto que não carrega (apagada, sessão vencida) volta às
 * iniciais em vez de ficar um ícone quebrado.
 */
export function AvatarUsuario({
  nome,
  fotoUrl,
  tamanho = "sm",
  className,
}: {
  nome: string | null | undefined;
  fotoUrl?: string | null;
  tamanho?: keyof typeof TAMANHOS;
  className?: string;
}) {
  const [falhou, setFalhou] = useState<string | null>(null);
  const comFoto = !!fotoUrl && falhou !== fotoUrl;
  return (
    <span
      aria-hidden="true"
      data-com-foto={comFoto ? "" : undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold",
        comFoto ? "bg-muted" : "bg-brand-gradient text-primary-foreground shadow-brand",
        TAMANHOS[tamanho],
        className,
      )}
    >
      {comFoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={fotoUrl}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFalhou(fotoUrl ?? null)}
        />
      ) : (
        iniciais(nome)
      )}
    </span>
  );
}
