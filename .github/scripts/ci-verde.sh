#!/usr/bin/env bash
# O CI deste commit está verde? Usado pelo passo "Verify CI passed" do
# release.yml, dentro do `retry` (a repetição com espera fica lá).
#
# A listagem de runs do Actions vem de um índice eventualmente consistente, que
# às vezes devolve lista vazia sem erro: em 02/12/2026 o CI do dade3295 estava
# verde havia 12 min e 5 leituras seguidas não o acharam. Por isso o Release
# gate informa o ID da run que o disparou, lida direto pelo ID. A listagem fica
# para a execução manual (sem ID) e para quando a leitura por ID não confirma.
#
# Uso: ci_verde <sha> [id-da-run-do-CI]
set -u

ci_verde() {
  local sha="$1" run_id="${2:-}" lido

  # O ID chega por input do workflow: só número entra no caminho da API.
  if [[ "$run_id" =~ ^[0-9]+$ ]]; then
    lido="$(gh api "repos/{owner}/{repo}/actions/runs/$run_id" \
      --jq '"\(.path) \(.head_sha) \(.status) \(.conclusion)"')" || lido=""
    [[ "$lido" == ".github/workflows/ci.yml $sha completed success" ]] && return 0
    echo "ci_verde: a run $run_id não confirmou o CI verde de $sha (leu '$lido'); procurando na listagem." >&2
  fi

  lido="$(gh run list --workflow CI --commit "$sha" --limit 20 --json status,conclusion \
    --jq '.[] | "\(.status) \(.conclusion)"')" || return 1
  if [[ -z "$lido" ]]; then
    echo "ci_verde: a listagem de runs do CI veio vazia para $sha; isso não diz que o CI reprovou." >&2
    return 1
  fi
  if ! grep -qx 'completed success' <<< "$lido"; then
    echo "ci_verde: há run do CI para $sha, mas nenhuma verde: ${lido//$'\n'/; }" >&2
    return 1
  fi
}
