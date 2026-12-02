/**
 * Temas (skins) do sistema — SI-91.
 *
 * Um tema troca as superfícies (fundo, cartões, bordas, textos, barra
 * lateral), com versão clara e escura; claro/escuro continua sendo outra
 * escolha, a do sol e lua. As cores moram SÓ em `app/globals.css`
 * (`[data-skin="…"]`), que é o que o `contrast-check` mede — aqui fica a
 * lista, a ordem e o nome que a tela mostra.
 */
export const SKINS = [
  { id: "padrao", nome: "Padrão" },
  { id: "dusk", nome: "Dusk" },
  { id: "noir", nome: "Noir" },
  { id: "onyx", nome: "Onyx" },
  { id: "abyss", nome: "Abyss" },
  { id: "glacial", nome: "Glacial" },
  { id: "musgo", nome: "Musgo" },
  { id: "sakura", nome: "Sakura" },
  { id: "papel", nome: "Papel" },
  { id: "contraste", nome: "Alto contraste" },
] as const;

export type Skin = (typeof SKINS)[number]["id"];

export const SKIN_PADRAO: Skin = "padrao";

export function skinValido(v: unknown): v is Skin {
  return typeof v === "string" && SKINS.some((s) => s.id === v);
}

export const STORAGE_SKIN = "aprimora.skin";

/** Grava o tema no `<html>`: sem atributo é o Padrão (os tokens da base). */
export function aplicarSkin(root: HTMLElement, skin: Skin): void {
  if (skin === SKIN_PADRAO) delete root.dataset.skin;
  else root.dataset.skin = skin;
}
