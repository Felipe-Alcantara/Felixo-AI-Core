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
de uso do Claude. A matriz do CI executa esse mesmo gate em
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

Estado em 23/12/2026: `npm audit` completo com 0 críticos, 8 altos e 31 médios,
todos em pacotes marcados como de desenvolvimento; `npm audit --omit=dev` e
`pip-audit` sem nenhum. No cofre em Rust (`app/native/felixo-vault`), só três
avisos de crate sem manutenção.

O `npm` entra no instalador (`resources/npm-runtime`) com as dependências dele.
Por isso os 23 alertas abertos no GitHub, embora marcados como `development`,
são de pacotes que vão para o usuário: 19 do `tar` e um de cada para `glob`,
`minimatch`, `promzard` e `postcss-selector-parser`. Nenhum dá a um pacote mais
do que ele já tem ao ser instalado e executado, e nenhum `npm` publicado traz a
correção.

| Pacote | Por que fica | Quando rever |
| --- | --- | --- |
| `tar` 7.5.22, dentro do `npm` (e o próprio `npm`) | Vem empacotado no `npm`, onde `overrides` não alcança. O `npm` 11.21.3 e o 12.2.3 também trazem o 7.5.22. Quem controla o arquivo extraído é quem publicou o pacote, que já roda código como CLI ou servidor MCP. Os avisos de link não se aplicam: o `npm` descarta toda entrada de link antes de extrair. Os outros só fazem a instalação falhar (o pior, GHSA-7c32-79xj-j3jp, esgota a memória do processo do `npm`, não a do app) ou mudam nomes dentro da pasta do próprio pacote. | Um `npm` com `tar` 8.0.2 ou mais novo |
| `promzard` e `init-package-json`, dentro do `npm` | Nenhum `promzard` publicado sai da faixa do aviso (vai até a 4.0.0, a mais nova). É o código do `npm init`, que o app não chama. | Um `npm` com `promzard` corrigido |
| `tar` 7.5.24, usado por `node-gyp` e `app-builder-lib` | Com `overrides` para o `tar` 8, o `node-gyp` 12 quebra ao baixar os headers (`extract needs input or file`): sem `file`, o `extract` devolve uma Promise, não um stream (conferido de 8.0.2 a 8.1.12). Só roda no build. | O `@electron/rebuild` aceitar o `node-gyp` 13, que já usa o `tar` 8 |
| `plist` 3.1.0 (e por ele `app-builder-lib`, `@electron/osx-sign` e `@electron/universal`) | Falso positivo: o aviso GHSA-rwwr-mcmf-whxp é do leitor de plist binário, que só existe a partir da 5.0.0. A 3.1.0 só lê XML. | O `electron-builder` subir o `plist` |
| `minimatch` 10.2.5, dentro do `npm` (médio, GHSA-g3hv-75wg-m249; vai no instalador) | O `npm` 11.21.3 e o 12.2.3 trazem o 10.2.5, e a faixa só acaba na 11.0.1. O trecho afetado só roda com `optimizationLevel` 2, que só o `glob` de dentro do `npm` pede, com padrões do próprio `npm` ou do `workspaces` do projeto; o que junta texto digitado é o `npm help`, que o app não chama. Atualizar as outras cópias (9.0.9 e 10.2.5) não fecha o alerta, e nelas o trecho não roda. | Um `npm` com `minimatch` 11.0.8 ou mais novo (que também sai do GHSA-c859-jr93-m5j4) |
| `glob` 13.0.6, dentro do `npm` (médio, GHSA-qxr8-q827-836c; vai no instalador) | O `npm` 11.21.3 e o 12.2.3 trazem o 13.0.6. O trecho afetado é a opção `ignore`, que o `npm` só preenche com as negações do `workspaces` do projeto onde roda; o app não roda o `npm` em projeto de terceiros. | Um `npm` com `glob` 14.0.6 ou mais novo |
| `postcss-selector-parser` 7.1.6, dentro do `npm` (médio, GHSA-67xj-gfww-g738; vai no instalador) | O `npm` 11.21.3 e o 12.2.3 trazem o 7.1.6. Só o `npm query` e o `npm sbom` leem seletores, e o app não chama nenhum dos dois. | Um `npm` com `postcss-selector-parser` 7.1.8 ou mais novo |
| `zvariant`, `zvariant_derive` e `zbus_names`, no cofre em Rust (RUSTSEC-2026-0370, 0372 e 0371; só no Linux) | Não são falhas: os três foram incorporados ao `zbus` 6 e deixaram de ter versão própria. O `keyring` 4.2.0, o mais novo, ainda puxa o `zbus` 5. | Um `keyring` com `zbus` 6 |

O "Dependabot Updates" fica vermelho (`security_update_not_possible`) enquanto
houver alerta aberto sem versão que caiba. Isso não impede os outros PRs de
segurança: a rodada de 17/12/2026 terminou em erro e abriu o PR do `vite`.
`ignore` no `dependabot.yml` não resolve, só troca o erro por
`all_versions_ignored`.

---

Voltar ao [README](../../README.md).
