# Nodes

Todo node usa `NodeHeader` para manter a mesma proporção, área de arraste,
ações e foco. O cabeçalho prioriza identidade e nome; contexto, índice,
repositório e modelo ficam numa linha técnica compacta quando existem.

Nodes de terminal exibem o símbolo do provider em um slot óptico comum. Ações
secundárias ficam silenciosas até hover, seleção ou foco, mas continuam no DOM
e acessíveis por teclado.

O visual depende do estilo do app (`BRAND-SYSTEM.md`). No Colorido, o padrão, o bloco é uma superfície só com um véu da
cor do tipo, a borda na mesma cor e o ícone num selo de 32 px; o conteúdo vai numa tela com cantos próprios. No
Discreto, a mesma peça em tons neutros. A nota é uma folha inteira de papel, cabeçalho incluído; estreita (menos de
17 rem), as cores e os botões descem para a segunda linha, para o nome caber. O grupo é uma área com borda fina e o
nome no canto. A seleção muda borda e sombra do cartão, sem `filter` no nó, que abriria uma camada por bloco.

Handles usam área de interação transparente maior e marca visual mínima. O
posicionamento continua sob controle do React Flow. Resize segue a mesma
linguagem de micro-ponto e aparece com clareza durante interação.
