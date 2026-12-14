import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Validação de Assinatura — Aprimora",
  description:
    "Verifique a autenticidade e a integridade de uma assinatura eletrônica.",
};

// Desde 2026-12-03 (fora de card, pedido do Heitor) cada tela de /validar
// desenha a própria moldura (`FundoDaCidade`): a foto do município e o
// cartão no centro, como o login. A barra de topo e a assinatura que viviam
// aqui repetiriam o que o cartão já mostra.
export default function ValidarLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
