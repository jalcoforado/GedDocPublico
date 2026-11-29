import { NIVEL_SIGILO_LABEL, type NivelSigiloMinimo } from "@/lib/api";

/**
 * SI-64 — opções do campo "Sigilo mínimo" nos cadastros de tipo de processo e
 * de assunto. Só Interno e Restrito: são os níveis que a abertura aceita
 * (reservado e acima pedem TCI e ficam em "Classificar sigilo"). Em branco
 * (o "—" do select) = sem mínimo.
 */
export const OPCOES_SIGILO_MINIMO: { value: NivelSigiloMinimo; label: string }[] = [
  { value: "interno", label: `${NIVEL_SIGILO_LABEL.interno} — todo servidor vê, não é público` },
  { value: "restrito", label: `${NIVEL_SIGILO_LABEL.restrito} — só quem tem vínculo com o processo` },
];
