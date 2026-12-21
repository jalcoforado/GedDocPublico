# Créditos das imagens de `frontend/public/brand/`

Imagens de identidade dos tenants, servidas em `/brand/`. Toda imagem de
terceiro entra aqui com origem, autor e licença — e, quando a licença exigir
atribuição, o crédito também vai em `tenant.imagem_login_credito`, que é o que
aparece na tela de login.

| Arquivo | O que é | Origem | Autor | Licença |
|---|---|---|---|---|
| `itaitinga-brasao.png` | Brasão de Itaitinga (recorte quadrado de `itaitinga-logo.png`) | https://www.itaitinga.ce.gov.br/imagens/logo.png | Prefeitura Municipal de Itaitinga | Símbolo oficial do município |
| `itaitinga-logo.png` | Marca da Prefeitura de Itaitinga | https://www.itaitinga.ce.gov.br/imagens/logo.png | Prefeitura Municipal de Itaitinga | Símbolo oficial do município |
| `itaitinga-login.webp` | Arte do login de Itaitinga (pórtico de entrada, Ponta da Serra, Lagoa de Dentro), com o texto "Nossa terra, mais conectada com o futuro". É o painel esquerdo do mockup de login do slide 1 da apresentação `APRIMORA_Itaitinga_Premium_Final.pptx` (2026-10-21), recortado antes do formulário desenhado, 923×992 px | Apresentação para a Prefeitura de Itaitinga | Não informado (veio na apresentação) | Uso pedido pelo responsável do produto em 2026-10-21, sem exigência de crédito |
| `itaitinga-matriz.webp` | Igreja Matriz de Santo Antônio, recortada para o painel do login e reduzida a 1400 px de largura | https://commons.wikimedia.org/wiki/File:Igreja_Matriz_de_Santo_Ant%C3%B4nio_-_Itaitinga_-_CE.jpg | Lourenco e Silva | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `itaitinga-serra.jpg` | Serra de Itaitinga, reduzida a 1600 px de largura e recomprimida | https://commons.wikimedia.org/wiki/File:Serra_de_Itaitinga_-_CE.jpg | Lourenco e Silva | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `aprimora-logo.png` | Marca da Aprimora (o produto) para fundo claro: símbolo laranja e marinho, wordmark marinho. Recortada na caixa de tinta e reduzida a 702×96 px (3× a altura de uso) | Pasta oficial de logos da Aprimora no Google Drive (`LOGO_Prancheta 1.png`, 4506×4500), 2026-12-02 | Aprimora | Marca própria |
| `aprimora-logo-escuro.png` | A mesma marca para fundo escuro: símbolo laranja e branco, wordmark branco. Mesmo recorte e tamanho | Mesma pasta (`LOGO_Prancheta 1 cópia.png`), 2026-12-02 | Aprimora | Marca própria |
| `claude.svg` | Marca do Claude, só no cartão "Resolver com o Claude" do Atendimento (`components/suporte/ResolverComClaude.tsx`): é a ferramenta da Anthropic que a equipe usa para resolver o chamado, não uma IA do Aprimora | Mesmo vetor usado no Atendimento do IAnalisys (2026-12-18) | Anthropic | Marca de terceiro, usada só para identificar a ferramenta |
| `suporte-fundo-conversa.svg` | Papel de parede da conversa do Atendimento, no jeito do WhatsApp: folha de 480 px sem emenda, com desenhos de traço densos e girados, usada só como máscara (a cor vem do tema, por CSS) | Gerada por script em 2026-12-18 a partir dos desenhos do Atendimento do IAnalisys, mais traços novos no mesmo estilo | Equipe IAnalisys / Aprimora | Arte própria |

O `itaitinga-brasao.png` tem uma **cópia idêntica em `backend/app/static/brand/`**
(SI-53): é dela que o backend tira o brasão do papel timbrado dos documentos,
porque o servidor não enxerga esta pasta. Ao trocar o brasão, troque os dois.

As duas da Aprimora têm só 211×30 px (é o que existia no sistema antigo). Servem
até ~24 px de altura; para uso maior é preciso o vetor original.

A tela de login exibe a foto em cor e sem véu (até 2026-10-21 havia um véu na cor
do tenant, aplicado por CSS). Os arquivos em si não são alterados além do recorte,
do redimensionamento e da recompressão. O painel ocupa ~58% da largura e corta a
foto para caber, ancorado a 15% da largura: prefira fotos quase quadradas, com o
assunto à esquerda.

Foto de login pesa na primeira impressão do sistema: a da Serra tinha 385 KB e,
no link da homologação, levava perto de 30 s. Mantenha as fotos abaixo de ~100 KB
(WebP, até 1600 px de largura).

## google-g.svg

O "G" do Google, no botão "Entrar com o Google" da tela de login (SI-32). Marca
do Google, usada como pedem as diretrizes de marca do Sign in with Google
(https://developers.google.com/identity/branding-guidelines): o "G" em cores,
sem alteração, ao lado do texto. Fica em `public/` e não em componente porque as
cores são da marca, não do tema — e o `design:check` reprovaria hex cru no JSX.
