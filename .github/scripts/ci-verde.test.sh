#!/usr/bin/env bash
# Testes de ci-verde.sh: `bash .github/scripts/ci-verde.test.sh`
set -u
cd "$(dirname "$0")" || exit 1
source ./ci-verde.sh

falhas=0
SHA=dade329572f37a5203ad2075ce6ad366134530e4
VERDE=".github/workflows/ci.yml $SHA completed success"

# `gh` falso: POR_ID responde `gh api`, LISTA responde `gh run list`; o valor
# "erro" faz o comando falhar, como a API fora do ar.
gh() {
  local resposta="$LISTA"
  [[ "$1" == api ]] && resposta="$POR_ID"
  [[ "$resposta" == erro ]] && return 1
  printf '%s' "$resposta"
}

# esperar <0|1> <nome> <resposta por ID> <resposta da listagem> <id da run>
esperar() {
  local quer="$1" nome="$2" rc=0
  POR_ID="$3" LISTA="$4"
  ci_verde "$SHA" "$5" 2>/dev/null || rc=1
  if [[ "$rc" == "$quer" ]]; then
    echo "ok: $nome"
  else
    echo "FALHOU: $nome (esperava $quer, veio $rc)"
    falhas=$((falhas + 1))
  fi
}

esperar 0 "run do gate verde, listagem vazia (o caso de 02/12)" "$VERDE" "" 46935021344
esperar 0 "leitura por ID falhou, listagem mostra o verde" erro "completed success" 46935021344
esperar 0 "dispatch manual sem ID, um verde entre vários" erro $'completed failure\ncompleted success' ""
esperar 1 "listagem vazia e sem ID" erro "" ""
esperar 1 "leitura por ID e listagem falham" erro erro 46935021344
esperar 1 "CI reprovado" ".github/workflows/ci.yml $SHA completed failure" "completed failure" 46935021344
esperar 1 "CI ainda rodando" ".github/workflows/ci.yml $SHA in_progress null" "in_progress " 46935021344
esperar 1 "ID de run verde de outro commit" ".github/workflows/ci.yml 0000000000000000000000000000000000000000 completed success" "" 1
esperar 1 "ID de run verde de outro workflow" ".github/workflows/nightly.yml $SHA completed success" "" 1
esperar 1 "ID que não é número não vira caminho da API" "$VERDE" "" "1/../2"

# A mensagem separa "a API não mostrou nada" de "o CI não passou".
contem() {
  if [[ "$2" == *"$3"* ]]; then echo "ok: $1"; else echo "FALHOU: $1 (veio '$2')"; falhas=$((falhas + 1)); fi
}
POR_ID=erro LISTA=""
contem "aviso de lista vazia" "$(ci_verde "$SHA" 2>&1)" "veio vazia"
LISTA="completed failure"
contem "aviso de CI não verde" "$(ci_verde "$SHA" 2>&1)" "nenhuma verde"

if (( falhas > 0 )); then
  echo "$falhas teste(s) falharam." >&2
  exit 1
fi
echo "Todos os testes passaram."
