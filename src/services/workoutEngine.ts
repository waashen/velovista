import type { WorkoutBlock, WorkoutDefinition } from '../types/ride';
import { clamp } from '../utils/math';

export interface ActiveWorkoutStep {
  blockIndex: number;
  block: WorkoutBlock;
  blockElapsedSec: number;
  blockRemainingSec: number;
  totalRemainingSec: number;
  isComplete: boolean;
}

export function getWorkoutStepAt(
  workout: WorkoutDefinition,
  elapsedSec: number,
): ActiveWorkoutStep {
  const safeElapsed = Math.max(0, elapsedSec);
  const totalSec =
    workout.blocks.reduce((sum, b) => sum + b.durationSec, 0) || workout.totalSec;
  const totalRemainingSec = Math.max(0, totalSec - safeElapsed);

  if (workout.blocks.length === 0) {
    return {
      blockIndex: 0,
      block: { label: 'Free Ride', durationSec: 0, ftpFactor: 0.7 },
      blockElapsedSec: 0,
      blockRemainingSec: 0,
      totalRemainingSec: 0,
      isComplete: true,
    };
  }

  let cursor = 0;
  for (let i = 0; i < workout.blocks.length; i++) {
    const block = workout.blocks[i];
    if (safeElapsed < cursor + block.durationSec) {
      const blockElapsedSec = safeElapsed - cursor;
      return {
        blockIndex: i,
        block,
        blockElapsedSec,
        blockRemainingSec: Math.max(0, block.durationSec - blockElapsedSec),
        totalRemainingSec,
        isComplete: false,
      };
    }
    cursor += block.durationSec;
  }

  const lastIdx = workout.blocks.length - 1;
  const lastBlock = workout.blocks[lastIdx];
  return {
    blockIndex: lastIdx,
    block: lastBlock,
    blockElapsedSec: lastBlock.durationSec,
    blockRemainingSec: 0,
    totalRemainingSec: 0,
    isComplete: true,
  };
}

export function computeWorkoutTargetWatts(
  ftpWatts: number,
  ftpFactor: number,
  biasPct: number,
): number {
  return clamp(Math.round(ftpWatts * ftpFactor * (biasPct / 100)), 50, 800);
}
