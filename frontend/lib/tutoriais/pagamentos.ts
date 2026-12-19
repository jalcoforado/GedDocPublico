import type { Tutorial } from "./tipos";

export const pagamentos: Tutorial[] = [
  {
    rota: "/m/pagamentos",
    titulo: "Visão geral da Despesa",
    passos: [
      {
        alvo: "etapas",
        titulo: "Onde estão as despesas",
        texto:
          "Cada número é uma etapa do caminho, da solicitação ao pagamento. Clique numa etapa para ver as despesas que estão nela.",
      },
      {
        alvo: "na-sua-mesa",
        titulo: "O que depende de você",
        texto: "Aqui ficam só as despesas paradas numa etapa sua. Se estiver vazio, não há nada esperando por você.",
      },
      {
        alvo: "abas",
        titulo: "Para ver os gráficos",
        texto: "A aba Indicadores mostra o caixa e os gastos por secretaria, fornecedor e tipo de despesa.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/dashboard",
    titulo: "Indicadores financeiros",
    passos: [
      {
        alvo: "acoes",
        titulo: "Escolha a secretaria e o período",
        texto: "A secretaria vale para a página toda. O período muda só os gráficos, que começam no mês mais antigo escolhido.",
      },
      {
        titulo: "Clique nos gráficos",
        texto:
          "Uma barra ou um valor abre os pagamentos que formam aquele número. Assim você confere de onde ele veio.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/previsao",
    titulo: "Previsão financeira",
    passos: [
      {
        titulo: "Só o que vai sair",
        texto:
          "A conta parte do dinheiro em caixa hoje e desconta o que vence. Repasses e arrecadação ainda por vir não entram.",
      },
      {
        alvo: "quadros",
        titulo: "Comece pelas vencidas",
        texto:
          "“Vencidas em aberto” mostra o que já passou da data e ainda não foi pago. Resolva isso antes de olhar os próximos meses.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes",
    titulo: "Solicitações",
    passos: [
      {
        alvo: "acoes",
        titulo: "Toda despesa começa aqui",
        texto:
          "Em “Nova solicitação” a unidade informa o fornecedor, o valor e as parcelas. Depois ela passa pelo gestor, pela validação e pela autoridade.",
      },
      {
        alvo: "abas",
        titulo: "As filas de quem decide",
        texto: "Cada aba é uma etapa da aprovação. Abra a sua para ver o que espera a sua decisão.",
      },
      {
        alvo: "lista",
        titulo: "Acompanhe cada uma",
        texto: "A situação mostra com quem a despesa está. Clique na linha para ver os detalhes e agir.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes/novo",
    titulo: "Nova solicitação",
    passos: [
      {
        titulo: "Tenha os documentos à mão",
        texto: "Você vai informar o fornecedor, o valor, as parcelas e a origem do recurso. Campo com asterisco é obrigatório.",
      },
      {
        alvo: "roteiro",
        titulo: "Veja o que ainda falta",
        texto: "Este quadro acompanha o preenchimento. Clique numa etapa para ir até ela.",
      },
      {
        titulo: "Salvar ainda não é enviar",
        texto:
          "A solicitação fica como rascunho, e você pode corrigir. Ela só segue para o gestor quando você a envia.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes/[id]",
    titulo: "A solicitação",
    passos: [
      {
        alvo: "progresso",
        titulo: "Em que ponto ela está",
        texto: "A linha mostra as etapas já concluídas e a etapa em que a despesa está agora.",
      },
      {
        alvo: "proxima-acao",
        titulo: "O que fazer agora",
        texto:
          "Se a etapa é sua, os botões aparecem aqui. Se não é, o texto diz de quem a despesa depende. Ao pedir ajuste, escreva o que a unidade precisa corrigir.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes/gestor",
    titulo: "Fila do gestor",
    passos: [
      {
        titulo: "Esta despesa faz sentido para a pasta?",
        texto:
          "É essa a decisão do gestor. Autorizar manda para a validação, pedir ajuste devolve para a unidade e rejeitar encerra.",
      },
      {
        alvo: "lista",
        titulo: "Abra para decidir",
        texto: "Clique em “Analisar”. Os botões ficam dentro da solicitação, no quadro “Próxima ação”.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes/validacao",
    titulo: "Fila de validação",
    passos: [
      {
        titulo: "A documentação está certa?",
        texto:
          "A validação confere os documentos fiscais e contábeis. Aqui não se rejeita: ou valida, ou devolve para a unidade corrigir.",
      },
      {
        alvo: "lista",
        titulo: "Confira item a item",
        texto:
          "Abra a solicitação e marque os itens do checklist. Só dá para validar com todos os obrigatórios conferidos.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/solicitacoes/autoridade",
    titulo: "Fila da autoridade",
    passos: [
      {
        titulo: "A decisão final sobre a despesa",
        texto:
          "Autorizar gera a ordem de pagamento. Também dá para pedir ajuste ou não aprovar, e nesse caso a solicitação é encerrada.",
      },
      {
        alvo: "lista",
        titulo: "Abra para decidir",
        texto:
          "Ao autorizar, você escolhe a conta de onde o dinheiro sai. O valor precisa caber no limite cadastrado para você.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/autorizacao",
    titulo: "Autorizações",
    passos: [
      {
        alvo: "abas",
        titulo: "São duas decisões diferentes",
        texto:
          "“Autorizar despesa” gera a ordem de pagamento. “Liberar pagamento” manda a parcela para a tesouraria pagar. Uma vem depois da outra.",
      },
      {
        titulo: "Marque e confirme",
        texto:
          "Marque as caixas do que quer autorizar ou liberar. O botão aparece com o total, e o sistema pede confirmação antes de gravar.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/tesouraria",
    titulo: "Tesouraria",
    passos: [
      {
        alvo: "conta-pagadora",
        titulo: "Primeiro, a conta",
        texto: "Escolha de qual conta o dinheiro vai sair. As parcelas liberadas para ela aparecem logo abaixo.",
      },
      {
        titulo: "Junte as parcelas num lote",
        texto: "Marque as parcelas que vão ser pagas juntas e crie o lote. É ele que segue para o banco.",
      },
      {
        alvo: "abas",
        titulo: "Acompanhe até o banco responder",
        texto:
          "Na aba Lotes, registre para cada parcela se o banco pagou ou se falhou. A que falhou volta a ficar liberada.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/conciliacao",
    titulo: "Conciliação",
    passos: [
      {
        alvo: "acoes",
        titulo: "Traga o extrato do banco",
        texto: "Baixe o extrato no site do banco em formato CSV e envie em “Importar extrato”.",
      },
      {
        alvo: "lista",
        titulo: "Case cada linha com um pagamento",
        texto:
          "O sistema sugere os pares. “Exata” tem o mesmo valor e a mesma data. “Provável” tem o mesmo valor, mas até 3 dias de diferença: confira antes.",
      },
      {
        titulo: "Sobrou alguma linha?",
        texto: "Use “Conciliar manualmente” e escolha o pagamento. Se errar, “Desfazer” volta atrás.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/fila",
    titulo: "Ordem cronológica",
    passos: [
      {
        titulo: "Quem deve ser pago primeiro",
        texto:
          "A lei manda pagar na ordem de chegada. Cada combinação de unidade, fonte, categoria e ano tem a sua própria fila.",
      },
      {
        alvo: "filtros",
        titulo: "Encontre a fila",
        texto: "Escolha a fonte de recursos e a unidade para ver só a fila que interessa.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/caixa",
    titulo: "Caixa",
    passos: [
      {
        alvo: "lista",
        titulo: "O saldo de cada conta",
        texto: "Clique numa conta para ver o extrato dela e a parte do saldo que está bloqueada.",
      },
      {
        alvo: "acoes",
        titulo: "O que você lança à mão",
        texto:
          "Registre aqui entradas e saídas avulsas. Pagamentos e estornos entram sozinhos: não lance de novo.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/cadastros/alcadas",
    titulo: "Limites de aprovação",
    passos: [
      {
        titulo: "Até quanto cada pessoa pode autorizar",
        texto: "Sem um limite cadastrado aqui, a pessoa não consegue autorizar despesa nenhuma.",
      },
      {
        alvo: "acoes",
        titulo: "Cadastre um limite",
        texto:
          "Escolha a pessoa e o valor máximo. Deixe a natureza em branco para o limite valer para qualquer tipo de despesa.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/contabil",
    titulo: "Exportação contábil",
    passos: [
      {
        alvo: "acoes",
        titulo: "Gere o lote até uma data",
        texto:
          "O lote leva os eventos da despesa, do empenho ao pagamento, para o sistema contábil. O que já foi exportado não se repete.",
      },
      {
        alvo: "lista",
        titulo: "Baixe o arquivo",
        texto: "Clique em “CSV” na linha do lote e importe o arquivo no sistema contábil.",
      },
    ],
  },
  {
    rota: "/m/pagamentos/excecoes",
    titulo: "Exceções",
    passos: [
      {
        titulo: "O que fugiu do padrão",
        texto:
          "O sistema confere os pagamentos por um conjunto de regras e mostra o que precisa de atenção. Estar aqui não quer dizer que houve erro, e sim que alguém deve conferir.",
      },
      {
        alvo: "lista",
        titulo: "Comece pela severidade alta",
        texto: "A severidade mostra o que conferir primeiro. A lista é uma foto do momento em que você abriu a tela.",
      },
    ],
  },
];
