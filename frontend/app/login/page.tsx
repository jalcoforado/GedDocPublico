"use client";

import { ShieldCheck, User, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { AssinaturaAprimora } from "@/components/AssinaturaAprimora";
import { AtalhosPublicos, CAMPO_LOGIN, CAMPO_SENHA_LOGIN } from "@/components/login/comum";
import { EsqueciSenha } from "@/components/login/EsqueciSenha";
import { EtapaCodigo } from "@/components/login/EtapaCodigo";
import { MarcaDoMunicipio } from "@/components/MarcaDoMunicipio";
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
  // A foto entra com fade quando termina de carregar. Sem isso, em conexão
  // lenta ela era pintada de cima para baixo, aos pedaços, por vários
  // segundos. O `ref` cobre o caso em que o navegador já a tinha em cache e o
  // `load` dispara antes de o React anexar o `onLoad`.
  const fotoRef = useRef<HTMLImageElement>(null);
  const [fotoPronta, setFotoPronta] = useState(false);
  const fotoUrl = branding?.imagem_login_url ?? null;
  useEffect(() => {
    setFotoPronta(fotoRef.current?.complete === true && fotoRef.current.naturalWidth > 0);
  }, [fotoUrl]);

  // Enquanto o branding não chega, a tela não mostra a marca padrão
  // ("A Aprimora" sobre o azul do produto): era ela que piscava antes da
  // marca do município, como se fosse a tela antiga. Se a API não responder
  // em 2,5 s, o padrão entra, para a tela não ficar sem marca nenhuma.
  const [desistiuDoBranding, setDesistiuDoBranding] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDesistiuDoBranding(true), 2500);
    return () => window.clearTimeout(t);
  }, []);
  const brandingPronto = branding !== null || desistiuDoBranding;

  useEffect(() => {
    const salvo = emailLembrado();
    if (salvo) {
      setEmail(salvo);
      setLembrar(true);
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

  const nome = branding?.nome ?? "Aprimora";
  // Fundo enquanto a foto carrega (e para o tenant sem foto): a cor de
  // destaque do município, senão a primária, senão a marca. Antes de o
  // branding chegar, um neutro — a cor da marca padrão era metade do
  // "piscar da tela antiga". Vai por `style` porque vem do banco.
  const tinta = brandingPronto
    ? (branding?.cor_destaque ?? branding?.cor_primaria ?? "hsl(var(--brand))")
    : "hsl(var(--muted))";

  // Desde 2026-12-03 (fora de card, pedido do Heitor) o login é um cartão
  // centralizado, como um modal, sobre a foto do município em tela cheia. Até
  // então era o layout do protótipo Figma "Sistema - Aprimora": foto a ~58% à
  // esquerda e o formulário solto no fundo à direita.
  return (
    <main className="relative isolate flex min-h-dvh flex-col overflow-hidden" style={{ backgroundColor: tinta }}>
      {/* === Foto do município, em tela cheia ===
          Empilhamento pela ORDEM do DOM (foto → véu → cartão → crédito).

          A foto vai em COR. O véu é NEUTRO (preto translúcido), não a cor do
          município: o véu laranja de 2026-10 tingia o pórtico da arte de
          Itaitinga. Ele só baixa a foto um tom, como o fundo de um modal, para
          o cartão ler na frente dela. */}
      {fotoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={fotoRef}
          src={fotoUrl}
          alt=""
          // É a maior imagem da tela: pede prioridade de rede.
          fetchPriority="high"
          decoding="async"
          onLoad={() => setFotoPronta(true)}
          // Ancorar a 15% da largura poupa o texto da arte, à esquerda, onde
          // a tela é mais estreita que a foto.
          className={`absolute inset-0 -z-10 h-full w-full object-cover object-[15%_50%] transition-opacity duration-slow motion-reduce:transition-none ${
            fotoPronta ? "opacity-100" : "opacity-0"
          }`}
        />
      ) : null}
      <div
        className="absolute inset-0 -z-10 bg-gradient-to-b from-black/25 via-black/35 to-black/55 dark:from-black/45 dark:via-black/55 dark:to-black/70"
        aria-hidden="true"
      />

      <div className="flex flex-1 items-center justify-center px-4 py-4 sm:px-6 sm:py-6">
        {/* === O cartão === */}
        <div className="w-full max-w-[30rem] rounded-3xl border border-white/20 bg-background/90 px-6 py-8 shadow-xl ring-1 ring-black/5 backdrop-blur-xl motion-safe:animate-slide-up supports-[backdrop-filter]:bg-background/80 sm:px-10 sm:py-8 [@media(max-height:760px)]:sm:py-6 dark:border-white/10">
            <div className="flex flex-col items-center text-center">
              {/* Antes do branding, só o espaço da marca: nada de "A Aprimora"
                  piscando antes da marca do município. */}
              <div
                className={`flex min-h-16 [@media(max-height:760px)]:min-h-12 items-center justify-center transition-opacity duration-slow motion-reduce:transition-none ${
                  brandingPronto ? "opacity-100" : "opacity-0"
                }`}
              >
                {!brandingPronto ? null : branding?.logo_login_url || branding?.logo_url ? (
                  // A mesma marca do cabeçalho: no tema escuro entra a variante
                  // `-escuro` (texto claro); no claro, a normal (texto escuro).
                  <MarcaDoMunicipio className="h-16 max-w-full [@media(max-height:760px)]:h-12" />
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="inline-flex h-14 w-14 items-center justify-center rounded-lg bg-brand-gradient font-display text-xl font-bold text-white shadow-brand">
                      A
                    </div>
                    <div className="text-left font-display text-lg font-semibold tracking-tight text-foreground">
                      {nome}
                    </div>
                  </div>
                )}
              </div>
              <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-foreground">
                {etapa === "codigo" ? "Confirme que é você" : etapa === "esqueci" ? "Nova senha" : "Entrar"}
              </h1>
              {etapa === "senha" && (
                <p className="mt-1 text-sm text-foreground-muted">Acesse com seu e-mail e senha</p>
              )}
            </div>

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
                  Lembrar meu usuário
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
                    Não lembro a senha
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
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-4 font-display text-base font-medium text-primary-foreground shadow-sm transition-all duration-fast hover:bg-primary/90 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Users className="h-5 w-5" aria-hidden="true" />
                  {loading ? "Entrando..." : "Servidor"}
                </button>
                <Link
                  href="/cidadao/login"
                  aria-label="Acessar como solicitante (portal do cidadão)"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-accent px-4 font-display text-base font-medium text-accent-dark transition-colors duration-fast hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <User className="h-5 w-5" aria-hidden="true" />
                  Solicitante
                </Link>
              </div>

              {DEV && (
                <p className="text-center text-[11px] text-foreground-subtle">
                  Modo dev — credenciais pré-preenchidas
                </p>
              )}
            </form>
            )}

            <p className="mt-5 px-2 text-sm text-foreground-muted">
              Ainda não tem acesso?{" "}
              <Link
                href="/cidadao/cadastrar"
                className="font-semibold text-accent-dark underline-offset-2 hover:underline"
              >
                Crie uma conta
              </Link>
            </p>

            <AtalhosPublicos className="mt-5 [@media(max-height:760px)]:mt-4" />
            <AssinaturaAprimora className="mt-5 border-t border-border pt-4" />
        </div>
      </div>

      {branding?.imagem_login_credito ? (
        // Atribuição exigida pela licença da foto: fica legível, não
        // escondida de leitor de tela.
        <p className="px-4 pb-3 text-center text-[11px] text-white/80 sm:text-left">
          {branding.imagem_login_credito}
        </p>
      ) : null}
    </main>
  );
}
