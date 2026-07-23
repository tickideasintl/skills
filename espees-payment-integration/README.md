# espees-payment-integration

Self-contained agent skill ([Agent Skills standard](https://agentskills.io)) for integrating the ESPEES merchant payment gateway. Works with Claude Code, Pi, Codex CLI, Gemini CLI, opencode, and any other agent that reads `SKILL.md`.

- **`SKILL.md`** — the agent reads this. Quick-start, env vars, gotchas, checklist.
- **`reference/`** — long-form docs (raw API spec, deep dive). Bundled so the skill works offline.
- **`templates/`** — ready-to-copy source files. Mirror the target Next.js project structure.

## Use from any machine

If you've cloned the skills repo and run `./install.sh` (see the parent `README.md`), this folder is linked into your agents' skill directories and discovered automatically. Just open a new project and ask your agent to "set up ESPEES payments using the espees-payment-integration skill".

For a single project without installing globally, drop this folder (or a symlink) into `.agents/skills/` at the project root.

## Manual copy (without an agent)

```bash
cp -r templates/lib/espees-api.ts                            <project>/src/lib/
cp -r templates/api/payments/espees                          <project>/src/app/api/payments/
cp -r templates/components/payments                          <project>/src/components/
cp -r templates/app/payments/espees                          <project>/src/app/payments/
cat   templates/.env.example                                 >> <project>/.env
# then paste templates/prisma-fragment.prisma into prisma/schema.prisma and migrate
```
