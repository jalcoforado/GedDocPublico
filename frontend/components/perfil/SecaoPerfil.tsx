import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Uma seção de aba do modal Meu perfil: título, frase de apoio e o conteúdo.
 * Seções seguidas se separam por uma linha — dentro do modal não há cartões,
 * que seriam moldura sobre moldura.
 */
export function SecaoPerfil({
  titulo,
  descricao,
  children,
  className,
}: {
  titulo: string;
  descricao?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn("[&+&]:mt-7 [&+&]:border-t [&+&]:border-border [&+&]:pt-6", className)}
    >
      <h3 id={id} className="text-base font-semibold text-foreground">
        {titulo}
      </h3>
      {descricao ? <p className="mt-1 text-sm text-foreground-muted">{descricao}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
