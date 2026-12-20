#!/bin/bash
# Install an extracted dev-swarm folder into the owner's existing shared skill layout.
# Run this explicitly as the user; no network, sudo, or Orca processes are required.
set -euo pipefail

base="$(cd "$(dirname "$0")" && pwd)"
source_dir="$base/dev-swarm"
shared="$HOME/.agents/skills/dev-swarm"
claude="$HOME/.claude/skills/dev-swarm"
codex="${CODEX_HOME:-$HOME/.codex}/skills/dev-swarm"

if [[ ! -f "$source_dir/SKILL.md" ]]; then
  echo "Missing dev-swarm/SKILL.md next to this installer." >&2
  exit 1
fi

for link in "$claude" "$codex"; do
  if [[ -e "$link" || -L "$link" ]]; then
    if [[ ! -L "$link" || ! -d "$shared" || ! "$link" -ef "$shared" ]]; then
      echo "Existing different skill at $link; no changes made." >&2
      exit 1
    fi
  fi
done

if [[ -e "$shared" || -L "$shared" ]]; then
  if [[ ! -d "$shared" || -L "$shared" ]] || ! diff -qr "$source_dir" "$shared" >/dev/null; then
    echo "Existing different skill at $shared; no changes made." >&2
    exit 1
  fi
else
  mkdir -p "$(dirname "$shared")"
  # mkdir claims the exact path, refusing to overwrite a concurrently-created skill.
  mkdir "$shared"
  cp -R "$source_dir/." "$shared/"
fi

for link in "$claude" "$codex"; do
  if [[ ! -e "$link" && ! -L "$link" ]]; then
    mkdir -p "$(dirname "$link")"
    ln -s "$shared" "$link"
  fi
done

echo "Installed shared skill: $shared"
echo "Claude Code: /dev-swarm; Codex: \$dev-swarm. Start a new session if discovery is cached."
