# skills

Personal collection of agent skills, shared across machines via Git.

Each subdirectory is a self-contained skill following the [Agent Skills standard](https://agentskills.io) (a `SKILL.md` plus any `reference/` docs and `templates/` files it needs). The same folder works unchanged in Claude Code, Pi, Codex CLI, Gemini CLI, opencode, Cursor, and any other agent that reads `SKILL.md`.

## Layout

```
.
├── README.md
├── install.sh                    ← link/copy every skill into detected agent skill dirs
├── uninstall.sh                  ← remove them again
├── espees-payment-integration/
│   ├── SKILL.md
│   ├── README.md
│   ├── reference/
│   └── templates/
├── kingschat-oauth-integration/
│   ├── SKILL.md
│   ├── README.md
│   ├── reference/
│   └── templates/
└── ...
```

## Setup on a new machine

```bash
# 1. Clone wherever you keep your code
git clone git@github.com:<you>/skills.git ~/code/skills

# 2. Install into every detected agent skill directory
cd ~/code/skills
./install.sh
```

`install.sh` installs into:

| Target | When | Read by |
|---|---|---|
| `~/.agents/skills/` | always | Pi, Gemini CLI, opencode, Codex (repo scope), and other standard-compliant agents |
| `~/.claude/skills/` | if `~/.claude` exists | Claude Code (opencode also reads this path) |
| `~/.codex/skills/` | if `~/.codex` exists | Codex CLI (always copied — Codex skips symlinks) |

Add more targets with `--dir DIR`, or replace the auto-detected list entirely with `SKILLS_DIRS=/path/a:/path/b ./install.sh`.

Default mode is symlink, so `git pull` in the repo immediately updates the skills every agent sees. Use `./install.sh --copy` to copy instead (Codex is always copied regardless).

You can also use a skill in a single project without installing anything: put the skill folder (or a symlink to it) in `.agents/skills/` at the project root — most agents pick up project-level skills from there.

## Adding a new skill

1. Create a new directory: `mkdir my-new-skill && cd my-new-skill`. The directory name must equal the skill `name` (lowercase, hyphens).
2. Add a `SKILL.md` with frontmatter at the top:
   ```markdown
   ---
   name: my-new-skill
   description: What the skill does and when to use it. This is what the agent reads to decide whether to load the skill — keep it specific and under ~500 characters for maximum compatibility.
   ---

   # My New Skill
   ...
   ```
3. (Optional) add `reference/` and `templates/` subdirectories for long-form docs and copy-paste source.
4. Add a `README.md` for humans reading the repo on GitHub.
5. Commit, push, run `./install.sh --force` on every machine that needs it.

Keep the SKILL.md body agent-agnostic: no references to a specific agent, its tools, or its config paths. Refer to bundled files by relative path (`reference/…`, `templates/…`) so any agent can resolve them.

## Why symlinks

- Single source of truth in Git
- `git pull` is the only update step
- Per-machine local edits aren't accidentally committed (they show up as dirty in `git status`)
- Removing a skill is `rm` of the symlink — the source file isn't touched

## Skills currently in this repo

| Skill | What it does |
|---|---|
| `espees-payment-integration` | Integrate the ESPEES merchant payment gateway into a Next.js app — initiate, confirm, reconcile. |
| `kingschat-oauth-integration` | Add "Sign in with KingsChat" to a Next.js + NextAuth app via the non-standard post-redirect flow. |
