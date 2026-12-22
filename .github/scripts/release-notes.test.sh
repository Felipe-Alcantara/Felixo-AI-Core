#!/usr/bin/env bash
set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" &>/dev/null && pwd)"
# shellcheck source=./release-notes.sh
source "$SCRIPT_DIR/release-notes.sh"

falhas=0
confere() {
  local descricao="$1" esperado="$2" obtido="$3"
  if [[ "$obtido" == "$esperado" ]]; then
    echo "ok: $descricao"
  else
    echo "FALHOU: $descricao" >&2
    echo "  esperado: $esperado" >&2
    echo "  obtido:   $obtido" >&2
    falhas=$((falhas + 1))
  fi
}

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

printf '# Novidades\n\nIntro.\n\n## Semana B\n\n- B1\n\n### Correções\n\n- B2\n\n## Semana A\n\n- A1\n' > "$tmp/CHANGELOG.md"
confere "devolve só a seção mais recente, com os subtítulos" \
  $'## Semana B\n\n- B1\n\n### Correções\n\n- B2\n' \
  "$(release_notes_body "$tmp/CHANGELOG.md")"$'\n'

printf '## Semana B\r\n\r\n- B1\r\n' > "$tmp/crlf.md"
confere "aceita fim de linha CRLF" $'## Semana B\n\n- B1' "$(release_notes_body "$tmp/crlf.md")"

confere "sem arquivo, devolve o texto de reserva" \
  "Notas desta versão ainda não foram escritas. O histórico está no git log do repositório." \
  "$(release_notes_body "$tmp/nao-existe.md")"

printf '# Novidades\n\nSó a introdução.\n' > "$tmp/sem-secao.md"
confere "sem seção, devolve o texto de reserva" \
  "Notas desta versão ainda não foram escritas. O histórico está no git log do repositório." \
  "$(release_notes_body "$tmp/sem-secao.md")"

# Rascunho e aviso precisam de histórico de verdade: um repositório descartável.
repo="$tmp/repo"
git init -q "$repo"
cd "$repo" || exit 1
git config core.autocrlf false
commit() {
  git add -A
  git -c user.name=teste -c user.email=teste@exemplo.invalid commit -q --allow-empty -m "$1"
}
# Roda o aviso como o Release roda, e separa a anotação do resumo do run.
avisar() {
  : > "$tmp/resumo.md"
  anotacao="$(GITHUB_STEP_SUMMARY="$tmp/resumo.md" changelog_avisar 2>/dev/null)"
  resumo="$(cat "$tmp/resumo.md")"
}

printf '## Semana A\n\n- A1\n' > CHANGELOG.md
commit "docs: semana A"

avisar
confere "sem tag anterior, avisa que não deu para conferir" \
  "::warning title=Notas da release não conferidas::Sem tag de release anterior para comparar o CHANGELOG.md." \
  "$anotacao"

git tag v0.1.1
commit "feat(canvas): abrir o menu novo"
commit "docs: guia"
commit "fix: fechar sem perder a nota"
commit "test(canvas): cobrir o menu"
commit "fix(clis)!: voltar a versão anterior"

hoje="$(date +%d/%m/%Y)"
rascunho="## Atualização de $hoje

### Novidades

- **canvas:** abrir o menu novo

### Correções

- fechar sem perder a nota
- **clis:** voltar a versão anterior"
confere "rascunho só com feat e fix, desde a última mudança no CHANGELOG" "$rascunho" "$(changelog_propor)"
confere "rascunho desde a ref pedida" \
  "## Atualização de $hoje"$'\n\n### Correções\n\n- **clis:** voltar a versão anterior' \
  "$(changelog_propor HEAD~1)"
confere "sem feat nem fix, o rascunho sai vazio" "" "$(changelog_propor HEAD)"
confere "executado direto, imprime o rascunho" "$rascunho" "$(bash "$SCRIPT_DIR/release-notes.sh")"

avisar
confere "mesma seção da release anterior gera aviso" \
  "::warning file=CHANGELOG.md,title=Release sem seção nova no CHANGELOG::As notas desta versão vão repetir as de v0.1.1. O rascunho da seção está no resumo deste run." \
  "$anotacao"
confere "o resumo do run leva o rascunho" sim "$([[ "$resumo" == *"$rascunho"* ]] && echo sim || echo nao)"

printf '## Semana B\n\n- B1\n\n## Semana A\n\n- A1\n' > CHANGELOG.md
commit "docs: semana B"
avisar
confere "com seção nova não há aviso" "|" "$anotacao|$resumo"

git tag v0.1.2
avisar
confere "release repetida compara com a anterior, não com a própria tag" "|" "$anotacao|$resumo"
cd "$tmp" || exit 1

if (( falhas > 0 )); then
  echo "$falhas verificação(ões) falharam." >&2
  exit 1
fi
echo "Todas as verificações passaram."
