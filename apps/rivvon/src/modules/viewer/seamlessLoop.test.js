import { describe, expect, it } from "vitest";
import { generateSineWavePoints } from './proceduralPaths.js';
import { TileManager } from './tileManager.js';
import {
  getSeamlessLoopDurationForMotionRate,
  normalizeMotionLoopDurationMultiplier,
} from "./seamlessLoop.js";

it('combines the layer cycles of every active texture', () => {
  const first = new TileManager();
  const second = new TileManager();
  first.variant = second.variant = 'waves';
  first.layerCount = 9;
  second.layerCount = 12;
  expect(first.getSeamlessLoopDuration(false, [first, second])).toBeCloseTo(1.2);
});

it('returns all animated sine-wave geometry parameters to their starting phase', () => {
  const settings = { phaseSpeed: -2.3, amplitudeCycleSpeed: 0.73, frequencyCycleSpeed: 0.17, sampleCount: 32 };
  const duration = 5;
  const first = generateSineWavePoints(settings, 0, duration);
  expect(generateSineWavePoints(settings, duration, duration)).toEqual(first);
  expect(generateSineWavePoints(settings, duration / 4, duration)).not.toEqual(first);
});

describe("motion loop rates", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 0.5, 1 / 3, 0.25, 0.2, 1 / 6, 1 / 7, 0.125])(
    "accepts supported duration multiplier %s",
    (value) => {
      expect(normalizeMotionLoopDurationMultiplier(value)).toBe(value);
    },
  );

  it("falls back to one material loop for unsupported rates", () => {
    expect(normalizeMotionLoopDurationMultiplier(0.4)).toBe(1);
  });

  it("scales motion duration without changing material loop duration", () => {
    const tileManager = {
      getSeamlessLoopDuration: () => 12,
    };

    expect(getSeamlessLoopDurationForMotionRate(tileManager, 0.5, false)).toBe(6);
    expect(getSeamlessLoopDurationForMotionRate(tileManager, 1 / 3, false)).toBe(4);
    expect(getSeamlessLoopDurationForMotionRate(tileManager, 3, false)).toBe(36);
  });
});
