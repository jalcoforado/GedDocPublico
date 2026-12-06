"use client";

import { AbrirPerfilNaAba } from "@/components/perfil/AbrirPerfilNaAba";

/**
 * SI-92 — as preferências de notificação viraram a aba Notificações do modal
 * Meu perfil (`components/perfil/PreferenciasNotificacoes.tsx`); a rota só o
 * abre, para os links de e-mail que apontam para cá continuarem valendo.
 */
export default function PreferenciasNotificacoesPage() {
  return <AbrirPerfilNaAba aba="notificacoes" />;
}
