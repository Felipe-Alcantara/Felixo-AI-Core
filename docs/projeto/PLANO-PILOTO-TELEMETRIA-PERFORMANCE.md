# Piloto opt-in do aviso de Modo Performance por carga

Desenho de 22/12/2026. **Nada aqui está implementado**: o app não tem telemetria, SDK, endpoint nem coleta.
Implementar é uma decisão separada, com revisão explícita de privacidade.

## Decisão proposta

**Não implementar agora.** Não há sinal de uso externo que gere amostra: na coleta de 06/12/2026 eram 2
estrelas, 1 fork, 28 visitas em 14 dias (5 pessoas) e nenhuma issue ou PR de fora
([plano de lançamento](../divulgacao/PLANO-DE-LANCAMENTO.md)). As contagens de download não medem pessoas,
porque misturam instalação nova com atualização automática. Com essa base, o piloto terminaria inconclusivo.

Até lá, o mais barato é perguntar a quem usa: o aviso apareceu? O que você fez? Quantos terminais costuma
abrir? Revisitar este desenho quando as [condições de entrada](#critérios) forem atendidas.

## O que o app faz hoje

- O aviso **Ligar o Modo Performance?** aparece com 10 terminais ativos **ou** 300 blocos
  (`performance-budget.ts`, `CanvasPerformanceSuggestion.tsx`).
- É respondido **uma vez por instalação**. **Agora não** e o X fazem a mesma coisa.
- A marca de "já respondido" é a mesma do aviso de máquina com até 4 CPUs lógicas. Quem responde aquele
  não vê este.
- Não aparece com o Modo Performance já ligado (à mão ou pela recuperação pós-crash).

Consequência principal: cada instalação dá no máximo **uma** resposta, e o aviso aparece assim que a carga
**cruza o limite**. Só observar o aviso atual não diz nada sobre outras faixas. Para responder se ele deve
aparecer em outra carga, o piloto precisa testar outro limite.

## Desenho

Só para quem aceita participar e ainda não respondeu o aviso, o app sorteia uma vez, meio a meio, o limite de
terminais deste computador: **10** (o atual) ou **16**. O limite de 300 blocos não muda, o scrollback
adaptativo (também 10) não muda e quem não participa não percebe nada.

Por que 16 e não 6: a política só trata como carregado o que vai de 10 a 20 terminais, e 20 agentes ficaram
dentro das metas nas medições em desktop. A hipótese que vale testar é que 10 é cedo. O custo: metade dos
participantes recebe a sugestão mais tarde. O botão nas Configurações continua disponível.

### Fluxo

1. **Configurações › Privacidade e segurança**, controle **Participar do piloto de Modo Performance**,
   desligado por padrão. Ligar abre o texto de consentimento. Se o aviso já foi respondido neste computador,
   o controle fica desabilitado, com o motivo ("não há o que contar").
2. Ao confirmar, o app sorteia o limite. Nada anterior ao consentimento é contado.
3. Na primeira vez que o aviso aparece, envia `exibiu` e guarda localmente as faixas daquele momento.
4. **Ligar Modo Performance** envia `aceitou`; **Agora não** ou X envia `recusou`, com as mesmas faixas da
   exibição. Só envia resposta se a exibição desta instalação foi enviada.
5. Desligar o controle para tudo na hora e volta o limite para 10. Não há fila, então não sobra dado
   pendente; fica só a marca local "exibição já contada", para religar não contar duas vezes.

### Eventos e campos

No máximo **dois envios por instalação**, na vida toda.

```json
{ "piloto": 1, "evento": "exibiu", "braco": 16, "terminais": "16-20", "blocos": "0-299" }
```

| Campo | Valores permitidos | Para quê |
| --- | --- | --- |
| `piloto` | `1` | Muda se o texto do aviso, os limites ou o esquema mudarem |
| `evento` | `exibiu`, `aceitou`, `recusou` | Funil; "sem resposta" é a diferença |
| `braco` | `10`, `16` | Limite sorteado |
| `terminais` | `0-9`, `10-15`, `16-20`, `21+` | Carga real na exibição (`0-9`: disparou pelos blocos) |
| `blocos` | `0-299`, `300-999`, `1000+` | Idem |

O servidor acrescenta só o **dia** do recebimento e **soma 1** num contador da combinação. Não existe linha
por pessoa: é o que mantém a regra "só contadores agregados" da
[política de performance](POLITICA-PERFORMANCE.md). Ela fala em contagem de terminais na ativação; se o
piloto for implementado, o texto passa a falar em faixas. Faixas bastam para a decisão e não identificam
ninguém pela carga exata.

**Proibidos:** conteúdo de terminal, prompts e respostas; nomes e caminhos de arquivos, projetos e
repositórios; contas, e-mails e chaves; texto livre; contagem exata e horário; identificador de instalação,
sessão ou pessoa; nome da máquina, sistema operacional, versão do app e hardware; IP gravado.

### Texto de consentimento

> **Ajudar a ajustar o aviso de Modo Performance**
>
> Se você participar, o app envia no máximo duas contagens, uma única vez: que o aviso de canvas carregado
> apareceu e o que você escolheu (ligar ou agora não). Junto vão a faixa de terminais e de blocos (por
> exemplo, 10 a 15 terminais) e o limite testado neste computador, sorteado: o aviso aparece com 10 ou com 16
> terminais.
>
> Nada do que está nos terminais, arquivos ou projetos é enviado, e nada identifica você ou este computador.
> O servidor recebe o endereço IP, como em qualquer acesso à internet, e não o grava.
>
> Sem identificação, não dá para apagar só a sua contagem depois de enviada. Todas as contagens são apagadas
> em até 6 meses. Você pode desligar quando quiser; nada mais é enviado.
>
> **[Participar]** **[Cancelar]**

### Transporte, armazenamento e exclusão

- **Envio:** HTTPS a um único endpoint fixo, pelo processo principal, sem cookie nem chave. O IPC aceita só o
  esquema fechado acima. No máximo uma tentativa (marca antes de enviar, prazo de 5 s); se falhar, o evento
  se perde. Assim não existe fila local.
- **Servidor:** uma função e uma tabela de contadores. Rejeita campo desconhecido e corpo grande, limita a
  taxa por IP só em memória, não grava corpo nem log de acesso. Provedor que não permita desligar o registro
  de IP não serve.
- **Retenção:** os contadores duram até o fim do piloto, no máximo 6 meses do início; depois a tabela é
  apagada. O repositório publica só totais, sem células com menos de 5.
- **Exclusão e saída:** não há exclusão individual (não há identificador). Desligar interrompe o envio.

## Amostra

Por limite: `aceite = aceitou / exibiu`, `recusa = recusou / exibiu`, o resto é sem resposta. Intervalo de 95%
de Wilson; para comparar os dois limites, o intervalo da diferença (Newcombe). A comparação usa só as
exibições com `blocos` em `0-299`: com 300 blocos ou mais o aviso aparece em qualquer dos dois.

| Exibições no grupo | Margem do aceite (pior caso, 95%) |
| ---: | ---: |
| 10 | ±26 pontos |
| 30 | ±17 pontos |
| 60 | ±12 pontos |
| 100 | ±10 pontos |

Para perceber uma diferença entre os limites (80% de poder, 5% bilateral): de 30% para 60%, 42 exibições por
grupo; de 25% para 50%, 58; de 30% para 50%, 93; de 40% para 50%, 388.

**Permite concluir:** o aceite entre voluntários com o aviso em 10 e em 16; quantos dos que chegam a 10 chegam
a 16 (a razão entre as exibições dos dois grupos, já que o sorteio é aleatório); se o aviso é quase sempre
recusado.

**Não permite concluir:**

- nada sobre a base inteira: participa quem abre as Configurações e aceita, antes de ver o aviso; ficam de
  fora quem já respondeu, quem já usa o modo e quase todas as máquinas com até 4 CPUs;
- se o modo ajudou quem aceitou, ou se ficou ligado;
- se o limite de 300 blocos está certo (não é sorteado);
- diferenças por sistema ou hardware.

O endpoint de um app de código aberto não tem segredo: qualquer um pode inflar os contadores. O dia permite
descartar picos, mas o resultado é indício, não prova.

## Confronto com os benchmarks locais

- Notebook de 4 threads: o modo deu de 16% a 23% mais FPS com 48 blocos e não resolve 1.000 blocos (2 → 4,3
  FPS). Esse público já recebe o aviso de hardware.
- Desktop, 04/11/2026: 9 agentes com 309 blocos e 20 agentes com 320 blocos ficaram dentro das metas, **sem**
  o modo ser necessário, embora ambos passem de 300 blocos e disparem o aviso.
- Desktop, 13/11/2026, 10 blocos transmitindo: o modo baixou a GPU de ~96% para 12% e o renderer a cerca da
  metade. Adiar o aviso para 16 também adia esse ganho.

Os números justificam o aviso existir. O que eles não dizem, e só o piloto diria, é se as pessoas o querem em
10. Fontes: [política](POLITICA-PERFORMANCE.md) e `app/benchmarks/README.md`.

## Critérios

**Para implementar (todos):**

1. Ao menos **3.500 cliques em baixar** na landing depois do lançamento. Conta com hipóteses, não com medidas:
   cada clique vira uma instalação (otimista), 10% participam, metade em cada grupo, 50% chegam a 10
   terminais e 25% a 16. O grupo de 16 só alcança 42 exibições com 3.360 instalações.
2. Aprovação explícita do texto, da revisão de privacidade e de manter um endpoint.
3. Provedor sem registro de IP.

**Hoje o item 1 não é atendido.**

**Durante e ao fim (90 dias de coleta):**

| Situação | Decisão |
| --- | --- |
| Campo fora do esquema ou IP gravado | Desligar o endpoint e cancelar |
| Menos de 10 exibições no total em 30 dias | Cancelar |
| Algum grupo com menos de 42 exibições comparáveis em 90 dias | Encerrar como inconclusivo, sem prorrogar |
| 16 com aceite maior que 10, intervalo da diferença sem o zero | Mudar o limite para 16 |
| Qualquer outro resultado da comparação | Manter 10 |
| Teto do intervalo de aceite abaixo de 20% nos dois (ex.: até 5 em 60) | Rever o aviso, não o limite |
| Piso do intervalo de aceite acima de 50% | A lentidão é sentida: priorizar desempenho com muitos terminais |

Encerrado o piloto, o código dele sai do app e a tabela é apagada.

## Infraestrutura e estimativa

No app: o controle e o texto em `Privacidade.tsx`; sorteio e marcas em `performance-suggestion.ts`; limite
como parâmetro de `classifyPerformanceScenario`; envio no `CanvasPerformanceSuggestion.tsx`; um IPC no
processo principal (com preload e tipo); inventário do canvas e testes. Fora do app: a função com a tabela,
numa conta do dono.

Estimativa, não medida: 1 a 2 horas de um agente para o app e a função, com testes. Do dono: criar e publicar
o endpoint e aprovar o texto. Depois, 90 dias de coleta. O custo de hospedagem não foi cotado; o volume é de
no máximo duas requisições por participante.
