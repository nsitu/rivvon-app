import { normalizeSeamlessLoopCount } from './seamlessLoop.js';

export function createClipTimingPlan(duration, targetDuration, mode = 'native') {
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(targetDuration) || targetDuration <= 0) throw new Error('A positive clip and loop duration are required.');
    const ratio = targetDuration / duration;
    // Avoid adding a repetition for floating-point noise at an exact multiple.
    const nearest = Math.round(ratio);
    const aligned = nearest > 0 && Math.abs(ratio - nearest) <= 16 * Number.EPSILON * Math.max(1, ratio);
    const repetitions = mode === 'alignLoop' ? Math.max(1, aligned ? nearest : Math.ceil(ratio))
        : mode === 'fitLoop' ? Math.max(1, nearest) : null;
    const rate = repetitions == null ? 1 : repetitions * duration / targetDuration;
    return Object.freeze({ mode, duration, targetDuration, repetitions,
        rate: mode === 'alignLoop' ? Math.max(1, rate) : rate });
}

export function getSceneClipPlaybackMode(mode) {
    return mode === 'alignLoop' ? mode : 'fitLoop';
}

export function getClipLocalTime(time, plan) {
    const elapsed = Math.max(0, Number(time) || 0);
    const cycles = plan.repetitions == null ? elapsed / plan.duration : elapsed / plan.targetDuration * plan.repetitions;
    if (Math.abs(cycles - Math.round(cycles)) <= 16 * Number.EPSILON * Math.max(1, cycles)) return 0;
    return (cycles - Math.floor(cycles)) * plan.duration;
}

// Quantize one automatic cycle once, then repeat exactly that many frames.
export function getClipExportPeriod(duration, fps, loopCount = 1, manual = false) {
    if (!Number.isFinite(duration) || !Number.isFinite(fps) || !(duration > 0) || !(fps > 0)) throw new Error('Invalid export timing.');
    const frames = duration * fps;
    const cycleFrames = Math.max(1, Math.ceil(frames - 16 * Number.EPSILON * frames));
    const totalFrames = cycleFrames * (manual ? 1 : Math.max(1, loopCount));
    return { cycleFrames, totalFrames, targetDuration: cycleFrames / fps, duration: totalFrames / fps };
}

export function getVideoLoopPeriod(cycleDuration, fps, { loopCount, targetDuration } = {}) {
    const cycle = getClipExportPeriod(cycleDuration, fps);
    if (targetDuration != null && (!Number.isFinite(targetDuration) || targetDuration <= 0)) {
        throw new Error('The target duration must be positive.');
    }
    const repeats = targetDuration == null ? normalizeSeamlessLoopCount(loopCount)
        : Math.max(1, Math.round(targetDuration * fps / cycle.cycleFrames));
    const totalFrames = cycle.cycleFrames * repeats;
    if (!Number.isSafeInteger(totalFrames)) throw new Error('The loop contains too many frames to export.');
    return { ...cycle, repeats, totalFrames, duration: totalFrames / fps };
}

export function createClipExportTimingPlan(sourceDuration, targetDuration, mode, fps) {
    const sourcePlan = createClipTimingPlan(sourceDuration, targetDuration, mode);
    const overlap = Math.min(sourceDuration / 4, Math.max(0.18, 2 * sourcePlan.rate / fps));
    return { ...createClipTimingPlan(sourceDuration - overlap, targetDuration, mode), overlap };
}

export function getClipExportSample(time, plan) {
    const localTime = getClipLocalTime(time, plan);
    const tailTime = localTime + plan.overlap;
    const headTime = localTime - (plan.duration - plan.overlap);
    if (headTime <= 0) return { tailTime, headTime: 0, blend: 0 };
    const phase = headTime / plan.overlap;
    return { tailTime, headTime, blend: phase * phase * (3 - 2 * phase) };
}

function frameDifference(first, second) {
    let sum = 0;
    for (let pixel = 0; pixel < first.length; pixel += 4) {
        for (let channel = 0; channel < 3; channel++) {
            sum += ((first[pixel + channel] - second[pixel + channel]) / 255) ** 2;
        }
    }
    return Math.sqrt(sum / (first.length * 0.75));
}

export async function chooseClipExportTiming({ sourceDuration, targetDuration, mode, fps, sourceFps, knownLoop = false, readFrame }) {
    if (knownLoop) return { ...createClipTimingPlan(sourceDuration, targetDuration, mode), overlap: 0, trimmed: 0 };
    const crossfade = createClipExportTimingPlan(sourceDuration, targetDuration, mode, fps);
    const sourceFrameDuration = 1 / (sourceFps > 0 ? sourceFps : fps);
    const first = await readFrame(0);
    const next = await readFrame(Math.min(sourceFrameDuration, sourceDuration / 2));
    if (!first || !next) return crossfade;

    // A good join resembles normal frame-to-frame motion and still has a hard ceiling on visible changes.
    const tolerance = Math.min(0.075, Math.max(0.015, frameDifference(first, next) * 1.25));
    const maxTrim = Math.min(0.25, sourceDuration / 10);
    const trimCount = Math.min(6, Math.floor(maxTrim / sourceFrameDuration));
    for (let droppedFrames = 0; droppedFrames <= trimCount; droppedFrames++) {
        const trimmed = droppedFrames * sourceFrameDuration;
        const plan = createClipTimingPlan(sourceDuration - trimmed, targetDuration, mode);
        const step = Math.min(plan.rate / fps, plan.duration / 2);
        const lastSample = await readFrame(plan.duration - step);
        if (!lastSample || frameDifference(first, lastSample) > tolerance) continue;
        // A repeat can wrap between output frames. Check the end of that interval too.
        const endpoint = await readFrame(plan.duration - Math.min(step / 2, 0.0001));
        if (endpoint && frameDifference(first, endpoint) <= tolerance) return { ...plan, overlap: 0, trimmed };
    }
    return crossfade;
}
