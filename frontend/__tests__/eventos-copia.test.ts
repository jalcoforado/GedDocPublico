/**
 * SI-96 — eventos de cópia intercalados na timeline do processo: só o papel
 * "copia" gera evento; retirada só quando a linha foi fechada; ordem do mais
 * recente para o mais antigo.
 */
import { describe, expect, it } from "vitest";

import type { Corresponsavel } from "@/lib/api";
import { eventosDeCopia, intercalarPorData } from "@/lib/eventos-copia";

function linha(over: Partial<Corresponsavel>): Corresponsavel {
  return {
    id: 1,
    papel: "copia",
    tipo_alvo: "unidade",
    id_usuario: null,
    id_unidade: 5,
    nome: "Obras",
    unidade: null,
    ativo: true,
    id_usuario_adicionou: 1,
    nome_adicionou: "Dono",
    adicionado_em: "2026-12-13T10:00:00",
    id_usuario_removeu: null,
    nome_removeu: null,
    removido_em: null,
    ...over,
  };
}

describe("eventosDeCopia", () => {
  it("cópia ativa gera 'enviada'; removida gera também 'retirada'; corresponsável não gera", () => {
    const ev = eventosDeCopia([
      linha({}),
      linha({ id: 2, nome: "Saúde", ativo: false, removido_em: "2026-12-13T12:00:00",
              id_usuario_removeu: 3, nome_removeu: "Ana" }),
      linha({ id: 3, papel: "corresponsavel", tipo_alvo: "pessoa", id_usuario: 9, id_unidade: null }),
    ]);
    expect(ev.map((e) => [e.alvo, e.tipo, e.por])).toEqual([
      ["Obras", "enviada", "Dono"],
      ["Saúde", "enviada", "Dono"],
      ["Saúde", "retirada", "Ana"],
    ]);
  });

  it("intercala com as movimentações do mais recente para o mais antigo", () => {
    const movs = [
      { id: 10, data: "2026-12-13T11:00:00" },
      { id: 11, data: "2026-12-13T09:00:00" },
    ];
    const ev = eventosDeCopia([linha({ removido_em: "2026-12-13T12:00:00", ativo: false })]);
    const ordem = intercalarPorData(movs, (m) => m.data, ev, (e) => e.em).map((x) =>
      x.tipo === "a" ? `mov-${x.item.id}` : x.item.tipo,
    );
    expect(ordem).toEqual(["retirada", "mov-10", "enviada", "mov-11"]);
  });
});
