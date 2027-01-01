import { describe, expect, it } from 'vitest';
import { RIDER_STYLE_CATALOG } from '../data/riderStyles';
import { PRO_POSTURE_BY_ID, PRO_POSTURE_PROFILES } from '../data/proPostures';
import type { RiderStyleId } from '../types/ride';

const REQUIRED_POSTURES = ['cruise', 'climb', 'climb-stand', 'sprint', 'tuck'] as const;
const VALID_GRIPS = new Set(['tops', 'hoods', 'aero-hoods', 'drops']);
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const EXPECTED_IDS = [
  'tadej-pogacar',
  'remco-evenepoel',
  'isaac-del-toro',
  'paul-seixas',
  'tom-pidcock',
  'jasper-philipsen',
  'jonas-vingegaard',
] as const;

describe('pro cyclist individual posture datasets', () => {
  it('loads all 7 unique pro cyclists mapped to valid RiderStyleProfile archetypes', () => {
    const validArchetypes = new Set<RiderStyleId>([
      'power-climber',
      'aero-bullet',
      'mountain-spinner',
      'pure-sprinter',
      'agile-puncheur',
      'gc-allrounder',
    ]);
    expect(RIDER_STYLE_CATALOG.every((s) => validArchetypes.has(s.id))).toBe(true);
    expect(PRO_POSTURE_PROFILES).toHaveLength(7);
    const ids = PRO_POSTURE_PROFILES.map((p) => p.id);
    expect(new Set(ids).size).toBe(7);

    for (const id of EXPECTED_IDS) {
      const profile = PRO_POSTURE_BY_ID[id];
      expect(profile).toBeDefined();
      expect(validArchetypes.has(profile.archetypeId)).toBe(true);
      expect(profile.signatureBiomechanics.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('validates all 5 postures, finite kinematic params, angle ranges, and deduplicated YouTube IDs', () => {
    for (const profile of PRO_POSTURE_PROFILES) {
      const seenIds = new Set<string>();
      for (const v of profile.studyCorpus.videos) {
        expect(YT_ID_RE.test(v.videoId), `${profile.id} invalid videoId ${v.videoId}`).toBe(true);
        expect(seenIds.has(v.videoId), `${profile.id} duplicate videoId ${v.videoId}`).toBe(false);
        seenIds.add(v.videoId);
        expect(v.url).toContain(v.videoId);
        expect(v.title.trim().length).toBeGreaterThan(0);
      }
      expect(profile.studyCorpus.videosCataloged).toBe(profile.studyCorpus.videos.length);
      expect(profile.studyCorpus.visuallyInspectedCount).toBe(
        profile.studyCorpus.videos.filter((v) => v.visuallyInspected).length,
      );

      for (const posture of REQUIRED_POSTURES) {
        const pat = profile.postures[posture];
        expect(pat, `${profile.id} missing posture ${posture}`).toBeDefined();
        expect(VALID_GRIPS.has(pat.handGrip), `${profile.id}.${posture} grip ${pat.handGrip}`).toBe(
          true,
        );
        expect(pat.summary.trim().length).toBeGreaterThan(10);
        expect(pat.gripPattern.trim().length).toBeGreaterThan(5);

        for (const [k, pair] of Object.entries(pat.jointAnglesDeg)) {
          expect(Array.isArray(pair) && pair.length === 2, `${profile.id}.${posture}.${k}`).toBe(
            true,
          );
          expect(Number.isFinite(pair[0]) && Number.isFinite(pair[1])).toBe(true);
          expect(pair[0], `${profile.id}.${posture}.${k} min<=max`).toBeLessThanOrEqual(pair[1]);
        }

        for (const [k, val] of Object.entries(pat.kinematicParameters)) {
          expect(Number.isFinite(val), `${profile.id}.${posture}.kp.${k}`).toBe(true);
        }

        for (const detailVal of Object.values(pat.patterns)) {
          expect(detailVal.trim().length).toBeGreaterThan(5);
        }

        for (const sid of pat.supportingVideoIds) {
          expect(
            seenIds.has(sid),
            `${profile.id}.${posture} supportingVideoId ${sid} missing from corpus`,
          ).toBe(true);
        }
      }
    }
  });

  it('preserves key cross-rider biomechanical invariants', () => {
    const remco = PRO_POSTURE_BY_ID['remco-evenepoel'];
    const jasper = PRO_POSTURE_BY_ID['jasper-philipsen'];
    const jonas = PRO_POSTURE_BY_ID['jonas-vingegaard'];
    const pidcock = PRO_POSTURE_BY_ID['tom-pidcock'];

    expect(remco.postures.cruise.kinematicParameters.cdaMultiplier).toBeLessThan(
      jasper.postures.cruise.kinematicParameters.cdaMultiplier,
    );
    expect(jasper.postures.sprint.handGrip).toBe('drops');
    expect(jonas.postures.climb.kinematicParameters.pelvicRockScale).toBeLessThan(
      jasper.postures.climb.kinematicParameters.pelvicRockScale,
    );
    expect(pidcock.postures.tuck.handGrip).toBe('drops');
  });
});
