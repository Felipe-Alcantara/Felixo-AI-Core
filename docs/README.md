# Documentação — Felixo AI Core

Última revisão: 2026-10-12.

Esta pasta reúne a documentação vigente do produto baseado no **canvas estilo
n8n** (blocos visuais — terminais reais, notas, arquivos `.md` compartilhados,
grupos e páginas web). O canvas é a superfície principal; o modo de chat foi
depreciado e só aparece nos guias quando a referência é necessária para
compatibilidade com histórico legado.

## Documentação ativa

| Documento | O que é |
|-----------|---------|
| [projeto/IA.md](projeto/IA.md) | **Contexto operacional versionado (histórico até 03/11/2026, sem entradas novas)** — objetivo, stack, decisões, testes e histórico de evolução para retomada por IA (segue o template de contexto do padrão de qualidade). |
| [projeto/ARQUITETURA.md](projeto/ARQUITETURA.md) | Arquitetura vigente do canvas, terminais, providers, persistência e fronteiras do modo legado. |
| [projeto/INVENTARIO-CANVAS.md](projeto/INVENTARIO-CANVAS.md) | **Inventário operacional do canvas** (gerado e travado por teste): cada elemento com dono, estados, controles com efeito e falha conhecida, persistência, IPC, testes e lacunas com task. Contrato visual/E2E da superfície principal. |
| [projeto/PARIDADE-MODO-TEXTO.md](projeto/PARIDADE-MODO-TEXTO.md) | Modo texto: o que já dá para fazer pela linha de comando e o que ainda só existe no modo gráfico. |
| [projeto/LAYOUT-SUPERFICIES.md](projeto/LAYOUT-SUPERFICIES.md) | Inventário de layout: quais superfícies redimensionam, em que eixo, mínimos e escala de z. |
| [projeto/ROADMAP.md](projeto/ROADMAP.md) | Direção e próximos passos. |
| [projeto/PLANO-TUTORIAL-CANVAS.md](projeto/PLANO-TUTORIAL-CANVAS.md) | Plano do tutorial do canvas, da Ajuda e das novidades: estado versionado no SQLite, gatilhos, UX acessível, automação e mapa de testes por aceite. |
| [projeto/PLANO-PILOTO-TELEMETRIA-PERFORMANCE.md](projeto/PLANO-PILOTO-TELEMETRIA-PERFORMANCE.md) | Desenho (não implementado) do piloto opt-in do aviso de Modo Performance por carga: eventos, consentimento, retenção, amostra e critérios. |
| [projeto/POLITICA-CONTAS.md](projeto/POLITICA-CONTAS.md) | Política da cadeia de contas: decisões do dono, classes de falha, elegibilidade, estratégias, espera, confirmação, isolamento de credenciais e privacidade. |
| [projeto/PLANO-CADEIA-CONTAS.md](projeto/PLANO-CADEIA-CONTAS.md) | Plano de implementação da cadeia de contas: arquitetura em camadas, dados, máquina de estados, sequência de commits e mapa de testes. |
| [projeto/ESPEC-AGENTE-NUVEM.md](projeto/ESPEC-AGENTE-NUVEM.md) | Especificação do bloco Agente na nuvem (`claude --cloud`): fatos medidos, decisão de arquitetura (nó próprio, não terminal), dados, serviço, invariantes de segurança e ajustes da implementação. |
| [projeto/PLANO-AGENTE-NUVEM.md](projeto/PLANO-AGENTE-NUVEM.md) | Plano de implementação do Agente na nuvem em tarefas: arquivos, interfaces, testes e ordem. |
| [validation/CHECKLIST-AGENTE-NUVEM.md](validation/CHECKLIST-AGENTE-NUVEM.md) | Roteiro manual do Agente na nuvem. Não roda no CI porque cria sessão real e gasta crédito. |
| [validation/CHECKLIST-INSTALADOR-ARVORE-DE-PROCESSOS.md](validation/CHECKLIST-INSTALADOR-ARVORE-DE-PROCESSOS.md) | Roteiro para ver, numa máquina real, o app empacotado cancelar e expirar a instalação de uma CLI sem deixar processo órfão, nas rotas npm, Python (pip) e script. O mesmo cenário roda no CI dentro do `release-smoke` (npm) e em `install-routes-process-tree.test.cjs` (as três rotas). |
| [validation/CICLO-INSTALACAO-CLIS.md](validation/CICLO-INSTALACAO-CLIS.md) | O runner que prova, com o npm de verdade, que a instalação automática das CLIs instala, não reinstala na 2ª abertura nem no upgrade e reinstala sem o binário, e o workflow do Windows que o roda no CI. Explica o veredito (regressão × infra × falha de instalação), o controle negativo e como rodar à mão. |
| [validation/RELEASE_CHECKLIST.md](validation/RELEASE_CHECKLIST.md) | Checklist de release nos três sistemas: pipeline, terminal, CLIs, empacotamento e o que conferir antes de publicar. |
| [projeto/POLITICA-VERSIONAMENTO.md](projeto/POLITICA-VERSIONAMENTO.md) | Política de branches e commits do projeto. |
| [projeto/RODAR-VIA-CODIGO-FONTE.md](projeto/RODAR-VIA-CODIGO-FONTE.md) | Como rodar o app a partir do código-fonte. |
| [design/BRAND-SYSTEM.md](design/BRAND-SYSTEM.md) | Tokens e princípios visuais do Felixo AI Core. |
| [divulgacao/PLANO-DE-LANCAMENTO.md](divulgacao/PLANO-DE-LANCAMENTO.md) | Plano de divulgação por canal: regras, textos, calendário e métricas. |
| [divulgacao/MIDIA.md](divulgacao/MIDIA.md) | Peças da marca, animações e vídeos: onde estão, como refazer por script e o que pode aparecer. Traz o kit de imprensa e o roteiro da demonstração. |
| [design/NODES.md](design/NODES.md) | Padrão compartilhado dos nodes e handles. |
| [design/CONNECTIONS.md](design/CONNECTIONS.md) | Estados e regra de evidência das rotas. |
| [design/MOTION.md](design/MOTION.md) | Motion, hover, foco e reduced motion. |
| [performance/PERFORMANCE.md](performance/PERFORMANCE.md) | Auditoria, medições e guardrails de performance do Canvas, terminal e bundle. |
| [guias/GUIA-DESENVOLVEDOR.md](guias/GUIA-DESENVOLVEDOR.md) | Guia para desenvolvedores. |
| [guias/GUIA-USUARIO.md](guias/GUIA-USUARIO.md) | Guia de instalação e uso para o usuário final. |
| [guias/GUIA-CANVAS.md](guias/GUIA-CANVAS.md) | Organizar os blocos, área útil e foco, remover a seleção, identidade das inserções de prompt, Celular Android e máquinas com poucas CPUs ou mais de uma placa de vídeo. |
| [guias/GUIA-TEMAS.md](guias/GUIA-TEMAS.md) | Criar, importar e compartilhar um tema de cores, com o terminal. |
| [guias/GUIA-CONTAS-E-LIMITES.md](guias/GUIA-CONTAS-E-LIMITES.md) | Conta da CLI oficial, diagnóstico das CLIs, limites e uso por conta, conta por terminal e cadeia de contas. |
| [guias/GUIA-SYSTEM-DESIGN.md](guias/GUIA-SYSTEM-DESIGN.md) | Sincronização segura do Felixo System Design e quando o Git pode pedir login. |
| [guias/GUIA-DEPENDENCIAS-E-SBOM.md](guias/GUIA-DEPENDENCIAS-E-SBOM.md) | Auditoria de dependências, SBOM e como repetir o que o CI faz. |
| [AUDITORIA-2026-08-08.md](AUDITORIA-2026-08-08.md) | Auditoria histórica de código e segurança; os achados refletem a fotografia daquela data. |

## Qual arquivo consultar

- [`../README.md`](../README.md) é a entrada pública: instalação, uso básico e
  capacidades atuais.
- O `IA.md` da raiz é o **único** que recebe entradas novas: o ledger operacional de sessões e correções recentes. Fica na máquina de quem desenvolve, fora do repositório; acrescente entradas datadas, sem reescrever o passado.
- [`projeto/IA.md`](projeto/IA.md) é o histórico versionado até 03/11/2026 (objetivo, stack, decisões e fases). Não recebe entradas novas; o aviso no topo do arquivo diz isso. Continua no repositório porque o CI confere que ele existe.
- Os registros antigos dos dois `IA.md` foram movidos, sem edição, para arquivos mensais; cada `IA.md` tem uma seção **Registros arquivados** com o ponteiro para o arquivo de cada mês. Esses arquivos ficam fora do repositório.
- Os guias explicam procedimentos observáveis; o roadmap descreve direção e
  ideias de contribuição, não funcionalidades prometidas.

## Histórico arquivado

A pasta [`_legado/`](_legado/) preserva a documentação da fase anterior do projeto (chat mascarado / orquestração multi-agente, de abril–maio de 2026), antes do pivô para o canvas. É mantida como **trilha histórica** — não descreve o produto atual, mas registra decisões, planos e relatórios daquela etapa. O modo de chat que ainda existe no app não deve ser confundido com essa documentação histórica: ele é apenas uma superfície de compatibilidade.

A pasta [`overnight/`](overnight/) guarda os relatórios de uma sessão autônoma noturna de setembro de 2026 (baseline, correções, validação e pendências daquela noite). Também é histórico: o estado atual do produto está nos guias e na [arquitetura](projeto/ARQUITETURA.md).

## Padrões de qualidade

Os padrões de design, prompts-base e o template de contexto **não** vivem aqui — são do repositório [Felixo System Design](https://github.com/Felipe-Alcantara/Felixo-System-Design), referenciado pela pasta `Padrão de qualidade - Felixo System Design/` (quando presente) ou diretamente pela fonte.
