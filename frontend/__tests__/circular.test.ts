/** SI-97 (RF-07) — atalhos do organograma e eventos da circular. */
import { describe, expect, it } from "vitest";

import type { CircularDestino, UnidadeDestinoOpcao } from "@/lib/api";
import { comDescendentes, eventosDeCircular, gruposPorTipo, soDisponiveis } from "@/lib/circular";

function u(id: number, over: Partial<UnidadeDestinoOpcao> = {}): UnidadeDestinoOpcao {
  return {
    id, nome: `U${id}`, sigla: null, id_unidade_pai: null, id_tipo: null, tipo: null,
    indisponivel: null, ...over,
  };
}

const ORG = [
  u(1, { id_tipo: 7, tipo: "Secretaria" }),
  u(2, { id_tipo: 7, tipo: "Secretaria" }),
  u(3, { id_unidade_pai: 1, id_tipo: 8, tipo: "Setor" }),
  u(4, { id_unidade_pai: 3, id_tipo: 8, tipo: "Setor" }),
  u(5, { id_tipo: 7, tipo: "Secretaria", indisponivel: "O processo está nesta unidade." }),
];

describe("atalhos do organograma", () => {
  it("agrupa por tipo, só com as disponíveis", () => {
    expect(gruposPorTipo(ORG)).toEqual([
      { id: 7, tipo: "Secretaria", ids: [1, 2] },
      { id: 8, tipo: "Setor", ids: [3, 4] },
    ]);
  });

  it("marca a unidade e toda a descendência, tolerando ciclo", () => {
    expect(comDescendentes(ORG, 1).sort()).toEqual([1, 3, 4]);
    const ciclo = [u(1, { id_unidade_pai: 2 }), u(2, { id_unidade_pai: 1 })];
    expect(comDescendentes(ciclo, 1).sort()).toEqual([1, 2]);
  });

  it("lista salva só marca o que ainda pode receber", () => {
    expect(soDisponiveis(ORG, [1, 5, 99])).toEqual([1]);
  });
});

function d(over: Partial<CircularDestino>): CircularDestino {
  return {
    id: 1, id_unidade: 1, unidade: "Saúde", ativo: true, id_usuario_enviou: 9,
    nome_enviou: "Dono", enviado_em: "2026-12-14T09:00:00", ciencia_em: null,
    id_usuario_ciencia: null, nome_ciencia: null, id_processo_resposta: null,
    numero_resposta: null, respondido_em: null, removido_em: null, nome_removeu: null,
    ...over,
  };
}

describe("eventosDeCircular", () => {
  it("ciência antes da resposta: dois eventos; responder direto: só a resposta", () => {
    const painel = {
      total: 3, com_ciencia: 2, com_resposta: 2, minhas_pendentes: [], minhas_unidades: [],
      destinos: [
        d({ id: 1, ciencia_em: "2026-12-14T10:00:00", nome_ciencia: "Ana",
            id_processo_resposta: 50, numero_resposta: "50/2026",
            respondido_em: "2026-12-14T11:00:00" }),
        d({ id: 2, unidade: "Obras", ciencia_em: "2026-12-14T12:00:00.5", nome_ciencia: "Bia",
            id_processo_resposta: 51, numero_resposta: "51/2026",
            respondido_em: "2026-12-14T12:00:00" }),
        d({ id: 3, unidade: "Educação" }),
      ],
    };
    const ev = eventosDeCircular(painel);
    expect(ev.map((e) => e.chave)).toEqual([
      "circular-1-ciencia", "circular-1-resposta", "circular-2-resposta",
    ]);
    expect(ev[1]).toMatchObject({ tipo: "resposta", por: null, numeroResposta: "50/2026" });
    expect(ev[2]).toMatchObject({ unidade: "Obras", por: "Bia", idResposta: 51 });
    expect(eventosDeCircular(undefined)).toEqual([]);
  });
});
