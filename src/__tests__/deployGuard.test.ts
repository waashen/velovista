import { describe, expect, it } from 'vitest';
// @ts-expect-error Pre-deploy guard script is plain ES module JS
import { evaluateDeployGitState } from '../../scripts/check-git-clean-pushed.mjs';

describe('evaluateDeployGitState', () => {
  it('allows deployment when working tree is clean and pushed to upstream', () => {
    const result = evaluateDeployGitState({
      porcelain: '',
      upstream: 'origin/main',
      aheadCount: 0,
    });
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it('blocks deployment when working tree has uncommitted or untracked changes', () => {
    const result = evaluateDeployGitState({
      porcelain: 'M  src/App.tsx\n?? wrangler.jsonc',
      upstream: 'origin/main',
      aheadCount: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/uncommitted or untracked/i);
  });

  it('blocks deployment when current branch has no upstream tracking branch', () => {
    const result = evaluateDeployGitState({
      porcelain: '',
      upstream: null,
      aheadCount: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/upstream.*GitHub/i);
  });

  it('blocks deployment when local branch has unpushed commits', () => {
    const result = evaluateDeployGitState({
      porcelain: '',
      upstream: 'origin/main',
      aheadCount: 2,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toMatch(/2 unpushed commit/i);
  });
});
