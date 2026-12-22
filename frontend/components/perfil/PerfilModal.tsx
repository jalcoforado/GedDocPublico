"use client";

import { Bell, Camera, KeyRound, Layers, LogOut, Palette, Search, ShieldCheck, Sparkles, UserRound, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

import { PreferenciasAparencia } from "@/components/PreferenciasAparencia";
import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { abrirSeletorDeFoto, FotoPerfil, MAX_FOTO_MB } from "@/components/perfil/FotoPerfil";
import { PreferenciasNotificacoes } from "@/components/perfil/PreferenciasNotificacoes";
import { SecaoPerfil } from "@/components/perfil/SecaoPerfil";
import { useTutorial } from "@/components/tutorial/TutorialGuiado";
import { DESCRICAO_TROCAR_SENHA, TrocarSenhaForm } from "@/components/TrocarSenhaCard";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { type TabDef, TabList, TabPanel, Tabs } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { useBranding } from "@/lib/branding";
import { TUTORIAL_INICIAL } from "@/lib/tutoriais";

/*
 * SI-92 — "Meu perfil" deixou de ser página e virou um modal que abre por
 * cima da tela em que a pessoa está. Quem abre é o menu do avatar, o Ctrl+K e
 * as rotas antigas (`/perfil`, `/perfil/notificacoes`), que continuam
 * existindo para favoritos e links de e-mail.
 */

export type AbaPerfil = "conta" | "aparencia" | "seguranca" | "notificacoes" | "permissoes";

const ABAS: ReadonlyArray<{
  value: AbaPerfil;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "conta", label: "Conta", icon: UserRound },
  { value: "aparencia", label: "Aparência", icon: Palette },
  { value: "seguranca", label: "Senha e segurança", icon: KeyRound },
  { value: "notificacoes", label: "Notificações", icon: Bell },
  { value: "permissoes", label: "Permissões", icon: ShieldCheck },
];

/** A aba que uma rota antiga de perfil abre, ou `null` se não for uma delas. */
export function abaDoHref(href: string): AbaPerfil | null {
  const caminho = href.split(/[?#]/)[0];
  if (caminho === "/perfil") return "conta";
  if (caminho === "/perfil/notificacoes") return "notificacoes";
  return null;
}

interface PerfilModalCtx {
  abrir: (aba?: AbaPerfil) => void;
}

const PerfilModalContext = createContext<PerfilModalCtx | null>(null);

/** `null` fora do shell autenticado — quem chama cai no link comum. */
export function usePerfilModal(): PerfilModalCtx | null {
  return useContext(PerfilModalContext);
}

export function PerfilModalProvider({ children }: { children: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<AbaPerfil>("conta");
  const abrir = useCallback((a: AbaPerfil = "conta") => {
    setAba(a);
    setAberto(true);
  }, []);
  const ctx = useMemo(() => ({ abrir }), [abrir]);
  return (
    <PerfilModalContext.Provider value={ctx}>
      {children}
      <PerfilModal aberto={aberto} aba={aba} onAba={setAba} onFechar={() => setAberto(false)} />
    </PerfilModalContext.Provider>
  );
}

export function PerfilModal({
  aberto,
  aba,
  onAba,
  onFechar,
}: {
  aberto: boolean;
  aba: AbaPerfil;
  onAba: (a: AbaPerfil) => void;
  onFechar: () => void;
}) {
  const { user, perms, logout } = useAuth();
  const branding = useBranding();
  if (!user) return null;

  // Aba com ícone: o nome acessível é o texto (o ícone é aria-hidden).
  const abas: TabDef[] = ABAS.map(({ value, label, icon: Icon }) => ({
    value,
    nomeAcessivel: label,
    label: (
      <>
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        {label}
      </>
    ),
  }));
  const painel = "min-h-0 flex-1 overflow-y-auto px-5 py-5 focus-visible:outline-none sm:px-7 sm:py-6";

  return (
    <Dialog open={aberto} onClose={onFechar} title="Meu perfil" size="painel" semCabecalho>
      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
        {/* SI-93 — o avatar do cabeçalho é atalho para trocar a foto. */}
        <button
          type="button"
          aria-label="Trocar foto"
          onClick={(e) => {
            const dialogo = e.currentTarget.closest('[role="dialog"]') ?? document;
            onAba("conta");
            requestAnimationFrame(() => abrirSeletorDeFoto(dialogo));
          }}
          className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <AvatarUsuario nome={user.nome} fotoUrl={user.foto_url} tamanho="lg" />
          <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-border-strong bg-surface-1 text-foreground shadow-xs transition-colors group-hover:bg-muted">
            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>
        <div className="min-w-0 flex-1">
          {/* O nome acessível do diálogo é o "Meu perfil" sr-only do Dialog;
              este é o mesmo título, visível. */}
          <p aria-hidden="true" className="font-display text-lg font-semibold leading-tight text-titulo">
            Meu perfil
          </p>
          <p className="truncate text-sm text-foreground-muted">
            {user.nome}
            {user.cargo ? ` · ${user.cargo}` : ""}
          </p>
          {/* Vieram do antigo menu do avatar, que saiu (SI-92). */}
          {(perms?.is_super_usuario || branding?.nome) && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {perms?.is_super_usuario && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent-dark">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Super usuário
                </span>
              )}
              {branding?.nome && (
                <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand">
                  <Layers className="h-3 w-3" aria-hidden="true" />
                  {branding.nome}
                </span>
              )}
            </div>
          )}
        </div>
        {/* No celular o rodapé da lista de abas some (a lista vira faixa), e
            sem o menu do avatar o Sair precisa de um lugar à vista. */}
        <button
          type="button"
          onClick={() => {
            onFechar();
            logout();
          }}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-danger-texto transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sair
        </button>
        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Abas do primitivo (`components/ui/tabs`), na variante lateral: o
          teclado, o roving tabindex e o vínculo aba ↔ painel vêm de lá. */}
      <Tabs
        value={aba}
        onChange={(v) => onAba(v as AbaPerfil)}
        className="flex min-h-0 flex-1 flex-col sm:flex-row"
      >
        <div className="flex shrink-0 flex-col border-b border-border bg-surface-2 sm:w-56 sm:border-b-0 sm:border-r">
          <TabList tabs={abas} variant="lateral" focarAtiva aria-label="Seções do perfil" />
          <div className="mt-auto hidden p-2 sm:block">
            <button
              type="button"
              onClick={() => {
                onFechar();
                logout();
              }}
              className="inline-flex h-10 w-full items-center gap-2.5 rounded-md px-3 text-sm font-medium text-danger-texto transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair
            </button>
          </div>
        </div>

        <TabPanel value="conta" className={painel}>
          <AbaConta onFechar={onFechar} />
        </TabPanel>
        <TabPanel value="aparencia" className={painel}>
          <SecaoPerfil
            titulo="Aparência"
            descricao={'Claro ou escuro vale para todas as telas; "Sistema" segue o seu computador. O tema muda as cores da tela e vale nos dois modos. O menu lateral pode ficar expandido, recolhido ou automático, com fundo sólido ou de vidro.'}
          >
            <PreferenciasAparencia />
          </SecaoPerfil>
        </TabPanel>
        <TabPanel value="seguranca" className={painel}>
          <SecaoPerfil titulo="Trocar senha" descricao={DESCRICAO_TROCAR_SENHA}>
            <TrocarSenhaForm />
          </SecaoPerfil>
        </TabPanel>
        <TabPanel value="notificacoes" className={painel}>
          <PreferenciasNotificacoes />
        </TabPanel>
        <TabPanel value="permissoes" className={painel}>
          <AbaPermissoes />
        </TabPanel>
      </Tabs>
    </Dialog>
  );
}

function AbaConta({ onFechar }: { onFechar: () => void }) {
  const { user } = useAuth();
  const tutorial = useTutorial();
  if (!user) return null;
  // A sessão já traz as lotações com nome; a principal é a unidade do cadastro.
  // Sem ela na lista, o número cru é melhor que nada.
  const unidade =
    user.id_unidade_trabalho == null
      ? "—"
      : (user.lotacoes?.find((l) => l.id === user.id_unidade_trabalho)?.nome ??
        `#${user.id_unidade_trabalho}`);
  const campos: Array<[string, React.ReactNode]> = [
    ["Nome", user.nome],
    ["E-mail", <span key="e" className="break-all">{user.email}</span>],
    ["Cargo", user.cargo || "—"],
    ["Unidade", unidade],
    ["ID", <span key="i" className="tabular-nums">{user.id}</span>],
  ];
  return (
    <>
    <SecaoPerfil
      titulo="Foto"
      descricao={`Aparece no topo da tela e no seu perfil. JPG, PNG ou WebP, até ${MAX_FOTO_MB} MB.`}
    >
      <FotoPerfil />
    </SecaoPerfil>
    <SecaoPerfil
      titulo="Dados de acesso"
      descricao="Para mudar nome, cargo ou unidade, fale com o administrador da prefeitura."
    >
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        {campos.map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt className="text-xs text-foreground-muted">{rotulo}</dt>
            <dd className="mt-0.5 text-foreground">{valor}</dd>
          </div>
        ))}
      </dl>
    </SecaoPerfil>
    <MinhaTelaInicial />
    {tutorial && (
      <SecaoPerfil
        titulo="Tutorial"
        descricao={'Mostra de novo onde fica o principal do sistema. As telas de trabalho também têm o seu, no botão "Como usar esta tela".'}
      >
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            onFechar();
            tutorial.abrir(TUTORIAL_INICIAL);
          }}
        >
          Rever o tutorial inicial
        </Button>
      </SecaoPerfil>
    )}
    </>
  );
}

/**
 * "Minha tela inicial" (complemento do SI-111): para onde o login leva a
 * pessoa. Vence a tela do perfil; "Padrão do perfil" volta a ela. O cardápio
 * vem do servidor, só com as telas que a pessoa alcança — escolher uma tela
 * que dá erro não é opção.
 */
export function MinhaTelaInicial() {
  const { user, escolherTelaInicial } = useAuth();
  const [estado, setEstado] = useState<"parado" | "salvando" | "salvo" | "erro">("parado");
  const opcoes = user?.telas_iniciais ?? [];
  if (!user || opcoes.length === 0) return null;
  const padrao = user.tela_inicial_do_perfil ?? "Início";
  return (
    <SecaoPerfil
      titulo="Tela inicial"
      descricao="A tela que abre quando você entra no sistema. Sem escolha, vale a do seu perfil."
    >
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label="Minha tela inicial"
          className="w-auto min-w-[16rem]"
          value={user.tela_inicial_escolhida ?? ""}
          disabled={estado === "salvando"}
          onChange={async (e) => {
            setEstado("salvando");
            try {
              await escolherTelaInicial(e.target.value || null);
              setEstado("salvo");
            } catch {
              setEstado("erro");
            }
          }}
        >
          <option value="">Padrão do perfil ({padrao})</option>
          {opcoes.map((t) => (
            <option key={t.chave} value={t.chave}>
              {t.rotulo}
            </option>
          ))}
        </Select>
        <span role="status" className="text-xs text-foreground-muted">
          {estado === "salvando" && "Salvando…"}
          {estado === "salvo" && "Salvo. Vale a partir da próxima entrada."}
          {estado === "erro" && <span className="text-danger">Não foi possível salvar. Tente de novo.</span>}
        </span>
      </div>
    </SecaoPerfil>
  );
}

function AbaPermissoes() {
  const { perms } = useAuth();
  const [filtro, setFiltro] = useState("");
  if (!perms) return null;
  const q = filtro.trim().toLocaleLowerCase("pt-BR");
  const lista = q
    ? perms.permissoes.filter((p) =>
        `${p.codigo} ${p.transacao}`.toLocaleLowerCase("pt-BR").includes(q),
      )
    : perms.permissoes;
  return (
    <SecaoPerfil
      titulo={`Permissões (${perms.permissoes.length})`}
      descricao={
        perms.is_super_usuario
          ? "Super usuário — todas as transações do sistema disponíveis."
          : "Acesso conforme os grupos em que você está. Quem muda é o administrador."
      }
    >
      {perms.permissoes.length > 8 && (
        <div className="relative mb-3 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-subtle"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            placeholder="Filtrar por código ou transação"
            aria-label="Filtrar permissões"
            className="pl-9"
          />
        </div>
      )}
      {lista.length === 0 ? (
        <p className="text-sm text-foreground-muted">Nenhuma permissão com esse texto.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">
          {lista.map((p) => (
            <li key={p.codigo} className="rounded-md bg-surface-2 px-2 py-1.5">
              <span className="font-mono text-foreground">{p.codigo}</span>{" "}
              <span className="text-foreground-muted">— {p.transacao}</span>
            </li>
          ))}
        </ul>
      )}
    </SecaoPerfil>
  );
}
