# Corresponsáveis pelo processo (RF-09)

> **Status:** vivo · **Autoridade sobre:** quem pode ser corresponsável de um processo, quem adiciona e remove, o que isso muda no filtro "Meus" e no sigilo restrito.
> **Última verificação:** 2026-11-29 (SI-76).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.

Fonte de verdade executável: `backend/app/services/corresponsaveis.py`,
`backend/tests/test_corresponsaveis.py`. Migration `0150`
(`aprimora_py.processo_corresponsavel`, com RLS).

## O que é

O processo continua com **um** responsável (`processo.id_usuario_responsavel`,
cabeçalho do detalhe). Corresponsável é quem **acompanha junto**. Ser
corresponsável:

- faz o processo aparecer no filtro **"Meus"** da pessoa
  (`EscopoProcesso.meus` = responsável **ou** corresponsável ativo);
- conta como **vínculo** do sigilo restrito ([sigilo-restrito](sigilo-restrito.md));
- **não** dá poder de encaminhar, arquivar nem nada mais. Nenhuma regra de ação
  olha esta tabela; quem só tem leitura continua levando 403 ao tramitar.

O painel da unidade ("atribuídos a mim") continua contando só o responsável.

## Regras (decisões de 2026-11-29)

| Pergunta | Regra |
|---|---|
| Quem pode ser? | Servidor **ativo do mesmo município** (tenant), de qualquer unidade. A FK de `utils.usuario` não confere município: o service filtra. O responsável atual não entra (já é dele). |
| E o sigilo? | No **restrito**, qualquer servidor serve: ser corresponsável dá o vínculo. Nos outros níveis, a credencial da pessoa tem de alcançar o do processo (senão ela veria no "Meus" e levaria 404). O seletor só oferece quem passa. |
| Quem adiciona e remove? | Quem pode atribuir responsável: `processo:atualizar` + acesso ao processo. O próprio corresponsável pode **sair** só com leitura. |
| Rascunho? | Não tem corresponsáveis (rascunho é só de quem o criou, SI-16). |
| Histórico | Remover **não apaga**: a linha guarda quem adicionou/quando e quem removeu/quando. Readicionar cria linha nova. Tudo vai também para `audit_log` (`processo.corresponsavel_adicionado` / `_removido`). |
| Aviso | Quem é adicionado recebe notificação no sino (`corresponsavel_adicionado`, sem e-mail; desligável nas preferências). |

## Rotas

Todas passam pelo guard de sigilo antes de resolver qualquer coisa (404 para
quem não vê o processo).

- `GET /processos/{id}/corresponsaveis`: atuais e histórico.
- `GET /processos/{id}/corresponsaveis/candidatos?q=`: seletor (`processo:atualizar`).
- `POST /processos/{id}/corresponsaveis` `{id_usuario}`: 201; 422 fora do município ou sem credencial; 409 duplicado ou rascunho.
- `DELETE /processos/{id}/corresponsaveis/{id_usuario}`: 403 se for outra pessoa e faltar `processo:atualizar`.

Tela: card "Corresponsáveis" na aba Visão do detalhe do processo
(`frontend/components/CorresponsaveisProcesso.tsx`).

Relatório montado (SI-81): coluna "Corresponsáveis" (os ativos) e filtro "com
corresponsável" — ver [relatorios-protocolo.md](relatorios-protocolo.md).
