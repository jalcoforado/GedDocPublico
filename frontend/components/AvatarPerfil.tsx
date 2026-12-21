"use client";

import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { usePerfilModal } from "@/components/perfil/PerfilModal";
import { useAuth } from "@/lib/auth";

/**
 * O avatar do cabeçalho abre o modal Meu perfil direto (SI-92, pedido do
 * Heitor em 2026-12-02). Até então ele abria um menu da conta, que só
 * repetia o que mora em outro lugar:
 * - Meu perfil / Aparência / Notificações / Sair → abas e rodapé do modal;
 * - Auditoria → menu Administração da barra lateral (e Ctrl+K);
 * - trocar de lotação → a unidade ativa, no próprio cabeçalho (`UnidadeAtiva`);
 * - "Super usuário" e o nome do município → cabeçalho do modal.
 *
 * Fora do shell autenticado (sem o provider do modal) vira link para
 * `/perfil`, que abre o modal ao carregar.
 */
export function AvatarPerfil() {
  const { user } = useAuth();
  const perfil = usePerfilModal();
  if (!user) return null;

  const classe =
    "inline-flex h-10 w-10 items-center justify-center rounded-full transition-shadow duration-fast hover:ring-2 hover:ring-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const rotulo = `Meu perfil — ${user.nome}`;

  if (!perfil) {
    return (
      <a href="/perfil" aria-label={rotulo} className={classe}>
        <AvatarUsuario nome={user.nome} fotoUrl={user.foto_url} tamanho="sm" />
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={() => perfil.abrir("conta")}
      aria-haspopup="dialog"
      data-tutorial="perfil"
      aria-label={rotulo}
      className={classe}
    >
      <AvatarUsuario nome={user.nome} fotoUrl={user.foto_url} tamanho="sm" />
    </button>
  );
}
