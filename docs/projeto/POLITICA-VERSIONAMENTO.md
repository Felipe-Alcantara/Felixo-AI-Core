# Política de Versionamento

Status: concluido.
Última revisão: 2026-10-09.

## Objetivo

Definir como as versões do Felixo AI Core são numeradas e publicadas. Como se
usam branches e commits está em
[`GUIA-DESENVOLVEDOR.md`](../guias/GUIA-DESENVOLVEDOR.md#política-de-branch),
que segue a política de git do Felixo System Design.

---

## Padrão adotado

O projeto segue **SemVer** (Semantic Versioning) com as seguintes regras:

```
MAJOR.MINOR.PATCH
```

### Enquanto experimental (0.x.x)

- `0.x.x` indica que o projeto está em fase experimental.
- Breaking changes podem acontecer entre qualquer versão minor.
- Releases iniciais são marcadas como **pre-release**.

### Incremento de versão

| Tipo | Quando | Exemplo |
|------|--------|---------|
| **Patch** (0.1.x) | Correções de bugs, ajustes menores | `0.1.0` → `0.1.1` |
| **Minor** (0.x.0) | Novas features, melhorias significativas | `0.1.0` → `0.2.0` |
| **Major** (x.0.0) | Mudanças estruturais grandes, API pública estável | `0.x` → `1.0.0` |

### Versão base

A versão base é mantida manualmente em `app/package.json`:

```json
{
  "version": "0.1.0"
}
```

### Versão de produção

O workflow de release gera a versão publicada automaticamente:

```bash
BASE_VERSION = "0.1"  # primeiros dois dígitos do package.json
VERSION = "${BASE_VERSION}.${GITHUB_RUN_NUMBER}"
# Exemplo: 0.1.42
```

Isso garante uma sequência monotônica entre as execuções de release. A branch
de desenvolvimento e de release do projeto é `main`; `production` não é mais
o gatilho de publicação.

---

## Tags

O job de preparação cria a tag no GitHub antes dos builds. O formato é
`v{version}` (por exemplo, `v0.1.42`). O electron-builder publica os artefatos
nessa release, mas não decide sozinho a sequência da versão.

---

## Pre-releases

Enquanto o projeto estiver em `0.x.x`:
- Releases são consideradas experimentais.
- O campo `releaseType` em `app/package.json` é `"prerelease"`: a release nasce
  como pré-release para que os três sistemas possam publicar em paralelo.
- Depois que Linux, Windows e macOS terminam, o workflow promove a release para
  normal e atualiza o marcador `Latest` somente se ela for a mais recente.
- Pre-releases podem ser habilitadas no auto-updater via `FELIXO_UPDATE_PRERELEASE=1`.

**Pré-release que fica para trás é publicação que não terminou.** Se algum
sistema ou o smoke do instalador reprova, ou se um Release mais novo cancela o
run, a release não é promovida e continuaria como pré-release, às vezes sem
nenhum arquivo. Ela não é uma versão do produto, por isso o job
`Apagar pré-release não publicada` do `release.yml`
(`if: failure() || cancelled()`) registra no resumo do run quais jobs e passos
falharam e apaga a release e a tag do run (`.github/scripts/release-cleanup.sh`).
Ele só apaga a tag calculada pelo próprio run e só se a release ainda for
pré-release: release promovida e a `Latest` nunca são tocadas. Os JSON de smoke
e de inventário continuam nos artefatos do run. O número da versão não é
reaproveitado, porque a sequência vem do `run_number`; buraco na numeração é
esperado. Se ainda assim sobrar alguma (cancelamento forçado ou erro da API na
hora de apagar), apague à mão, com `gh release delete vX.Y.Z --cleanup-tag`,
depois de registrar o motivo.
Depois da limpeza use "Re-run all jobs": "Re-run failed jobs" não recria a release.

---

## Changelog

Atualmente, as mudanças são rastreadas por:
- Mensagens de commit Conventional Commits.
- Entradas cronológicas no `IA.md` (sem reescrever registros anteriores).
- README e guias vigentes quando o comportamento observável muda.
- `CHANGELOG.md`, escrito para quem usa o app: a seção mais recente vira o texto
  da release. `bash .github/scripts/release-notes.sh [ref]` propõe a próxima com
  os commits `feat` e `fix` desde a última mudança no arquivo (ou desde a ref).
  Se a seção for a mesma da release anterior, o `release.yml` avisa no run antes
  de publicar, com o rascunho no resumo. É um aviso: a publicação segue.
- Release notes e artefatos publicados no GitHub Releases.

Os relatórios históricos que ficam em `docs/_legado/` não são a fonte vigente
do changelog. Ferramentas automáticas como `conventional-changelog` continuam
sendo uma possível melhoria, não uma etapa obrigatória do fluxo atual.

---

## Fluxo de publicação de versão

1. O desenvolvedor commita direto na `main`, ou mescla um PR quando a mudança
   justifica branch (feature grande, refatoração significativa ou alto risco).
2. O CI valida a política de dependências (audit npm completo e de produção,
   SBOM e inventário do pacote), o launcher, os scripts de release e o app nos
   três sistemas.
3. Depois de um CI verde para um commit em `main`, o `Release gate` dispara o
   `release.yml` quando esse commit muda algo do instalador; o `release.yml`
   cria a pré-release, publica os artefatos de Linux, Windows e macOS e a
   promove. O gate compara o commit validado com o mais novo que já está
   coberto por um Release: publicado (a tag de uma release que saiu de
   pré-release) ou em andamento (a run do `release.yml` cujo título traz o
   SHA). Por isso um commit de app não fica sem publicação porque o CI dele
   falhou, nem porque um commit de teste ou de documentação veio depois, nem
   porque o Release despachado para ele falhou: o próximo gate o inclui no
   diff. Um commit que já tem Release publicada ou em andamento não despacha
   outro.
4. Um `workflow_dispatch` pode repetir a publicação sem esperar o próximo push
   (por exemplo, depois de um Release que falhou), mas exige o SHA exato de um
   commit que já passou no CI.
5. O `electron-updater` detecta a nova versão em apps instalados.

---

## Direção de evolução

O projeto continua em `0.x`, então não há promessa de compatibilidade de API
entre versões minor. A evolução do produto deve priorizar:

- robustez do canvas, dos terminais PTY e da coordenação entre agentes;
- medição e otimização de varreduras, build e carregamento da interface;
- cobertura de limites e uso por conta sem inventar números quando o provider
  não publica uma cota;
- melhorias de portabilidade, testes multi-SO e documentação para contribuidores;
- futuras capacidades de orquestração, memória e servidor como ideias de
  contribuição, sem tratá-las como funcionalidades já disponíveis.

O modo de chat está depreciado e não é uma frente de evolução: alterações nele
devem ser apenas correções de compatibilidade ou migração para o canvas.
