#!/usr/bin/env bash
# Remove the symlinks (or copies) this repo installed into agent skill dirs.
# Only touches entries whose basename matches a skill folder in this repo.

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TARGETS=()
if [[ -n "${SKILLS_DIRS:-}" ]]; then
  IFS=':' read -r -a TARGETS <<< "$SKILLS_DIRS"
else
  TARGETS=(
    "$HOME/.agents/skills"
    "$HOME/.claude/skills"
    "$HOME/.codex/skills"
  )
fi

shopt -s nullglob
removed=0
for target_dir in "${TARGETS[@]}"; do
  [[ ! -d "$target_dir" ]] && continue
  echo "→ $target_dir"

  for skill_path in "$REPO_DIR"/*/; do
    skill_name="$(basename "$skill_path")"
    [[ ! -f "$skill_path/SKILL.md" ]] && continue

    target="$target_dir/$skill_name"
    if [[ -L "$target" ]]; then
      rm "$target"
      echo "  unlink  $skill_name"
      removed=$((removed + 1))
    elif [[ -d "$target" ]]; then
      # Only remove a copied directory if its contents match this repo (best-effort).
      if diff -rq "$skill_path" "$target" >/dev/null 2>&1; then
        rm -rf "$target"
        echo "  remove  $skill_name (copy)"
        removed=$((removed + 1))
      else
        echo "  skip    $skill_name (local edits detected — remove manually)"
      fi
    fi
  done
  echo
done

echo "Removed: $removed"
