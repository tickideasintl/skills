# kingschat-oauth-integration

Self-contained agent skill ([Agent Skills standard](https://agentskills.io)) for adding "Sign in with KingsChat" to a Next.js + NextAuth app. Works with Claude Code, Pi, Codex CLI, Gemini CLI, opencode, and any other agent that reads `SKILL.md`.

- **`SKILL.md`** — the agent reads this. Quick-start, env vars, gotchas, checklist.
- **`reference/`** — long-form docs (upstream guide, deep dive, troubleshooting log). Bundled so the skill works offline.
- **`templates/`** — ready-to-copy source files. Mirror the target Next.js project structure.

## Use from any machine

If you've cloned the skills repo and run `./install.sh` (see the parent `README.md`), this folder is linked into your agents' skill directories and discovered automatically. Just open a new project and ask your agent to "set up KingsChat sign-in using the kingschat-oauth-integration skill".

For a single project without installing globally, drop this folder (or a symlink) into `.agents/skills/` at the project root.

## Manual copy (without an agent)

```bash
cp -r templates/api/auth/kingschat-signin                <project>/src/app/api/auth/
cp -r templates/api/auth/kingschat-session-bridge        <project>/src/app/api/auth/
cp -r templates/api/auth/link-kingschat                  <project>/src/app/api/auth/
cp -r templates/api/test/kingschat-debug                 <project>/src/app/api/test/
cp    templates/components/auth/KingsChatButton.tsx      <project>/src/components/auth/
cp    templates/lib/kingschat-bridge-token.ts            <project>/src/lib/
cp    templates/types/kingschat.d.ts                     <project>/src/types/
cat   templates/.env.example                             >> <project>/.env
# then:
#  - paste templates/prisma-fragment.prisma into prisma/schema.prisma and migrate
#  - generate a server-only KINGSCHAT_BRIDGE_SECRET with openssl rand -base64 32
#  - paste the import and kingsChatTempAuthBranch from templates/lib/auth-credentials-branch.ts
#    into your CredentialsProvider.authorize() in src/lib/auth.ts
```
