"use client";

import { Download, SearchX, ShieldAlert, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useState } from "react";

import { fmtDiaHora } from "@/components/cidadao/formato";
import { BOTAO_LOGIN } from "@/components/login/comum";
import { CartaoDaCidade, FundoDaCidade, TopoDoCartao } from "@/components/login/FundoDaCidade";
import { Alert } from "@/components/ui/alert";
import { Carregando } from "@/components/ui/carregando";
import {
  validacaoPublicaComprovanteUrl,
  validarAssinaturaPublica,
  type ValidacaoPublica,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type Estado =
  | { fase: "carregando" }
  | { fase: "erro"; mensagem: string }
  | { fase: "ok"; resultado: ValidacaoPublica };

export default function ValidarResultadoPage({
  params,
}: {
  params: Promise<{ codigo: string }>;
}) {
  const { codigo } = use(params);
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });

  useEffect(() => {
    let vivo = true;
    setEstado({ fase: "carregando" });
    validarAssinaturaPublica(codigo)
      .then((resultado) => vivo && setEstado({ fase: "ok", resultado }))
      .catch((e: unknown) => {
        const msg =
          (e as { status?: number })?.status === 429
            ? "Muitas consultas em pouco tempo. Aguarde alguns instantes e tente novamente."
            : "Não foi possível consultar a validação agora. Tente novamente.";
        if (vivo) setEstado({ fase: "erro", mensagem: msg });
      });
    return () => {
      vivo = false;
    };
  }, [codigo]);

  const valido = estado.fase === "ok" && estado.resultado.valido;

  // Mesma moldura do login (foto + cartão), desde 2026-12-03. O cartão é
  // mais largo que o do formulário: a impressão digital é uma linha longa.
  return (
    <FundoDaCidade>
      <CartaoDaCidade voltar={{ href: "/login", rotulo: "Voltar" }} className="max-w-[40rem]">
        {/* O título de cada resultado mora no bloco de status (é o h1 dele);
            aqui, só a marca do município. */}
        {valido ? <TopoDoCartao compacto /> : null}

        {estado.fase === "carregando" && (
          <div className="mt-6">
            <TopoDoCartao titulo="Validando o documento…" compacto />
            <Carregando className="mt-5 items-center text-center text-sm text-foreground-muted" />
          </div>
        )}

        {estado.fase === "erro" && (
          <div className="space-y-4">
            <TopoDoCartao titulo="Validar documento" compacto />
            <Alert intent="danger">{estado.mensagem}</Alert>
          </div>
        )}

        {estado.fase === "ok" && <Resultado codigo={codigo} r={estado.resultado} />}

        {!valido && estado.fase !== "carregando" && (
          <Link
            href="/validar"
            className={cn(BOTAO_LOGIN, "mt-5 border border-border-strong text-foreground hover:bg-muted")}
          >
            Validar outro código
          </Link>
        )}
      </CartaoDaCidade>
    </FundoDaCidade>
  );
}

function Linha({ rotulo, valor, mono }: { rotulo: string; valor: string; mono?: boolean }) {
  return (
    <div className="grid gap-0.5 border-b border-border py-2.5 last:border-0 sm:grid-cols-3 sm:gap-2">
      <dt className="text-xs font-medium text-foreground-muted sm:text-sm sm:font-normal">{rotulo}</dt>
      <dd
        className={cn(
          "break-words text-sm text-foreground sm:col-span-2",
          mono && "break-all font-mono text-xs text-foreground-muted",
        )}
      >
        {valor}
      </dd>
    </div>
  );
}

function Resultado({ codigo, r }: { codigo: string; r: ValidacaoPublica }) {
  // Caso negativo (neutro): não confirma existência. Mesma mensagem para
  // inexistente/revogado/sigiloso.
  if (!r.valido) {
    return (
      <div className="flex flex-col items-center text-center">
        <TopoDoCartao titulo="Validação indisponível" compacto />
        <SearchX className="mt-4 h-10 w-10 text-foreground-muted" aria-hidden="true" />
        <p className="mt-3 text-sm text-foreground-muted">
          Não encontramos uma assinatura pública válida para este código. Ele
          pode estar incorreto, expirado ou indisponível para consulta pública.
        </p>
        <p className="mt-2 text-sm text-foreground-muted">
          Confira o código no comprovante. Maiúsculas e minúsculas contam.
        </p>
      </div>
    );
  }

  const integro = r.integro === true;
  const Icone = integro ? ShieldCheck : ShieldAlert;

  return (
    <div>
      <div
        className={cn(
          "mt-4 flex items-start gap-3 rounded-2xl border p-4 text-left",
          integro ? "border-success/40 bg-success-soft" : "border-danger/40 bg-danger-soft",
        )}
      >
        <Icone
          className={cn(
            "mt-0.5 h-7 w-7 shrink-0",
            integro ? "text-success-soft-foreground" : "text-danger-soft-foreground",
          )}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <h1
            className={cn(
              "font-display text-base font-semibold",
              integro ? "text-success-soft-foreground" : "text-danger-soft-foreground",
            )}
          >
            {integro ? "Assinatura válida e íntegra" : "Documento alterado após a assinatura"}
          </h1>
          <p className="mt-0.5 text-sm text-foreground">
            {r.detalhe ??
              (integro
                ? "A assinatura é verdadeira e o documento é o mesmo que foi assinado."
                : "A assinatura existe, mas o documento mudou depois de assinado. Não confie nesta cópia.")}
          </p>
        </div>
      </div>

      <dl className="mt-3 px-1">
        <Linha rotulo="Assinado por" valor={r.signatario ?? "—"} />
        <Linha rotulo="Assinado em" valor={fmtDiaHora(r.assinado_em)} />
        {r.processo_numero && <Linha rotulo="Processo" valor={r.processo_numero} />}
        <Linha rotulo="Versão do documento" valor={String(r.versao_documento ?? "—")} />
        <Linha rotulo={`Impressão digital (${r.algoritmo ?? "sha256"})`} valor={r.hash ?? "—"} mono />
      </dl>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <a
          href={validacaoPublicaComprovanteUrl(codigo)}
          target="_blank"
          rel="noreferrer"
          className={cn(BOTAO_LOGIN, "border border-border-strong text-foreground hover:bg-muted")}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Baixar comprovante (PDF)
        </a>
        <Link
          href="/validar"
          className={cn(BOTAO_LOGIN, "bg-primary text-primary-foreground shadow-sm hover:opacity-90 hover:shadow-md")}
        >
          Validar outro
        </Link>
      </div>

      {r.aviso && <p className="mt-3 text-center text-xs text-foreground-muted">{r.aviso}</p>}
    </div>
  );
}
