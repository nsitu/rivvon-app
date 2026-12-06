import { describe, expect, it, vi } from 'vitest';
import { createClipTimingPlan, getClipLocalTime, getClipExportPeriod, getVideoLoopPeriod, createClipExportTimingPlan, getClipExportSample, chooseClipExportTiming } from './clipTiming.js';

describe('clip alignment', () => {
    const timing = { sourceDuration: 2, targetDuration: 4, mode: 'fitLoop', fps: 20, sourceFps: 20 };
    const pixel = value => new Uint8ClampedArray([value, value, value, 255]);

    it('preserves generated clips and fits whole repetitions without probing or blending', async () => {
        const readFrame = vi.fn();
        const plan = await chooseClipExportTiming({ ...timing, knownLoop: true, readFrame });
        expect(plan).toMatchObject({ duration: 2, repetitions: 2, rate: 1, overlap: 0, trimmed: 0 });
        expect(readFrame).not.toHaveBeenCalled();
    });

    it('preserves an uploaded clip that already joins cleanly', async () => {
        const plan = await chooseClipExportTiming({ ...timing, readFrame: async () => pixel(40) });
        expect(plan).toMatchObject({ duration: 2, overlap: 0, trimmed: 0 });
    });

    it('can drop trailing source frames to find a matching join while preserving the export length', async () => {
        const plan = await chooseClipExportTiming({ ...timing,
            readFrame: async time => pixel(time >= 1.9 ? 200 : 40),
        });
        expect(plan).toMatchObject({ duration: 1.9, overlap: 0, trimmed: 0.1, repetitions: 2, targetDuration: 4 });
        expect(getClipLocalTime(4, plan)).toBe(0);
    });

    it('retains the crossfade when dropping a few frames cannot close the join', async () => {
        const plan = await chooseClipExportTiming({ ...timing,
            readFrame: async time => pixel(time >= 1 ? 200 : 40),
        });
        expect(plan.overlap).toBeGreaterThan(0);
        expect(getClipLocalTime(4, plan)).toBe(0);
    });

    it.each([[10, 1], [18, 2], [25, 2], [58, 5]])('fits a target of %ss to %i whole loops', (targetDuration, repeats) => {
        expect(getVideoLoopPeriod(12, 30, { targetDuration, loopCount: 4 })).toMatchObject({
            repeats, cycleFrames: 360, totalFrames: 360 * repeats, duration: 12 * repeats,
        });
    });

    it('blends to the next clip start and repeats the same sampling schedule at the video boundary', () => {
        const plan = createClipExportTimingPlan(4.2, 8, 'fitLoop', 30);
        const repeatDuration = plan.targetDuration / plan.repetitions;
        const start = getClipExportSample(0, plan);
        const end = getClipExportSample(repeatDuration - 0.0001, plan);
        expect(start.tailTime).toBe(plan.overlap);
        expect(end.headTime).toBeCloseTo(start.tailTime, 3);
        expect(end.blend).toBeCloseTo(1);
        expect(getClipExportSample(repeatDuration, plan)).toEqual(start);
        expect(getClipExportSample(8, plan)).toEqual(start);
    });

    it.each([[8, 12, 2, 4 / 3], [20, 12, 1, 5 / 3], [6, 12, 2, 1], [0.1, 0.3, 3, 1], [60, 0.25, 1, 240]])('fits %ss into %ss at the smallest speed increase', (clip, loop, count, rate) => {
        const plan = createClipTimingPlan(clip, loop, 'alignLoop');
        expect(plan.repetitions).toBe(count); expect(plan.rate).toBeCloseTo(rate, 12); expect(plan.rate).toBeGreaterThanOrEqual(1);
        expect(plan.rate * loop / clip).toBeCloseTo(count, 12);
        expect(getClipLocalTime(loop, plan)).toBe(0); expect(getClipLocalTime(loop * 5, plan)).toBe(0);
        if (count > 1) expect((count - 1) * clip / loop).toBeLessThan(1);
    });
    it('maps synthetic timestamps, retains original speed, and does not append an endpoint frame', () => {
        const plan = createClipTimingPlan(8, 12, 'alignLoop');
        expect([0, 3, 6, 9, 12].map(t => getClipLocalTime(t, plan))).toEqual([0, 4, 0, 4, 0]);
        expect(getClipLocalTime(12, createClipTimingPlan(8, 12, 'native'))).toBe(4);
        const period = getClipExportPeriod(1.001, 30, 3);
        expect(period).toEqual({ cycleFrames: 31, totalFrames: 93, targetDuration: 31 / 30, duration: 93 / 30 });
        const aligned = createClipTimingPlan(8, period.targetDuration, 'alignLoop');
        expect(getClipLocalTime(period.duration, aligned)).toBeCloseTo(0, 10);
        expect(getClipLocalTime((period.totalFrames - 1) / 30, aligned)).toBeGreaterThan(0);
        expect(getClipExportPeriod(1.001, 30, 3, true).totalFrames).toBe(31);
    });
    it('can slow the clip to keep its speed close to the source while completing whole repeats', () => {
        const plan = createClipTimingPlan(8, 10, 'fitLoop');
        expect(plan).toMatchObject({ repetitions: 1, rate: 0.8 });
        expect([0, 5, 10, 20].map(t => getClipLocalTime(t, plan))).toEqual([0, 4, 0, 0]);
        expect(getClipExportPeriod(0.07, 100, 2).totalFrames).toBe(14);
    });
    it.each([0, -1, NaN, Infinity])('rejects invalid durations (%s)', value => {
        expect(() => createClipTimingPlan(value, 12, 'alignLoop')).toThrow();
        expect(() => createClipTimingPlan(8, value, 'alignLoop')).toThrow();
    });
});
