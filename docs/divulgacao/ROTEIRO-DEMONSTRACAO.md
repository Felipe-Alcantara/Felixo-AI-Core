# Roteiro da demonstração (1 min 57 s)

O vídeo é narrado em português e tem legenda em português e em inglês. A tabela sai de `app/scripts/midia/filmes.cjs` (`node scripts/midia/montagem.cjs --roteiro`, dentro de `app/`): mude a fala lá, e o vídeo e as legendas mudam juntos.

| Tempo | Narração (PT) | Legenda (EN) |
| --- | --- | --- |
| 00:00 | Você usa Claude, Codex e Gemini. | You use Claude, Codex and Gemini. |
| 00:03 | Cada um numa janela, e você no meio, copiando de um para o outro. | Each in its own window, and you in the middle, copying from one to the other. |
| 00:08 | O Felixo AI Core põe todos na mesma tela. | Felixo AI Core puts them all on one screen. |
| 00:11 | Cada um vira um bloco, e eles trabalham juntos. | Each one becomes a block, and they work together. |
| 00:15 | Neste exemplo, o trabalho é inaugurar um café. | In this example, the job is to open a café. |
| 00:19 | O pedido fica numa nota, ligada a quem vai trabalhar nele. | The brief is a note, connected to whoever will work on it. |
| 00:23 | Para criar um agente, você escolhe a IA e a conta. | To create an agent, you pick the AI and the account. |
| 00:27 | O app usa as contas que você já tem, e dá para ter mais de uma de cada. | The app uses the accounts you already have, and you can keep more than one of each. |
| 00:32 | Aqui, um agente monta o site, outro escreve os posts, e o terceiro confere os dois. | Here, one agent builds the site, another writes the posts, and the third checks both. |
| 00:38 | Todos ao mesmo tempo, e o selo mostra quem ainda está trabalhando. | All at the same time, and the badge shows who is still working. |
| 00:43 | Por trás de cada agente, há um terminal de verdade. | Behind every agent there is a real terminal. |
| 00:47 | Mas você não precisa ler terminal: | But you don’t have to read a terminal: |
| 00:49 | a aba Leitura mostra a mesma resposta como texto, pronta para copiar. | the Reading tab shows the same answer as text, ready to copy. |
| 00:55 | Quando um agente quer abrir uma página, ele pede. | When an agent wants to open a page, it asks. |
| 00:58 | Você escolhe: no navegador, dentro do app, ou em lugar nenhum. | You choose: in the browser, inside the app, or not at all. |
| 01:05 | Falta o cartaz? | Need a poster? |
| 01:07 | Descreva a imagem, confira o preço e confirme. | Describe the image, check the price and confirm. |
| 01:10 | O custo sai dos créditos da sua conta no OpenRouter. | The cost comes out of the credits in your own OpenRouter account. |
| 01:14 | E a imagem vira mais um bloco na tela. | And the image becomes one more block on the screen. |
| 01:18 | Para escrever numa nota, o agente também pede. | To write in a note, the agent asks too. |
| 01:21 | Você lê o texto antes, e aceita ou recusa. | You read the text first, then accept or refuse it. |
| 01:27 | Suas tarefas do Notion também entram na tela. | Your Notion tasks join the screen too. |
| 01:32 | E a cara do app é você quem escolhe: | And you choose how the app looks: |
| 01:34 | colorido, preto e branco, discreto ou clássico. | colorful, black and white, subtle or classic. |
| 01:38 | No escuro ou no claro. | In dark or in light. |
| 01:41 | É grátis, de código aberto, e funciona no Windows, no Mac e no Linux. | It’s free, open source, and runs on Windows, Mac and Linux. |
| 01:47 | Pare de trocar de IA. | Stop switching AIs. |
| 01:49 | Comece a orquestrar. | Start orchestrating. |
| 01:51 | Baixe em aicore.felixo.com.br. | Download it at aicore.felixo.com.br. |

## A narração

- **Voz:** sintética, gerada em 30/12/2026 no Higgsfield, modelo Eleven v4, voz de catálogo "Elena" (preset). Não é clone nem imitação da voz de ninguém. Quem publicar marca o vídeo como tendo voz sintética.
- **Tomada:** uma só, `narracao-elena.mp3`, guardada com os vídeos, fora do repositório. O campo `voz` de cada fala, em `filmes.cjs`, diz de que segundo a que segundo ela está na tomada. Trocar a voz é gerar outra tomada e refazer esses cortes, sempre na pausa entre duas frases.
- **O que foi escrito para a voz ler:** a voz lê o que está escrito, então o nome e o endereço vão como se fala: "Felikso êi ái cór" e "êi ái cór, ponto, felikso, ponto com, ponto bê érre". O resto é igual à tabela.
- **Montagem:** `node scripts/midia/montagem.cjs <cenas> <saida> --so demonstracao --voz narracao-elena.mp3` põe a voz e nivela em -14 LUFS. Os arquivos `-narrada` são os do YouTube; os outros continuam mudos.
- **Cenas:** gravadas em 30/12/2026 com o app na v0.1.745, guardadas junto com os vídeos (`cenas-v0.1.745/`). Recortar o vídeo não exige gravar de novo.

## O que o vídeo mostra de verdade

As telas são do app real, gravadas por roteiro num perfil isolado. O Café Três Nuvens não existe, e o que os agentes respondem, as tarefas do Notion e a imagem gerada são exemplos: nenhuma conta, chave ou chamada paga foi usada. O último quadro diz isso. No texto que acompanhar o vídeo, use "funciona com Claude, Codex e Gemini", sem sugerir parceria.
