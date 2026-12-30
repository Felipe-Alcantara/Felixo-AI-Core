# Plano de lançamento por canal

Plano de divulgação do Felixo AI Core, com a regra de cada canal, o texto em PT e EN, o link com UTM e a métrica. Regras lidas em 15/10/2026; as do Reddit vieram de busca e espelhos, então **confira a barra lateral de cada sub na semana da postagem**.

## Decisões do Felipe (06/12/2026)

| Pergunta | Resposta | O que muda no plano |
| --- | --- | --- |
| Ordem | **Brasil e internacional juntos** | A Fase 1 e a Fase 2 andam na mesma janela (ver calendário). O Show HN só vale uma vez por projeto, então sai por último, com a landing no ar. |
| Vídeo | **Só a landing page** | Todo post aponta para a landing. Valem prints e gravações curtas da tela (GIF ou vídeo mudo em loop), sem rosto, voz ou narração. Formatos que pedem vídeo (live, Reels, Shorts, galeria do Product Hunt) saem. |
| Modelo | **Grátis e open source; pago para os servidores assíncronos e o backup** | Nenhum texto de lançamento nem a landing cita serviço pago ou preço até o serviço existir. |
| Redes ativas | **Não consultei o Zernio** | Conferir as contas no Zernio na semana do primeiro post, antes de agendar. |

As respostas são de 06/12/2026. Os detalhes de vídeo, serviço pago e redes (terceira coluna) foram fechados em 22/12/2026, pela opção mais simples e reversível; o Felipe pode rever.

Em 30/12/2026 o Felipe pediu a demonstração com narração. Ela está em [`ROTEIRO-DEMONSTRACAO.md`](ROTEIRO-DEMONSTRACAO.md), com voz sintética; em que canal ela entra ainda não foi decidido, então a linha "Vídeo" acima continua valendo para os posts.

## Linha de base (06/12/2026)

Primeira coleta de `scripts/coletar-metricas-divulgacao.cjs`, salva em `docs/divulgacao/metricas/2026-12-06.json`. Em 15/10/2026 eram 2 estrelas, 1 fork, 20 visitas de 5 pessoas.

| Métrica | Valor |
| --- | --- |
| Estrelas / forks | 2 / 1 |
| Issues abertas | 1 (0 de gente de fora; PRs de bot não contam) |
| Visitas em 14 dias | 28 (5 únicas), só de `github.com` |
| Clones em 14 dias | 2.473 (CI; não é métrica de interesse) |
| Instaladores baixados, soma das 506 releases | 4.800 (Windows e Linux) + 611 `.dmg` |
| `latest*.yml` (atualizações automáticas) | 21.121 |

O `download_count` mistura instalação nova com atualização: o app confere atualização a cada 10 minutos (`auto-updater.cjs:4-5`). Por isso a leitura de "instalação nova" usa os cliques da landing e o `.dmg`, e a de "base ativa" usa os `latest*.yml`.

## Calendário

A data zero (D0) é o dia em que a landing estiver no ar. Nada sai antes.

| Quando | O que | Canal |
| --- | --- | --- |
| Antes de D0 | Participar dos subs e fóruns-alvo com a conta pessoal (karma e histórico); ler a barra lateral de cada um; conferir a regra | Reddit, TabNews |
| D0 | Post no LinkedIn e no Instagram do Felipe, com prints e GIFs | redes próprias |
| D0 + 2 dias | "Pitch" técnico no TabNews | TabNews |
| D0 + 4 dias | Mensagem curta nos grupos do Brasil (com licença do admin) | WhatsApp, Telegram, Discord |
| D0 + 7 dias | r/brdev (flair "Projetos"), se a regra da semana permitir | Reddit |
| D0 + 9 dias | dev.to, em inglês, como artigo técnico | dev.to |
| D0 + 14 dias | Show HN, numa terça a quinta, de manhã (horário de Nova York), com o Felipe disponível por 4 horas | Hacker News |
| D0 + 16 dias | r/ClaudeAI (regra 7 ou megatópico) e r/SideProject | Reddit |
| Depois | Product Hunt (12:01 PT), só com identidade e galeria prontas | Product Hunt |
| Fase 3 | Quem não programa, por área, só com caso ou módulo real daquela área | n8n/Make, homelab, criadores |

Nunca o mesmo texto no mesmo dia, nem em dois canais da mesma comunidade.

## Regras e textos por canal

UTM: `?utm_source=<canal>&utm_medium=<tipo>&utm_campaign=lancamento` apontando para a **landing**, nunca para a lista de releases.

### TabNews (devs do Brasil)

- **Regra:** o título começa com "Pitch"; vale se compartilhar conhecimento técnico; publicação só comercial é removida ([FAQ](https://tabnews.com.br/faq)).
- **Formato:** "como construí" (PTY real, multi-conta, CI em 3 sistemas).
- **UTM:** `?utm_source=tabnews&utm_medium=post&utm_campaign=lancamento`
- **Texto (PT):** *Pitch: Felixo AI Core, um canvas open source para rodar vários agentes de CLI lado a lado.* Contei como resolvemos terminal real em cada sistema, várias contas por CLI e a CI em 3 sistemas. É grátis e open source; tem download aqui: [link]. O que não funcionou e o que aprendi está no post.
- **Cuidado:** não citar o serviço pago.

### Redes do Felipe (LinkedIn, Instagram)

- **Regra:** conta própria, sem regra de terceiros.
- **Formato:** carrossel de prints e uma gravação curta da tela, muda; sem rosto, voz ou narração.
- **UTM:** `?utm_source=linkedin&utm_medium=social&utm_campaign=lancamento` (e `instagram`)
- **Texto (PT):** Lancei o Felixo AI Core: um canvas open source onde vários agentes de IA trabalham ao mesmo tempo, cada um no seu terminal. Grátis, para Windows, macOS e Linux. [link]
- **Texto (EN):** I just released Felixo AI Core: an open-source canvas where several AI agents work side by side, each in its own real terminal. Free for Windows, macOS and Linux. [link]
- **Conferir:** contas ativas no Zernio, antes de agendar. Postar só com o Felipe aprovando o texto.

### Grupos de WhatsApp, Telegram e Discord do Brasil

- **Regra:** a de cada grupo; pedir licença ao admin antes.
- **Texto (PT):** Oi! Posso compartilhar um projeto open source que fiz, o Felixo AI Core (agentes de IA em um canvas)? Se for ok, mando o link.
- **Cuidado:** mensagem sai em nome do Felipe; confirmar destinatário e texto antes de enviar.

### r/brdev

- **Regra:** a oficial não foi lida; há relatos de remoção por autopromoção. Usar a flair "Projetos" e ler a barra lateral.
- **Formato:** discussão técnica, com link só se pedirem.
- **Texto (PT):** Construí um canvas para rodar vários agentes de CLI em paralelo e queria discutir como vocês lidam com isso hoje. O que funcionou e o que falhou: [resumo]. O projeto é open source se alguém quiser ver.

### Show HN (Hacker News)

- **Regra:** "Show HN is for something you've made that other people can play with"; não postar landing page; facilitar testar sem cadastro; não pedir voto nem comentário ([showhn](https://news.ycombinator.com/showhn.html), [guidelines](https://news.ycombinator.com/newsguidelines.html)). Vale uma vez por projeto.
- **Link do post:** o GitHub ou o download direto, **não** a landing.
- **UTM:** `?utm_source=hn&utm_medium=show&utm_campaign=lancamento` (no link do download, se houver).
- **Título (EN):** `Show HN: Felixo AI Core – an open-source canvas for running AI coding agents side by side`
- **Primeiro comentário (EN):** I built this because I kept juggling several agent CLIs in separate terminals. It runs real PTYs on Windows, macOS and Linux, supports multiple accounts per CLI, and it's free and open source. The app itself needs no signup. Happy to answer anything.
- **Cuidado:** estar presente por pelo menos 4 horas; o instalador precisa abrir sem bloqueio.

### Product Hunt

- **Regra:** não pedir voto; lançar às 12:01 PT ([guia](https://www.producthunt.com/launch)).
- **Fica para depois:** exige identidade e galeria; sem vídeo, depende de prints e GIFs bons.

### r/ClaudeAI

- **Regra:** vitrine no feed pede karma total de 50; abaixo disso vai para o megatópico "Built with Claude Project Showcase"; vale a regra 7.
- **Texto (EN):** Built with Claude: an open-source canvas for running several Claude Code sessions side by side. What it is, how it was built, screenshots: [link]

### r/SideProject e dev.to

- **r/SideProject:** história e aprendizados, com pedido de feedback; post que é só link de landing costuma ser removido.
- **dev.to (EN):** artigo técnico "How we run real terminals for AI agents on three operating systems".
- **UTM:** `?utm_source=devto&utm_medium=article&utm_campaign=lancamento`

### Fora do plano por ora

| Canal | Por quê |
| --- | --- |
| r/LocalLLaMA | Só vale se o post for sobre modelos locais; a integração local ainda não é destaque. |
| r/StableDiffusion, r/comfyui | Só IA local; a imagem do AI Core vem da nuvem (`README.md:342-344`). |
| r/n8n, fórum do n8n | A integração ainda não existe e a licença do n8n limita o que pode ser dito. Ler a licença e, se for o caso, escrever para license@n8n.io. |
| r/homelab, r/selfhosted | Precisa de caso real de configuração de sistemas; r/selfhosted aceita projeto novo só no megatópico semanal. |
| Make, r/socialmedia, comunidades de design | Regras não lidas; precisa de módulo real daquela área. |

## Regras que valem em todo canal

- Não pedir voto nem comentário: o HN e o Product Hunt proíbem e o Reddit trata como manipulação.
- Conta nova ou sem karma é removida automaticamente em vários subs; participar antes.
- Declarar o uso de IA quando a regra exigir (r/homelab).
- Responder nas horas seguintes a cada post.
- Mensagem e post saem em nome do Felipe: confirmar texto e destino antes de cada envio.

## Métricas

O workflow [Métricas da divulgação](../../.github/workflows/metricas-divulgacao.yml) roda toda segunda e guarda a coleta em `docs/divulgacao/metricas/` na branch `metricas` (a `main` exige os checks do CI e recusa o push automático).

O tráfego só entra com o secret `METRICAS_TOKEN`: token fine-grained restrito a este repositório, com "Administration: read". Sem o secret, o resto é salvo e a rodada só avisa; com o token vencido, o resto é salvo e a rodada falha.

Para coletar à mão:

```bash
node scripts/coletar-metricas-divulgacao.cjs
```

| Pergunta | Métrica | De onde vem |
| --- | --- | --- |
| Primeira instalação | Cliques em `/baixar/<sistema>` na landing; downloads de `.dmg` | hospedagem da landing; `downloads.porTipo["instalador-dmg"]` |
| Base ativa | Downloads de `latest*.yml` por semana | `downloads.porTipo["atualizacao-latest-yml"]` |
| Interesse | Estrelas, forks, visitas por origem | `interesse`, `trafego14Dias.origens` |
| Valor | Issues e PRs de gente de fora, pedidos de módulo | `valor` |

A API de tráfego só guarda 14 dias: duas rodadas seguidas com falha já perdem dias da série.
