# Guia de auditoria de dependências e SBOM

Como o CI audita as dependências do app e do launcher, gera o SBOM e inventaria o pacote, e como repetir tudo localmente.

## Auditoria de dependências e SBOM

O CI executa separadamente o `npm audit` completo e `npm audit --omit=dev`, gera
um SBOM CycloneDX e inventaria o `app.asar` junto do `npm-runtime` que realmente
entra no pacote. A árvore de produção precisa estar sem vulnerabilidades e o
grafo completo não pode conter advisories críticos; advisories não críticos de
ferramentas continuam registrados para as atualizações do Dependabot. O launcher
Python também é auditado com `pip-audit` e publica seu SBOM. Em PR, cada
auditoria só roda quando as dependências dela mudam: o `package.json` ou o
lockfile do app, ou o `requirements.txt`/`.in` do launcher. O workflow
`nightly.yml` roda esses audits todo dia, com os mesmos gates, para que um
advisory publicado sem nenhum commit novo apareça sem esperar um PR.

Para repetir localmente:

```bash
cd app
npm audit --json
npm audit --omit=dev --json
npm sbom --package-lock-only --sbom-format=cyclonedx --sbom-type=application
npm run pack
npm run inventory:package -- --release-dir release --out build/dependency-policy/package-inventory.json
```

`npm test` executa os testes Node unitários; o segundo comando é o gate explícito
de PTY nativa: ele inicia fixtures reais
no runner atual e valida a fila de escrita, EOF, Unicode e a consulta
`claude -p /usage`. A matriz do CI executa esse mesmo gate em
Linux, macOS e Windows/ConPTY; incompatibilidade de shell ou do addon nativo
falha com diagnóstico no log, em vez de ser ocultada por `skip`. O comando
serializa as fixtures para não criar uma disputa artificial entre múltiplos
handles ConPTY no mesmo runner.

Launcher (`start_app.py`) — não precisa de Node nem de dependências instaladas:

```bash
python3 -m unittest discover -s tests -t .
```

Os testes do launcher cobrem o que costuma quebrar entre sistemas operacionais: descoberta de Node no macOS (Homebrew Apple Silicon/Intel, gerenciadores de versão, `PATH` reduzido de apps de GUI), `Path`/`npm.cmd` no Windows, instalação de pacotes em Python "externally managed" (PEP 668) e a limpeza de processos, que só pode encerrar processos iniciados pelo próprio launcher. O CI roda esses testes em Linux, Windows e macOS.

## Avisos que ficam

Estado em 22/12/2026: `npm audit` completo com 0 críticos e 8 altos, todos em
pacotes marcados como de desenvolvimento; `npm audit --omit=dev` sem nenhum.
Um deles vai para o usuário mesmo assim: o `npm` entra no instalador
(`resources/npm-runtime`) com o `tar` dele, que extrai os pacotes quando o app
instala as CLIs.

| Pacote | Por que fica | Quando rever |
| --- | --- | --- |
| `tar` 7.5.22, dentro do `npm` (e o próprio `npm`) | Vem empacotado no `npm`, onde `overrides` não alcança. O `npm` 11.21.3 e o 12.2.3 também trazem o 7.5.22. | Um `npm` com `tar` 8.0.2 ou mais novo |
| `promzard` e `init-package-json`, dentro do `npm` | Nenhum `promzard` publicado sai da faixa do aviso (vai até a 4.0.0, a mais nova). É o código do `npm init`, que o app não chama. | Um `npm` com `promzard` corrigido |
| `tar` 7.5.24, usado por `node-gyp` e `app-builder-lib` | Com `overrides` para o `tar` 8, o `node-gyp` 12 quebra ao baixar os headers (`extract needs input or file`): sem `file`, o `extract` devolve uma Promise, não um stream (conferido de 8.0.2 a 8.1.12). Só roda no build. | O `@electron/rebuild` aceitar o `node-gyp` 13, que já usa o `tar` 8 |
| `plist` 3.1.0 (e por ele `app-builder-lib`, `@electron/osx-sign` e `@electron/universal`) | Falso positivo: o aviso GHSA-rwwr-mcmf-whxp é do leitor de plist binário, que só existe a partir da 5.0.0. A 3.1.0 só lê XML. | O `electron-builder` subir o `plist` |
| `minimatch` 10.2.5, dentro do `npm` (médio, GHSA-g3hv-75wg-m249; vai no instalador) | O `npm` 11.21.3 e o 12.2.3 trazem o 10.2.5, e a faixa só acaba na 11.0.1. O trecho afetado só roda com `optimizationLevel` 2, que só o `glob` de dentro do `npm` pede, com padrões do próprio `npm` ou do `workspaces` do projeto; o que junta texto digitado é o `npm help`, que o app não chama. Atualizar as outras cópias (9.0.9 e 10.2.5) não fecha o alerta, e nelas o trecho não roda. | Um `npm` com `minimatch` 11.0.8 ou mais novo (que também sai do GHSA-c859-jr93-m5j4) |

---

Voltar ao [README](../../README.md).
