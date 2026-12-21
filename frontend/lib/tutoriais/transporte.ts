import type { Tutorial } from "./tipos";

export const transporte: Tutorial[] = [
  {
    rota: "/m/transporte/permissionarios",
    titulo: "Permissionários",
    passos: [
      {
        alvo: "acoes",
        titulo: "Comece pela pessoa",
        texto:
          "Cadastre aqui quem opera táxi, mototáxi ou transporte escolar. Depois cadastre o veículo e emita o alvará.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Suspender não apaga",
        texto: "O cadastro suspenso continua guardado e pode ser reativado.",
      },
    ],
  },
  {
    rota: "/m/transporte/alvaras",
    titulo: "Alvarás",
    passos: [
      {
        alvo: "acoes",
        titulo: "Emita um alvará",
        texto:
          "Escolha o titular, o serviço e a validade. O titular já precisa estar cadastrado. O alvará passa a valer assim que é emitido.",
      },
      {
        alvo: "filtros",
        titulo: "Ache um alvará",
        texto: "Busque pelo número ou escolha o titular. A situação de cada um aparece na lista.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Renove depois do vencimento",
        texto: "“Renovar” só é aceito para alvará vencido e cria um novo, ligado ao anterior.",
      },
    ],
  },
  {
    rota: "/m/transporte/recadastramento",
    titulo: "Recadastramento",
    passos: [
      {
        titulo: "Chame todos para confirmar os dados",
        texto:
          "Um ciclo é uma campanha, com começo e fim. Nele você convoca os permissionários e as empresas e atende cada um.",
      },
      {
        alvo: "acoes",
        titulo: "Crie o ciclo",
        texto:
          "Em “Novo ciclo”, defina o período e como dividir os prazos. Ele nasce como rascunho; abra quando estiver pronto.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Depois, os convocados",
        texto: "Em “Convocados” você gera as convocações e acompanha quem já compareceu.",
      },
    ],
  },
  {
    rota: "/m/transporte/recadastramento/[id]",
    titulo: "Convocados do ciclo",
    passos: [
      {
        titulo: "Gere as convocações",
        texto:
          "“Gerar convocações” chama todos os que estão ativos. Pode repetir: quem foi cadastrado depois entra, e ninguém fica em dobro.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Atenda quem comparecer",
        texto:
          "Em “Atender”, confira os documentos um a um e decida. Para aprovar, todos os itens exigidos precisam estar conferidos.",
      },
    ],
  },
  {
    rota: "/m/transporte/ocorrencias",
    titulo: "Ocorrências",
    passos: [
      {
        titulo: "Fiscalização e denúncias",
        texto:
          "Aqui chegam as irregularidades vistas pela fiscalização e as denúncias feitas pelo cidadão no portal.",
      },
      {
        alvo: "lista",
        titulo: "Abra para apurar",
        texto:
          "Dentro da ocorrência você inicia a apuração, anota o andamento e conclui se ela é procedente ou não.",
      },
    ],
  },
  {
    rota: "/m/transporte/pontos",
    titulo: "Pontos de parada",
    passos: [
      {
        alvo: "acoes",
        titulo: "Cadastre o ponto",
        texto: "Informe onde ele fica e quantas vagas tem.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Depois, ocupe as vagas",
        texto: "Em “Vagas” você diz quem ocupa cada uma.",
      },
    ],
  },
  {
    rota: "/m/transporte/linhas",
    titulo: "Linhas",
    passos: [
      {
        alvo: "acoes",
        titulo: "Cadastre a linha",
        texto: "Crie a linha com os dados básicos. O trajeto vem depois.",
      },
      {
        alvo: "lista",
        titulo: "Abra para completar",
        texto: "Clique na linha para montar o trajeto, as paradas e os horários.",
      },
    ],
  },
];
