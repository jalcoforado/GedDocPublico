# Quem acompanha o processo: corresponsáveis (RF-09) e cópias (RF-08)

> **Status:** vivo · **Autoridade sobre:** quem pode acompanhar um processo (corresponsável ou em cópia, pessoa ou unidade), quem adiciona, troca o papel e remove, o que isso muda no filtro "Meus", no selo "Em cópia" e no sigilo restrito.
> **Última verificação:** 2026-12-13 (SI-96).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.

Fonte de verdade executável: `backend/app/services/corresponsaveis.py`,
`backend/tests/test_corresponsaveis.py`, `backend/tests/test_copia_processo.py`.
Migrations `0150` (`aprimora_py.processo_corresponsavel`, com RLS) e `0164`
(papel + alvo unidade).

## O que é

O processo continua com **um** responsável (`processo.id_usuario_responsavel`,
cabeçalho do detalhe). Os demais **acompanham**, cada um com um **papel**, no
estilo "compartilhar" do Google (escolhe-se quem e com que papel):

| Papel | Alvo | O que muda |
|---|---|---|
| **Corresponsável** (SI-76) | só pessoa | o processo aparece no filtro **"Meus"** dela (`EscopoProcesso.meus` = responsável **ou** corresponsável ativo) |
| **Em cópia** (SI-96) | pessoa **ou** unidade | só acompanha: vê o processo, é avisado e ele aparece com o selo **"Em cópia"** na lista e no detalhe de quem está em cópia (a pessoa, ou quem é lotado na unidade). Sem caixa própria e fora do "Meus". |

Os dois papéis:

- contam como **vínculo** do sigilo restrito ([sigilo-restrito](sigilo-restrito.md)):
  a pessoa, ou todas as lotações (principal e secundárias) na unidade em cópia;
- **não** dão poder de encaminhar, despachar, arquivar nem nada mais. Nenhuma
  regra de ação olha esta tabela; o despacho, por exemplo, continua exigindo
  lotação na unidade onde o processo está.

O painel da unidade ("atribuídos a mim") e o relatório montado (coluna e
filtro "Corresponsáveis") contam só o papel corresponsável.

## Regras

Decisões de 2026-11-29 (SI-76) e 2026-12-13 (SI-96).

| Pergunta | Regra |
|---|---|
| Quem pode ser? | Servidor **ativo** ou unidade **não excluída** do **mesmo município** (tenant). As FKs não conferem município: o service filtra (422 fora dele). O responsável atual não entra (já é dele); a unidade onde o processo está não entra em cópia (já está lá). |
| E o sigilo? | No **restrito**, qualquer servidor/unidade serve: acompanhar dá o vínculo. Nos outros níveis, a credencial da **pessoa** tem de alcançar o do processo (senão ela veria e levaria 404); numa **unidade**, cada lotado vê conforme a própria credencial, e quem não alcança não recebe aviso. O seletor só oferece quem passa. |
| Uma linha por alvo | Uma linha **ativa** por pessoa e por unidade em cada processo (índices únicos parciais). Pessoa que já acompanha leva 409 com a dica de trocar o papel. |
| Trocar o papel | Só pessoa (corresponsável ⇄ em cópia). Fecha a linha atual e abre outra: o histórico mostra quem trocou e quando. Unidade só pode ficar em cópia. |
| Quem adiciona, troca e remove? | Quem pode atribuir responsável: `processo:atualizar` + acesso ao processo. Só com leitura, a própria pessoa pode **sair**, e quem é lotado na unidade em cópia pode **tirar a unidade** da cópia — menos no **ofício circular** (SI-97), em que a unidade dá ciência e só quem pode editar a tira ([oficio-circular](oficio-circular.md)). |
| Rascunho? | Ninguém acompanha rascunho (é só de quem o criou, SI-16). |
| Histórico | Remover **não apaga**: a linha guarda quem adicionou/quando e quem removeu/quando. Readicionar cria linha nova. Tudo vai também para `audit_log` (`processo.corresponsavel_adicionado` / `_removido`, `processo.copia_adicionada` / `_removida`, `processo.acompanhante_papel_alterado`). |
| Aviso | No sino, sem e-mail, desligável nas preferências: `corresponsavel_adicionado` para o corresponsável; `copia_recebida` para a pessoa em cópia ou para os servidores ativos lotados na unidade em cópia (quem adiciona a si mesmo não se avisa). |
| Movimentação | Os eventos "Cópia enviada / retirada" aparecem na aba **Movimentações** do servidor, intercalados por data, lidos deste histórico (`frontend/lib/eventos-copia.ts`). **Não** gravam linha em `protocolos.movimentacao`: ela alimenta permanência, dashboard, relatórios de tramitação, organograma e a timeline do cidadão, e uma cópia no meio de um trânsito viraria "tempo de análise". |

## Rotas

Todas passam pelo guard de sigilo antes de resolver qualquer coisa (404 para
quem não vê o processo).

- `GET /processos/{id}/corresponsaveis`: atuais e histórico, com `papel` e `tipo_alvo`.
- `GET /processos/{id}/corresponsaveis/candidatos?q=&tipo=pessoa|unidade`: seletor (`processo:atualizar`).
- `POST /processos/{id}/corresponsaveis` `{id_usuario | id_unidade, papel}`: 201; sem `papel` = corresponsável (contrato do SI-76); 422 fora do município, sem credencial ou unidade como corresponsável; 409 duplicado ou rascunho.
- `PATCH /processos/{id}/corresponsaveis/linha/{linha}` `{papel}`: troca o papel (`processo:atualizar`).
- `DELETE /processos/{id}/corresponsaveis/linha/{linha}`: remove pessoa ou unidade; 403 sem `processo:atualizar`, salvo a própria pessoa ou lotado na unidade.
- `DELETE /processos/{id}/corresponsaveis/{id_usuario}`: rota do SI-76 (pessoa), mantida.
- `POST /processos/{id}/encaminhamentos` aceita `ids_unidades_copia` ("Com cópia para"): as unidades são conferidas **antes** de tramitar (422 fora do município, nada é enviado) e postas em cópia **depois** do envio; o destino e quem já está em cópia são pulados.

Tela: card **"Quem acompanha"** na aba Visão do detalhe do processo
(`frontend/components/CorresponsaveisProcesso.tsx`), campo "Com cópia para" no
diálogo Encaminhar (`frontend/components/AcoesProcesso.tsx`) e selo
`frontend/components/protocolo/SeloEmCopia.tsx`.

Relatório montado (SI-81): coluna "Corresponsáveis" (os ativos) e filtro "com
corresponsável" — ver [relatorios-protocolo.md](relatorios-protocolo.md).
