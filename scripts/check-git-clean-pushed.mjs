import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * Pure validator for pre-deploy git cleanliness & push status.
 * @param {{ porcelain: string; upstream: string | null; aheadCount: number }} state
 * @returns {{ ok: boolean; errors: string[] }}
 */
export function evaluateDeployGitState({ porcelain, upstream, aheadCount }) {
  const errors = [];
  const trimmedPorcelain = (porcelain ?? '').trim();
  if (trimmedPorcelain.length > 0) {
    errors.push(
      `Working tree has uncommitted or untracked changes:\n${trimmedPorcelain}`,
    );
  }
  if (!upstream || !upstream.trim()) {
    errors.push(
      'Current branch has no upstream tracking branch on GitHub. Push with `git push -u origin <branch>` first.',
    );
  } else if (aheadCount > 0) {
    errors.push(
      `Branch is ahead of ${upstream.trim()} by ${aheadCount} unpushed commit(s). Push to GitHub first.`,
    );
  }
  return { ok: errors.length === 0, errors };
}

function readGit(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function runCli() {
  const porcelain = readGit(['status', '--porcelain']);
  let upstream = null;
  let aheadCount = 0;

  try {
    upstream = readGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    const aheadText = readGit(['rev-list', '@{u}..HEAD', '--count']);
    aheadCount = Number.parseInt(aheadText, 10) || 0;
  } catch {
    upstream = null;
  }

  const result = evaluateDeployGitState({ porcelain, upstream, aheadCount });
  if (!result.ok) {
    console.error('\n[deploy blocked] Cannot deploy code that is not committed and pushed to GitHub.\n');
    for (const err of result.errors) {
      console.error(`- ${err}\n`);
    }
    console.error('Commit and push your changes first (`git add ... && git commit -m "..." && git push`), then retry `npm run deploy:cf`.\n');
    process.exit(1);
  }

  console.log(`[deploy check ok] Working tree is clean and synced with ${upstream}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
