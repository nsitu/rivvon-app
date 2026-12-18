import { DEFAULT_CUSP_SPLIT_ANGLE } from './cuspSplitter.js';
import { rdpSimplify, smoothSimplifiedStroke } from './strokeSmoothing.js';

export const DEFAULT_CAPTURE_SMOOTHING = Object.freeze({
    rdpEpsilon: 2,
    cuspAngle: DEFAULT_CUSP_SPLIT_ANGLE,
    chaikinIterations: 2,
    splineSegments: 8
});

function isFinitePoint(point) {
    return Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

export function finalizeCapturedPaths(rawPaths, options = {}) {
    return finalizeCapturedDrawing(rawPaths, options)?.points ?? null;
}

// Keep only the simplified controls, so a scene can be resplit after capture
// without re-running noise reduction on dense or already rounded samples.
export function finalizeCapturedDrawing(rawPaths, options = {}) {
    if (!Array.isArray(rawPaths) || rawPaths.length === 0) {
        return null;
    }

    const validPaths = rawPaths
        .map(path => Array.isArray(path) ? path.filter(isFinitePoint) : [])
        .filter(path => path.length >= 2);

    if (validPaths.length === 0) {
        return null;
    }

    const settings = { ...DEFAULT_CAPTURE_SMOOTHING, ...options };
    const controlPaths = validPaths.map(path => {
        const simplified = rdpSimplify(path, settings.rdpEpsilon);
        // Preserve the existing fallback for nearly straight strokes.
        return simplified.length < 3
            ? { points: path, passthrough: true }
            : { points: simplified, passthrough: false };
    });
    const points = controlPaths.flatMap(path => path.passthrough
        ? [path.points] : smoothSimplifiedStroke(path.points, settings));
    return { points, controlPaths };
}
