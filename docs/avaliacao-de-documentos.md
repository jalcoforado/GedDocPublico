# Avaliação de documentos do processo

> **Status:** vivo · **Autoridade sobre:** pedido de avaliação, decisão por documento (aprovar/devolver), reenvio do devolvido e o que fica travado enquanto há avaliação, inclusive a transição de workflow marcada "exige aprovação documental".
> **Última verificação:** 2026-11-28 (SI-75, RF-04 V4 — trava no fluxo).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.

Fonte de verdade executável: `backend/app/services/avaliacoes.py`,
`backend/app/routers/avaliacoes.py` e `backend/tests/test_avaliacao_documento.py`.
Migration `0148`. Depende das versões de documento: [versoes-de-documento](versoes-de-documento.md).

## O que é

Quem tramita o processo pede a um servidor do município que avalie um ou mais
documentos, com orientação e prazo opcionais. O avaliador **aprova** ou
**devolve** cada documento; devolver exige justificativa. **Avaliar não é
assinar**: nada disso toca a assinatura eletrônica.

A decisão aponta para a **versão exata** do documento (`anexo.id`). A aprovação
da versão 1 não vale para a versão 2.

## Rotas (`/api/v2`)

| Rota | Quem | O quê |
|---|---|---|
| `POST /processos/{id}/avaliacoes` | `processo`/`atualizar` | Pede: `id_avaliador`, `id_anexos`, `orientacao?`, `prazo?`. |
| `GET /processos/{id}/avaliadores?q=` | `processo`/`atualizar` | Quem pode avaliar ESTE processo (seletor do "Pedir avaliação"): a mesma regra do pedido, sem quem pergunta; até 20, busca por nome. |
| `GET /processos/{id}/avaliacoes` | `processo` ou `documento_avaliar` | Pedidos do processo, do mais novo ao mais antigo. |
| `GET /avaliacoes?papel=avaliador\|solicitante&situacao=pendente\|concluida` | idem | Caixas "Para avaliar" e "Avaliações solicitadas" (paginado; só os pedidos do próprio usuário). Filtros (SI-74): `numero`, `precisa_corrigir`, `prazo_vencido`, `criado_de`/`criado_ate`, `prazo_de`/`prazo_ate` (datas inclusivas). |
| `GET /avaliacoes/{pedido}` | idem | Um pedido. |
| `POST /avaliacoes/{pedido}/decisoes` | `documento_avaliar` **e** ser o avaliador designado | `{"decisoes": [{"id_item", "resultado", "justificativa?"}]}`, várias de uma vez. |
| `POST /avaliacoes/{pedido}/itens/{item}/reenviar` | `processo`/`atualizar` | Volta para avaliação a versão corrigida de um devolvido. |

Na lista de documentos do processo, cada anexo traz `avaliacao`: a situação
mais recente **daquela versão** (`aguardando`, `aprovado`, `devolvido` ou nulo).

## Regras

- **Quem pode avaliar:** servidor ativo do mesmo município com a transação
  `documento_avaliar`, com credencial de sigilo que alcance o processo. Não
  precisa ser da unidade do processo. Quem pede não pode ser o avaliador. Fora
  disso, 422.
- **Quem decide:** só o avaliador designado (403 para os demais, mesmo com a
  transação). Se ele perder a transação depois do pedido, também não decide.
- **O que se pode pedir:** a versão vigente de documento do próprio processo
  que aceitaria versão nova (não herdado de apensamento, não peça de despacho,
  processo não arquivado nem em rascunho). Um documento tem no máximo uma
  avaliação aguardando (409, garantido também por índice único).
- **Enquanto aguarda avaliação**, o documento não recebe versão nova (409).
- **Documento com avaliação registrada não pode ser excluído** (aguardando ou
  já decidida): excluir a correção "ressuscitaria" a versão devolvida, e excluir
  a aprovada apagaria o que o avaliador aprovou. Versão nova continua possível
  depois da decisão.
- **Reenvio:** devolvido → enviar a versão nova (rota de versões) → reenviar.
  O reenvio é um item novo no mesmo pedido, com a versão corrigida, ligado ao
  devolvido (`id_avaliacao_anterior`); o pedido volta a `pendente`. Cada
  devolvido é reenviado uma vez.
- **Pedido novo também conta como reenvio (SI-74):** se um pedido novo inclui
  a versão que corrige um devolvido ainda não reenviado (qualquer versão
  posterior da mesma cadeia), o item novo nasce ligado ao devolvido, mesmo em
  outro pedido. Sem isso o devolvido ficava "sem reenvio" para sempre: botão de
  reenviar na versão já aprovada e pendência fantasma para a trava do SI-75.
  A saída traz o outro pedido (`id_pedido_anterior`/`id_pedido_reenvio`) e o
  pedido traz `precisa_corrigir` (há devolvido que ainda não voltou).
- **Situação do pedido:** `pendente` enquanto houver documento aguardando;
  `concluida` quando todos foram decididos.
- **Sigilo:** toda rota confere o acesso ao processo antes de ler o pedido;
  sem acesso, ou de outra prefeitura, 404. As caixas filtram pela credencial
  atual do usuário.

## Avisos

In-app, com `link_url` para a tela do pedido, `/m/protocolo/avaliacoes/{pedido}` (SI-74; até o SI-73 ia para o processo):

| Tipo | Para quem | Quando |
|---|---|---|
| `avaliacao_solicitada` | avaliador | pedido criado |
| `avaliacao_decidida` | quem pediu | cada envio de decisões (um aviso por envio, não por documento) |
| `avaliacao_reenviada` | avaliador | reenvio de um devolvido |

O aviso sai depois do commit; se falhar, o ato continua valendo.

Trilha: `audit_log` com `processo.avaliacao_solicitada`, `processo.avaliacao_decidida`
e `processo.avaliacao_reenviada`.

## Trava no fluxo (SI-75)

Quem desenha o workflow marca a **transição** com "Exige aprovação documental"
(`exige_aprovacao_documental` no DSL, caixinha no editor; a seta ganha um 🔒
no diagrama). Regra em `workflow_engine.motivo_trava_documental`; teste em
`backend/tests/test_workflow_trava_documental.py`.

- Libera só quando o processo não tem documento **aguardando** avaliação nem
  **devolvido sem reenvio** (`avaliacoes.pendencias_do_processo`).
- Trava **só a transição marcada**; as outras saídas do estado seguem.
- Vale para **todos**, inclusive super-usuário: é regra do processo, não permissão.
- Na tela (`ProcessoWorkflowPanel`), a travada aparece **desabilitada**, com o
  motivo ("1 documento em avaliação e 2 devolvidos sem reenvio") e o link
  para a aba Documentos. O backend a devolve em `transicoes_disponiveis` com
  `bloqueada=true` e `motivo_bloqueio`; transicionar mesmo assim é **400**.
- **Eventos automáticos** (encaminhamento/recebimento): a travada não dispara,
  como uma condição falsa; o encaminhamento em si segue.
- **Modo strict:** o encaminhamento que só caberia na transição travada leva
  400 com o motivo, e `destinos-permitidos` não oferece o destino — o
  processo não escapa da trava pelo encaminhamento.
- As mesmas contagens ficam no contexto das condições como
  `avaliacoes_pendentes` e `documentos_devolvidos`.

**Sigilo nas rotas de workflow** (corrigido junto): `POST
/workflow-instances/{id}/transicao`, `GET /workflow-instances/{id}`, `POST
.../migrar` e `GET /processos/{id}/workflow` passam por
`assert_acesso_processo` (404); `GET /workflow-instances` esconde a instância
de processo fora da credencial e de rascunho alheio. Até aqui só filtravam o
tenant.

## Telas (SI-74)

- **Menu → Avaliações** (`/m/protocolo/avaliacoes`): UM item, com as abas
  "Para avaliar" (`papel=avaliador`) e "Avaliações solicitadas"
  (`papel=solicitante`), cada uma com o contador de pendentes. Visível com
  `processo` ou `documento_avaliar` (a mesma leitura do backend). Abre nas
  pendentes; filtros de situação, nº do processo, prazo vencido, datas do
  pedido e do prazo e, em "Avaliações solicitadas", "precisa corrigir" (que
  passa a situação para Todas: devolvido costuma estar em pedido concluído).
  Documentos em selos coloridos (amarelo aguardando, verde aprovado, vermelho
  devolvido) e selo vermelho "precisa corrigir" para quem pediu.
- **Devolvido sem versão nova** (aba Documentos): a linha diz o próximo passo
  e "Enviar nova versão" sai em destaque; o reenvio só aparece na versão
  corrigida.
- **Tela do pedido** (`/m/protocolo/avaliacoes/{id}`): orientação, prazo e os
  documentos. O avaliador designado marca Aprovar/Devolver (justificativa ao
  devolver) e envia tudo junto (um aviso). Quem tramita reenvia o devolvido
  que já tem versão nova, ou é levado à aba Documentos para corrigir.
- **Aba Documentos do processo**: botão "Pedir avaliação" (só os avaliáveis
  para marcar; avaliador pela rota de elegíveis), "Pedir avaliação" no ⋯ de
  cada linha (já marcado), selo aguardando/aprovado/devolvido por versão com
  link para o pedido, e "Reenviar para avaliação" à vista na versão que
  corrige um devolvido.

Regras de tela em `frontend/lib/avaliacoes.ts`; testes em
`frontend/components/__tests__/AvaliacaoDocumentos.test.tsx`.

## Fora deste card

- Cancelar um pedido.
- Desentranhar um documento em avaliação continua possível.
- A permissão do avaliador é conferida, no pedido, pelos grupos globais dele
  (sem a lotação da sessão); grupo vinculado só a uma lotação não conta ali.

## Indicadores (SI-81)

O Panorama e o PDF gerencial mostram a fila de hoje, as decisões do período e
os pedidos por avaliador; o relatório montado tem a coluna "Documentos
aguardando avaliação". As definições estão em
[relatorios-protocolo.md](relatorios-protocolo.md).
