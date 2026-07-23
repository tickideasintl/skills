#!/usr/bin/env bash
# Install every skill in this repo into the skill directories of the coding
# agents present on this machine. Skills follow the Agent Skills standard
# (https://agentskills.io), so the same folder works for Claude Code, Pi,
# Codex CLI, Gemini CLI, opencode, and others.
#
# Default targets:
#   ~/.agents/skills   always      (shared standard path: Pi, Gemini CLI, opencode, …)
#   ~/.claude/skills   if ~/.claude exists  (Claude Code)
#   ~/.codex/skills    if ~/.codex exists   (Codex CLI — always copied, Codex skips symlinks)
#
# Default mode is symlink, so `git pull` updates skills in place.
# Pass --copy to copy everywhere. Pass --force to overwrite existing skills.
# Pass --dir DIR (repeatable) to add extra target directories.
# Set SKILLS_DIRS (colon-separated) to replace the auto-detected targets.

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

MODE="symlink"
FORCE=0
EXTRA_DIRS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --copy)  MODE="copy"; shift ;;
    --force) FORCE=1; shift ;;
    --dir)
      [[ $# -lt 2 ]] && { echo "--dir requires an argument" >&2; exit 2; }
      EXTRA_DIRS+=("$2"); shift 2 ;;
    --help|-h)
      cat <<EOF
Usage: $0 [--copy] [--force] [--dir DIR]...

  --copy      Copy skills instead of symlinking them.
  --force     Overwrite existing entries in the target directories.
  --dir DIR   Additional target directory (repeatable).

Default: symlink into every detected agent skill directory.
Set SKILLS_DIRS (colon-separated) to replace the auto-detected targets.
EOF
      exit 0
      ;;
    *)
      echo "Unknown flag: $1" >&2
      exit 2
      ;;
  esac
done

TARGETS=()
if [[ -n "${SKILLS_DIRS:-}" ]]; then
  IFS=':' read -r -a TARGETS <<< "$SKILLS_DIRS"
else
  TARGETS+=("$HOME/.agents/skills")
  [[ -d "$HOME/.claude" ]] && TARGETS+=("$HOME/.claude/skills")
  [[ -d "$HOME/.codex" ]] && TARGETS+=("$HOME/.codex/skills")
fi
TARGETS+=(${EXTRA_DIRS[@]+"${EXTRA_DIRS[@]}"})

echo "Installing skills from: $REPO_DIR"
echo

shopt -s nullglob
installed=0
skipped=0
for target_dir in "${TARGETS[@]}"; do
  mkdir -p "$target_dir"

  # Codex ignores symlinked skills, so always copy into ~/.codex.
  target_mode="$MODE"
  [[ "$target_dir" == "$HOME/.codex/"* ]] && target_mode="copy"

  echo "→ $target_dir  (mode: $target_mode)"

  for skill_path in "$REPO_DIR"/*/; do
    skill_name="$(basename "$skill_path")"
    [[ ! -f "$skill_path/SKILL.md" ]] && continue

    target="$target_dir/$skill_name"

    if [[ -e "$target" || -L "$target" ]]; then
      if [[ "$FORCE" -eq 1 ]]; then
        rm -rf "$target"
      else
        echo "  skip  $skill_name  (already exists; use --force to overwrite)"
        skipped=$((skipped + 1))
        continue
      fi
    fi

    if [[ "$target_mode" == "copy" ]]; then
      cp -R "$skill_path" "$target"
      echo "  copy  $skill_name"
    else
      ln -s "${skill_path%/}" "$target"
      echo "  link  $skill_name"
    fi
    installed=$((installed + 1))
  done
  echo
done

echo "Installed: $installed   Skipped: $skipped"
