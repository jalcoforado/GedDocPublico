"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

import { api, type MeResponse } from "@/lib/api";
import { esquecerSessao, guardarSessao, sessaoEmMemoria } from "@/lib/sessao-em-memoria";

interface AuthContextValue {
  user: MeResponse | null;
  perms: MeResponse | null;
  loading: boolean;
  logout: () => void;
  can: (codigo: string, action?: "inserir" | "atualizar" | "excluir") => boolean;
  /** E1 (benchmark SUiTE) — troca a lotação ativa ("alterar setor" do
   * SUiTE). Atualiza `user`/`perms` com a resposta, sem round-trip extra. */
  trocarLotacao: (idUnidadeTrabalho: number) => Promise<void>;
  /** SI-93 — envia (Blob) ou tira (null) a foto de perfil e atualiza o
   * `user`, para o avatar trocar na hora em todo lugar. */
  atualizarFoto: (foto: Blob | null) => Promise<void>;
  /** SI-112 — terminou ou pulou o tutorial inicial. */
  marcarTutorialVisto: () => void;
  /** Meu perfil › "Minha tela inicial". `null` volta ao padrão do perfil. */
  escolherTelaInicial: (chave: string | null) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // Nasce com o usuário que a aba já conhecia (troca entre `(app)` e
  // `(launcher)`), sem piscar a tela de carregamento; o `/auth/me` abaixo
  // revalida em segundo plano. Ver `lib/sessao-em-memoria.ts`.
  const [user, setUser] = useState<MeResponse | null>(() => sessaoEmMemoria());
  const [perms, setPerms] = useState<MeResponse | null>(() => sessaoEmMemoria());
  const [loading, setLoading] = useState(() => sessaoEmMemoria() === null);

  useEffect(() => {
    // Cookie HttpOnly: JS não pode ler, mas o navegador envia em /auth/me automaticamente.
    // Se 401, redireciona pra login. /auth/me agora retorna permissões junto.
    api.me()
      .then((u) => {
        guardarSessao(u);
        setUser(u);
        setPerms(u);
        // SEC-1 Commit 5 — se o servidor diz que a senha é temporária,
        // empurra para a tela obrigatória. Não redireciona se já estiver
        // lá (evita loop). Sem `pathname` no array de deps: evita re-run
        // a cada navegação interna; o redirect roda uma vez por mount.
        if (
          u.must_change_password &&
          typeof window !== "undefined" &&
          window.location.pathname !== "/alterar-senha-obrigatoria"
        ) {
          router.replace("/alterar-senha-obrigatoria");
        }
      })
      .catch(() => {
        esquecerSessao();
        setUser(null);
        setPerms(null);
        router.replace("/login");
      })
      .finally(() => setLoading(false));
  }, [router]);

  function logout() {
    api.logout().finally(() => {
      esquecerSessao();
      setUser(null);
      setPerms(null);
      router.push("/login");
    });
  }

  function can(codigo: string, action?: "inserir" | "atualizar" | "excluir") {
    if (!perms) return false;
    if (perms.is_super_usuario) return true;
    const p = perms.permissoes.find((x) => x.codigo === codigo);
    if (!p) return false;
    if (!action) return true;
    return p[action];
  }

  async function trocarLotacao(idUnidadeTrabalho: number) {
    const atualizado = await api.trocarLotacaoAtiva(idUnidadeTrabalho);
    guardarSessao(atualizado);
    setUser(atualizado);
    setPerms(atualizado);
  }

  function mudarSessao(mudanca: Partial<MeResponse>) {
    const aplicar = (u: MeResponse | null) => (u ? { ...u, ...mudanca } : u);
    setUser((u) => {
      const novo = aplicar(u);
      if (novo) guardarSessao(novo);
      return novo;
    });
    setPerms(aplicar);
  }

  async function atualizarFoto(foto: Blob | null) {
    const foto_url = foto ? (await api.enviarFoto(foto)).foto_url : (await api.removerFoto(), null);
    mudarSessao({ foto_url });
  }

  async function escolherTelaInicial(chave: string | null) {
    await api.escolherTelaInicial(chave);
    // O servidor decide o caminho efetivo (a escolha só vale se a pessoa
    // alcança a tela): relê a sessão em vez de adivinhar aqui.
    const atualizado = await api.me();
    guardarSessao(atualizado);
    setUser(atualizado);
    setPerms(atualizado);
  }

  function marcarTutorialVisto() {
    mudarSessao({ tutorial_visto: true });
    // Se a gravação falhar, o tutorial só aparece de novo na próxima entrada.
    api.marcarTutorialVisto().catch(() => {});
  }

  return (
    <AuthContext.Provider
      value={{ user, perms, loading, logout, can, trocarLotacao, atualizarFoto, marcarTutorialVisto, escolherTelaInicial }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * `can()` para componente que também roda fora do `<AuthProvider>` (diálogos
 * reaproveitados e seus testes). Sem provider, nega: é só UX — quem barra de
 * verdade é o backend.
 */
export function usePermissao(
  codigo: string,
  action?: "inserir" | "atualizar" | "excluir",
): boolean {
  const ctx = useContext(AuthContext);
  return ctx ? ctx.can(codigo, action) : false;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de <AuthProvider>");
  return ctx;
}
