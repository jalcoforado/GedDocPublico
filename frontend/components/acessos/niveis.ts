/**
 * Regras de tela de "Usuários e acessos" que não dependem de React.
 *
 * O servidor é a autoridade (aplica as dependências, preserva o
 * personalizado, recusa o que não pode): aqui só se calcula o que a tela
 * MOSTRA antes de salvar, com as mesmas regras de
 * `backend/app/services/acessos_catalogo.py`.
 */
import type { AreaAcesso, NivelAcesso, PessoaAcesso, SituacaoPessoa } from "@/lib/api";

export const ORDEM_NIVEL: Record<NivelAcesso, number> = {
  sem_acesso: 0,
  consultar: 1,
  operar: 2,
  total: 3,
  // Não é comparável com os outros; para "tem algum acesso?" conta como ver.
  personalizado: 1,
};

export interface OpcaoNivel {
  valor: NivelAcesso;
  rotulo: string;
  dica: string;
}

const OPCOES: Record<NivelAcesso, OpcaoNivel> = {
  sem_acesso: { valor: "sem_acesso", rotulo: "Sem acesso", dica: "Não vê esta área." },
  consultar: { valor: "consultar", rotulo: "Consultar", dica: "Vê, mas não muda nada." },
  operar: { valor: "operar", rotulo: "Operar", dica: "Vê, cria e altera." },
  total: { valor: "total", rotulo: "Total", dica: "Vê, cria, altera e exclui." },
  personalizado: {
    valor: "personalizado",
    rotulo: "Personalizado",
    dica: "Combinação antiga de permissões, mantida até você escolher um nível.",
  },
};

/** Opções que a área oferece. O "personalizado" só aparece para quem já o tem. */
export function opcoesDaArea(area: AreaAcesso, atual: NivelAcesso): OpcaoNivel[] {
  const base: NivelAcesso[] =
    area.tipo === "niveis"
      ? ["sem_acesso", "consultar", "operar", "total"]
      : area.tipo === "consulta"
        ? ["sem_acesso", "consultar"]
        : ["sem_acesso", "total"];
  const opcoes = base.map((n) => OPCOES[n]);
  if (atual === "personalizado") opcoes.push(OPCOES.personalizado);
  if (area.tipo === "poder") {
    // Poder é sim/não: "Total" seria um nome estranho para "pode desarquivar".
    return opcoes.map((o) =>
      o.valor === "total"
        ? { ...o, rotulo: "Pode", dica: "Liberado para este perfil." }
        : o.valor === "sem_acesso"
          ? { ...o, rotulo: "Não pode", dica: "Bloqueado para este perfil." }
          : o,
    );
  }
  return opcoes;
}

export function rotuloNivel(n: NivelAcesso): string {
  return OPCOES[n].rotulo;
}

/**
 * Áreas que ganham Consultar por causa de outra (dependência), com o nome de
 * quem as puxa. Só vale onde o nível escolhido é "Sem acesso": o servidor só
 * SOBE para Consultar, nunca rebaixa.
 */
export function incluidasPorDependencia(
  areas: AreaAcesso[],
  acessos: Record<string, NivelAcesso>,
): Record<string, string> {
  const porChave = new Map(areas.map((a) => [a.chave, a]));
  const saida: Record<string, string> = {};
  for (const a of areas) {
    if (ORDEM_NIVEL[acessos[a.chave] ?? "sem_acesso"] === 0) continue;
    for (const dep of a.dependencias) {
      if (!porChave.has(dep)) continue;
      if ((acessos[dep] ?? "sem_acesso") !== "sem_acesso") continue;
      if (!(dep in saida)) saida[dep] = a.nome;
    }
  }
  return saida;
}

/** Áreas agrupadas por módulo, na ordem em que o catálogo as entrega. */
export function agruparPorModulo(areas: AreaAcesso[]): { modulo: string; nome: string; areas: AreaAcesso[] }[] {
  const grupos: { modulo: string; nome: string; areas: AreaAcesso[] }[] = [];
  for (const a of areas) {
    let g = grupos.find((x) => x.modulo === a.modulo);
    if (!g) {
      g = { modulo: a.modulo, nome: a.modulo_nome, areas: [] };
      grupos.push(g);
    }
    g.areas.push(a);
  }
  return grupos;
}

/** Cores oferecidas ao perfil. O servidor aceita qualquer `#RRGGBB`. */
export const CORES_PERFIL = [
  "#2563EB",
  "#0891B2",
  "#059669",
  "#65A30D",
  "#D97706",
  "#DC2626",
  "#DB2777",
  "#7C3AED",
  "#475569",
];

export const SITUACAO: Record<
  SituacaoPessoa,
  { rotulo: string; intent: "success" | "warning" | "danger" | "neutral"; dica: string }
> = {
  ativo: { rotulo: "Ativo", intent: "success", dica: "Pode entrar no sistema." },
  convite_pendente: {
    rotulo: "Convite pendente",
    intent: "warning",
    dica: "O convite foi enviado e ainda não foi aceito.",
  },
  convite_expirado: {
    rotulo: "Convite expirado",
    intent: "danger",
    dica: "O link do convite venceu. Reenvie o convite.",
  },
  inativo: {
    rotulo: "Inativo",
    intent: "neutral",
    dica: "Não consegue entrar. O cadastro e o histórico continuam guardados.",
  },
};

/** Perfil sem cor escolhida (os antigos) ganha uma fixa, derivada do id. */
export function corDoPerfil(p: { id: number; cor: string | null }): string {
  return p.cor ?? CORES_PERFIL[p.id % CORES_PERFIL.length];
}

export type FiltroContador = "todas" | "administradores" | "convites" | "nunca";

/** Os quatro contadores do topo e o filtro que cada um aplica. */
export function contar(pessoas: PessoaAcesso[]): Record<FiltroContador, number> {
  return {
    todas: pessoas.length,
    administradores: pessoas.filter((p) => p.administrador).length,
    convites: pessoas.filter((p) => p.situacao.startsWith("convite_")).length,
    nunca: pessoas.filter((p) => p.situacao === "ativo" && !p.ultimo_acesso_em).length,
  };
}

export function passaNoContador(p: PessoaAcesso, f: FiltroContador): boolean {
  if (f === "administradores") return p.administrador;
  if (f === "convites") return p.situacao.startsWith("convite_");
  if (f === "nunca") return p.situacao === "ativo" && !p.ultimo_acesso_em;
  return true;
}

/** Minúsculas e sem acento: "saude" acha "Saúde". */
export function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** "hoje, 14:05", "ontem", "há 5 dias", "12/03/2026", ou "Nunca". */
export function ultimoAcesso(iso: string | null, agora: Date = new Date()): string {
  if (!iso) return "Nunca";
  // O servidor grava UTC sem fuso; sem o "Z" o navegador leria como hora local.
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return "—";
  const inicio = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dias = Math.round((inicio(agora) - inicio(d)) / 86_400_000);
  if (dias <= 0)
    return `hoje, ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  if (dias === 1) return "ontem";
  if (dias < 30) return `há ${dias} dias`;
  return d.toLocaleDateString("pt-BR");
}
