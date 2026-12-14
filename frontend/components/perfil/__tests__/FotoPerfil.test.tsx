/**
 * SI-93 — foto de perfil: o avatar mostra a foto (e volta às iniciais se ela
 * não carregar); o arquivo é conferido antes do recorte (tipo e 5 MB); com
 * foto, "Trocar foto" e "Remover"; remover chama `atualizarFoto(null)`.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const atualizarFoto = vi.fn().mockResolvedValue(undefined);
let fotoUrl: string | null = null;

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { id: 7, nome: "Ana Souza", foto_url: fotoUrl }, atualizarFoto }),
}));
vi.mock("@/components/ui/toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { AvatarUsuario } from "@/components/perfil/AvatarUsuario";
import { erroDoArquivo, FotoPerfil } from "@/components/perfil/FotoPerfil";

beforeEach(() => {
  atualizarFoto.mockClear();
  fotoUrl = null;
});

const arquivo = (tipo: string, bytes = 10) => new File([new Uint8Array(bytes)], "f", { type: tipo });

describe("AvatarUsuario", () => {
  it("sem foto mostra as iniciais; com foto mostra a imagem", () => {
    const { container, rerender } = render(<AvatarUsuario nome="Ana Lúcia Ribeiro" />);
    expect(container.textContent).toBe("AR");
    expect(container.querySelector("img")).toBeNull();
    rerender(<AvatarUsuario nome="Ana Lúcia Ribeiro" fotoUrl="/api/v2/usuarios/7/foto?v=1" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/v2/usuarios/7/foto?v=1");
  });

  it("foto que não carrega volta às iniciais", () => {
    const { container } = render(<AvatarUsuario nome="Ana Souza" fotoUrl="/x.png" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("AS");
  });
});

describe("FotoPerfil", () => {
  it("confere o arquivo antes do recorte: tipo e tamanho", () => {
    expect(erroDoArquivo(arquivo("image/gif"))).toMatch(/JPG, PNG ou WebP/);
    expect(erroDoArquivo(arquivo("image/png", 5 * 1024 * 1024 + 1))).toMatch(/5 MB/);
    expect(erroDoArquivo(arquivo("image/webp"))).toBeNull();
  });

  it("arquivo recusado mostra o erro e não abre o recorte", () => {
    const { container } = render(<FotoPerfil />);
    const entrada = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(entrada, { target: { files: [arquivo("application/pdf")] } });
    expect(screen.getByRole("alert").textContent).toMatch(/JPG, PNG ou WebP/);
    expect(container.querySelector("canvas")).toBeNull();
    expect(atualizarFoto).not.toHaveBeenCalled();
  });

  it("sem foto oferece Enviar; com foto, Trocar e Remover — e Remover tira a foto", async () => {
    const { rerender } = render(<FotoPerfil />);
    expect(screen.getByRole("button", { name: /enviar foto/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remover" })).toBeNull();

    fotoUrl = "/api/v2/usuarios/7/foto?v=abc";
    rerender(<FotoPerfil />);
    expect(screen.getByRole("button", { name: /trocar foto/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remover" }));
    await waitFor(() => expect(atualizarFoto).toHaveBeenCalledWith(null));
  });
});
