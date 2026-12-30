# Como criar um tema de cores

Um tema é um arquivo de texto com nome e cores. Não tem CSS nem código, então dá para receber de qualquer pessoa e importar sem medo. As cores valem no app inteiro, nas janelas soltas e nos terminais já abertos, em qualquer um dos quatro estilos.

## Em cinco passos

1. Em **Configurações → Aparência → Tema**, clique em **Exportar tema atual**. O arquivo sai com todas as cores preenchidas: é o seu modelo. Os exemplos prontos são [Maré](../../app/src/features/shared/theme/exemplos/mare.felixo-theme.json) (escuro) e [Papel](../../app/src/features/shared/theme/exemplos/papel.felixo-theme.json) (claro).
2. Abra o arquivo num editor de texto e troque `name`, `author` e as cores.
3. Clique em **Importar tema…** e escolha o arquivo. A prévia mostra como fica, sem mudar nada ainda.
4. Leia os avisos. Abaixo de 4,5:1 de contraste, a prévia diz qual par está difícil de ler e os nomes das duas chaves.
5. Clique em **Usar este tema**. Para ajustar, edite o arquivo e importe de novo: o mesmo `name` com o mesmo `author` atualiza o tema.

## O arquivo

```json
{
  "format": "felixo-theme",
  "version": 1,
  "name": "Meu tema",
  "author": "Seu nome",
  "base": "dark",
  "colors": { "background": "#0b1722", "text": "#e6f1f7", "accent": "#4fd1c5" },
  "terminal": { "background": "#0a141d", "text": "#dcebf3" }
}
```

- `base` é obrigatória: `dark` para fundo escuro, `light` para fundo claro.
- Cor é sempre `#rrggbb`. `#fff`, `red`, `rgb(...)` e chaves desconhecidas são ignorados, com aviso.
- O arquivo pode ter até 16 KB, o nome até 40 caracteres e o autor até 60. O app guarda até 50 temas.
- O que faltar sai das cores que você deu e da base. Com `background`, `text` e `accent` já há um tema.

| Em `colors` | Onde aparece |
| --- | --- |
| `background` | Fundo do app e do canvas |
| `surface` | Barras, painéis e blocos |
| `elevated` | Menus, campos e o que flutua |
| `border` | Linhas e contornos |
| `text`, `mutedText` | Texto principal e texto de apoio |
| `accent`, `onAccent` | Destaque (botão principal, item ativo, foco) e o texto em cima dele |
| `info`, `success`, `warning`, `error` | Informação, sucesso, atenção e erro. No estilo Colorido também dão a cor de cada tipo de bloco |

| Em `terminal` | Onde aparece |
| --- | --- |
| `background`, `text`, `cursor`, `selection` | Fundo, texto, cursor e texto selecionado |
| `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white` | As oito cores que os programas usam |
| `brightBlack`, `brightRed`, … `brightWhite` | As mesmas oito, na versão clara |

Sem `terminal`, ele usa o fundo e o texto do app. Os agentes também escrevem com cores próprias, feitas para fundo escuro: com um tema importado, o app ajusta as que ficariam ilegíveis no fundo do seu terminal.

O papel das notas, os traços dos desenhos, a moldura que você escolheu para um bloco, o ícone do app e o Excalidraw não mudam com o tema.

## A tela ficou ilegível?

No menu **Exibir**, clique em **Voltar ao tema padrão**, ou use `Ctrl+Alt+Shift+T` (`⌘⌥⇧T` no macOS). O menu é desenhado pelo sistema, então não depende das cores do tema. O tema continua na lista, e o botão da lixeira o remove.
