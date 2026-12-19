export interface Passo {
  /** Nome do `data-tutorial` a acender. Sem ele, o balão fica no centro. */
  alvo?: string;
  titulo: string;
  texto: string;
}

export interface Tutorial {
  /** Caminho da tela, como a pasta em `app/(app)`: `/m/protocolo/processos/[id]`. */
  rota: string;
  titulo: string;
  passos: Passo[];
}
