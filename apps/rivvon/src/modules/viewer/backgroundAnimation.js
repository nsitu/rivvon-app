import { getSeamlessLoopDuration, normalizeMotionLoopDurationMultiplier } from './seamlessLoop.js';
import { createClipTimingPlan, getSceneClipPlaybackMode } from './clipTiming.js';
import { MAX_BACKGROUND_LAYER_TARGET_FPS } from '../../../../../packages/shared-types/src/scenePreset.js';

export const DEFAULT_BACKGROUND_CYCLE_DURATION = 12;
export const MIN_BACKGROUND_CYCLE_DURATION = 0.25;
export const MAX_BACKGROUND_CYCLE_DURATION = 120;

export function normalizeBackgroundCycleDuration(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed)
        ? Math.max(MIN_BACKGROUND_CYCLE_DURATION, Math.min(MAX_BACKGROUND_CYCLE_DURATION, parsed))
        : DEFAULT_BACKGROUND_CYCLE_DURATION;
}

export function normalizeBackgroundLayerTargetFps(value) {
    const fps = Number(value);
    return Number.isFinite(fps) && fps > 0 ? Math.min(MAX_BACKGROUND_LAYER_TARGET_FPS, fps) : 0;
}

export function usesBackgroundTargetCycleDuration(app) {
    return app.backgroundCycleDurationMode !== 'natural' && app.backgroundAnimationSyncEnabled === false;
}

const modulo = (value, divisor) => ((value % divisor) + divisor) % divisor;

export function getBackgroundImageMotionAngle(timeSeconds, loopDuration) {
    if (!(loopDuration > 0) || !Number.isFinite(loopDuration) || !Number.isFinite(timeSeconds)) return 0;
    return 2 * Math.PI * (modulo(timeSeconds, loopDuration) / loopDuration);
}

const ARTWORK_MOTION_MODES = ['circularTilt', 'circularOrbit', 'circularOrbitReverse', 'tumbleOrbit'];

export function getSceneLoopPlan(ctx, { mode = ctx.getBackgroundLoopDuration ? 'none' : ctx.app.artworkMotionMode, duration, cameraDuration } = {}) {
    const materialDuration = ctx.getBackgroundLoopDuration?.() ?? getSeamlessLoopDuration(
        ctx.tileManager.value,
        ctx.app.proceduralPathMode !== 'mobius' && !!ctx.app.undulationEnabled,
        3,
        ctx.tileManagers?.value,
    );
    const motionMultiplier = ARTWORK_MOTION_MODES.includes(mode)
        ? normalizeMotionLoopDurationMultiplier(ctx.app.viewerMotionLoopCount) : 1;
    const artworkMotionDuration = materialDuration * motionMultiplier;
    const authoredCameraDuration = cameraDuration ?? (mode === 'cinematic' && ctx.cinematicCamera?.hasROIs?.value
        ? ctx.cinematicCamera.getLoopDuration()
        : mode === 'recordedOrbit' && ctx.cameraMotion?.hasRecording?.value ? ctx.cameraMotion.getLoopDuration() : 0);
    // A scene cycle must contain whole material cycles and whole artwork paths.
    const quantum = Math.max(materialDuration, artworkMotionDuration);
    const baseDuration = authoredCameraDuration > 0
        ? quantum * Math.max(1, Math.ceil(authoredCameraDuration / quantum - 1e-9)) : quantum;
    const background = getBackgroundLoopPlan(ctx.app, ctx.tileManager.value, baseDuration, duration, quantum, authoredCameraDuration);
    const cameraRepeats = authoredCameraDuration > 0 && duration == null
        ? getWholeCycleCount(background.duration, authoredCameraDuration) : 0;
    return {
        ...background, materialDuration, artworkMotionDuration, authoredCameraDuration, cameraRepeats,
        joinTargetSpeed: ctx.app.isTubeJoinOffsetAnimating ? ctx.app.tubeJoinOffsetSpeed : 0,
        cameraRate: cameraRepeats > 0 ? cameraRepeats * authoredCameraDuration / background.duration : 1,
    };
}

export function getBackgroundSceneLoopDuration(ctx) {
    return getSceneLoopPlan(ctx).duration;
}

export function getWholeCycleCount(duration, period) {
    return Math.max(1, Math.round(duration / period));
}

function chooseLoopDuration(baseDuration, preferredPeriods, quantum, cameraPeriod) {
    if (!preferredPeriods.length) return baseDuration;
    const periods = cameraPeriod > 0 ? [...preferredPeriods, cameraPeriod] : preferredPeriods;
    const minimum = Math.round(baseDuration / quantum);
    const candidates = new Set(Array.from({ length: 8 }, (_, index) => minimum + index));
    for (const period of periods) {
        // Consider nearby multiples for long requests without scanning every possible duration.
        for (const repeats of [1, 2, 3, 4]) {
            const multiple = period * repeats / quantum;
            candidates.add(Math.max(minimum, Math.floor(multiple)));
            candidates.add(Math.max(minimum, Math.ceil(multiple)));
        }
    }
    let bestDuration = baseDuration;
    let bestScore = Infinity;
    for (const multiple of candidates) {
        const duration = multiple * quantum;
        const rateError = periods.reduce((sum, period) =>
            sum + Math.abs(Math.log(getWholeCycleCount(duration, period) * period / duration)), 0);
        // Trade off relative speed changes against longer loops.
        const score = rateError / periods.length + 0.12 * Math.log(duration / baseDuration);
        if (score < bestScore || (score === bestScore && duration < bestDuration)) {
            bestDuration = duration;
            bestScore = score;
        }
    }
    return bestDuration;
}

function getBackgroundLoopPlan(app, tileManager, baseDuration, fixedDuration, quantum, cameraPeriod) {
    const tileBaseVisible = app.backgroundBaseEnabled !== false;
    const layerSourceFps = tileManager?.getFps?.() || 30;
    const layerSteps = getBackgroundCycleFrameCount(
        tileManager?.getLayerCount?.() ?? tileManager?.arrayTextures?.[0]?.image?.depth,
        tileManager?.variant,
    );
    const layersEnabled = tileBaseVisible && app.animatedBackgroundEnabled && app.textureAnimationEnabled !== false && layerSteps > 0;
    const preferredLayerDuration = usesBackgroundTargetCycleDuration(app) ? normalizeBackgroundCycleDuration(app.backgroundCycleDuration)
        : layerSteps / (normalizeBackgroundLayerTargetFps(app.backgroundLayerTargetFps) || layerSourceFps);
    const layerTarget = layersEnabled ? preferredLayerDuration : 0;
    const flowTiles = tileBaseVisible && app.backgroundFlowEnabled
        ? tileManager?.getEffectiveTileCount?.() ?? tileManager?.tileCount ?? tileManager?.arrayTextures?.length ?? 0 : 0;
    const flowTargetSpeed = Math.max(0, Number(app.backgroundFlowSpeed) || 0);
    const flowTarget = flowTiles > 0 && flowTargetSpeed > 0 ? flowTiles / flowTargetSpeed : 0;
    const clipDuration = app.backgroundTextureEnabled && app.backgroundTextureSource?.kind === 'clip'
        ? Number(app.backgroundClipDuration) || 0 : 0;
    const clipTarget = app.backgroundClipPlaybackMode === 'alignLoop' ? 0 : clipDuration;
    const requestedPeriods = [layerTarget, flowTarget, clipTarget].filter(period => period > 0);
    const duration = fixedDuration ?? chooseLoopDuration(baseDuration, requestedPeriods, quantum, cameraPeriod);
    const rates = fitBackgroundRates({ layerTarget, flowTarget, flowTiles, layersEnabled }, duration);
    return {
        duration, baseDuration, layerTarget, layerSteps, layerSourceFps, flowTarget, flowTiles, flowTargetSpeed, ...rates,
        clip: clipDuration > 0 ? createClipTimingPlan(clipDuration, duration, getSceneClipPlaybackMode(app.backgroundClipPlaybackMode)) : null,
        imageMotion: app.backgroundTextureEnabled && app.backgroundTextureSource?.kind !== 'clip'
            && ['rotation', 'kenBurns'].includes(app.backgroundImageMotion?.mode) ? app.backgroundImageMotion.mode : null,
        water: Boolean(app.backgroundWaterEnabled),
    };
}

function fitBackgroundRates({ layersEnabled, layerTarget, flowTarget, flowTiles }, duration) {
    const layerRepeats = layersEnabled ? getWholeCycleCount(duration, layerTarget || duration) : 0;
    const flowRepeats = flowTarget ? getWholeCycleCount(duration, flowTarget) : 0;
    return { layerRepeats, flowRepeats, flowSpeed: flowRepeats * flowTiles / duration };
}

export function getBackgroundWaterTiming(time, duration) {
    const phase = modulo(time, duration) / duration;
    // Blend two time samples with matching values and derivatives at the seam.
    const blend = phase * phase * (3 - 2 * phase);
    return [phase * duration, (phase - 1) * duration, blend];
}

function getBackgroundCycleFrameCount(layerCount, variant) {
    const count = Math.max(1, Math.floor(Number(layerCount) || 1));
    if (count <= 1) return 0;
    return variant === 'waves' ? count : 2 * (count - 1);
}

export function getBackgroundNaturalCycleDuration(layerCount, variant, fps = 30) {
    return getBackgroundCycleFrameCount(layerCount, variant) / fps;
}

export function createBackgroundFlowTimeline() {
    let previous = null;
    return {
        reset() { previous = null; },
        getPosition(time, velocity, { deterministic, scrubbing }) {
            if (deterministic) return time * velocity;
            if (velocity === 0) {
                previous = null;
                return 0;
            }
            // Finish the elapsed interval at the old velocity so reversing starts
            // from the current tile position. Export uses its own absolute time.
            const position = previous && (time >= previous.time || scrubbing)
                ? previous.position + (time - previous.time) * previous.velocity
                : time * velocity;
            previous = { time, position, velocity };
            return position;
        },
    };
}

// Interpolate along the sequence, including its closing segment. Array layers
// themselves are discrete; the renderer must sample and mix these two layers.
export function getBackgroundLayerFrame({ layerCount, variant, reversed = false, progress }) {
    const steps = getBackgroundCycleFrameCount(layerCount, variant);
    if (!steps) return { currentLayer: 0, nextLayer: 0, layerBlend: 0 };
    const position = modulo((reversed ? -1 : 1) * progress, 1) * steps;
    const index = Math.floor(position);
    const layerAt = (step) => {
        const frame = modulo(step, steps);
        return variant === 'waves' ? frame : Math.min(frame, steps - frame);
    };
    return { currentLayer: layerAt(index), nextLayer: layerAt(index + 1), layerBlend: position - index };
}

// Keep a live phase anchor across duration changes. Export evaluates absolute
// synthetic time without changing that anchor or borrowing the preview phase.
export function createBackgroundLayerTimeline() {
    let previous = null;
    let phaseOffset = 0;
    return {
        reset() { previous = null; phaseOffset = 0; },
        snapshot() { return previous ? modulo(previous.phase, 1) : null; },
        restore(progress, timeSeconds, duration, enabled) {
            if (!Number.isFinite(progress)) return;
            const phase = modulo(progress, 1);
            const period = Math.max(0.001, duration);
            phaseOffset = phase - timeSeconds / period;
            previous = { phase, time: timeSeconds, period, enabled };
        },
        getProgress(timeSeconds, duration, { deterministic = false, enabled = true, scrubbing = false } = {}) {
            const time = Number.isFinite(timeSeconds) ? Math.max(0, timeSeconds) : 0;
            const period = Math.max(0.001, Number(duration) || DEFAULT_BACKGROUND_CYCLE_DURATION);
            if (deterministic) return time / period;
            if (previous && (time >= previous.time || scrubbing)) {
                const phase = previous.phase + (previous.enabled ? (time - previous.time) / previous.period : 0);
                phaseOffset = phase - time / period;
            } else if (previous) {
                phaseOffset = 0; // A restored/reset artwork clock starts a new timeline.
            }
            const phase = time / period + phaseOffset;
            previous = { time, period, phase, enabled };
            return phase;
        },
    };
}
