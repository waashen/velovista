# VeloVista Deployment Rules

- **Never deploy uncommitted or unpushed changes.** This applies to Cloudflare Workers (`npm run deploy:cf`, `wrangler deploy`), standalone Workers (`workers/strava-oauth`), and any other deploy command or MCP action.
- Before deploying, verify both conditions are satisfied:
  1. `git status --porcelain` is completely empty (no modified, staged, or untracked files).
  2. `git rev-list @{u}..HEAD --count` equals `0` (all commits are pushed to GitHub).
- Always run `npm run deploy:cf` (which enforces this check via `scripts/check-git-clean-pushed.mjs`) instead of calling raw `wrangler deploy`.
- If uncommitted or unpushed changes exist when a deployment is requested, **stop** and commit + push those changes to GitHub first (asking the user for confirmation if needed) before deploying.
