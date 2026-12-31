#!/usr/bin/env bash
# Copies a folder to a dated place and keeps the last seven copies
set -euo pipefail
shopt -s nullglob

readonly source=${1:?usage: backup.bash <folder> [target]}
readonly target=${2:-$HOME/backups}
readonly keep=7

log() { printf '\e[2m%(%H:%M:%S)T\e[0m %s\n' -1 "$*"; }
trap 'log "failed on line $LINENO"' ERR

copy="$target/$(date +%Y-%m-%d_%H%M%S)"
mkdir -p "$target"

previous=("$target"/20*/)
args=(--archive --delete)
if (( ${#previous[@]} )); then
  args+=(--link-dest="${previous[-1]}")
fi

log "copying $source"
rsync "${args[@]}" "$source/" "$copy/"
log "done, $(du -sh "$copy" | cut -f1)"

all=("$target"/20*/)
for (( i = 0; i < ${#all[@]} - keep; i++ )); do
  log "removing ${all[i]}"
  rm -rf -- "${all[i]}"
done
