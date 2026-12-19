import type { Tutorial } from "./tipos";

export const frota: Tutorial[] = [
  {
    rota: "/m/frota/solicitacoes",
    titulo: "Solicitações de veículo",
    passos: [
      {
        alvo: "acoes",
        titulo: "Peça um veículo",
        texto: "Em “Nova solicitação”, informe o destino, o motivo, o período e se precisa de motorista.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Do pedido à volta",
        texto:
          "Os botões acompanham a etapa: aprovar, escolher o veículo e o motorista, registrar a saída e registrar o retorno.",
      },
      {
        titulo: "Anote a quilometragem",
        texto:
          "Ela é pedida na saída e no retorno. A do retorno passa a ser a do veículo, que volta a ficar disponível.",
      },
    ],
  },
  {
    rota: "/m/frota/veiculos",
    titulo: "Veículos",
    passos: [
      {
        alvo: "acoes",
        titulo: "Cadastre o veículo",
        texto: "Só a placa é obrigatória. O resto pode ser completado depois.",
      },
      {
        alvo: "lista",
        titulo: "A situação diz se ele pode sair",
        texto: "Só veículo “disponível” pode ser escolhido para uma viagem. Em uso ou em manutenção, não.",
      },
    ],
  },
  {
    rota: "/m/frota/manutencoes",
    titulo: "Manutenções",
    passos: [
      {
        alvo: "acoes",
        titulo: "Registre a manutenção",
        texto: "Escolha o veículo e diga se é preventiva (de rotina) ou corretiva (um conserto).",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Inicie e conclua",
        texto: "Não esqueça de concluir: é isso que devolve o veículo para a lista de disponíveis.",
      },
    ],
  },
];
