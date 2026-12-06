import { describe, expect, it } from 'vitest';
import { createBackgroundLayerTimeline, getBackgroundLayerFrame, getBackgroundSceneLoopDuration, getSceneLoopPlan } from './backgroundAnimation.js';
import { getLoopDetails } from './loopReport.js';

const frame = (progress, variant = 'waves', reversed = false, layerCount = 4) =>
    getBackgroundLayerFrame({ progress, variant, reversed, layerCount });

describe('background layer interpolation', () => {
    it('crossfades the closing wrap segment and lands exactly on the first layer after a cycle', () => {
        expect(frame(0.875)).toEqual({ currentLayer: 3, nextLayer: 0, layerBlend: 0.5 });
        expect(frame(1)).toEqual({ currentLayer: 0, nextLayer: 1, layerBlend: 0 });
        expect(frame(2)).toEqual(frame(0));
    });
    it('ping-pongs without duplicating endpoints or blending the last layer straight to the first', () => {
        expect(frame(0.5, 'planes')).toEqual({ currentLayer: 3, nextLayer: 2, layerBlend: 0 });
        expect(frame(0.75, 'planes')).toEqual({ currentLayer: 2, nextLayer: 1, layerBlend: 0.5 });
        expect(frame(1, 'planes')).toEqual(frame(0, 'planes'));
    });
    it('supports reversed traversal and static arrays', () => {
        expect(frame(0.125, 'waves', true)).toEqual({ currentLayer: 3, nextLayer: 0, layerBlend: 0.5 });
        expect(frame(0.875, 'planes', true)).toEqual(frame(0.125, 'planes'));
        expect(frame(0.8, 'waves', false, 1)).toEqual({ currentLayer: 0, nextLayer: 0, layerBlend: 0 });
    });
});

describe('background timeline', () => {
    it('changes duration without changing the currently displayed phase', () => {
        const timeline = createBackgroundLayerTimeline();
        expect(timeline.getProgress(3, 12)).toBe(0.25);
        expect(timeline.getProgress(3, 60)).toBe(0.25);
        expect(timeline.getProgress(9, 60)).toBeCloseTo(0.35);
    });
    it('holds phase while animation is disabled and resets when the artwork clock is restored', () => {
        const timeline = createBackgroundLayerTimeline();
        timeline.getProgress(3, 12, { enabled: false });
        expect(timeline.getProgress(30, 12)).toBe(0.25);
        expect(timeline.getProgress(0, 12)).toBe(0);
    });
    it('rewinds from the current phase after a duration change', () => {
        const timeline = createBackgroundLayerTimeline();
        timeline.getProgress(3, 12);
        timeline.getProgress(3, 60);
        expect(timeline.getProgress(2, 60, { scrubbing: true })).toBeCloseTo(0.25 - 1 / 60);
        expect(timeline.getProgress(3, 60, { scrubbing: true })).toBeCloseTo(0.25);
    });
    it('exports absolute synthetic time without changing the preview anchor', () => {
        const timeline = createBackgroundLayerTimeline();
        timeline.getProgress(3, 12);
        timeline.getProgress(3, 60);
        expect(timeline.getProgress(0, 60, { deterministic: true })).toBe(0);
        expect(timeline.getProgress(60, 60, { deterministic: true })).toBe(1);
        expect(timeline.getProgress(9, 60)).toBeCloseTo(0.35);
    });
    it('restores a saved phase after changing duration without losing the interpolation', () => {
        const timeline = createBackgroundLayerTimeline();
        timeline.getProgress(3, 12);
        timeline.getProgress(3, 60);
        const saved = timeline.snapshot();
        timeline.reset();
        timeline.restore(saved, 3, 60, true);
        expect(timeline.getProgress(3, 60)).toBeCloseTo(0.25);
        expect(timeline.getProgress(9, 60)).toBeCloseTo(0.35);
    });
});

describe('background scene synchronization', () => {
    const context = () => ({ app: { undulationEnabled: true }, tileManager: {
        value: { getSeamlessLoopDuration: () => 12 },
    } });
    it.each([['waves', 4, 30, 90], ['planes', 6, 24, 29]])(
        'fits whole %s cycles near the source rate for existing synchronized scenes', (variant, layerCount, fps, repeats) => {
            const ctx = context();
            Object.assign(ctx.app, {
                animatedBackgroundEnabled: true, backgroundCycleDurationMode: 'custom', backgroundAnimationSyncEnabled: true,
            });
            Object.assign(ctx.tileManager.value, { variant, getLayerCount: () => layerCount, getFps: () => fps });
            expect(getSceneLoopPlan(ctx)).toMatchObject({ duration: 12, layerSourceFps: fps, layerRepeats: repeats });
        },
    );

    it('reports requested and encoded rates after fitting whole cycles', () => {
        const ctx = context();
        Object.assign(ctx.app, { animatedBackgroundEnabled: true, backgroundLayerTargetFps: 15 });
        Object.assign(ctx.tileManager.value, { variant: 'planes', getLayerCount: () => 6, getFps: () => 24 });
        const plan = getSceneLoopPlan(ctx);
        expect(plan).toMatchObject({ layerSteps: 10, layerRepeats: 18 });
        const cycle = getLoopDetails({}, 'none', plan, 12.1).cycleDetails.find(entry => entry.key === 'background-layers');
        expect(cycle.detail).toBe('Source 24 fps. Target 15.00 fps. Applied 14.88 fps.');
        expect(cycle.implication).toBe('Completes 18 times per scene loop.');
    });
    it('uses the common material loop, extending it only for slower artwork motion', () => {
        const ctx = context();
        expect(getBackgroundSceneLoopDuration(ctx)).toBe(12);
        ctx.app.artworkMotionMode = 'circularOrbit';
        ctx.app.viewerMotionLoopCount = 2;
        expect(getBackgroundSceneLoopDuration(ctx)).toBe(24);
        ctx.app.viewerMotionLoopCount = 0.5;
        expect(getBackgroundSceneLoopDuration(ctx)).toBe(12);
    });
    it('aligns recorded camera motion and lets the overview supply its texture-only loop', () => {
        const ctx = context();
        ctx.app.artworkMotionMode = 'recordedOrbit';
        ctx.cameraMotion = { hasRecording: { value: true }, getLoopDuration: () => 20 };
        expect(getBackgroundSceneLoopDuration(ctx)).toBe(24);
        ctx.getBackgroundLoopDuration = () => 6;
        expect(getBackgroundSceneLoopDuration(ctx)).toBe(6);
    });

    it('extends the scene for complete mirror-tile passes while retaining whole material and layer cycles', () => {
        const ctx = context();
        ctx.tileManager.value = {
            getSeamlessLoopDuration: () => 6, getEffectiveTileCount: () => 8, getLayerCount: () => 4,
        };
        Object.assign(ctx.app, {
            backgroundFlowEnabled: true, backgroundFlowSpeed: 2, animatedBackgroundEnabled: true,
            backgroundCycleDuration: 6, backgroundAnimationSyncEnabled: false,
        });

        expect(getSceneLoopPlan(ctx)).toMatchObject({
            materialDuration: 6, baseDuration: 6, duration: 12,
            flowTarget: 4, flowRepeats: 3, flowSpeed: 2, layerRepeats: 2,
        });
        expect(getSceneLoopPlan(ctx, { duration: 5 })).toMatchObject({
            duration: 5, flowRepeats: 1, flowSpeed: 1.6, layerRepeats: 1,
        });
    });

    it('fits an original-speed clip by considering longer scene cycles', () => {
        const ctx = context();
        Object.assign(ctx.app, {
            backgroundTextureEnabled: true, backgroundTextureSource: { kind: 'clip' },
            backgroundClipDuration: 8, backgroundClipPlaybackMode: 'native',
        });
        expect(getSceneLoopPlan(ctx)).toMatchObject({
            duration: 24, clip: { repetitions: 3, rate: 1 },
        });
        ctx.app.backgroundClipPlaybackMode = 'alignLoop';
        expect(getSceneLoopPlan(ctx)).toMatchObject({
            duration: 12, clip: { repetitions: 2, rate: 4 / 3 },
        });
    });

    it('can repeat an authored camera path when that keeps both camera and flow close to their requested rates', () => {
        const ctx = context();
        ctx.tileManager.value = { getSeamlessLoopDuration: () => 2, getEffectiveTileCount: () => 10 };
        Object.assign(ctx.app, { backgroundFlowEnabled: true, backgroundFlowSpeed: 1 });
        expect(getSceneLoopPlan(ctx, { mode: 'recordedOrbit', cameraDuration: 7 })).toMatchObject({
            duration: 20, flowRepeats: 2, flowSpeed: 1, cameraRepeats: 3, cameraRate: 1.05,
        });
    });
});
