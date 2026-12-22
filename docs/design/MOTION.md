# Motion

Microinterações usam 160–240ms com `cubic-bezier(0.2, 0.8, 0.2, 1)`. A rota
usa no máximo 900ms porque explica uma entrega, não porque decora a tela.

O canvas vazio não tem um empty state animado: a orientação do primeiro uso vem
do tutorial do canvas, que não anima. Uma única curva ambiental pode se mover
2–5px ao longo de 32s; o restante do ambiente é estático. Em telas com conteúdo,
a atmosfera reduz sua intensidade para manter o movimento funcional como sinal
principal.

O tutorial do canvas (card, anel e aviso de novidade) não tem animação nem
transição, com ou sem `prefers-reduced-motion` e com ou sem o Modo Performance:
ele aparece e troca de passo no lugar, sem pulso, sem escurecer a tela, sem
`backdrop-filter` e sem pan ou zoom programático do canvas. A rolagem que revela
um alvo na sidebar é instantânea. Um teste de CSS (`onboarding-css.test.ts`)
reprova qualquer regra `.felixo-onboarding-*` que declare `animation` ou
`transition` diferente de `none`.

O diálogo de Configurações abre com um pop-in: cresce de 0,92 até 1,012 e assenta em
1, com fade, em 220ms; fecha em 160ms encolhendo para 0,96. A curva do projeto não
serve aqui: `cubic-bezier(0.2, 0.8, 0.2, 1)` entrega 77% do caminho em 50ms (três
quadros), e num painel de 960px isso é um piscar, não um crescimento. Cada trecho usa
`ease-out`/`ease-in-out`. O fundo só escurece, sem `backdrop-filter`: borrar o canvas
vivo a cada quadro é a parte mais cara da animação. Reduced motion e Modo Performance
cortam a entrada, a saída e a transição dos cartões; `settings-dialog-css.test.ts`
guarda os números, porque o jsdom não anima e um teste só de classe passou o tempo
todo em que o movimento era invisível. Trocar de tópico e abrir um bloco
(opções avançadas, confirmação, login) surge e sobe 6px em 180ms, com o mesmo corte.

Hover revela controles; seleção mantém os controles prontos; foco visível
preserva a navegação por teclado. `prefers-reduced-motion: reduce` remove
deslocamentos e o traço animado da rota, mantendo contraste e estado.
