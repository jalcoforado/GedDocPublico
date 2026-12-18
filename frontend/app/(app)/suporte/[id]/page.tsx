"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { Carregando } from "@/components/ui/carregando";

/**
 * `/suporte/<id>` é o endereço que o sino grava (`notificacao.link_url` é
 * registro permanente) e o "copiar link" do chamado. A conversa mora numa
 * gaveta sobre a lista (`ChamadoDrawer`), então esta rota só a abre.
 */
export default function ChamadoPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    const n = Number(id);
    router.replace(Number.isInteger(n) && n > 0 ? `/suporte?chamado=${n}` : "/suporte");
  }, [id, router]);
  return <Carregando className="py-12 text-center text-sm text-foreground-muted" />;
}
