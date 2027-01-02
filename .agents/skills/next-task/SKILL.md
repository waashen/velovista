---
name: next-task
description: >-
  Picks up and executes the next ready [AGENT] task from BACKLOG.md end-to-end
  with pre-flight git checks, verification (npm test & npm run build), and
  BACKLOG.md updates. Use this skill when the user asks to "pick up the next
  task", "work on the next backlog item", "start the next VT task", or hands off
  a specific VT-XX task ID from BACKLOG.md.
---

# VeloTorq Next-Task Pickup Workflow

Use this procedure whenever the user asks to pick up the next task (or a named
`VT-XX` task) from `BACKLOG.md`.

## Step 1 — Pre-Flight, Merge-State Audit & Task Selection
1. Check working tree and branch state:
   - Run `git status --porcelain`, `git branch --show-current`, and
     `git branch --no-merged main`.
   - If the working tree has unrelated uncommitted changes, **stop** and ask the
     user whether to stash/commit them or use an isolated git branch/worktree.
2. Read `BACKLOG.md` (top to bottom) and `ARCHITECTURE.md`.
3. **Audit merge state of completed tasks:**
   - Check every `feat/vt-*` branch returned by `git branch --no-merged main`.
     If a `VT-XX` task is already implemented on an unmerged branch, **do not
     duplicate it**—report the unmerged branch to the user and ask whether to
     merge it into `main` first or skip to the next independent `[AGENT]` task.
   - Check any `[x]` task in `BACKLOG.md` tagged `*(pending merge: <branch>)*`:
     verify via `git branch --merged main` whether `<branch>` is now merged into
     `main`. If merged, update its tag to `*(merged)*`; if still unmerged, flag
     it to the user before building dependent work on top of it.
4. Select the target task:
   - If the user named specific ID(s) (e.g., `VT-01`, `VT-03`), pick those.
   - Otherwise, pick the **first unchecked `- [ ]` task tagged `[AGENT]`** that
     does not already have an unmerged `feat/vt-xx` branch (skip `[HUMAN]` tasks).
   - If the task links a child spec in `docs/specs/*.md`, read that spec in full
     before making edits.
5. **Rename newly created conversation with the task ID:**
   - Using the `conversations` skill (`GetConversation` for
     `$ANTIGRAVITY_CONVERSATION_ID`), check whether `annotations.title` is empty
     (i.e. a newly created conversation with no custom title yet).
   - If empty, call `UpdateConversation` to set `annotations.title` to
     `"<VT-XX>: <Short Task Title>"` (e.g., `"VT-01: Strava Overrides & Proxy Lock"`).
   - If the conversation already has a custom title (or if the local API is
     unavailable), leave the title unchanged and continue without blocking.

## Step 2 — Verify Task Against Codebase & Resolve Ambiguities *(Before Coding)*
Before creating a branch or editing any file, carefully verify the selected task:
1. **Check for codebase drift:** Inspect every referenced file, config
   (`wrangler.jsonc`, `public/sw.js`, `vite.config.ts`, migrations), and related
   code path to confirm:
   - The task (or part of it) is **not already implemented**.
   - Referenced paths, line numbers, routes, and schemas still match the live
     codebase (never accidentally drop existing live routes/bindings such as
     `/ops/*`).
2. **Cross-check consistency:** Confirm the task aligns with `AGENTS.md`,
   `ARCHITECTURE.md`, any linked `docs/specs/*.md`, and `docs/private/MONETIZATION_PLAN.md`
   *(if present locally)*.
3. **Gate on clarity:**
   - If the task is already done or partially stale, report what you found and
     confirm next steps before editing.
   - If any product, UX, pricing, entitlement, or edge-case behavior is
     ambiguous or contradictory, **stop and ask concise clarifying questions**
     before writing code.
   - Once verified and unambiguous, confirm scope in one line (e.g., *"Verified
     `VT-01` against `App.tsx` & `SettingsSummaryModal.tsx`; starting on branch
     `feat/vt-01-strava-overrides`"*).

## Step 3 — Branch & Implement
1. Unless the user explicitly asked to work directly on `main`, create a clean
   feature branch: `git checkout -b feat/vt-xx-short-slug`.
2. Implement the task cleanly following `AGENTS.md` and `ARCHITECTURE.md`.
   - If the task depends on external dashboard secrets or remote migrations
     (e.g., Turnstile keys, Stripe secrets, remote D1 apply), implement the code
     with safe env-var guards and unit tests, then note the exact founder setup
     command in your final summary rather than blocking or hardcoding secrets.
   - If starting a local dev server for QA, never switch ports (`5173`/`4173`/`8787`);
     use `npm run stop:dev` if occupied.
3. **Write high-signal unit & regression tests (`src/__tests__/`):**
   - **Red → Green proof for bug fixes:** Write the reproducing regression test
     *first*, run it, and confirm it fails for the expected reason before
     applying the fix, then re-run to confirm it passes.
   - **Test real seams (not mocked mirrors):**
     - For Cloudflare Worker routes (`workers/`), test `fetch(request, env)`
       directly with in-memory D1/fetch stubs (CORS, `Origin`, rate limits,
       signatures, idempotency, cap races, OTP lockouts).
     - For stateful domain code (`RideSession`, `trainerBluetooth`,
       `workoutEngine`), test realistic multi-tick / multi-event sequences and
       real-world protocol/parser edge cases (fixtures in `src/__tests__/fixtures/`
       when helpful).
   - **No weakening existing tests:** Never `.skip`, delete, or loosen existing
     assertions to force a green build; if a spec change genuinely invalidates an
     old assertion, explicitly list and justify it in the handoff summary.

## Step 4 — Test, Verify & Update Shared Memory
1. **Run tests covering new code, regressions & UI seams:**
   - Run targeted new/regression test file(s) (`npx vitest run <file>`) first.
   - Run the full test suite (`npm test`) and production build (`npm run build`)
     — all tests and TypeScript/Vite checks must pass with zero skipped or
     failing tests.
   - For tasks touching UI, routing, modals, YouTube controls, or 3D overlays,
     run a quick browser smoke check against `localhost:5173` (interactive check
     + zero console errors).
2. Update `BACKLOG.md`:
   - Change `- [ ]` → `- [x]` for the completed `VT-XX` task and record its merge
     state:
     - On a feature branch: append `*(pending merge: feat/vt-xx-...)*`.
     - When committing directly to `main` (or right after merging the branch into
       `main`): mark `*(merged)*`.
   - Keep existing `VT-XX` IDs immutable; if adding follow-up tasks, use the
     **next free ID** listed at the top of `BACKLOG.md` and increment it.
3. Update `ARCHITECTURE.md` if top-level folders, routes, or core modules changed.
4. Commit all changes (code + tests + `BACKLOG.md`) in a single clean commit
   referencing the task ID (e.g., `feat(VT-01): ...` or `fix(VT-03): ...`).

## Step 5 — Handoff (Never Auto-Deploy)
- **Never** run `npm run deploy:cf` or merge/push unattended unless the user
  explicitly asked.
- Report concisely:
  1. Completed task ID & branch/commit hash.
  2. Summary of changes, new/regression test files added (noting any modified
     legacy assertions), and verification counts (`npm test` + `npm run build`).
  3. Any manual dashboard/secret step **or** 2–3 bullet physical hardware QA
     checklist (required whenever BLE/FTMS/HRM code changes).
  4. The next ready `[AGENT]` task ID in `BACKLOG.md`, asking whether to push/merge
     or continue to the next task.
