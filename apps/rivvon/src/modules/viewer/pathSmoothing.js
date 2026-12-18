import { Box3, CatmullRomCurve3, LineCurve3, Vector3 } from 'three';
import { DEFAULT_CUSP_SPLIT_ANGLE, resolveCuspPaths, splitAtCusps2D } from './cuspSplitter.js';
import { deriveSmoothPathNodes, sampleSmoothDrawingPaths, sampleSvgNodes } from './svgNodes.js';

const EPSILON = 1e-9;

export function normalizePathSmoothingAmount(value) {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}

function recoverOriginalPaths(sourcePaths, captureControlPaths) {
    // Captures retain the original stroke grouping, so two intentionally
    // separate strokes that touch don't have to be inferred from endpoints.
    if (captureControlPaths?.length) {
        const counts = captureControlPaths.map(path => path.passthrough ? 1
            : splitAtCusps2D(path.points, DEFAULT_CUSP_SPLIT_ANGLE).length);
        if (counts.reduce((total, count) => total + count, 0) === sourcePaths.length) {
            let offset = 0;
            return counts.map(count => {
                const parts = sourcePaths.slice(offset, offset + count);
                offset += count;
                return parts.flatMap((part, index) => index && parts[index - 1].length && part.length
                    && parts[index - 1].at(-1).distanceToSquared(part[0]) < 1e-12
                    ? part.slice(1) : part);
            });
        }
    }
    return resolveCuspPaths(sourcePaths, DEFAULT_CUSP_SPLIT_ANGLE, false).map(path => path.points);
}

function originalOutline(points, forceOpen = false) {
    const unique = [];
    for (const point of points) {
        if (!unique.length || point.distanceToSquared(unique.at(-1)) > 1e-16) unique.push(point);
    }
    if (unique.length < 2) return null;
    const closed = !forceOpen && unique.length > 3 && unique[0].distanceToSquared(unique.at(-1)) < 1e-12;
    if (closed) unique[unique.length - 1] = unique[0];
    const size = new Box3().setFromPoints(unique).getSize(new Vector3());
    return { points: unique, closed, size: Math.max(size.x, size.y, size.z) };
}

function matchingPath(source, candidates, used, allowAuthoredClosure = false) {
    let match = -1;
    let best = Infinity;
    const toleranceSquared = Math.max(1e-6, source.size * 0.02) ** 2;
    for (let i = 0; i < candidates.length; i++) {
        if (used.has(i)) continue;
        const target = candidates[i];
        const closesAuthoredOutline = allowAuthoredClosure && target.closed && !source.closed;
        if (target.closed !== source.closed && !closesAuthoredOutline) continue;
        const start = source.points[0].distanceToSquared(target.points[0]);
        const end = source.points.at(-1).distanceToSquared(closesAuthoredOutline ? target.nodes.at(-1) : target.points.at(-1));
        if (start <= toleranceSquared && end <= toleranceSquared && start + end < best) {
            match = i;
            best = start + end;
        }
    }
    return match;
}

function parameterize(points) {
    const distances = [0];
    for (let i = 1; i < points.length; i++) {
        distances.push(distances.at(-1) + points[i].distanceTo(points[i - 1]));
    }
    const length = distances.at(-1);
    return distances.map(distance => distance / length);
}

function intervalIndex(values, fraction) {
    let low = 0;
    let high = values.length - 1;
    while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        if (values[mid] <= fraction) low = mid;
        else high = mid;
    }
    return low;
}

function interpolatePolyline(points, fractions, fraction) {
    if (fraction <= 0) return points[0].clone();
    if (fraction >= 1) return points.at(-1).clone();
    const index = intervalIndex(fractions, fraction);
    const t = (fraction - fractions[index]) / (fractions[index + 1] - fractions[index]);
    return points[index].clone().lerp(points[index + 1], t);
}

function nodeKey(point) {
    return `${point.x},${point.y},${point.z}`;
}

// Match shared anchors where possible so smoothing a corner doesn't shift
// the correspondence of the rest of the outline along its length.
function sharedAnchorFractions(source, fractions, target, curve) {
    const positions = new Map();
    source.points.forEach((point, index) => {
        const key = nodeKey(point);
        if (!positions.has(key)) positions.set(key, []);
        positions.get(key).push(fractions[index]);
    });
    const sourceAnchors = [0];
    const targetAnchors = [0];
    const lengths = curve.getLengths();
    const spans = target.closed ? target.nodes.length : target.nodes.length - 1;
    for (let i = 1; i < spans; i++) {
        const sourceFraction = positions.get(nodeKey(target.nodes[i]))?.find(fraction =>
            fraction > sourceAnchors.at(-1) + EPSILON && fraction < 1 - EPSILON);
        if (sourceFraction === undefined) continue;
        const sample = i / spans * (lengths.length - 1);
        const index = Math.floor(sample);
        const targetFraction = (lengths[index] + (lengths[index + 1] - lengths[index]) * (sample - index)) / lengths.at(-1);
        if (targetFraction <= targetAnchors.at(-1) + EPSILON || targetFraction >= 1 - EPSILON) continue;
        sourceAnchors.push(sourceFraction);
        targetAnchors.push(targetFraction);
    }
    sourceAnchors.push(1);
    targetAnchors.push(1);
    return { sourceAnchors, targetAnchors };
}

function mapFraction(from, to, fraction) {
    if (fraction <= 0 || fraction >= 1) return fraction;
    const index = intervalIndex(from, fraction);
    const t = (fraction - from[index]) / (from[index + 1] - from[index]);
    return to[index] + (to[index + 1] - to[index]) * t;
}

function blendOutline(source, target, amount) {
    if (!target) return { ...source, nodes: source.points };
    const curve = target.nodes.length === 2
        ? new LineCurve3(target.nodes[0], target.nodes[1])
        : new CatmullRomCurve3(target.nodes, target.closed, 'centripetal');
    const divisions = target.points.length - 1;
    curve.arcLengthDivisions = Math.max(200, divisions * 2);
    const fractions = parameterize(source.points);
    const { sourceAnchors, targetAnchors } = sharedAnchorFractions(source, fractions, target, curve);

    // Retain original vertices and add samples from the rounded curve. At
    // low strength fine outline detail survives even when the fully smoothed
    // path has far fewer anchors than the original artwork.
    const parameters = [...fractions, ...sourceAnchors];
    for (let i = 0; i <= divisions; i++) {
        parameters.push(mapFraction(targetAnchors, sourceAnchors, i / divisions));
    }
    parameters.sort((a, b) => a - b);
    const points = [];
    let previous = -Infinity;
    for (const fraction of parameters) {
        if (fraction - previous < EPSILON && fraction !== 1) continue;
        if (fraction === previous) continue;
        previous = fraction;
        const sourcePoint = interpolatePolyline(source.points, fractions, fraction);
        const point = sourcePoint.lerp(curve.getPointAt(mapFraction(sourceAnchors, targetAnchors, fraction)), amount);
        if (!points.length || point.distanceToSquared(points.at(-1)) > 1e-16) points.push(point);
    }
    if (source.closed) points[points.length - 1] = points[0].clone();
    return { points, nodes: source.closed ? points.slice(0, -1) : points, closed: source.closed };
}

/** Blend continuous source outlines toward the established full smoothing mode. */
export function samplePathSmoothing(sourcePaths, svgNodes, captureControlPaths, amount = 1) {
    const strength = normalizePathSmoothingAmount(amount);
    const smoothed = svgNodes?.length ? sampleSvgNodes(svgNodes) : sampleSmoothDrawingPaths(sourcePaths, captureControlPaths);
    if (strength === 1) return smoothed;

    const originals = recoverOriginalPaths(sourcePaths, captureControlPaths).map(originalOutline).filter(Boolean);
    const used = new Set();
    return originals.map(source => {
        const index = matchingPath(source, smoothed, used);
        if (index >= 0) used.add(index);
        // Some SVG imports omit very short paths or have differently sampled
        // seams. In that case smooth the unmatched original outline itself
        // instead of blending it with an unrelated stroke.
        const target = index >= 0 ? smoothed[index] : sampleSmoothDrawingPaths([source.points])[0];
        return blendOutline(source, target, strength);
    });
}

/** Smooth each section independently after cusp splitting has chosen its endpoints. */
export function sampleSplitPathSmoothing(cuspPaths, svgNodes, captureControlPaths, cuspAngle, amount = 1) {
    const strength = normalizePathSmoothingAmount(amount);
    if (strength === 0) {
        return cuspPaths.map(path => ({ ...path, nodes: null, closed: false }));
    }
    const authored = svgNodes?.length ? sampleSvgNodes(svgNodes) : [];
    const used = new Set();
    const captureSections = (captureControlPaths || []).flatMap(path => {
        const parts = path.passthrough ? [path.points] : splitAtCusps2D(path.points, cuspAngle);
        return parts.map(points => ({
            points: points.map(point => new Vector3(point.x, point.y, point.z ?? 0)),
            simplify: path.passthrough,
        }));
    });
    const hasCaptureSections = captureSections.length === cuspPaths.length;

    return cuspPaths.flatMap((path, index) => {
        const { splitCusps } = path;
        const split = splitCusps.start || splitCusps.end;
        const source = originalOutline(path.points, split);
        if (!source) return [];

        // Authored nodes are still preferred for complete SVG outlines.
        // A split section instead derives anchors from that section alone,
        // which prevents the spline from crossing the selected cusp.
        const match = split ? -1 : matchingPath(source, authored, used, true);
        let target;
        if (match >= 0) {
            used.add(match);
            target = authored[match];
            if (target.closed && !source.closed) {
                source.closed = true;
                source.points.push(source.points[0]);
            }
        } else {
            const controls = hasCaptureSections ? captureSections[index] : null;
            const matchesControls = controls && controls.points[0].distanceToSquared(source.points[0]) < 1e-12
                && controls.points.at(-1).distanceToSquared(source.points.at(-1)) < 1e-12;
            const descriptor = deriveSmoothPathNodes(matchesControls ? controls.points : source.points,
                matchesControls ? controls.simplify : true, source.closed);
            if (split) {
                // Use the actual split endpoints, even if capture control
                // coordinates differ by roundoff after normalization.
                descriptor.points = [...descriptor.points];
                descriptor.points[0] = source.points[0];
                descriptor.points[descriptor.points.length - 1] = source.points.at(-1);
            }
            target = sampleSvgNodes([descriptor])[0];
        }
        const smoothed = strength === 1 && target ? target : blendOutline(source, target, strength);
        return [{ ...path, ...smoothed, splitCusps }];
    });
}
