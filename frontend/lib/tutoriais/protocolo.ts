import type { Tutorial } from "./tipos";

export const protocolo: Tutorial[] = [
  {
    rota: "/m/protocolo/painel",
    titulo: "Painel de controle",
    passos: [
      {
        alvo: "quadros",
        titulo: "A situação da sua unidade em números",
        texto:
          "Cada quadro conta um grupo de processos: os que estão na unidade, os que faltam receber, os recusados. Clique num quadro para ver a lista.",
      },
      {
        alvo: "acoes",
        titulo: "Deixe só o que você usa",
        texto: "Em “Configurar” você escolhe quais quadros aparecem e em que ordem. “Abrir processo” começa um novo.",
      },
    ],
  },
  {
    rota: "/m/protocolo/processos",
    titulo: "Processos",
    passos: [
      {
        alvo: "abas",
        titulo: "Cada aba é uma caixa de trabalho",
        texto:
          "Entrada tem o que outra unidade enviou e falta receber. Análise tem o que está com a sua unidade. Saída tem o que você enviou e o destino ainda não recebeu.",
      },
      {
        alvo: "filtros",
        titulo: "Ache um processo",
        texto: "Escreva o número, o interessado ou o assunto e busque. A busca vale para a caixa que está aberta.",
      },
      {
        alvo: "lista",
        titulo: "Clique na linha para abrir",
        texto:
          "As ações (receber, encaminhar, despachar) ficam dentro do processo. Prazo em amarelo está vencendo; em vermelho, já venceu.",
      },
    ],
  },
  {
    rota: "/m/protocolo/processos/novo",
    titulo: "Abrir processo",
    passos: [
      {
        titulo: "Preencha de cima para baixo",
        texto: "Diga quem pede, qual é o assunto e anexe os documentos. Campo com asterisco é obrigatório.",
      },
      {
        alvo: "roteiro",
        titulo: "Veja o que ainda falta",
        texto: "Este quadro acompanha o preenchimento. Clique numa etapa para ir até ela.",
      },
      {
        titulo: "Abra agora ou deixe para depois",
        texto:
          "No fim da página, “Abrir processo” gera o número, e isso não volta atrás. “Salvar como rascunho” guarda sem número, e só você vê.",
      },
    ],
  },
  {
    rota: "/m/protocolo/processos/[id]",
    titulo: "O processo",
    passos: [
      {
        alvo: "acoes-do-processo",
        titulo: "O que você pode fazer agora",
        texto:
          "Só os botões que valem agora ficam ativos. Se o processo acabou de chegar, receba ou recuse. Se já está com a sua unidade, registre um despacho, encaminhe ou arquive.",
      },
      {
        alvo: "abas",
        titulo: "O conteúdo está nestas abas",
        texto:
          "Em Movimentações você vê por onde o processo passou. Em Documentos você anexa arquivos e pede assinatura.",
      },
      {
        alvo: "acoes",
        titulo: "Situação, responsável e impressão",
        texto:
          "Aqui aparecem a situação e o prazo, e você define quem responde pelo processo. “PDF completo” junta tudo num arquivo só.",
      },
    ],
  },
  {
    rota: "/m/protocolo/avaliacoes",
    titulo: "Avaliações",
    passos: [
      {
        alvo: "abas",
        titulo: "O que pediram a você e o que você pediu",
        texto:
          "Uma aba tem os documentos que esperam a sua opinião; a outra, os pedidos que você fez. Avaliar não é assinar: é dizer se o documento está bom.",
      },
      {
        alvo: "lista",
        titulo: "Abra o pedido para responder",
        texto: "Clique na linha, leia o documento e registre a sua avaliação. Quem pediu é avisado.",
      },
    ],
  },
  {
    rota: "/m/protocolo/protocolo/balcao",
    titulo: "Balcão de protocolo",
    passos: [
      {
        alvo: "formulario",
        titulo: "Para quem chega com o papel na mão",
        texto:
          "Escolha o tipo de documento, quem está entregando, o assunto e a unidade que vai cuidar. Ao protocolar, o número sai na hora.",
      },
      {
        alvo: "recentes-e-atalhos",
        titulo: "Os últimos e os atalhos",
        texto:
          "Reabra ou reimprima aqui um protocolo recente. Com fila no balcão, use o teclado: Tab muda de campo e Ctrl + Enter protocola.",
      },
    ],
  },
  {
    rota: "/m/protocolo/relatorios",
    titulo: "Relatórios",
    passos: [
      {
        alvo: "relatorios-padrao",
        titulo: "Escolha pela pergunta",
        texto: "Cada cartão diz o que o relatório responde e quem costuma usar. Clique para abrir, filtrar e baixar.",
      },
      {
        alvo: "meus-relatorios",
        titulo: "Monte o seu",
        texto: "Se nenhum serve, use “Montar relatório”. O que você salvar fica aqui, e só você vê.",
      },
    ],
  },
  {
    rota: "/m/protocolo/relatorios/montar",
    titulo: "Montar relatório",
    passos: [
      {
        alvo: "parametros",
        titulo: "Diga o que quer ver",
        texto:
          "Escolha o período e os filtros, depois as colunas. Nada muda no resultado até você clicar em “Gerar relatório”.",
      },
      {
        alvo: "acoes",
        titulo: "Guarde para usar de novo",
        texto: "“Salvar relatório” guarda as suas escolhas em Meus relatórios.",
      },
    ],
  },
  {
    rota: "/m/protocolo/servicos",
    titulo: "Catálogo de serviços",
    passos: [
      {
        titulo: "O que o cidadão pode pedir pela internet",
        texto:
          "Cada serviço ativo desta lista aparece no portal do cidadão. O pedido feito lá vira um processo aqui.",
      },
      {
        alvo: "acoes",
        titulo: "Cadastre um serviço",
        texto:
          "Informe o nome e a descrição que o cidadão lê, a unidade que recebe o pedido e os documentos exigidos.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Tire do ar sem apagar",
        texto: "“Desativar” esconde o serviço do portal. Para voltar a mostrá-lo, use “Ativar”.",
      },
    ],
  },
  {
    rota: "/m/protocolo/templates-documento",
    titulo: "Modelos de documento",
    passos: [
      {
        titulo: "Textos prontos para não começar do zero",
        texto:
          "O modelo aparece para quem redige um documento no processo. Os campos automáticos, como o número do processo, são preenchidos pelo sistema.",
      },
      {
        alvo: "lista",
        titulo: "Aproveite um que já existe",
        texto: "“Clonar” cria uma cópia para você adaptar sem mexer no original.",
      },
    ],
  },
  {
    rota: "/m/protocolo/workflow",
    titulo: "Fluxos de trabalho",
    passos: [
      {
        titulo: "O caminho que um tipo de processo segue",
        texto:
          "Um fluxo define as etapas, o prazo de cada uma e a unidade responsável. Serve para o processo que anda sempre do mesmo jeito.",
      },
      {
        alvo: "acoes",
        titulo: "Desenhe o fluxo",
        texto: "Em “Novo workflow” você cria as etapas num diagrama e liga uma à outra.",
      },
    ],
  },
  {
    rota: "/m/protocolo/protocolo/ccd",
    titulo: "Classificação de documentos",
    passos: [
      {
        titulo: "O assunto de cada documento, organizado",
        texto:
          "As classes formam uma árvore, da mais geral para a mais específica. A classe do processo é o que define por quanto tempo ele é guardado.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Detalhe uma classe",
        texto: "“Subclasse” cria um nível abaixo da classe escolhida.",
      },
    ],
  },
  {
    rota: "/m/protocolo/protocolo/ttd",
    titulo: "Prazos de guarda",
    passos: [
      {
        titulo: "Por quanto tempo guardar",
        texto:
          "Cada regra diz quantos anos o documento fica à mão, quantos fica no arquivo e o que acontece no fim: eliminar ou guardar para sempre.",
      },
      {
        alvo: "acoes",
        titulo: "Uma regra para cada classe",
        texto:
          "Em “Nova regra”, escolha a classe de documento. Se uma espécie tiver prazo diferente, crie uma regra só para ela.",
      },
    ],
  },
  {
    rota: "/m/protocolo/protocolo/vencendo-prazo",
    titulo: "Prazos de guarda vencendo",
    passos: [
      {
        alvo: "filtros",
        titulo: "Escolha até quando olhar",
        texto:
          "A lista mostra os processos cujo tempo de arquivo termina no período escolhido. Use para planejar o que será eliminado ou guardado para sempre.",
      },
    ],
  },
];
