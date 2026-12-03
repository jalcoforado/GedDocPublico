"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { type AbaPerfil, usePerfilModal } from "@/components/perfil/PerfilModal";
import { Carregando } from "@/components/ui/carregando";

/**
 * O que as rotas antigas de perfil viraram (SI-92): abrem o modal na aba
 * certa e trocam o endereço pelo Início, que fica por trás do modal. Existem
 * para não quebrar favorito nem link de e-mail que aponte para elas.
 */
export function AbrirPerfilNaAba({ aba }: { aba: AbaPerfil }) {
  const perfil = usePerfilModal();
  const router = useRouter();
  useEffect(() => {
    perfil?.abrir(aba);
    router.replace("/home");
  }, [perfil, aba, router]);
  return <Carregando className="text-foreground-muted" />;
}
