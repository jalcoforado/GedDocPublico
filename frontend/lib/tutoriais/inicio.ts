import type { Tutorial } from "./tipos";

/** O primeiro é o tutorial inicial (`TUTORIAL_INICIAL`). */
export const inicio: Tutorial[] = [
  {
    rota: "/home",
    titulo: "Primeiros passos",
    passos: [
      {
        titulo: "Bem-vindo ao Aprimora",
        texto:
          "Em menos de um minuto você vê onde fica cada coisa. Pode pular agora e rever quando quiser.",
      },
      {
        alvo: "menu",
        titulo: "O menu leva a todas as telas",
        texto:
          "As telas ficam agrupadas por área, como Atendimento e Financeiro. Você vê só as áreas que o seu perfil alcança.",
      },
      {
        alvo: "pendencias",
        titulo: "Comece o dia por aqui",
        texto:
          "Este é o resumo do que espera por você em cada área. Clique num número para abrir a lista correspondente.",
      },
      {
        alvo: "busca",
        titulo: "Procure sem passar pelo menu",
        texto:
          "Clique aqui, ou aperte Ctrl + K, e escreva o número do processo, o nome de uma pessoa ou o de uma tela.",
      },
      {
        alvo: "unidade",
        titulo: "A unidade em que você está",
        texto:
          "As listas de processos mostram o trabalho desta unidade. Se você atua em mais de uma, troque por aqui.",
      },
      {
        alvo: "avisos",
        titulo: "Os avisos chegam no sino",
        texto: "O número mostra quantos avisos você ainda não leu. Clique num aviso para ir direto ao assunto.",
      },
      {
        alvo: "perfil",
        titulo: "Para rever este tutorial",
        texto:
          "Abra o seu perfil e, em Conta, escolha “Rever o tutorial inicial”. Nas telas de trabalho, o botão “Como usar esta tela” explica aquela tela.",
      },
    ],
  },
  {
    rota: "/para-assinar",
    titulo: "Para assinar",
    passos: [
      {
        titulo: "Documentos que esperam a sua assinatura",
        texto:
          "Quando alguém pede a sua assinatura, o documento aparece aqui, em qualquer unidade que o processo esteja. A assinatura é sua, não da unidade.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Leia antes e assine com a sua senha",
        texto:
          "“Visualizar” abre o documento. “Assinar” pede a senha com que você entra no sistema. Se não concordar, use “Recusar” e escreva o motivo: quem pediu é avisado.",
      },
    ],
  },
];
