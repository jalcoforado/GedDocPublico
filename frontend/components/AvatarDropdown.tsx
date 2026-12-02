"use client";

import {
  ChevronDown,
  Layers,
  LogOut,
  Palette,
  Settings,
  Shield,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { type AbaPerfil, usePerfilModal } from "@/components/perfil/PerfilModal";
import { ListaLotacoes } from "@/components/UnidadeAtiva";
import { Popover } from "@/components/ui/popover";
import { useAuth } from "@/lib/auth";
import { useBranding } from "@/lib/branding";
import { useLotacaoAtiva } from "@/lib/lotacao-ativa";
import { cn } from "@/lib/utils";

export function AvatarDropdown() {
  const { user, perms, logout } = useAuth();
  const branding = useBranding();
  const perfil = usePerfilModal();

  // SI-92 — os itens de perfil abrem o modal. Continuam links de verdade
  // (Ctrl/clique do meio abrem a rota numa aba nova, e a rota abre o modal):
  // só o clique simples é interceptado. O menu fecha SEM devolver o foco ao
  // avatar, porque o modal é quem recebe o foco agora.
  const abrirPerfil = (aba: AbaPerfil) => (e: React.MouseEvent) => {
    setOpen(false);
    if (!perfil || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    perfil.abrir(aba);
  };

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // E1 (benchmark SUiTE) — "alterar setor". A regra (qual é a ativa, quando
  // há troca, o que invalidar depois) é a do cabeçalho: `useLotacaoAtiva`.
  const lotacao = useLotacaoAtiva();

  // Clique-fora/ESC são do Popover (fatia 3.4); fechar devolve o foco ao
  // avatar em vez de deixá-lo cair no body.
  const fechar = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  if (!user) return null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="true"
        aria-expanded={open}
        className={cn(
          "group inline-flex h-10 items-center gap-1.5 rounded-full pl-1 pr-2 transition-colors duration-fast",
          "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
        aria-label={`Conta de ${user.nome}`}
      >
        <AvatarUsuario nome={user.nome} tamanho="sm" />
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 text-foreground-muted transition-transform duration-fast",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {/* Painel de conta com seções e radiogroups — não é um menu ARIA de
          verdade (role=menu exigiria menuitems homogêneos e roubaria o role
          dos links); div simples anuncia cada controle pelo próprio papel. */}
      <Popover open={open} anchorRef={triggerRef} onClose={fechar} placement="bottom-end" className="w-72">
        <div>
          {/* Header da conta */}
          <div className="border-b border-border bg-surface-2/40 px-4 py-3">
            <div className="flex items-center gap-3">
              <AvatarUsuario nome={user.nome} tamanho="md" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">
                  {user.nome}
                </div>
                <div className="truncate text-xs text-foreground-muted">
                  {user.email}
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {perms?.is_super_usuario && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent-dark">
                  <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                  Super usuário
                </span>
              )}
              {branding?.nome && (
                <span className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-medium text-brand">
                  <Layers className="h-2.5 w-2.5" aria-hidden="true" />
                  {branding.nome}
                </span>
              )}
            </div>
          </div>

          {/* O tema saiu daqui (2026-11-11, pedido do Heitor): já há o botão
              sol/lua na barra de cima, e a escolha completa fica na aba
              Aparência do modal Meu perfil (atalho abaixo). */}

          {/* Lotação ativa — "alterar setor" (E1, benchmark SUiTE). Só
              aparece com 2+ lotações: com uma só não há o que escolher. */}
          {lotacao.podeTrocar && (
            <div className="border-b border-border px-3 py-2">
              <ListaLotacoes lotacao={lotacao} />
            </div>
          )}

          {/* Links */}
          <div className="py-1">
            <MenuLink
              href="/perfil"
              icon={UserIcon}
              label="Meu perfil"
              onClick={abrirPerfil("conta")}
            />
            {perfil && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  perfil.abrir("aparencia");
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-sm text-foreground transition-colors duration-fast hover:bg-muted"
              >
                <Palette className="h-4 w-4 text-foreground-muted" aria-hidden="true" />
                Aparência e tema
              </button>
            )}
            <MenuLink
              href="/perfil/notificacoes"
              icon={Settings}
              label="Preferências de notificação"
              onClick={abrirPerfil("notificacoes")}
            />
            {perms?.is_super_usuario && (
              <MenuLink
                href="/m/administracao/auditoria"
                icon={Shield}
                label="Auditoria"
                onClick={() => setOpen(false)}
              />
            )}
          </div>

          {/* Logout */}
          <div className="border-t border-border py-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                logout();
              }}
              className="
                flex w-full items-center gap-2 px-3 py-2 text-sm
                text-danger transition-colors duration-fast
                hover:bg-danger-soft hover:text-danger-soft-foreground
              "
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair
            </button>
          </div>
        </div>
      </Popover>
    </div>
  );
}

function MenuLink({
  href,
  icon: Icon,
  label,
  onClick,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick?: (e: React.MouseEvent) => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="
        flex items-center gap-2 px-3 py-2 text-sm text-foreground
        transition-colors duration-fast hover:bg-muted
      "
    >
      <Icon className="h-4 w-4 text-foreground-muted" aria-hidden="true" />
      {label}
    </Link>
  );
}
