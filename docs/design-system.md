# Design System — Aprimora v3 (Institucional Refinado)

> **Status:** vivo · **Autoridade sobre:** Tokens, componentes e padrões de UI.
> **Última verificação:** 2026-08-20 (último commit que tocou este arquivo).
> Índice: [docs/INDEX.md](INDEX.md) · precedência: código > `CLAUDE.md` > este doc.


Doc curto e vivo. Fonte de verdade executável: `frontend/app/globals.css` (tokens),
`frontend/tailwind.config.ts` (mapeamento para classes) e as guardas
(`design-check.mjs`, `contrast-check.mjs`, `tokens-mortos.test.ts`,
`z-index-camadas.test.ts`, `focus-visible-css.test.ts`). Se este doc divergir
do código, o código (e as guardas) vencem — e este arquivo deve ser corrigido.

## Arquitetura de tokens (3 camadas)

1. **Primitiva** — rampas HSL completas (`--laranja-*`, `--marinho-*`, `--neutral-*`,
   `--red/emerald/yellow/blue-*`) + escalas não-cor (`--radius-*`, `--shadow-*`,
   `--text-*`/`--leading-*`, `--z-*`). **Nunca usar primitivo direto em
   componente** — sempre via token semântico. Degraus de rampa sem consumidor
   são a única isenção da guarda de token morto: existem para as próximas fases
   escolherem sem inventar cor literal.
2. **Semântica** — nomes públicos estáveis (`--brand`, `--accent`, `--surface-1..3`,
   `--danger[-soft[-foreground]]` etc.). Dark mode **redefine** esses tokens
   (dessaturado, elevação tonal), nunca cria nomes novos.
3. **Componente** — `--button-*`, `--input-*`, `--card-*`, `--dialog-*`…
   Só referenciam tokens das camadas acima. Token de componente nasce **quando o
   componente o consome** (declarar "para depois" = token morto = guarda vermelha).

Escalas que **não** têm token próprio (o Tailwind é a fonte): espaçamento
(`p-4`, `gap-2`…), pesos (`font-medium`…), tracking (`tracking-tight`…).

## Paleta (semântica)

Identidade desde 2026-11-06: o laranja do logo Aprimora como marca e o
marinho do wordmark na lateral, sobre neutros frios. (Antes: verde-petróleo +
âmbar.)

| Papel | Light | Dark | Classe |
|---|---|---|---|
| Marca | laranja queimado `--laranja-600` (#C64410, texto branco 4.96:1) | `--laranja-400` (clareia; texto escuro) | `bg-brand`, `text-brand` |
| Acento | laranja vivo `--laranja-500` (#F66628) — CTA da lateral, item ativo; texto escuro | `--laranja-400` | `bg-accent` + `text-accent-foreground` |
| Assinatura do produto | laranja do logo `--assinatura` (só borda/detalhe) + `--assinatura-texto` (texto, AA) | texto clareia | `border-assinatura`, `text-assinatura-texto` — fixa, o tema do município não a sobrescreve; só no rodapé (login, telas internas, portal do cidadão, validação) e no admin de plataforma, via `components/AssinaturaAprimora.tsx` |
| Títulos de página | `--titulo` (= texto) e `--titulo-destaque` (= marca) | idem | `text-titulo` no `PageHeader`; `text-titulo-destaque` na trilha do módulo (`TrilhaDoModulo`). O município troca os dois por `cor_titulos`, e a fonte deles por `fonte_titulos` (lista fechada em `lib/tema-cores.ts::FONTES`) |
| Canvas | `--neutral-25` off-white frio | marinho profundo | `bg-background` |
| Superfícies | `--surface-1..3` (card → popover) | elevação tonal invertida | `bg-surface-1..3` (tailwind.config, aceita `/alpha`) |
| Status | `danger` / `success` / `warning` / `info`, cada um com par `-soft` | fundos `-soft` escurecem, texto clareia | `bg-danger-soft text-danger-soft-foreground` |
| Sidebar | marinho `--marinho-900` (#121C40) | `--marinho-950` | tokens `--sidebar-*` |

**Regra de contraste**: todo par `X`/`X-foreground` ≥ 4.5:1 (AA) nos dois temas
(primary é large-text, ≥ 3:1). `npm run contrast:check` valida os 26 pares;
par novo entra no script no mesmo PR.

**Cor literal é proibida** fora da allowlist: `npm run design:check` é um
ratchet — os offenders atuais estão congelados como baseline e **novos**
reprovam. Precisa de uma cor? Use token; não existe? Crie o token semântico
a partir de um degrau de rampa.

## Escalas

- **Tipografia**: `text-xs..3xl` mapeados a pares `--text-*`/`--leading-*`
  (12/16 → 32/40). Body é `text-base` (14/20). Numerais tabulares: `.tabular-nums`.
- **Radius**: `--radius-sm` badges/inputs internos · `md` buttons/inputs ·
  `lg` cards/dialog · `xl` modais · `2xl` heros · `full` badges pill.
- **Sombras**: `--shadow-xs..xl` (tom frio) + glows `--shadow-brand/accent`
  (com moderação). Dark usa sombras pretas mais fortes.
- **Motion**: `--duration-micro/fast/base/slow` (120–320ms) + `--ease-out`,
  `--ease-out-expo`. `prefers-reduced-motion` zera tudo globalmente.
- **Z-index**: escala semântica `--z-dropdown < sticky < fixed <
  modal-backdrop < modal < popover < tooltip < toast`. Valor cru (`z-[1000]`)
  em camada global reprova na guarda; empilhamento local isento declara razão
  em `z-index-camadas.test.ts`.

## Specs de estado (transversais)

- **Foco**: outline global 2px `--ring` + offset 2px, via `:focus-visible` —
  não deforma o controle nem empilha com `ring-*` de componente. Componente
  que usa `ring-*` próprio remove o outline (`focus-visible:outline-none`).
- **Hover**: nunca só cor de texto — sempre mudança de fundo ou borda.
- **Disabled**: `opacity-50` + `cursor-not-allowed`, sem mudar a cor base.
- **Density**: uma só, a confortável — `--density-*` é a régua de espaço
  (main, cards, linhas de tabela, inputs). O modo compacto saiu em 2026-11-06.

## Padrão de tela (desde 2026-11-10)

Toda tela interna segue o mesmo esqueleto. Quem abre uma tela nova copia
daqui; quem acha uma tela fora dele, conserta.

1. **Cabeçalho = `PageHeader`**, sempre com `icon` (o mesmo do menu/hub),
   `title` em português de gente e `description` de uma frase. Nada de `<h1>`
   solto, nem título laranja: o título é `text-titulo` (o laranja fica na
   trilha e nas ações). Botões da tela vão em `actions`.
2. **Ação de criar** = `Button` primário com `<Plus />` e o nome da coisa, no
   gênero certo: "Nova cidade", "Novo fornecedor" — nunca "Novo" seco.
   Cadastro feito com `CrudPage` passa `icon`, `description` e `novoLabel`.
3. **Ações da linha = `AcoesDaLinha`** (`components/ui/acoes-da-linha.tsx`):
   até 2 botões discretos à vista, o resto no ⋯ "Mais ações", a destrutiva
   (`perigo`) sempre por último e em `danger-outline` — vermelho cheio só no
   botão que CONFIRMA, dentro do diálogo. A coluna nunca quebra em duas linhas.
4. **Números = `KpiCard`** (rótulo, valor, ícone, `intent`). Sem caixa crua
   com número, sem número centralizado colorido, sem enfeite de bolinha.
5. **Filtros = `FilterBar`** acima da tabela, com "Limpar" quando há filtro.
6. **Vazio = `EmptyState`** com ícone, uma frase do que é e, se couber, a
   ação de criar. Texto solto ("Nenhum registro") não.
7. **Valores formatados**: dinheiro `R$ 1.234,56`, data `dd/mm/aaaa`,
   enum por rótulo ("Transporte escolar", não `transporte_escolar`).
8. **Status = `Badge`** com `intent` semântico (success/warning/danger/info/
   neutral). A mesma situação tem a mesma cor em todas as telas.
9. **Links dentro de tabela** (número do processo, placa) em `text-primary`
   com sublinhado no hover — não azul, não vermelho.
10. **Gráfico** pega cor de `lib/chart-theme.ts` (`SERIES`, `GRAFICO`), nunca
    hex. O tema escuro vem de graça.

## Padrão de formulário (desde 2026-11-10)

Formulário bom é o que a pessoa preenche sem precisar perguntar nada.

1. **Campo = `FormField`** (`components/ui/form-field.tsx`): rótulo, controle,
   dica e erro com a fiação ARIA pronta. Nada de `<Label>` + `<Input>` +
   `<p>` montados à mão.
2. **Rótulo curto e de gente** ("Valor total", não "Valor total (R$)"). A
   unidade vai no campo, com `CampoComUnidade` (`prefixo="R$"`,
   `sufixo="km"`). O placeholder é EXEMPLO ("Ex.: OF-123/2026"), nunca o
   rótulo repetido nem a instrução.
3. **Obrigatório = asterisco** (`required`). Num grupo de obrigatórios, o
   campo que não é ganha `opcional`. A dica diz o formato ou para que serve,
   numa linha.
4. **Erro só depois da tentativa**: ao sair do campo ou ao enviar, nunca ao
   abrir a tela. A mensagem diz como consertar ("Use o formato
   000.000.000-00"), não só que está errado. Ao enviar com erro: foco no
   primeiro inválido (`focarPrimeiroInvalido`) e, se forem vários, um resumo
   no topo com link para cada um.
5. **Uma coluna**, lida de cima para baixo. Duas (`GradeCampos`) só para
   pares que andam juntos: cidade + UF, início + fim, quantidade + unidade.
6. **Poucas opções à vista**: 2 a 4 opções → `EscolhaSegmentada` (todas
   nomeadas, com a consequência da escolha embaixo), não `<select>`. Lista
   longa ou que cresce → `Combobox` com busca. Ligar/desligar → caixa de marcar
   (`Checkbox` de `components/ui/checkbox`). A aparência mora num lugar só,
   `input[type="checkbox"]` em `app/globals.css` (SI-51): 16 px, borda
   `border-strong`, marcada em `primary` com ✓, meio-marcada com
   `indeterminate`, tema claro e escuro. Não estilize caixa na tela
   (`accent-*`, `h-5`, `rounded`…): mudou o padrão, muda no CSS central.
7. **Formulário longo = etapas**: `SectionCard` com `step` e `id`, na
   ordem em que a pessoa pensa (quem → o quê → detalhes). Com 3 etapas ou
   mais, `LayoutFormulario` + `RoteiroFormulario` ao lado: o que já está
   feito ✓ e o que falta, cada item levando ao campo.
8. **Ações em `BarraAcoesFormulario`** (fixa embaixo): Cancelar (ghost) →
   secundária ("Salvar como rascunho") → principal com o VERBO do
   formulário ("Abrir processo", "Criar solicitação"; "Salvar" só em
   edição). À esquerda, o status: o que falta (`resumoDoQueFalta`) ou
   "rascunho salvo".
9. **Botão principal nunca desabilitado por validação**: clicar é o que
   mostra o que falta. Desabilitado só enquanto envia (`loading`).
10. **Diálogo** para cadastro curto (≤ 8 campos, `CrudPage`); página
    própria para o resto. Título do diálogo diz o que se edita ("Editar
    cidade").

## Sinal de clique (desde 2026-12-19, SI-110)

Tudo que abre algo ao clique **diz isso na tela**, sem depender do mouse: o
cursor e o destaque ao passar não existem no toque e não são descobertos por
quem não clica por curiosidade. Um desenho só, em `components/ui/sinal-clique.tsx`:

| Onde | O que usar |
|---|---|
| Gráfico | `sinal={<SinalClique discreto>Clique nas barras para ver …</SinalClique>}` no `GraficoCard`/`QuadroGrafico` |
| Gráfico que recorta a própria tela | o mesmo, com `acao="filtrar"` |
| Cartão de número | automático com `aoAbrir`/`href`; `KpiCard` dentro de link usa `sinal="Ver detalhe"` |
| Linha de lista (link) | `<SetaClique />` no fim, com `group` no link |
| Linha de tabela | automático em `TRLink` e `TR onClickRow` |

O texto diz **o que acontece** ("ver as despesas", "filtrar o painel"). Onde o
clique não faz nada não há sinal, nem efeito de levantar ao passar o mouse.

Barra de gráfico que se clica leva `className="barra-clicavel"` no `<Bar>`, e
não `activeBar`: o destaque do recharts troca o elemento no meio do toque e o
clique não acontece no celular. `activeBar={BARRA_ATIVA}` fica para as outras.

## Drill-down (desde 2026-12-10, SI-84)

Número consolidado de cartão ou gráfico que a pessoa pode querer abrir
("R$ 206 mil para autorizar — 4 despesas") abre um **modal com os itens por
trás dele**, e cada item leva à própria tela. Um padrão só para todos os
módulos, em três camadas:

| Camada | Onde | O que decide |
|---|---|---|
| Genérica | `components/ui/drill-down.tsx` | A linha de raciocínio, o visual, teclado, conferência |
| Do módulo | `components/<modulo>/Drill<Coisa>.tsx` (ex.: `pagamentos/DrillDespesas.tsx`) | Colunas, indicadores, link do item |
| Da tela | a página | Qual número foi clicado: título, itens, número do cartão |

A **linha de raciocínio** é fixa, nesta ordem:

1. **Título** = o que é a lista ("Despesas a autorizar"), e a descrição diz de onde vêm os itens.
2. **Resumo** = o número clicado (`valorItem` somado) e a quantidade de itens.
3. **Conferência** = o número do cartão × o que a lista soma (`conferencia`).
   "Não confere" é defeito, não enfeite, e aparece em vermelho. O número do
   cartão vem da MESMA conta que o cartão usa, nunca do tamanho da lista que
   o modal recebeu (senão a lista confere com ela mesma).
4. **Indicadores** (opcional) = 2 a 4 números de contexto que o módulo escolhe
   (`indicadores`): urgentes, mais antigo, maior valor, acima do prazo.
5. **Corpo** = a tabela padrão (1ª coluna é o link do item, valor à direita,
   linha de Total) ou um corpo próprio (`corpo`): linha do tempo, mapa.
6. **Rodapé** = o caminho para a tela completa (`verTudo`), ações extras
   (`acoes`) e Fechar.

Personalizar é usar os encaixes, não copiar o componente: `indicadores`,
`antesDoCorpo` (filtro, abas), `corpo`, `acoes`, `aoAbrirItem` (o item abre um
drill mais fundo em vez de navegar), `semTotal` (lista que não soma) e
`formatarValor` (`FORMATOS_DRILL`: moeda, número, dias, km; o formato é o
mesmo em que o cartão mostrou o número). Arranjo que o `DrillDown` não prevê
monta-se com as peças exportadas (`DrillConferencia`, `DrillIndicadores`,
`DrillTabela`) dentro de um `Dialog`, mantendo a ordem acima.

O gatilho: `CartaoTendencia` com `aoAbrir`; num gráfico, o clique da barra ou
da fatia. Um modal só atende vários números da tela com `useDrillDown<P>()`:
cada número chama `drill.abrir(params)` e o modal lê `drill.pedido`. Itens que
dependem do backend chegam por `useQuery` com o mesmo filtro do número, e o
modal mostra o carregando, o vazio e o erro sozinho.

**Gráfico precisa de um gatilho de teclado.** A barra do recharts não recebe
foco: ponha os números do gráfico também numa lista de botões
(`aria-haspopup="dialog"`) que abre o mesmo drill — visível quando a lista já
informa algo (as contagens do "Despesas por etapa"), ou escondida até receber
foco (`sr-only focus-within:not-sr-only`) quando só repetiria o gráfico em
texto (envelhecimento, fluxo semanal). Na conferência, `origem: "o gráfico"`
troca a frase "Confere com o cartão".

Na Visão geral de Despesa todo número abre drill (SI-85): as três barras de
gráfico (`GET /pagamentos/panorama/etapas/{chave}`,
`/envelhecimento/{faixa}`, `/fluxo/{semana}/{entraram|autorizadas}`) e os
cinco cartões de etapa (itens que já vêm com a fila, sem fetch). Na coluna
"Autorizadas" a linha é o ATO de autorização, porque é ele que a coluna conta.

Na aba Indicadores também (`GET /pagamentos/dashboard/drill/*`, filtros em
`services/pagamentos_dashboard.py`, `filtro_*`): `KpiCard` com `aoAbrir` em todos os
cartões (Saldo total e Disponível abrem as contas ativas, `DrillContas`); barras do fluxo mensal; o
comprometido de cada conta. **Onde o clique já tem outro papel, o drill não o
toma**: nos gráficos de despesa paga o clique na barra recorta o painel, e o
drill entra pelo "Ver pagamentos" do cabeçalho e pelo "Pago no recorte". A
terceira visão do módulo é `DrillMovimentacoes` (uma linha por movimentação
de caixa; aporte não tem despesa, e `hrefItem` devolve `null` para ele).

**"Mesmo filtro" quer dizer o mesmo código, não um filtro parecido.** No
"Despesas por etapa" (SI-85) a contagem da barra e a rota dos itens
(`GET /pagamentos/panorama/etapas/{chave}`) leem o mesmo helper
(`_filtro_etapa_*` em `services/pagamentos_panorama.py`), e por isso o total
bate por construção. Reaproveitar uma rota de listagem com filtro "equivalente"
é como a conferência passa a dizer "Não confere".

**A linha é a coisa que o número conta.** Em Despesa há duas visões:
`DrillDespesas` (uma linha por despesa, até a autorização) e `DrillParcelas`
(uma linha por parcela, em liberar e pagar, porque é a parcela que o número
soma). As duas recebem um tipo mínimo de linha (`DespesaLinha`,
`ParcelaLinha`), não um tipo da API, para servirem à fila do usuário e ao
panorama do tenant sem conversão de campo.

### Filtro por secretaria no painel de Despesa (SI-95)

A Visão geral e os Indicadores de Despesa têm um seletor de secretaria
(`components/pagamentos/FiltroSecretaria.tsx`). "Secretaria" é a unidade de
origem da despesa (`Debito.id_unidade`), a mesma régua do gráfico "Despesa
por secretaria": por isso as duas abas batem. As opções vêm de
`GET /pagamentos/panorama/secretarias` (só unidades com despesa).

- **A secretaria mora na URL (`?unidade=ID`), não no estado da tela.** Assim
  ela segue na troca de aba (`NavVisaoFinanceiro` leva o parâmetro), sobrevive
  ao recarregar e o link filtrado pode ser compartilhado. Para trocar, use
  `window.history.replaceState` (o Next 15 o integra ao `useSearchParams`),
  não `router.replace`, que exige o app router montado.
- **O filtro entra no MESMO helper do número** (`da_unidade` em
  `services/pagamentos_panorama.py`, usado pelos `_filtro_*` do panorama e
  pelos `filtro_*` do dashboard), e `?unidade=` vai para o número e para o
  drill dele. Assim o total do modal continua batendo com o cartão filtrado.
- **O que é da conta bancária não se recorta**: Saldo, Disponível,
  Comprometido, as entradas do Fluxo de caixa e a Disponibilidade por conta.
  Alertas e maiores débitos também seguem consolidados. A tela **diz isso**
  quando o filtro está ativo. Um filtro que não se aplica a um número sem
  avisar é pior que não ter filtro.
- **Exceção (SI-107): as saídas do Fluxo de caixa** se recortam. Com
  secretaria, a barra de saídas (e o drill dela,
  `/dashboard/drill/fluxo/{mes}/SAIDA?unidade=`) traz só os pagamentos das
  despesas dela; saída sem despesa (ajuste) sai do recorte. O helper é o
  `filtro_fluxo` de `services/pagamentos_dashboard.py`.
- Nos Indicadores, o seletor e o clique na barra "Despesa por secretaria" são
  o mesmo recorte (`unidade`). Só ele recorta também os cartões de despesa;
  fornecedor, contrato, natureza e fonte recortam só os gráficos de despesa
  paga.

Os cartões de etapa da Visão geral mostram o volume em R$ ao lado da
quantidade ("R$ 206 mil · 4 processos"). A soma vem dos mesmos itens da fila
que a quantidade conta.

### Os 4 cards do topo da Visão geral de Despesa (SI-105)

No topo de `/m/pagamentos` ficam os quatro números que o prefeito olha
primeiro (`components/pagamentos/CardsDoTopo.tsx`, `CartaoTendencia` com
`grande` e `rotuloAcao="Ver detalhes"`): **Saldo nas contas**, **Autorizado
e não pago**, **Saldo não comprometido** e **Aguardando autorização**. A
informação veio do protótipo "Painel do prefeito" do Ramom; o desenho é o
nosso.

- **Uma consulta traz os números e as linhas** (`GET
  /pagamentos/panorama/topo`, `services/pagamentos_topo.py`). O total de cada
  card é a soma das linhas do seu detalhe, por isso o "Ver detalhes" confere
  por construção.
- **As réguas são as que já existem.** "Autorizado e não pago" é o
  Comprometido (parcelas em aberto de despesas autorizadas, nas contas
  ativas). "Saldo não comprometido" é o Disponível do Caixa (saldo −
  comprometido − bloqueado). O mesmo número não pode ter dois valores em
  telas diferentes.
- **O "passou do livre" é por fonte.** A despesa que aguarda autorização tem
  fonte, mas ainda não tem conta pagadora. O detalhe do card 3 agrupa as
  contas por fonte e põe ao lado quanto aguarda autorização nela, com um
  aviso quando passa.
- **Último extrato** = fim do período do extrato mais recente (ou o dia da
  importação, no dia de Brasília). Ao lado vai a **hora da importação**, a
  única que o arquivo tem, em hora de Brasília (`lib/datas.ts`); se a
  importação foi noutro dia, aparece "importado em dd/mm/aa às hh:mm".
  "Sem extrato" e mais de 7 dias aparecem destacados, assim como a
  autorização parada há mais de 7 dias.
- **A fonte é a primeira coluna** de todo detalhe em tabela, e a secretaria
  vem logo depois (cards 2 e 4); no card 3 a fonte
  já é o cabeçalho de cada grupo.
- **Secretaria** recorta os cards 2 e 4. Os cards 1 e 3 são da conta e ficam
  consolidados, e a tela avisa isso.
- **Card 4, "Aguardando autorização" (SI-106)**: urgentes primeiro, com a
  marca "urgente"; a marca **"acima do saldo não comprometido"** quando o
  valor da própria despesa (não a soma) passa do não comprometido da fonte
  dela, consolidado. Cada linha tem o botão **"Autorizar"**, que abre a
  despesa (é lá que se escolhe a conta pagadora e se autoriza), para quem
  quer decidir uma só. O detalhe termina no botão **"Abrir para autorizar"**,
  que leva à fila da autoridade (não autoriza ali) com a mesma secretaria
  (`?unidade=`). As quatro filas por etapa aceitam esse filtro e mostram o
  seletor de secretaria no cabeçalho.

### A ordem da Visão geral de Despesa (SI-107)

Pedido do Ramom (17/12): **4 cards → Despesas por etapa do processo → Fluxo
de caixa mensal → Disponibilidade por conta → (secretarias e credores,
SI-108) → espera e ritmo semanal → cartões de etapa, Pendências e Na sua
mesa**.

- **O fluxo de caixa e a disponibilidade vêm da aba Indicadores, que
  continua com eles.** O gráfico é um componente só nas duas telas
  (`components/pagamentos/FluxoCaixaMensal.tsx`), e a Visão geral usa a mesma
  consulta dos Indicadores no período padrão (12 meses, mesma chave de
  cache). Na Visão geral ele ganha a frase do mês corrente (entrou, saiu,
  saldo do mês), com os valores abrindo o drill.
- **A tabela "Caixa" saiu**: repetia os números da Disponibilidade por conta
  sem a fonte e o bloqueado, e exigia `pagamento_cadastro`. A Disponibilidade
  vem do endpoint de leitura dos Indicadores.
- **O encaixe entre os gráficos do panorama** é a prop `depoisDasEtapas` de
  `PanoramaVisaoGeral`. Toda saída do componente usa a mesma moldura
  `[topo, encaixe, resto]`: se o encaixe mudasse de posição entre
  "carregando" e "carregado", o React o remontaria e um drill aberto no fluxo
  fecharia sozinho.
- **O que ainda falta na ordem (item 4), cada um com card próprio**: entra
  no fragmento `depoisDasEtapas` de `app/(app)/m/pagamentos/page.tsx`, logo
  depois de `CaixaDaVisaoGeral` (o lugar está marcado com comentário), nesta
  ordem: **secretarias e credores (SI-108, já entrou: ver abaixo)** e **índices constitucionais
  (SI-114/SI-115, já entrou: ver abaixo)**. Ficam antes dos gráficos de
  espera e ritmo.
- Fora: a ordem cronológica de pagamento não entra no painel (ainda não foi
  implantada).

### Índices constitucionais na Visão geral de Despesa (SI-114/SI-115)

Pedido do Ramom (17/12), com a classificação que ele mandou em 21/12 ("Forma
de cálculo da aplicação mínima — Saúde/Educação"): **Saúde ≥ 15%** e
**Educação ≥ 25%** da receita de impostos e transferências. O FUNDEB 70%
ficou fora por decisão do PO. Componente
`components/pagamentos/IndicesConstitucionais.tsx`, serviço
`services/pagamentos_indices.py` (o catálogo de receitas mora lá), tela de
lançamento `/m/pagamentos/indices`.

- **Base = receitas lançadas à mão, pelo valor BRUTO.** O banco credita FPM,
  ICMS e IPVA já sem os 20% do Fundeb, então o extrato não serve: a
  tesouraria lança o mês a partir do demonstrativo da contabilidade.
- **Aplicado = despesa PAGA** (decisão do PO) com fonte marcada em Fontes de
  recursos › "Conta para o índice constitucional de". Na Educação, somam-se
  os 20% retidos para o Fundeb, que já contam.
- **Corte:** a despesa é contada até o fim do último mês com receita lançada,
  para não comparar gasto de dezembro com receita só até novembro. O card diz
  "calculado até".
- Sem receita lançada o card explica o que falta em vez de mostrar 0%; fonte
  não marcada vira aviso, porque o aplicado zerado seria lido como "nada foi
  gasto".
- É do município: não recorta por secretaria.

### Secretarias e maiores credores na Visão geral de Despesa (SI-108)

Pedido do Ramom (17/12): a "ordem de grandeza" por secretaria e quem são os
maiores credores, contando o que está a caminho e não só o que já foi pago.
Componente `components/pagamentos/SecretariasECredores.tsx`; serviço
`services/pagamentos_secretarias_credores.py`; rotas
`GET /pagamentos/panorama/secretarias-credores` e `.../detalhe`.

- **Três partes por secretaria, cada uma com a régua de outro número da
  tela**: *em tramitação* (aguardando gestor, validação ou autoridade **e
  também em ajuste**, pelo valor total; por isso passa do "Há quanto tempo as
  despesas esperam?", que só conta as que aguardam); *autorizado e não pago*
  (as parcelas do card 2 do topo); *pago no mês* (o filtro do cartão "Pago no
  mês", só pagamentos ligados a despesa). Os três valores vêm escritos
  embaixo da barra.
- **O clique abre o drill-down** (SI-84) com as mesmas linhas que o backend
  somou: uma lista só (`_linhas`) alimenta o resumo e o detalhe, então o
  total do modal confere com a barra por construção.
- **Maiores credores**: credor com CNPJ (CPF de MEI/autônomo aparece
  mascarado), nº de pedidos, em aberto (= em tramitação + autorizado e não
  pago), pago no mês e participação, que é (em aberto + pago no mês) sobre o
  total da tabela. Top 10 + "Demais credores". O nome do credor abre o
  detalhe.
- **Sem folha nem benefício a pessoa física, pela NATUREZA**: fica fora a
  despesa de natureza do grupo 1 (`31…`, pessoal) ou dos elementos 3390.08,
  3390.18 e 3390.48. Não é pelo tipo de pessoa: o MEI e o autônomo que
  prestam serviço são credores e ficam. A tela diz quanto ficou fora. As
  secretarias contam tudo.
- **O filtro de secretaria vale para as duas** (a lista e a tabela).

### "Pedir prioridade" à tesouraria (SI-109)

Pedido do Ramom (17/12): o prefeito vê o que autorizou e ainda não foi pago e
pede prioridade à tesouraria pelo sistema, "sem depender de ligar", com uma
mensagem que só a tesouraria vê. Componente
`components/pagamentos/PedirPrioridade.tsx` (`PedirPrioridade` e
`MarcaPrioridade`); serviço `services/pagamentos_prioridade.py`; rota
`POST /pagamentos/debitos/{id}/prioridade` (`pagamento_autorizar`); tabela
`pagamentos.pedido_prioridade` (migration 0168).

- **Onde se pede**: na coluna "Ação" do detalhe do card 2, "Autorizado e não
  pago" (só para quem autoriza), e no cabeçalho da solicitação, enquanto ela
  estiver autorizada e não paga (`pode_pedir_prioridade` da API). A mensagem
  é opcional, até 500 caracteres.
- **Vale para a despesa inteira**: todas as parcelas dela mostram a marca.
  Pedir de novo não duplica: a API devolve o pedido que já existia (200),
  sem histórico nem aviso novos.
- **A mensagem é da tesouraria (`pagamento_pagar`) e de quem pediu.** Para os
  demais a API manda `mensagem: null` e a marca diz só "prioridade pedida por
  Fulano em dd/mm/aa às hh:mm". O histórico da solicitação, que todos veem,
  ganha a linha `PRIORIDADE_PEDIDA` **sem o texto**. Quem protege o texto é o
  backend, não a tela.
- **A tesouraria é avisada** pelo sino (uma notificação por pessoa com
  `pagamento_pagar` num grupo não super-usuário, com a mensagem e o link da
  solicitação) e vê a marca, com a mensagem, na Central da tesouraria (aba
  Selecionar, parcelas liberadas). A marca também aparece na fila de
  liberação das Autorizações (parcelas ainda não liberadas). **Nas duas
  filas a despesa com prioridade pedida sobe para o topo**; o resto segue a
  ordem de antes.
- **A aba Selecionar da tesouraria abre em "Todas as contas"**, com a conta
  pagadora escrita em cada linha. O seletor continua, como filtro. Como o lote
  é de uma conta só, a primeira parcela marcada fixa a conta: as de outras
  contas ficam desabilitadas ("outra conta pagadora") até desmarcar tudo, e o
  lote sai para a conta da parcela marcada.

## Do / Don't

| ✔ Do | ✘ Don't |
|---|---|
| `bg-danger-soft text-danger-soft-foreground` para chip de status | `bg-red-100 text-red-700` (cor literal — ratchet reprova) |
| Criar token semântico apontando para degrau de rampa | Usar `var(--laranja-300)` direto num componente |
| Caixa de marcar com o estilo central (só `mt-0.5`/`shrink-0` na tela) | `className="h-5 w-5 accent-brand"` numa caixa de marcar |
| `z-modal`, `z-toast` (classes da escala) | `z-[1400]` em camada global |
| Declarar token quando o consumidor existe | Declarar token "para o futuro" (guarda de token morto reprova) |
| Redefinir token semântico no bloco dark | Criar variante `--x-dark` nova |
| `npx vitest run __tests__/tokens-mortos.test.ts` antes de mexer em tokens | Editar globals.css e "conferir no olho" |

## Como estender

1. **Cor nova**: degrau de rampa primitiva → token semântico em `:root` **e** no
   bloco dark → mapeamento em `tailwind.config.ts` → par no `contrast-check.mjs`.
2. **Componente novo**: tokens `--<comp>-*` na camada de componente, consumidos
   no mesmo PR; radius/shadow/motion sempre via token.
3. **Utility nova**: só se o Tailwind não gerar equivalente (conferir o
   `tailwind.config.ts` antes — `.bg-surface-*` já caiu nessa duplicação uma vez).
