"use client";

import { ArrowRight, Lock, Mail, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AtalhosPublicos, CAMPO_LOGIN, CAMPO_SENHA_LOGIN } from "@/components/login/comum";
import { EntrarComGoogle, mensagemDoGoogle } from "@/components/login/EntrarComGoogle";
import { CartaoDaCidade, FundoDaCidade, TopoDoCartao } from "@/components/login/FundoDaCidade";
import { EsqueciSenha } from "@/components/login/EsqueciSenha";
import { EtapaCodigo } from "@/components/login/EtapaCodigo";
import { PasswordInput } from "@/components/ui/password-input";
import { type LoginResponse, api } from "@/lib/api";
import { useBranding } from "@/lib/branding";
import { destinoDaQuery } from "@/lib/destino-login";
import { cn } from "@/lib/utils";

const DEV = process.env.NODE_ENV !== "production";

// Só o E-MAIL é lembrado. Guardar a senha no navegador deixaria a credencial
// em texto claro em `localStorage`, ao alcance de qualquer script da página.
const CHAVE_EMAIL_LEMBRADO = "aprimora_login_email";

function emailLembrado(): string | null {
  try {
    return window.localStorage.getItem(CHAVE_EMAIL_LEMBRADO);
  } catch {
    return null;
  }
}

function gravarEmailLembrado(email: string | null): void {
  try {
    if (email) window.localStorage.setItem(CHAVE_EMAIL_LEMBRADO, email);
    else window.localStorage.removeItem(CHAVE_EMAIL_LEMBRADO);
  } catch {
    // Armazenamento bloqueado (aba anônima etc.): o login segue sem lembrar.
  }
}

export default function LoginPage() {
  const router = useRouter();
  const branding = useBranding();
  const [email, setEmail] = useState(DEV ? "admin@local.test" : "");
  const [senha, setSenha] = useState(DEV ? "admin123" : "");
  const [lembrar, setLembrar] = useState(false);
  // Passos da tela: senha → (2FA) código; "Não lembro a senha" troca o
  // formulário pelo pedido de link.
  const [etapa, setEtapa] = useState<"senha" | "codigo" | "esqueci">("senha");
  const [desafio, setDesafio] = useState<{ token: string; email: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cada erro novo treme o aviso, mesmo com o mesmo texto.
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const salvo = emailLembrado();
    if (salvo) {
      setEmail(salvo);
      setLembrar(true);
    }
    // Volta do login com o Google sem sessão (`?google=<motivo>`, SI-32).
    const doGoogle = mensagemDoGoogle(window.location.search);
    if (doGoogle) {
      setError(doGoogle);
      setTentativa((t) => t + 1);
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      // SEC-1 Commit 6 — otimização: redireciona direto para a tela de
      // troca quando o backend já sinaliza must_change_password no login.
      // Evita o salto extra por /modulos (onde o AuthProvider faria o
      // redirect como defesa em profundidade — que permanece intacto).
      // Sem must_change_password, o destino do login bem-sucedido é o
      // launcher de módulos (F2 Task 5) — não mais o dashboard fixo /home.
      const r = await api.login(email, senha);
      gravarEmailLembrado(lembrar ? email : null);
      if (r.requer_2fa && r.desafio) {
        // 2FA por e-mail (0136): a senha passou, mas a sessão só sai com o
        // código. Este computador não está entre os lembrados.
        setDesafio({ token: r.desafio, email: r.email_mascarado ?? null });
        setEtapa("codigo");
        return;
      }
      entrou(r);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao autenticar");
      setTentativa((t) => t + 1);
    } finally {
      setLoading(false);
    }
  }

  function entrou(r: LoginResponse) {
      // `must_change_password` tem PRECEDÊNCIA sobre o `next` (SEC-1). O
      // destino guardado na URL é conveniência de navegação; a troca de senha
      // obrigatória é decisão do backend, e deixá-la ser pulada por um
      // parâmetro de URL seria contorná-la.
      //
      // O `next` é lido de `window.location.search`, e não por
      // `useSearchParams()`, para não obrigar esta página a uma fronteira de
      // Suspense — ela é client component e só precisa do valor no submit.
      router.push(
        r.must_change_password
          ? "/alterar-senha-obrigatoria"
          : destinoDaQuery(window.location.search),
      );
  }

  function voltarAoLogin() {
    setEtapa("senha");
    setDesafio(null);
    setError(null);
  }

  // Desde 2026-12-03 (fora de card, pedido do Heitor) o login é um cartão
  // centralizado, como um modal, sobre a foto do município em tela cheia —
  // a mesma moldura do login e do cadastro do cidadão (`FundoDaCidade`). Até
  // então era o layout do protótipo Figma "Sistema - Aprimora": foto a ~58% à
  // esquerda e o formulário solto no fundo à direita.
  return (
    <FundoDaCidade>
      <CartaoDaCidade>
            <TopoDoCartao
              titulo={etapa === "codigo" ? "Confirme que é você" : etapa === "esqueci" ? "Nova senha" : "Entrar"}
              subtitulo={etapa === "senha" ? "Servidor da prefeitura: use seu e-mail e senha." : undefined}
            />

            {etapa === "codigo" && desafio && (
              <EtapaCodigo
                desafio={desafio.token}
                emailMascarado={desafio.email}
                onEntrou={entrou}
                onVoltar={voltarAoLogin}
              />
            )}
            {etapa === "esqueci" && <EsqueciSenha emailInicial={email} onVoltar={voltarAoLogin} />}

            {etapa === "senha" && (
            <form onSubmit={handleSubmit} className="entrada-cascata mt-5 flex flex-col gap-4 [@media(max-height:900px)]:mt-4 [@media(max-height:900px)]:gap-3" noValidate>
              <div className="rotulo-vivo">
                <label htmlFor="email" className="mb-1 block px-0.5 text-xs font-medium text-foreground-muted">
                  E-mail
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="username"
                    inputMode="email"
                    placeholder="voce@prefeitura.gov.br"
                    required
                    className={cn(CAMPO_LOGIN, "pl-11")}
                  />
                </div>
              </div>
              <div className="rotulo-vivo">
                <div className="mb-1 flex items-baseline justify-between gap-3 px-0.5">
                  <label htmlFor="senha" className="text-xs font-medium text-foreground-muted">
                    Senha
                  </label>
                  {/* Só com a conta por e-mail ligada: sem ela o link não chegaria. */}
                  {branding?.conta_por_email && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setEtapa("esqueci");
                      }}
                      className="rounded text-xs font-medium text-accent-dark transition-colors duration-fast hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <PasswordInput
                    id="senha"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Sua senha"
                    required
                    olhoDiscreto
                    className={cn(CAMPO_SENHA_LOGIN, "!pl-11")}
                  />
                </div>
              </div>

              <label className="-mt-0.5 inline-flex cursor-pointer select-none items-center gap-2.5 px-0.5 text-[13px] leading-none text-foreground-muted transition-colors duration-fast hover:text-foreground">
                <span className="relative inline-flex h-4 w-4 shrink-0">
                  <input
                    type="checkbox"
                    checked={lembrar}
                    onChange={(e) => setLembrar(e.target.checked)}
                    className="caixa-entrada h-4 w-4 cursor-pointer appearance-none rounded border border-border-strong bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute inset-0 h-4 w-4 text-white">
                    <path className="caixa-visto" d="M4 8.4 6.8 11 12 5.4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                Lembrar meu e-mail neste dispositivo
              </label>

              <AvisoErro erro={error} tentativa={tentativa} />

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  aria-label="Entrar como servidor"
                  className="botao-entrar group inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-primary px-4 font-display text-base font-medium text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading ? "Entrando..." : (
                    <>
                      Entrar
                      <ArrowRight className="h-4 w-4 shrink-0 transition-transform duration-300 ease-out group-hover:translate-x-1" aria-hidden="true" />
                    </>
                  )}
                </button>
                <Link
                  href="/cidadao/login"
                  className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-accent px-4 font-display text-base font-medium text-accent-dark transition-colors duration-fast hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <User className="h-5 w-5 shrink-0 max-[400px]:hidden" aria-hidden="true" />
                  Sou cidadão
                </Link>
              </div>

              {DEV && (
                <p className="text-center text-[11px] text-foreground-subtle [@media(max-height:900px)]:-mt-1.5">
                  Modo dev — credenciais pré-preenchidas
                </p>
              )}
            </form>
            )}

            {/* SI-32 — só com o Google configurado no servidor. */}
            {etapa === "senha" && branding?.login_google && <EntrarComGoogle className="mt-4" />}

            <p className="mt-5 px-2 text-sm text-foreground-muted [@media(max-height:900px)]:mt-4">
              {/* Servidor não se cadastra: quem cria o acesso dele é a prefeitura. */}
              Cidadão sem conta?{" "}
              <Link
                href="/cidadao/cadastrar"
                className="font-semibold text-accent-dark underline-offset-2 hover:underline"
              >
                Criar conta
              </Link>
            </p>

            <AtalhosPublicos className="mt-5 [@media(max-height:900px)]:mt-4" />
      </CartaoDaCidade>
    </FundoDaCidade>
  );
}

/**
 * Aviso de erro sempre montado (como no login da IAnalisys): abre e fecha a
 * altura em vez de o cartão dar um salto, e treme uma vez a cada tentativa.
 * Guarda o último texto para ele não sumir no meio do fechamento.
 */
function AvisoErro({ erro, tentativa }: { erro: string | null; tentativa: number }) {
  const ultimo = useRef(erro);
  if (erro) ultimo.current = erro;
  return (
    <div className="erro-entrada" data-aberto={erro ? "" : undefined} aria-hidden={!erro}>
      <div className="min-h-0 overflow-hidden">
        <div
          key={tentativa}
          role={erro ? "alert" : undefined}
          className="erro-entrada-caixa rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground"
        >
          {ultimo.current}
        </div>
      </div>
    </div>
  );
}
