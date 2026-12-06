"use client";

import { AbrirPerfilNaAba } from "@/components/perfil/AbrirPerfilNaAba";

/** SI-92 — Meu perfil é um modal; a rota só o abre (ver `AbrirPerfilNaAba`). */
export default function PerfilPage() {
  return <AbrirPerfilNaAba aba="conta" />;
}
