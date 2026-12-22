import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  AvisoDocumentosPendentes,
  nomesObrigatorios,
  regrasDoAssunto,
} from "@/components/protocolo/DocumentosExigidos";
import type { AssuntoTipoAnexo } from "@/lib/api";

// SI-65 — documento obrigatório do assunto: aviso, não barreira.

const tipos = [
  { id: 1, tipo_anexo: "RG" },
  { id: 2, tipo_anexo: "Comprovante de residência" },
  { id: 3, tipo_anexo: "Foto" },
  { id: 4, tipo_anexo: "CNH" },
];

function regra(p: Partial<AssuntoTipoAnexo>): AssuntoTipoAnexo {
  return {
    id: Math.floor(Math.random() * 1e6),
    id_assunto: null,
    id_tipo_processo: null,
    id_tipo_anexo: 1,
    obrigatorio: true,
    opcional: false,
    ...p,
  };
}

const assunto = { id: 10, id_tipo_processo: 7 };

describe("regras de documento do assunto", () => {
  const regras = [
    regra({ id_assunto: 10, id_tipo_anexo: 1 }),
    regra({ id_assunto: 10, id_tipo_anexo: 3, obrigatorio: false, opcional: true }),
    // Do tipo de processo inteiro: vale para o assunto também.
    regra({ id_tipo_processo: 7, id_tipo_anexo: 4 }),
    // Repetido pelo tipo: conta uma vez só.
    regra({ id_tipo_processo: 7, id_tipo_anexo: 1 }),
    // De outro assunto e de outro tipo: não valem.
    regra({ id_assunto: 11, id_tipo_anexo: 2 }),
    regra({ id_tipo_processo: 8, id_tipo_anexo: 2 }),
  ];

  it("separa as regras do assunto das herdadas do tipo", () => {
    const { doAssunto, doTipo } = regrasDoAssunto(regras, assunto);
    expect(doAssunto.map((r) => r.id_tipo_anexo)).toEqual([1, 3]);
    expect(doTipo.map((r) => r.id_tipo_anexo)).toEqual([4, 1]);
  });

  it("lista só os obrigatórios, sem repetir, em ordem alfabética", () => {
    expect(nomesObrigatorios(regras, assunto, tipos)).toEqual(["CNH", "RG"]);
  });

  it("sem assunto escolhido não lista nada", () => {
    expect(nomesObrigatorios(regras, undefined, tipos)).toEqual([]);
  });
});

describe("AvisoDocumentosPendentes", () => {
  it("não aparece quando nada falta", () => {
    const { container } = render(<AvisoDocumentosPendentes pendentes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lista o que falta e leva à aba Documentos", () => {
    const ir = vi.fn();
    render(
      <AvisoDocumentosPendentes
        pendentes={[
          { id_tipo_anexo: 2, tipo_anexo: "Comprovante de residência" },
          { id_tipo_anexo: 1, tipo_anexo: "RG" },
        ]}
        onIrParaDocumentos={ir}
      />,
    );
    expect(screen.getByText("Faltam 2 documentos obrigatórios")).toBeInTheDocument();
    expect(screen.getByText("RG")).toBeInTheDocument();
    expect(screen.getByText("Comprovante de residência")).toBeInTheDocument();
    screen.getByRole("button", { name: "Ir para Documentos" }).click();
    expect(ir).toHaveBeenCalledOnce();
  });
});
