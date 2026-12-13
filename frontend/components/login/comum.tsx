import { FileCheck2, ListChecks } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * O que os dois logins (servidor e cidadão) têm de igual. Existiam como telas
 * sem nada em comum — campos em pílula de um lado, cartão com campos
 * retangulares do outro —, e o cidadão que vinha do botão "Solicitante" caía
 * no que parecia outro produto.
 */

/**
 * Campo das telas de entrada. Até 2026-12-12 era a pílula do protótipo Figma
 * "Sistema - Aprimora"; desde então (fora de card, pedido do Heitor) segue o
 * login da IAnalisys: retangular com canto de 6px, concêntrico com o cartão de
 * vidro, e no foco a borda em degradê na cor do município (`.campo-entrada`,
 * em `globals.css`) no lugar do anel liso.
 */
export const CAMPO_LOGIN =
  "campo-entrada flex h-11 w-full rounded-md border border-border-strong bg-background px-4 text-base text-foreground shadow-input placeholder:text-muted-foreground hover:border-brand/40 focus-visible:outline-none";

/**
 * O mesmo campo, aplicado ao `PasswordInput`. Os `!` são necessários: as
 * classes de raio/altura do componente vêm depois no CSS e venceriam. O fundo
 * fica sem `!`, senão apagaria o degradê da borda no foco.
 */
export const CAMPO_SENHA_LOGIN =
  "campo-entrada !h-11 !rounded-md !border-border-strong !px-4 !pr-11 hover:!border-brand/40";

/** Botão das telas de entrada (canto de 6px, como os campos); a cor vem de quem usa. */
export const BOTAO_LOGIN =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-md px-4 font-display text-base font-medium transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60";

const ATALHOS = [
  {
    href: "/validar",
    rotulo: "Validar documento",
    ajuda: "Confira se um documento é autêntico",
    icone: FileCheck2,
  },
  {
    href: "/cidadao/servicos",
    rotulo: "Carta de serviços",
    ajuda: "Veja os serviços e como pedir cada um",
    icone: ListChecks,
  },
] as const;

/**
 * O que dá para fazer SEM entrar. Quem chega só para conferir um documento
 * assinado, ou para saber que serviço pedir, não tinha por onde começar: a
 * tela de entrada só oferecia login e cadastro.
 */
export function AtalhosPublicos({ className }: { className?: string }) {
  return (
    <nav aria-label="Acesso sem login" className={cn("space-y-2", className)}>
      <p className="px-2 text-xs font-medium uppercase tracking-wider text-foreground-subtle">
        Sem fazer login
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {ATALHOS.map(({ href, rotulo, ajuda, icone: Icone }) => (
          <li key={href}>
            <Link
              href={href}
              className="flex h-full items-start gap-3 rounded-lg border border-border px-4 py-3 transition-colors duration-fast hover:border-border-strong hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Icone className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{rotulo}</span>
                <span className="block text-xs text-foreground-muted">{ajuda}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Rótulo, dica e erro do `FormField` alinhados ao texto de dentro da pílula, não à borda. */
export const CAMPO_PILULA = "[&>label]:px-2 [&>p]:px-2";

/** Borda vermelha na pílula quando o `FormField` marca o campo como inválido. */
export const PILULA_INVALIDA = "aria-[invalid=true]:border-danger";
