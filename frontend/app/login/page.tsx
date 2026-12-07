"use client";

import { ShieldCheck, User, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { AtalhosPublicos, CAMPO_LOGIN, CAMPO_SENHA_LOGIN } from "@/components/login/comum";
import { EntrarComGoogle, mensagemDoGoogle } from "@/components/login/EntrarComGoogle";
import { CartaoDaCidade, FundoDaCidade, TopoDoCartao } from "@/components/login/FundoDaCidade";
import { EsqueciSenha } from "@/components/login/EsqueciSenha";
import { EtapaCodigo } from "@/components/login/EtapaCodigo";
import { PasswordInput } from "@/components/ui/password-input";
import { type LoginResponse, api } from "@/lib/api";
import { useBranding } from "@/lib/branding";
import { destinoDaQuery } from "@/lib/destino-login";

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

  useEffect(() => {
    const salvo = emailLembrado();
    if (salvo) {
      setEmail(salvo);
      setLembrar(true);
    }
    // Volta do login com o Google sem sessão (`?google=<motivo>`, SI-32).
    const doGoogle = mensagemDoGoogle(window.location.search);
    if (doGoogle) setError(doGoogle);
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
            <form onSubmit={handleSubmit} className="mt-4 space-y-3" noValidate>
              <div>
                <label htmlFor="email" className="sr-only">
                  E-mail
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  inputMode="email"
                  placeholder="E-mail"
                  required
                  className={CAMPO_LOGIN}
                />
              </div>
              <div>
                <label htmlFor="senha" className="sr-only">
                  Senha
                </label>
                <PasswordInput
                  id="senha"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Senha"
                  required
                  className={CAMPO_SENHA_LOGIN}
                />
              </div>

              <div className="flex items-center justify-between gap-3 px-4 pt-1 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-2 text-foreground-muted">
                  <input
                    type="checkbox"
                    checked={lembrar}
                    onChange={(e) => setLembrar(e.target.checked)}
                    className="peer sr-only"
                  />
                  <ShieldCheck
                    className="h-5 w-5 text-accent opacity-50 transition-opacity duration-fast peer-checked:opacity-100 peer-focus-visible:ring-2 peer-focus-visible:ring-ring"
                    aria-hidden="true"
                  />
                  Lembrar meu e-mail
                </label>
                {/* Só com a conta por e-mail ligada: sem ela o link não chegaria. */}
                {branding?.conta_por_email && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setEtapa("esqueci");
                    }}
                    className="-mx-1.5 rounded px-1.5 py-0.5 text-foreground-muted transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Esqueci minha senha
                  </button>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-2 text-sm text-danger-soft-foreground"
                >
                  {error}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="submit"
                  disabled={loading}
                  aria-label="Entrar como servidor"
                  className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-primary px-4 font-display text-base font-medium text-primary-foreground shadow-sm transition-all duration-fast hover:bg-primary/90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Users className="h-5 w-5 shrink-0 max-[400px]:hidden" aria-hidden="true" />
                  {loading ? "Entrando..." : "Entrar"}
                </button>
                <Link
                  href="/cidadao/login"
                  className="inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-accent px-4 font-display text-base font-medium text-accent-dark transition-colors duration-fast hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <User className="h-5 w-5 shrink-0 max-[400px]:hidden" aria-hidden="true" />
                  Sou cidadão
                </Link>
              </div>

              {DEV && (
                <p className="text-center text-[11px] text-foreground-subtle">
                  Modo dev — credenciais pré-preenchidas
                </p>
              )}
            </form>
            )}

            {/* SI-32 — só com o Google configurado no servidor. */}
            {etapa === "senha" && branding?.login_google && <EntrarComGoogle className="mt-4" />}

            <p className="mt-5 px-2 text-sm text-foreground-muted">
              {/* Servidor não se cadastra: quem cria o acesso dele é a prefeitura. */}
              Cidadão sem conta?{" "}
              <Link
                href="/cidadao/cadastrar"
                className="font-semibold text-accent-dark underline-offset-2 hover:underline"
              >
                Criar conta
              </Link>
            </p>

            <AtalhosPublicos className="mt-5 [@media(max-height:760px)]:mt-4" />
      </CartaoDaCidade>
    </FundoDaCidade>
  );
}
