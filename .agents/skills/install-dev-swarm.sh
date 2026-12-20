#!/bin/bash
# Install an extracted dev-swarm folder into the owner's existing shared skill layout.
# Run this explicitly as the user; no network, sudo, or Orca processes are required.
#
# BusinessWeb copy: adds a write-location check that is not in the original zip.
# Before any write, the real paths of all target parent directories are resolved.
# Default targets must resolve inside $HOME; the codex target may resolve inside
# $CODEX_HOME when the user sets it explicitly. Anything else is refused unless
# --allow-redirect is given. The resolved write locations are always printed first.
set -euo pipefail

usage() {
  echo "Usage: bash install-dev-swarm.sh [--allow-redirect]" >&2
  echo "  --allow-redirect  allow writing where a symlinked parent directory resolves outside the allowed root" >&2
}

allow_redirect=0
for arg in "$@"; do
  case "$arg" in
    --allow-redirect) allow_redirect=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; usage; exit 2 ;;
  esac
done

base="$(cd "$(dirname "$0")" && pwd)"
source_dir="$base/dev-swarm"
shared="$HOME/.agents/skills/dev-swarm"
claude="$HOME/.claude/skills/dev-swarm"
codex_home="${CODEX_HOME:-}"
codex="${codex_home:-$HOME/.codex}/skills/dev-swarm"

if [[ ! -f "$source_dir/SKILL.md" ]]; then
  echo "Missing dev-swarm/SKILL.md next to this installer." >&2
  exit 1
fi

# Print the real path a directory would have, following every symlink in the part
# that already exists; components that do not exist yet are appended as-is.
# Fails when a component exists but is not a directory (a file or dangling symlink).
resolve_dir() {
  local path="$1" rest="" name
  while [[ ! -d "$path" ]]; do
    if [[ -e "$path" || -L "$path" ]]; then
      echo "Not a directory (or a dangling symlink): $path; no changes made." >&2
      return 1
    fi
    name="$(basename "$path")"
    rest="/$name$rest"
    path="$(dirname "$path")"
  done
  path="$(cd -P "$path" && pwd -P)"
  if [[ "$path" == "/" ]]; then
    path=""
  fi
  printf '%s%s\n' "$path" "$rest"
}

inside() {
  # inside <path> <root>
  [[ "$2" == "/" || "$1" == "$2" || "$1" == "$2"/* ]]
}

home_root="$(resolve_dir "$HOME")"
codex_root="$home_root"
codex_root_label='$HOME'
if [[ -n "$codex_home" ]]; then
  codex_root="$(resolve_dir "$codex_home")"
  codex_root_label='$CODEX_HOME'
fi

shared_parent="$(resolve_dir "$(dirname "$shared")")"
claude_parent="$(resolve_dir "$(dirname "$claude")")"
codex_parent="$(resolve_dir "$(dirname "$codex")")"

echo "Write locations (real paths):"
echo "  copy    $shared_parent/dev-swarm"
echo "  symlink $claude_parent/dev-swarm"
echo "  symlink $codex_parent/dev-swarm"

redirected=0
check_root() {
  # check_root <real parent> <allowed real root> <root label>
  if ! inside "$1" "$2"; then
    echo "Outside $3 ($2): $1" >&2
    redirected=1
  fi
}
check_root "$shared_parent" "$home_root" '$HOME'
check_root "$claude_parent" "$home_root" '$HOME'
check_root "$codex_parent" "$codex_root" "$codex_root_label"

if [[ "$redirected" -eq 1 ]]; then
  if [[ "$allow_redirect" -ne 1 ]]; then
    echo "A target parent directory resolves outside its allowed root (symlinked parent?); no changes made." >&2
    echo "Re-run with --allow-redirect to write to the locations printed above." >&2
    exit 3
  fi
  echo "--allow-redirect given: writing to the locations printed above."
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
