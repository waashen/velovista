# VeloTorq Agent Rules

## Deployment
- **Never deploy uncommitted or unpushed changes** (via CLI or MCP). Before deploying, confirm `git status --porcelain` is empty and `git rev-list @{u}..HEAD --count` is `0`; otherwise stop, commit, and push first.
- Always deploy with `npm run deploy:cf` (never raw `wrangler deploy`).

## Project Memory & Workflow
- **Use repo files as shared memory across conversations:**
  - `BACKLOG.md` — parent task board and single source of truth for status and priorities.
  - `docs/specs/*.md` — detailed child specs linked from `BACKLOG.md`.
  - `ARCHITECTURE.md` — codebase map (update when folders, routes, or core modules change).
  - `docs/private/MONETIZATION_PLAN.md` — gitignored founder launch plan (keep engineering details in `BACKLOG.md` / `docs/specs/`).
- **Update `BACKLOG.md` in the same commit** when completing an item or adding a child spec.
- **Verify (`npm test` / `npm run build`) and commit** before switching tasks, or use isolated git branches/worktrees for parallel work.
- **Do not switch dev ports (`5173`, `4173`, `8787`):** If a port is still occupied by a prior session, run `npm run stop:dev` instead of picking another port.
