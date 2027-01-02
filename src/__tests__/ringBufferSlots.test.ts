import { describe, expect, it } from 'vitest';
import { Tree } from '@dgreenheck/ez-tree';
import {
  DEFAULT_MAX_ANCHOR_DRIFT_M,
  resolveRingBufferSlotUpdate,
} from '../engine3d';
import {
  getRequestedEzTreeTextureKeys,
  resetRequestedEzTreeTextureKeys,
} from '../engine3d/world/ezTreeTextures';

describe('VT-24 incremental ring-buffer slot updates', () => {
  it('populates the full window on initial load, teleport, or Float32 drift overflow', () => {
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 10,
        lastSlot: Number.NaN,
        count: 12,
        legDistM: 280,
        anchorZ: 0,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: true,
      startSlot: 10,
      endSlot: 22,
    });

    // Jump larger than buffer size -> full rebase
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 50,
        lastSlot: 10,
        count: 12,
        legDistM: 1400,
        anchorZ: 280,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: true,
      startSlot: 50,
      endSlot: 62,
    });

    // Small slot step, but anchor drifted past Float32 precision threshold -> full rebase
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 11,
        lastSlot: 10,
        count: 12,
        legDistM: 280 + DEFAULT_MAX_ANCHOR_DRIFT_M + 1,
        anchorZ: 280,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: true,
      startSlot: 11,
      endSlot: 23,
    });
  });

  it('no-ops when unchanged and updates only entering slots on forward/backward scrolling', () => {
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 10,
        lastSlot: 10,
        count: 12,
        legDistM: 290,
        anchorZ: 280,
      }),
    ).toEqual({
      changed: false,
      rebaseAnchor: false,
      startSlot: 10,
      endSlot: 10,
    });

    // Advance +1 -> update only leading slot 22
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 11,
        lastSlot: 10,
        count: 12,
        legDistM: 308,
        anchorZ: 280,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: false,
      startSlot: 22,
      endSlot: 23,
    });

    // Advance +3 -> update only leading slots 22, 23, 24
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: 13,
        lastSlot: 10,
        count: 12,
        legDistM: 364,
        anchorZ: 280,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: false,
      startSlot: 22,
      endSlot: 25,
    });

    // Reverse -2 (including negative indices) -> update only trailing slots -2, -1
    expect(
      resolveRingBufferSlotUpdate({
        firstSlot: -2,
        lastSlot: 0,
        count: 12,
        legDistM: -56,
        anchorZ: 0,
      }),
    ).toEqual({
      changed: true,
      rebaseAnchor: false,
      startSlot: -2,
      endSlot: 0,
    });
  });

  it('matches full-window rebuild coordinates bit-for-bit across 500 incremental steps', () => {
    const count = 24;
    const slotM = 6;
    const worldX = (slot: number) => Math.sin(slot * 0.17) * 14;
    const pool = new Array<{ slot: number; relZ: number; x: number }>(count);
    let lastSlot = Number.NaN;
    let anchorZ = 0;
    let updatedSlotCount = 0;

    for (let step = 0; step < 500; step++) {
      const legDistM = step * slotM;
      const firstSlot = Math.floor((legDistM - 12) / slotM);
      const plan = resolveRingBufferSlotUpdate({
        firstSlot,
        lastSlot,
        count,
        legDistM,
        anchorZ,
      });
      if (plan.changed) {
        lastSlot = firstSlot;
        if (plan.rebaseAnchor) {
          anchorZ = legDistM;
        }
        for (let slot = plan.startSlot; slot < plan.endSlot; slot++) {
          const idx = ((slot % count) + count) % count;
          pool[idx] = { slot, relZ: slot * slotM - anchorZ, x: worldX(slot) };
          updatedSlotCount += 1;
        }
      }

      // Compare rendered world positions (pool.relZ + (anchorZ - legDistM)) against full rebuild
      for (let i = 0; i < count; i++) {
        const expectedSlot = firstSlot + i;
        const idx = ((expectedSlot % count) + count) % count;
        const actual = pool[idx];
        expect(actual.slot).toBe(expectedSlot);
        expect(actual.x).toBe(worldX(expectedSlot));
        expect(actual.relZ + (anchorZ - legDistM)).toBe(expectedSlot * slotM - legDistM);
      }
    }

    // Massive work reduction vs 500 * 24 = 12,000 full-window updates
    expect(updatedSlotCount).toBeLessThan(700);
  });
});

describe('VT-24 slim ez-tree source alias and lazy per-biome textures', () => {
  it('generates valid alpine branch and leaf geometry while lazily requesting only pine/birch/aspen textures', () => {
    resetRequestedEzTreeTextureKeys();

    const pine = new Tree();
    pine.loadPreset('Pine Medium');
    pine.options.bark.type = 'pine';
    pine.options.leaves.type = 'pine';
    pine.generate();

    const birch = new Tree();
    birch.loadPreset('Aspen Medium');
    birch.options.bark.type = 'birch';
    birch.options.leaves.type = 'aspen';
    birch.generate();

    expect(pine.branchesMesh.geometry.attributes.position.count).toBeGreaterThan(20);
    expect(pine.leavesMesh.geometry.attributes.position.count).toBeGreaterThan(20);
    expect(birch.branchesMesh.geometry.attributes.position.count).toBeGreaterThan(20);
    expect(birch.leavesMesh.geometry.attributes.position.count).toBeGreaterThan(20);

    const requested = getRequestedEzTreeTextureKeys();
    expect(requested.bark).toEqual([
      'birch:ao',
      'birch:color',
      'birch:normal',
      'birch:roughness',
      'pine:ao',
      'pine:color',
      'pine:normal',
      'pine:roughness',
    ]);
    expect(requested.leaves).toEqual(['aspen', 'pine']);
    expect(requested.bark.some((k) => k.startsWith('oak:'))).toBe(false);
    expect(requested.leaves).not.toContain('oak');
  });
});
