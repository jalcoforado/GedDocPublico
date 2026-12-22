# Ofício circular (RF-07): um processo para várias unidades, com ciência

> **Status:** vivo · **Autoridade sobre:** como um processo é enviado de uma vez a várias unidades, quem dá ciência, como a unidade responde, a caixa "Ciência pendente" e as listas de unidades salvas.
> **Última verificação:** 2026-12-14 (SI-97).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.

Fonte de verdade executável: `backend/app/services/circular.py`,
`backend/tests/test_oficio_circular.py`. Migration `0165` (colunas em
`aprimora_py.processo_corresponsavel` + tabela `aprimora_py.lista_unidades`,
com RLS).

## O que é

Um mesmo documento (ofício, comunicado) vai de uma vez para várias unidades,
como as secretarias. Cada uma recebe, dá ciência e, se precisar, responde.
Quem enviou acompanha quem já deu ciência e quem respondeu.

## Por que é uma cópia, e não tramitação

O processo tem **um** lugar (`processo.id_local_atual`) e no máximo **um**
encaminhamento pendente (`acoes_processo.encaminhar`). Mandá-lo para N
unidades ao mesmo tempo quebraria a caixa, a permanência, o painel e os
relatórios de tramitação, que contam com isso.

Por isso a circular **estende a cópia do RF-08** ([corresponsaveis](corresponsaveis.md)):
cada destino é uma linha de quem acompanha, com papel `copia`, alvo
**unidade** e `circular = true`. O processo fica com quem enviou. Seguem
valendo, sem regra própria:

- **sigilo:** estar em cópia é vínculo do restrito; do reservado para cima vale a
  credencial de cada lotado ([sigilo-restrito](sigilo-restrito.md));
- **mesmo município:** unidade de outro município dá 422, e nenhuma linha é
  gravada (a validação vem antes de tudo);
- **aviso no sino** (`circular_recebida`) para os servidores ativos lotados que
  alcançam o processo;
- **sem linha em `protocolos.movimentacao`:** o envio, a ciência e a resposta
  aparecem na aba Movimentações a partir desta tabela, como a cópia.

## Regras

| Ato | Quem | Detalhe |
|---|---|---|
| **Enviar** (`POST /processos/{id}/circular`) | quem pode pôr em cópia (`processo:atualizar` + acesso) | Rascunho não envia (409). Pula a unidade onde o processo está e a que já recebeu; cópia simples vira circular (fecha a linha e abre outra). Se não sobrar nenhuma, 409. |
| **Dar ciência** (`POST /processos/{id}/circular/{linha}/ciencia`) | qualquer servidor lotado na unidade (principal ou secundária) | **Uma por unidade**, com quem e quando. Segunda ciência dá 409; quem não é lotado leva 403. |
| **Responder** (`POST /processos` com `id_circular_resposta`) | lotado na unidade | Abre um processo **novo**, que nasce na unidade da circular e fica ligado à linha dela (`id_processo_resposta`). Responder conta como ciência. **Uma resposta por unidade** (409). Quem não vê a circular leva 404. |
| **Tirar uma unidade** | só quem pode editar a lista | A unidade **não sai sozinha** de uma circular (403): ela dá ciência. |

A caixa **"Ciência pendente"** (`CaixaProcesso.ciencia`) é da lotação ativa
de quem consulta: circulares ativas para a unidade, ainda sem ciência. A
regra mora em `processos._predicado_caixa`, como as outras caixas, e não olha
o local nem o arquivamento.

## Escolha das unidades

- **Atalhos do organograma:** `GET /processos/{id}/circular/unidades` devolve
  todas as unidades do município, com pai e tipo. A tela monta "todas do tipo
  X" e "X e as abaixo dela". Não depende da permissão `unidadeTrabalho` (de
  administração), que o servidor comum não tem.
- **Listas salvas** (`/listas-unidades`): grupos do **próprio usuário**
  ("Salvar esta seleção como…"). A lista de outro usuário responde 404. Nome
  único por usuário, sem diferenciar maiúsculas de minúsculas. Unidade
  excluída some da lista na leitura, e a lista não é apagada por isso.
  Excluir uma lista apaga de verdade: é uma preferência pessoal, como o
  relatório salvo.
