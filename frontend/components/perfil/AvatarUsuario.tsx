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
} as const;

/**
 * O avatar do usuário: hoje as iniciais sobre a marca. É decorativo — quem o
 * usa já mostra o nome ao lado ou no rótulo do botão.
 */
export function AvatarUsuario({
  nome,
  tamanho = "sm",
  className,
}: {
  nome: string | null | undefined;
  tamanho?: keyof typeof TAMANHOS;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-brand-gradient font-bold text-primary-foreground shadow-brand",
        TAMANHOS[tamanho],
        className,
      )}
    >
      {iniciais(nome)}
    </span>
  );
}
