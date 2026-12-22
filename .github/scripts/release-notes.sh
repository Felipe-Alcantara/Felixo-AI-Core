#!/usr/bin/env bash
# Corpo das notas de uma release: a seção mais recente do CHANGELOG.md (a
# primeira "## ..."), escrita para quem usa o app. Antes, 459 de 474 releases
# ficaram com o texto "Build em publicação", que nunca era trocado depois da
# promoção. Sem CHANGELOG ou sem seção, devolve um texto honesto em vez de vazio.
#
# Rascunho da próxima seção, para reescrever antes de entrar no CHANGELOG.md:
#   bash .github/scripts/release-notes.sh [ref de partida, ex.: v0.1.694]
set -u

# Lê um CHANGELOG da entrada padrão e devolve só a seção mais recente.
primeira_secao() {
  tr -d '\r' | awk '
    /^## / { secoes++ }
    secoes == 1 { print }
  '
}

# Uso: release_notes_body <caminho do CHANGELOG.md>
release_notes_body() {
  local arquivo="$1" secao=""

  if [[ -f "$arquivo" ]]; then
    secao="$(primeira_secao < "$arquivo")"
  fi

  if [[ -z "$secao" ]]; then
    printf '%s\n' "Notas desta versão ainda não foram escritas. O histórico está no git log do repositório."
    return 0
  fi
  printf '%s\n' "$secao"
}

# Seção proposta com os commits feat e fix. Sem ref, parte da última mudança no
# CHANGELOG.md, que é o que ainda não foi descrito: saem várias releases por
# dia, e a tag anterior cobriria só a última. Sem feat nem fix, não imprime nada.
# Uso: changelog_propor [ref de partida]
changelog_propor() {
  local desde="${1:-}"
  # shortcut: qualquer edição no CHANGELOG.md move a partida; passe a ref quando a última foi só correção de texto.
  if [[ -z "$desde" ]]; then
    desde="$(git log -1 --format=%H -- ':/CHANGELOG.md')"
  fi

  git log --no-merges --reverse --format=%s "${desde:+$desde..}HEAD" | awk -v hoje="$(date +%d/%m/%Y)" '
    /^(feat|fix)(\([^)]*\))?!?: / {
      grupo = /^feat/ ? "Novidades" : "Correções"
      texto = $0
      sub(/^[a-z]+/, "", texto)
      escopo = ""
      if (match(texto, /^\([^)]*\)/)) escopo = "**" substr(texto, 2, RLENGTH - 2) ":** "
      sub(/^[^:]*: /, "", texto)
      itens[grupo] = itens[grupo] "- " escopo texto "\n"
    }
    END {
      if (!("Novidades" in itens) && !("Correções" in itens)) exit
      printf "## Atualização de %s\n", hoje
      if ("Novidades" in itens) printf "\n### Novidades\n\n%s", itens["Novidades"]
      if ("Correções" in itens) printf "\n### Correções\n\n%s", itens["Correções"]
    }
  '
}

# Passo do Release, antes de publicar: se a seção que vai virar as notas é a
# mesma da release anterior, o texto se repete. Só avisa, não trava a
# publicação. Precisa do histórico com as tags (`fetch-depth: 0` no checkout).
# Uso, na raiz do repositório: changelog_avisar
changelog_avisar() {
  local anterior atual rascunho

  # A partir de HEAD^: numa execução repetida, a tag deste commit já existe.
  if ! anterior="$(git describe --tags --abbrev=0 --match 'v[0-9]*' 'HEAD^')"; then
    echo "::warning title=Notas da release não conferidas::Sem tag de release anterior para comparar o CHANGELOG.md."
    return 0
  fi

  atual="$(primeira_secao < CHANGELOG.md)"
  if [[ -n "$atual" && "$atual" != "$(git show "$anterior:CHANGELOG.md" | primeira_secao)" ]]; then
    return 0
  fi

  echo "::warning file=CHANGELOG.md,title=Release sem seção nova no CHANGELOG::As notas desta versão vão repetir as de $anterior. O rascunho da seção está no resumo deste run."
  rascunho="$(changelog_propor)"
  {
    echo "### Release sem seção nova no CHANGELOG.md"
    echo
    echo "As notas desta versão repetem as de \`$anterior\`. Commits feat e fix ainda sem descrição:"
    echo
    printf '```markdown\n%s\n```\n' "${rascunho:-Nenhum.}"
  } >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -o pipefail
  changelog_propor "${1:-}"
fi
