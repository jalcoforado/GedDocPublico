# Sigilo restrito e nível mínimo por tipo/assunto

> **Status:** vivo · **Autoridade sobre:** o nível `restrito` (quem vê e por quê), o sigilo mínimo de tipo de processo e de assunto, o que a abertura aceita e o registro de acesso a processo restrito ou acima.
> **Última verificação:** 2026-11-29 (SI-64, que absorveu o SI-25).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.

Fonte de verdade executável: `backend/app/services/sigilo.py`,
`backend/tests/test_sigilo_restrito.py` e `backend/tests/test_guarda_sigilo_restrito.py`.
Migration `0149`.

## O problema que isto resolve

Até o SI-64, marcar "Sigiloso" na abertura de processo gravava o nível
`interno`, que **todo servidor** alcança (a credencial padrão é `interno`). A
tela prometia "apenas usuários autorizados poderão ver" e "o log marcará
acessos", e nenhuma das duas coisas acontecia. O Balcão tinha o mesmo defeito.
E tipo e assunto não carregavam sigilo: uma denúncia nascia ostensiva se o
servidor esquecesse de mudar.

## As decisões (SI-64, 2026-11-29)

| # | Pergunta | Resposta |
|---|---|---|
| 1 | A quem restringir? | A quem tem **vínculo** com o processo (ver abaixo). É o "restrito" do SEI. |
| 2 | Que nível é o "restrito"? | Um nível novo, `restrito`: dado pessoal (LAI art. 31). Sem TCI e sem prazo; guarda a **hipótese legal**. |
| 3 | Onde se configura? | No **tipo** e no **assunto**. Vale o do assunto; se ele não tiver, o do tipo. |
| 4 | Sugestão ou mínimo? | **Mínimo obrigatório.** A tela já vem marcada e o backend recusa nível abaixo. Subir é livre. |
| 5 | Classificar pela LAI na abertura? | Não. Reservado e acima continuam em "Classificar sigilo", com TCI. |
| 6 | Registrar quem acessou? | Sim, para restrito e acima. A tela para consultar esses registros **não** existe ainda. |

## Quem vê um processo restrito

A escada de graus continua valendo: quem tem credencial `restrito` ou acima
(`reservado`, `secreto`, `ultrassecreto`) vê, e o super-usuário também. Além
deles, vê quem tem **vínculo**:

- quem abriu o processo;
- o responsável atribuído;
- os corresponsáveis ativos (SI-76) e quem está em cópia: a pessoa, ou as lotações na unidade em cópia (SI-96), inclusive a unidade que recebeu um ofício circular (SI-97) — ver [corresponsaveis](corresponsaveis.md) e [oficio-circular](oficio-circular.md);
- quem tem lotação (principal **ou** secundária) na unidade dona, na unidade
  onde o processo está, ou numa unidade para onde ele foi enviado: recebido,
  ou ainda a caminho. Sem isso o destino não conseguiria recebê-lo. Envio
  cancelado ou recusado antes de ser recebido não conta.

Todas as lotações contam, e não só a ativa. Se contasse só a ativa, trocar de
setor no seletor esconderia o processo que a pessoa recebeu no outro setor.

A regra está em **dois lugares**, que não podem divergir:
`sigilo.filtro_visivel`, o predicado SQL das listagens (processos, caixas,
busca, relatórios, IA, workflow e avaliações), e `sigilo.assert_acesso_processo`,
o guard de um processo só. Os dois usam o mesmo `vinculo_sql`.
`test_guarda_sigilo_restrito.py` reprova quem voltar a filtrar com
`Processo.nivel_sigilo.in_(...)`, que não enxerga o vínculo.

`interno` **não mudou**: continua visível a todo servidor. O que restringia de
mentira passou a gravar `restrito`.

## O mínimo do tipo e do assunto

O campo é `nivel_sigilo_minimo` em `protocolos.tipo_processo` e
`protocolos.assunto`, e aceita `interno`, `restrito` ou vazio (sem mínimo). Ele
é editado nos cadastros de Tipos de processo e de Assuntos.

| Caminho de abertura | O que acontece abaixo do mínimo |
|---|---|
| Novo processo, Balcão, rascunho (`POST /processos`, `/protocolo/balcao`, `PUT /processos/{id}/rascunho`) | **400**: "Este assunto exige no mínimo o nível X." A tela já desabilita as opções de baixo e mostra o motivo. |
| Portal do cidadão (`/cidadao/...`) | O nível **sobe** até o mínimo. O cidadão não escolhe nível. |
| "Classificar sigilo" depois da abertura | **400**: o mínimo continua valendo. |

O catálogo sugerido (`seed_catalogo_protocolo`) marca como `restrito` o que o
JSON traz com `acesso_restrito_sugerido`. Na criação, sempre; no que já existe,
só se o mínimo estiver vazio. Ver [catalogo-protocolo](catalogo-protocolo.md).

## Hipótese legal

O restrito grava a hipótese legal em `processo.sigilo_fundamento_legal` (a
mesma coluna do fundamento do TCI). Se ninguém escrever outra, vale
"Informação pessoal (Lei nº 12.527/2011, art. 31)".

## Registro de acesso

`sigilo.registrar_acesso` grava na auditoria (`aprimora_py.audit_log`) quando
alguém **vê** conteúdo de processo restrito ou acima:

- `processo.acessado`: abriu o detalhe (`GET /processos/{id}`);
- `processo.anexo_acessado`: baixou ou abriu um documento. O registro fica em
  `anexos.get_anexo_path_autorizado`, por onde passa toda via que serve o
  arquivo.

Abaixo de restrito nada é gravado, porque registrar cada acesso a processo
ostensivo só faria barulho. Consequência para teste: quem abre processo
restrito ou acima num teste gera linha de auditoria, e ela segura o usuário
por FK no teardown. Apague `audit_log` do tenant antes de apagar os usuários.

## Limitações conhecidas

- **Não há tela para consultar os acessos.** Eles estão no `audit_log` (ação
  e id do processo); a consulta fica para um card próprio.
- **O avaliador de documento precisa ter vínculo.** No processo restrito, só
  pode ser designado avaliador quem já o vê (unidade por onde passou etc.). Ser
  designado não dá acesso.
- **Subassunto não herda do assunto pai.** Vale o do próprio assunto e, se ele
  não tiver, o do tipo.
- **Dashboard executivo** conta números agregados sem recorte de sigilo, como
  antes (card próprio, anterior a este).
- **Rebaixar a migration** transforma `restrito` em `reservado`, o nível antigo
  mais próximo que continua fechado. Virar `interno` abriria dado pessoal a
  todo servidor.
