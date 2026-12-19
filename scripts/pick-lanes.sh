#!/usr/bin/env bash
# Decides which release lanes a push or pull request needs.
# Used by .github/workflows/deploy.yml; see the table at the top of that file.
#
# Inputs (environment):
#   EVENT   push | pull_request | workflow_dispatch
#   BEFORE  the commit master pointed at before the push (push only)
#   BASE    the PR's base commit (pull_request only)
#   HEAD    the commit being released or checked
# Writes lane=true|false lines to $GITHUB_OUTPUT (or stdout when unset).
#
# Pass file names on the command line instead to try it locally:
#   scripts/pick-lanes.sh apps/caroling/index.html functions/index.js
set -euo pipefail

lanes=(portfolio functions rules ezpayze roy weather verdict)
declare -A on
for l in "${lanes[@]}"; do on[$l]=false; done
all=false

from=""
if [ "$#" -gt 0 ]; then
  files=$(printf '%s\n' "$@")
else
  case "${EVENT:-}" in
    pull_request) from="${BASE:-}" ;;
    push)         from="${BEFORE:-}" ;;
    *)            from="" ;;
  esac
  # A manual run, a new branch, or a history we cannot see releases everything.
  if [ -z "$from" ] || [ "$from" = "0000000000000000000000000000000000000000" ] \
     || ! git cat-file -e "$from^{commit}" 2>/dev/null; then
    all=true
    files=""
  else
    # A PR counts only its own commits (three dots); a push counts all of them.
    if [ "$EVENT" = pull_request ]; then
      files=$(git diff --name-only "$from...$HEAD")
    else
      files=$(git diff --name-only "$from" "$HEAD")
    fi
  fi
fi

while IFS= read -r f; do
  [ -z "$f" ] && continue
  case "$f" in
    firebase.json)
      # Only the lanes whose sections changed. Needs both versions of the
      # file, so file names given on the command line release everything.
      if [ -n "${from:-}" ]; then
        old=$(mktemp); new=$(mktemp)
        if git show "$from:firebase.json" > "$old" 2>/dev/null && git show "$HEAD:firebase.json" > "$new" 2>/dev/null; then
          for l in $(node "$(dirname "$0")/firebase-json-lanes.mjs" "$old" "$new"); do
            if [ "$l" = all ]; then all=true; else on[$l]=true; fi
          done
        else
          all=true
        fi
        rm -f "$old" "$new"
      else
        all=true
      fi ;;
    .firebaserc|.github/workflows/deploy.yml|scripts/pick-lanes.sh|scripts/firebase-json-lanes.mjs)
      all=true ;;
    *.md|deploy.sh|.github/*|scripts/*)
      ;; # ships nothing
    firestore.rules|database.rules.json|storage.rules|firestore.indexes.json)
      on[rules]=true ;;
    functions/*)        on[functions]=true ;;
    apps/ezpayze/*)     on[ezpayze]=true ;;
    apps/roy/*)         on[roy]=true ;;
    apps/weather/*)     on[weather]=true ;;
    apps/verdict/*)     on[verdict]=true ;;
    *)                  on[portfolio]=true ;; # anything unclaimed ships with the site
  esac
done <<< "$files"

out="${GITHUB_OUTPUT:-/dev/stdout}"
for l in "${lanes[@]}"; do
  v=${on[$l]}
  [ "$all" = true ] && v=true
  echo "$l=$v" >> "$out"
  echo "lane $l: $v" >&2
done
