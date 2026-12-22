import type { Tutorial } from "./tipos";

export const administracao: Tutorial[] = [
  {
    rota: "/m/administracao/usuarios",
    titulo: "Usuários",
    passos: [
      {
        alvo: "acoes",
        titulo: "Dê acesso a uma pessoa",
        texto:
          "Informe o nome, o e-mail e a unidade em que ela trabalha. É nessa unidade que ela recebe os processos.",
      },
      {
        titulo: "O grupo define o que ela pode fazer",
        texto: "Sem grupo, a pessoa entra mas quase não vê telas. Escolha pelo menos um ao cadastrar.",
      },
      {
        titulo: "Quando alguém sair",
        texto: "Edite o usuário e desmarque “Usuário ativo”. Ele não entra mais, e o histórico fica guardado.",
      },
    ],
  },
  {
    rota: "/m/administracao/grupos",
    titulo: "Grupos e permissões",
    passos: [
      {
        titulo: "Permissão é do grupo, não da pessoa",
        texto: "Crie um grupo para cada função, como Protocolo ou Tesouraria, e depois coloque as pessoas nele.",
      },
      {
        alvo: "acoes-da-linha",
        titulo: "Marque o que o grupo pode fazer",
        texto: "Em “Permissões” você diz, área por área, se o grupo pode incluir, alterar e excluir.",
      },
    ],
  },
  {
    rota: "/m/administracao/unidades-trabalho",
    titulo: "Unidades de trabalho",
    passos: [
      {
        titulo: "Os lugares por onde o processo passa",
        texto:
          "Cada secretaria ou setor é uma unidade. É para uma unidade que se encaminha um processo, e é nela que as pessoas são lotadas.",
      },
      {
        alvo: "acoes",
        titulo: "Cadastre uma unidade",
        texto: "Informe o nome e de quem ela depende. Para ver o desenho completo, abra o Organograma.",
      },
    ],
  },
  {
    rota: "/m/administracao/organograma",
    titulo: "Organograma",
    passos: [
      {
        alvo: "filtros",
        titulo: "Escolha como ver",
        texto:
          "Alterne entre lista e diagrama ou busque uma unidade. Os últimos botões colorem as unidades pelo volume de trabalho.",
      },
      {
        titulo: "Mude a estrutura arrastando",
        texto: "Arraste uma unidade para cima de outra para que passe a depender dela. Dá para desfazer logo depois.",
      },
    ],
  },
  {
    rota: "/m/administracao/configuracoes",
    titulo: "Configurações",
    passos: [
      {
        alvo: "checklist",
        titulo: "Por onde começar",
        texto: "Esta lista mostra o que já foi configurado e o que falta para a prefeitura usar o sistema.",
      },
      {
        titulo: "Os dados da prefeitura",
        texto:
          "Mais abaixo ficam o nome, o logo e os contatos. Eles aparecem no portal do cidadão e nos documentos, então confira antes de salvar.",
      },
    ],
  },
  {
    rota: "/m/administracao/auditoria",
    titulo: "Auditoria",
    passos: [
      {
        titulo: "Quem fez o quê, e quando",
        texto: "As ações feitas no sistema ficam registradas aqui. Ninguém consegue editar nem apagar.",
      },
      {
        alvo: "filtros",
        titulo: "Procure um registro",
        texto: "Filtre pela ação, pelo tipo de registro ou pelo período e clique em aplicar.",
      },
    ],
  },
];
