# Felixo AI Core - Brand System

Revisão: 2026-11-25. Fonte: `Felixo-AI-Core-Brand-Kit-v1.0`.

## Fonte de verdade

Os assets oficiais ficam centralizados em `app/public/brand/`:

- `logos/svg/`: masters vetoriais para a interface;
- `logos/png/`: exports para app icon, splash e contextos raster;
- `favicons/`: ICO e PNGs de 16 a 512 px;
- `tokens/`: exports CSS e JSON do kit;
- `providers/`: marcas locais das integrações reais.

O componente React em `app/src/features/shared/brand/FelixoMark.tsx` só escolhe
o master, aplica escala e define o contexto semântico. Ele não reconstrói a
geometria da marca.

> Os arquivos SVG oficiais em `/brand` são a fonte da verdade da marca Felixo
> AI Core. Nenhum agente pode regenerar, reinterpretar, simplificar ou alterar
> sua geometria sem uma task explícita de redesign da marca.

## Princípios

O produto combina **Black Space**, **White Light** e **Distributed Routes**.
Superfícies próximas criam profundidade; branco indica foco, atividade e
junctions relevantes; rotas comunicam conexões reais e orquestração.

O estado ocioso é quieto. Motion e glow só aparecem quando comunicam seleção,
processamento, carregamento ou conclusão. O canvas continua sendo a superfície
principal; a marca acompanha o produto sem competir com o conteúdo.

## Tokens oficiais

| Token | Valor | Uso |
| --- | --- | --- |
| Deep Black | `#090909` | fundo principal |
| Surface | `#0F0F10` | painéis e composer |
| Surface 2 | `#161617` | superfícies elevadas |
| Border | `#2A2A2E` | hairlines e controles |
| Pure White | `#FFFFFF` | logo, texto primário e atividade |
| Muted Text | `#A1A1A1` | texto secundário |
| Subtle Text | `#6F6F74` | metadata e texto terciário |

O frontend importa os tokens em
`app/src/features/shared/brand/felixo-brand-tokens.css`. Os aliases históricos
em `app/src/index.css` existem apenas para compatibilidade com os componentes
atuais e devem derivar desses valores.

## Estilos da interface

A marca não muda com o estilo. A pessoa escolhe a cara do app em **Configurações → Aparência → Estilo**, à parte do
tema (claro, escuro, alto contraste ou sistema); os quatro estilos funcionam em todos os temas.

| Estilo | `data-visual` | Como é |
| --- | --- | --- |
| **Colorido** (padrão) | `colorido` | painéis soltos sobre o canvas (ilhas) e uma cor por tipo de bloco |
| **Preto e branco** | `preto-e-branco` | o Colorido sem cor: muda só o valor das variáveis |
| **Discreto** | `discreto` | topo, lateral e rodapé colados na janela; cantos, bordas e letra novos, sem cor por tipo |
| **Clássico** | `classico` | a aparência do app antes dos estilos (até a v0.1.694) |

A escolha fica em `localStorage` (`felixo-ai-core.estilo`) e vira `data-visual` no `<html>`; o script do `<head>` a
aplica antes da primeira pintura, e a janela solta copia o atributo. Sem escolha, ou com um valor que não existe, vale
o Colorido. O código é `app/src/features/shared/theme/estilo-visual.ts`.

Onde fica cada regra:

- `app/src/index.css`: o que é igual nos quatro. Tela nova entra aqui.
- `app/src/features/shared/theme/estilos/`: o que muda. `acabamento.css` (todos menos o Clássico), `ilhas.css`
  (Colorido e Preto e branco), `barras.css` (Discreto e Clássico), `discreto.css` e `classico.css`. O escopo é
  `:where(...)`, que não soma força ao seletor.
- Na marcação, a classe `felixo-*` serve a todos. A variante `classico:` do Tailwind guarda a medida antiga ao lado da
  nova quando não vale uma regra. Não se duplica componente por causa de estilo.
- Medida que o layout em JS também usa (altura do topo e do rodapé, largura do trilho) sai de `medidasDoEstilo()`.

Uma tela nova usa estas variáveis em vez de um valor próprio. Elas existem em todos os estilos, menos as marcadas:

| Variável | Uso |
| --- | --- |
| `--radius-sm` a `--radius-2xl` | as classes `rounded-*` do Tailwind leem daqui (7 a 18 px; no Clássico, as do Tailwind) |
| `--marca`, `--sobre-marca` ¹ | botão principal e destaque, e o texto em cima dele |
| `--tipo-agente`, `-nota`, `-arquivo`, `-pagina`, `-desenho` | a cor de cada tipo; `-grupo` e `-diagrama` ¹ |
| `--forca-fundo`, `--forca-borda`, `--forca-selo` | quanto da cor do tipo entra no fundo, na borda e no selo do ícone |
| `--f-line`, `--f-line-strong` ² | borda em repouso e com o ponteiro em cima |
| `--f-fill`, `--f-fill-hover`, `--f-fill-active` ² | fundo de botão ou linha: repouso, ponteiro em cima, ativo |
| `--f-surface-card` ² | corpo do bloco |
| `--f-shadow-card`, `--f-shadow-float` ² | bloco do canvas (curta, de propósito) e o que flutua sobre ele |
| `--f-core-font-display` | nomes, títulos e barras: Space Grotesk embarcada, menos no Clássico |

¹ só no Colorido e no Preto e branco. ² não existe no Clássico.

Classes prontas: `.felixo-selo` (o quadradinho do ícone), `.felixo-split-button` (botão com setinha),
`.felixo-segmented` (escolha em trilho, com `aria-pressed`) e `.felixo-flyout` (janelinha que flutua). Um bloco ganha a
cor do tipo com `data-tipo`; a cor de moldura que a pessoa escolhe vence a do tipo.

Título de seção vai em caixa normal, sem caixa alta espaçada. Item ativo numa lista é fundo mais o traço curto à
esquerda. Texto de apoio tem contraste de 4,5:1 ou mais nos quatro estilos e nos três temas (há teste).

## Tema claro

O app tem três temas: Escuro (padrão), Claro e Alto contraste. A escolha fica em
`localStorage` (`felixo-ai-core.theme`) e vira `data-theme` no `<html>`. Um
script no `<head>` do `index.html` aplica o tema antes da primeira pintura.

A regra da marca continua valendo, só invertida: no escuro, o ativo é luz sobre
o preto; no claro, é tinta quase-preta sobre papel. Como funciona:

- Os tokens oficiais acima continuam sendo os do escuro. O tema claro troca os
  **aliases** (`--f-core-*`, `--f-surface-*`, `--control-*`...) no bloco
  `:root[data-theme='light']` de `index.css` e dos arquivos de estilo.
- As classes do Tailwind (`text-zinc-400`, `bg-white/5`...) viram claras sozinhas:
  `paleta-tema-claro.css` espelha a paleta (50↔950, 100↔900...). O arquivo é
  gerado do Tailwind instalado (`npm run tema:paleta-clara`), e um teste falha se
  ele ficar desatualizado.
- Exceção no texto terciário: `text-zinc-600` (e o placeholder dele) usa o
  zinc-500 no claro. Espelhado, viraria zinc-400, ilegível sobre os cinzas.
- O branco do CSS próprio é escrito como tinta: `rgb(var(--f-ink-rgb) / 0.08)`.
  O preto continua preto, com a força reduzida por `--f-shade` e pelo alfa de
  `--color-black`.
- A tela do terminal (gaveta, prévia do bloco e painel do chat) e o bloco de
  desenho continuam escuros em qualquer tema, com a classe `.felixo-paleta-escura`.
  As CLIs desenham para fundo escuro, e o traço do desenho também.

Ao escrever código novo, use tokens ou classes da paleta. Se uma cor literal for
inevitável, escreva também a versão clara na seção "Tema claro" do fim de
`index.css`.

## Configurações: grupos em cartões

Em Configurações, cada grupo de opções é um cartão (`.felixo-settings-card`, usado
por `TopicSection` e `SettingRow`): borda de 1px, cantos de 14px e fundo de uma
camada de tinta (`rgb(var(--f-ink-rgb) / 0.04)`), com borda mais forte no hover e no
foco dentro. A tinta troca sozinha nos temas escuro e claro; o alto contraste usa a
borda azulada do tema. A hierarquia é tópico (título e uma linha de descrição no
cabeçalho, ícone na lateral), grupo (cartão) e opção (o que está dentro). Seção
antiga que desenhava o próprio cartão (`rounded-2xl border`) vira só conteúdo dentro
do cartão do grupo: nada de borda dentro de borda.

## Uso da marca

- Prefira o símbolo sozinho quando “Felixo AI Core” já estiver escrito.
- Use o lockup horizontal em headers e momentos onde o nome precisa aparecer.
- Preserve ao menos `0.5x` da largura do símbolo como área de respiro.
- Use 32 px como tamanho normal, 24 px como mínimo de interface e o favicon
  dedicado em 16 px.
- Use o SVG branco sobre superfícies escuras e o SVG preto em superfícies claras.
- Glow é efeito de estado, nunca parte da geometria nem tratamento permanente.
- Provider branding fica restrito a ícones pequenos e locais dentro do produto.

## Motion e rotas

Rotas persistidas permanecem discretas quando inativas. Durante uma entrega
real, uma rota pode iluminar do ponto de origem ao destino; ao concluir, a
junction pode responder brevemente e voltar ao neutro. Não usar partículas
constantes, pulsos permanentes, gradientes neon ou rede decorativa em excesso.

## App icon e favicon

O empacotamento Electron usa `logos/png/felixo-cyber-cat-4096.png`. O
electron-builder gera dele o `.ico` e o `.icns`, com um tamanho próprio de 16 e
de 32 px; conferidos em 21/12/2026, são iguais, pixel a pixel, a
`favicon-16.png` e `favicon-32.png`. No Linux ele não gera tamanhos: com um PNG
só, o `.deb` instalava apenas o de 4096 px, que o tema de ícones não lê, e o
lançador mostrava o ícone genérico. Por isso `build.linux.icon` aponta para
`app/installer/icones-linux/`, cópias dos exports dedicados de 16 a 512 px
(trocou a arte, troque as cópias junto). O HTML usa o SVG do app icon, com o
export PNG de 32 px e o apple touch icon de 180 px como complementos. O
`favicons/favicon.ico` leva os exports de 16 a 256 px e é o ícone da bandeja no
Windows. Em escalas pequenas, usar os exports dedicados em vez de reduzir um PNG
maior.

Conferido em 22/12/2026 com o app instalado em máquinas do GitHub: barra de
tarefas do Windows a 100% e barra de título, Dock do macOS 26 em 16, 32 e 64 px
e lançador do Ubuntu 24.04 e 26.04 (grade e barra lateral), sem borrão. O macOS
26 põe o desenho dentro de uma moldura cinza própria, porque a arte tem fundo
transparente.

## Vitrine pública

Textos que apresentam o produto a quem ainda não o conhece: site, GitHub, README e redes. A frase e a tagline foram aprovadas pelo Felipe em 25/11/2026; só ele as troca.

- **Frase de posicionamento (PT):** Times de agentes de IA para qualquer área, começando por código e tarefas no Notion, num canvas, com as contas de IA que você já tem.
- **Frase de posicionamento (EN):** Teams of AI agents for any field, starting with code and Notion tasks, on a canvas, with the AI accounts you already have. Tradução do agente, a revisar antes de usar fora do README.
- **Tagline (PT):** Pare de trocar de IA. Comece a orquestrar.
- **Tagline (EN):** Stop switching AIs. Start orchestrating.

No README, a frase é a primeira linha de descrição e a tagline vem logo abaixo, em destaque, nos dois idiomas.

- **FelixoVerse:** fica fora da frase, da tagline e da primeira linha. Aparece só no rodapé ou na página "sobre", como "parte do ecossistema FelixoVerse".
- **Voz:** direta, em segunda pessoa ("você"), frases curtas. Quem não programa lê primeiro: termo técnico só onde o público é de desenvolvedor.
- **Peças:** em `docs/divulgacao/pecas/`, geradas por `app/scripts/midia/marca.cjs` a partir da arte oficial, sem redesenhar a marca. As que têm texto levam a tagline aprovada. Ver [`MIDIA.md`](../divulgacao/MIDIA.md).
- **GitHub:** a descrição do repositório e os topics já são os novos (22/12/2026). A prévia social é enviada pelo Felipe, na página do repositório.

## Proibições

Não esticar, girar, inclinar, redesenhar, colorir com gradientes aleatórios,
remover/adicionar nós, aplicar sombra pesada ou incorporar glow dentro do SVG.
Não transformar a marca em cérebro, molécula, circuito, cyberpunk ou ícone
genérico de IA.
