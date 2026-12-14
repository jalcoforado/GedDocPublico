"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { normalizarCodigoValidacao } from "@/components/cidadao/codigo-validacao";
import { BOTAO_LOGIN, CAMPO_LOGIN, CAMPO_PILULA, PILULA_INVALIDA } from "@/components/login/comum";
import { CartaoDaCidade, FundoDaCidade, TopoDoCartao } from "@/components/login/FundoDaCidade";
import { FormField } from "@/components/ui/form-field";
import { cn } from "@/lib/utils";

/** Volta para o login: é de lá ("Sem fazer login") que se chega aqui. */
const VOLTAR_AO_LOGIN = { href: "/login", rotulo: "Voltar" };

export default function ValidarFormPage() {
  const router = useRouter();
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Aceita o código com espaços/quebras (cópia do PDF) e o link inteiro do QR.
    const c = normalizarCodigoValidacao(codigo);
    if (!c) {
      setErro("Digite ou cole o código que está no comprovante.");
      document.getElementById("codigo")?.focus();
      return;
    }
    router.push(`/validar/${encodeURIComponent(c)}`);
  }

  // Mesma moldura do login (foto + cartão), desde 2026-12-03.
  return (
    <FundoDaCidade>
      <CartaoDaCidade voltar={VOLTAR_AO_LOGIN}>
        <TopoDoCartao
          titulo="Validar documento"
          subtitulo="Confira se uma assinatura é verdadeira e se o documento não mudou depois de assinado."
        />

        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <FormField
            label="Código de validação"
            required
            error={erro ?? undefined}
            hint="Está no comprovante, perto do QR code. Pode colar o link inteiro. Maiúsculas e minúsculas contam."
            className={CAMPO_PILULA}
          >
            <input
              id="codigo"
              name="codigo"
              value={codigo}
              onChange={(e) => {
                setCodigo(e.target.value);
                if (erro) setErro(null);
              }}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Ex.: aB3dE-fG7h_iJ9kLmN0pQr"
              className={cn(CAMPO_LOGIN, PILULA_INVALIDA, "font-mono text-sm")}
            />
          </FormField>
          <button
            type="submit"
            className={cn(BOTAO_LOGIN, "bg-primary text-primary-foreground shadow-sm hover:opacity-90 hover:shadow-md")}
          >
            Validar
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-foreground-muted">
          Assinatura eletrônica interna com evidências, não é assinatura
          qualificada ICP-Brasil.
        </p>
      </CartaoDaCidade>
    </FundoDaCidade>
  );
}
