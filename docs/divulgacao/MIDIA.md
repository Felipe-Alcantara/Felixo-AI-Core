# Peças, animações e vídeos de divulgação

Tudo aqui é refeito por script: quando a interface mudar, rode de novo em vez de editar a imagem. O visual é o estilo **Colorido**, no tema escuro, que é o padrão do app.

## Onde está cada coisa

| O quê | Onde | Tamanho |
| --- | --- | --- |
| Prévia social do GitHub (PT e EN) | `pecas/previa-social-github.png`, `-en.png` | 1280×640, menos de 1 MB |
| Imagem OG do site (PT e EN) | `pecas/og-site.png`, `-en.png` | 1200×630 |
| Banner do README (PT e EN) | `pecas/banner-readme.webp`, `-en.webp` | 1600×500 |
| Avatar | `pecas/avatar.png` | 1024×1024 |
| Capas | `pecas/capa-x.png`, `capa-bluesky.png`, `capa-linkedin-pessoal.png`, `capa-linkedin-pagina.png`, `capa-youtube.png` | a de cada rede |
| Modelo de thumbnail | `pecas/thumbnail-modelo.png` | 1280×720 |
| Capturas oficiais e molduras de janela | `pecas/capturas/`, `pecas/moldura-*.webp` | 1920×1080 e 1600×1000 |
| Kit de imprensa | [`pecas/IMPRENSA.md`](pecas/IMPRENSA.md) | texto e links |
| Animações do README (PT e EN) | `pecas/animacao-*.webp`, `-en.webp` | 960×540, até 1 MB cada |
| Roteiro da demonstração | [`ROTEIRO-DEMONSTRACAO.md`](ROTEIRO-DEMONSTRACAO.md) | texto |
| Vídeos (loop, cortes verticais, demonstração) e os GIFs | fora do repositório, pelo tamanho | ver "Como refazer" |

## Como refazer

Os scripts ficam em `app/scripts/midia/`:

| Arquivo | O que faz |
| --- | --- |
| `preparar-runner.sh` | fontes, tela virtual e pasta pessoal neutra, num Linux descartável |
| `projeto-demo.cjs` | o projeto fictício: site, cartaz, blocos, tarefas e terminais |
| `textos-demo.cjs` | o que o projeto e os agentes dizem, em português e em inglês |
| `rotulos.cjs` | o rótulo de cada botão, lido do catálogo de tradução do app |
| `palco.cjs` | abre o app num perfil isolado e grava em câmera lenta |
| `gravar.cjs` | as cenas |
| `filmes.cjs` | os cortes, a câmera e as falas de cada vídeo |
| `montagem.cjs` | monta os vídeos, as animações (WebP e GIF) e as legendas; com `--voz`, põe a narração na demonstração |
| `marca.cjs` | as peças e as capturas |

Num runner Linux do GitHub Actions, depois do `npm ci`, dentro de `app/`:

```bash
source scripts/midia/preparar-runner.sh
node scripts/midia/gravar.cjs /tmp/cenas --ritmo 8
node scripts/midia/marca.cjs --cenas /tmp/cenas
node scripts/midia/montagem.cjs /tmp/cenas /tmp/filmes
```

Em inglês, com o app e o projeto fictício em inglês:

```bash
source scripts/midia/preparar-runner.sh en_US
node scripts/midia/gravar.cjs /tmp/scenes --idioma en --ritmo 8
node scripts/midia/marca.cjs --cenas /tmp/scenes --idioma en
node scripts/midia/montagem.cjs /tmp/scenes /tmp/films --idioma en --so animacao-agentes,animacao-pagina,animacao-imagem,animacao-escrita
```

Isso refaz só o que leva `-en` no nome: as animações, a captura do canvas, a prévia social, a imagem OG e o banner. O loop, os cortes e a demonstração têm a interface em português; a demonstração tem legenda em inglês.

O roteiro acha os botões pela chave do catálogo (`app/src/features/i18n/`), então mudar um texto do app não quebra a gravação. Uma chave que sumir reprova o teste.

Gravar todas as cenas leva uns 12 minutos, e montar todos os vídeos, uns 15. Com limite de tempo no runner, divida com `--so` (os nomes estão em `gravar.cjs` e `filmes.cjs`).

As peças não precisam do Linux: `node scripts/midia/marca.cjs` usa as capturas já versionadas, o ffmpeg e o Edge ou o Chrome da máquina. Para uma thumbnail nova: `node scripts/midia/marca.cjs /tmp/thumb --so thumbnail-modelo --titulo "Seu título"` (até quatro palavras).

## Formatos

O que entra no git não sai mais do histórico, então o repositório só recebe imagem leve, e um teste (`midia.test.cjs`) reprova a que passar do limite: 1 MB para animação, 300 KB para o resto.

- **WebP animado** no README, que o GitHub mostra. O script também gera o GIF, para a rede que não aceita WebP; ele fica fora do repositório.
- **WebP** nas capturas, nas molduras e no banner.
- **PNG de 256 cores** só onde a plataforma exige PNG ou JPG: prévia social, OG, avatar, capas e thumbnail.

## Regras

- **Nada real na tela.** Perfil isolado, pasta `/home/demo` e projeto fictício. As CLIs e o Openia são os roteirizados do smoke, o Notion responde com tarefas inventadas, e nenhuma chamada paga acontece. Confira os quadros antes de publicar: barra de título, painel Limites e uso e caminhos de arquivo.
- **Só o que existe.** Toda ação é feita na interface de verdade. O texto que os agentes escrevem é exemplo, e quem publicar deve dizer isso (o fim dos vídeos já diz).
- **Marca.** O mascote sai do PNG que os SVG oficiais usam, sem redesenho, giro ou brilho. Frase e tagline são as de [`BRAND-SYSTEM.md`](../design/BRAND-SYSTEM.md#vitrine-pública).
- **Terceiros.** Claude, OpenAI e Gemini aparecem porque estão na interface. No texto, "funciona com", nunca "parceiro de".
- **Enviar é decisão do Felipe.** A prévia social só entra pela página do GitHub: **Settings → General → Social preview → Edit → Upload an image**.
