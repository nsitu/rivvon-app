import { normalizeMotionLoopDurationMultiplier } from './seamlessLoop.js';

export function getAutoLoopDuration(info, motionMode, motionRate) {
    const materialDuration = info?.seamlessLoopDuration ?? 3;
    if (motionMode === 'cinematic') return info?.cinematicAutoDuration ?? materialDuration;
    if (motionMode === 'recordedOrbit') return info?.recordedCameraMotionDuration || materialDuration;

    const cyclicMotion = ['circularTilt', 'circularOrbit', 'circularOrbitReverse', 'tumbleOrbit'].includes(motionMode);
    return cyclicMotion
        ? materialDuration * Math.max(1, normalizeMotionLoopDurationMultiplier(motionRate))
        : materialDuration;
}

export function formatLoopDuration(value) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) return 'Off';
    return `${seconds.toFixed(seconds >= 10 ? 1 : 2)}s`;
}

export function describeAutoLoop(info, motionMode, duration, textureOnly = false) {
    const materialDuration = formatLoopDuration(info?.seamlessLoopDuration ?? 3);
    if (textureOnly) {
        return `The ${materialDuration} seamless texture loop returns tile placement, layer cycling, and conveyor flow to frame zero together.`;
    }

    if (motionMode === 'cinematic') {
        if (info?.hasROIs) {
            return `The authored camera loop is ${formatLoopDuration(info.cinematicDuration)}. It aligns to ${formatLoopDuration(info.cinematicAutoDuration)} so camera and material cycles land together.`;
        }
        return `Without an authored camera loop, the scene uses the ${materialDuration} seamless material loop.`;
    }
    if (motionMode === 'recordedOrbit') {
        return `Recorded camera motion, including its synthesized return path, repeats every ${formatLoopDuration(getAutoLoopDuration(info, motionMode))}.`;
    }

    const motionLabels = {
        circularTilt: 'Elliptical Tilt',
        circularOrbit: 'Circular Orbit (counterclockwise)',
        circularOrbitReverse: 'Circular Orbit (clockwise)',
        tumbleOrbit: 'Tumble Orbit',
    };
    const label = motionLabels[motionMode];
    if (label) {
        return `${label} follows the selected motion rate. Artwork and material cycles return together after ${formatLoopDuration(duration)}.`;
    }
    return `The ${materialDuration} seamless material loop returns enabled cycles to frame zero together.`;
}
