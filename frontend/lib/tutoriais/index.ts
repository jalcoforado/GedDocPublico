import { administracao } from "./administracao";
import { frota } from "./frota";
import { inicio } from "./inicio";
import { pagamentos } from "./pagamentos";
import { protocolo } from "./protocolo";
import { transporte } from "./transporte";
import type { Tutorial } from "./tipos";

export type { Passo, Tutorial } from "./tipos";

/*
 * Os textos do tutorial guiado (SI-112). Para dar tutorial a uma tela: um item
 * no arquivo do módulo, com a rota e os passos, e `data-tutorial="nome"` no
 * pedaço que o passo acende (cabeçalho, filtro, aba, tabela e ações da linha
 * já vêm marcados dos componentes de `components/ui`).
 *
 * Como escrever: até quatro passos (o inicial é a exceção), uma ou duas frases cada, na ordem em
 * que a pessoa trabalha, dizendo o que fazer e o que acontece depois. Cadastro
 * simples (uma lista e "Novo") não precisa.
 */
export const TUTORIAIS: Tutorial[] = [
  ...inicio,
  ...protocolo,
  ...pagamentos,
  ...frota,
  ...transporte,
  ...administracao,
];

/** O que abre sozinho na primeira entrada. */
export const TUTORIAL_INICIAL = inicio[0];

/** A rota exata vence a com `[id]`: `/processos/novo` não é um processo. */
export function tutorialDaRota(pathname: string): Tutorial | null {
  return (
    TUTORIAIS.find((t) => t.rota === pathname) ??
    TUTORIAIS.find(
      (t) => t.rota.includes("[") && new RegExp(`^${t.rota.replace(/\[\w+\]/g, "\\d+")}$`).test(pathname),
    ) ??
    null
  );
}
