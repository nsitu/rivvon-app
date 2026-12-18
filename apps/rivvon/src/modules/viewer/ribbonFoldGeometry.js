import { CatmullRomCurve3, LineCurve3, Vector3 } from 'three';

export const FOLD_ACROSS_SEGMENTS = 24;
export const FOLD_LONGITUDINAL_SAMPLES = 64;
const EPSILON = 1e-8;

/** Rejoin the existing cusp treatment sections, retaining the crease locations. */
export function groupFoldSections(descriptors) {
    const groups = [];
    for (const path of descriptors) {
        const previous = groups.at(-1);
        if (path.foldAtStart !== false && path.splitCusps?.start && previous?.splitCusps?.end
            && previous.points.length >= 2 && path.points.length >= 2
            && previous.points.at(-1).distanceToSquared(path.points[0]) < EPSILON ** 2) {
            previous.foldIndices.push(previous.points.length - 1);
            previous.points = previous.points.concat(path.points.slice(1));
            previous.splineNodes = null;
            previous.closed = false;
            previous.splitCusps = { start: previous.splitCusps.start, end: path.splitCusps.end };
        } else {
            groups.push({ ...path, foldIndices: [] });
        }
    }
    return groups.map(path => path.foldIndices.length && !path.splitCusps.start && !path.splitCusps.end
        ? { ...path, splitCusps: null } : path);
}

function sectionTangent(section, t) {
    const tangent = section.curve.getTangentAt(t);
    tangent.z = 0;
    if (tangent.lengthSq() < EPSILON ** 2) {
        const before = section.curve.getPointAt(Math.max(0, t - 0.001));
        const after = section.curve.getPointAt(Math.min(1, t + 0.001));
        tangent.subVectors(after, before);
        tangent.z = 0;
    }
    return tangent.normalize();
}

/** Lay out the connected material sections and their half-cylinder creases. */
export function createFoldedPath(points, foldIndices, width, radiusScale, alignment) {
    if (!foldIndices?.length || !points.every(point => Math.abs(point.z - points[0].z) < EPSILON)) return null;
    const sections = [];
    const limits = [0, ...foldIndices, points.length - 1];
    let length = 0;
    for (let i = 0; i < limits.length - 1; i++) {
        const sectionPoints = points.slice(limits[i], limits[i + 1] + 1);
        const curve = sectionPoints.length === 2
            ? new LineCurve3(sectionPoints[0], sectionPoints[1])
            : new CatmullRomCurve3(sectionPoints, false, 'centripetal');
        curve.arcLengthDivisions = Math.max(200, sectionPoints.length * 2);
        const sectionLength = curve.getLength();
        if (!Number.isFinite(sectionLength) || sectionLength < EPSILON) return null;
        sections.push({ curve, length: sectionLength, start: length, end: length + sectionLength, parity: i % 2 ? -1 : 1 });
        length += sectionLength;
    }

    let elevation = points[0].z;
    const folds = [];
    const requestedRadius = width * Math.max(0.05, Math.min(1.5, Number.isFinite(radiusScale) ? radiusScale : 0.15));
    const edgeReach = width * (alignment === 'inside' || alignment === 'outside' ? 1 : 0.5);
    sections[0].elevation = elevation;
    for (let i = 0; i < sections.length - 1; i++) {
        const before = sections[i];
        const after = sections[i + 1];
        const incoming = sectionTangent(before, 1);
        const outgoing = sectionTangent(after, 0);
        const axis = incoming.clone().add(outgoing);
        if (axis.lengthSq() < EPSILON ** 2) axis.set(-incoming.y, incoming.x, 0);
        axis.normalize();
        const transverse = new Vector3(-axis.y, axis.x, 0);
        if (transverse.dot(incoming) < 0) transverse.negate();
        const advance = Math.max(EPSILON, transverse.dot(incoming));
        const beforeAvailable = before.length * (i > 0 ? 0.5 : 1);
        const afterAvailable = after.length * (i + 1 < sections.length - 1 ? 0.5 : 1);
        const diagonal = edgeReach * Math.abs(axis.dot(incoming));
        const available = Math.min(beforeAvailable, afterAvailable);
        // Short successive sections may not have room for the full requested
        // wrap. Retain a finite radius so the two faces have actual clearance.
        const radius = Math.min(requestedRadius, Math.max(width * 0.01, 2 * (available * advance - diagonal) / Math.PI));
        const halfWrap = Math.PI * radius / 2;
        const influence = (halfWrap + diagonal) / advance;
        const support = influence * 1.5 + width * 0.1;
        const fold = {
            distance: before.end,
            center: before.curve.getPointAt(1),
            axis,
            transverse,
            radius,
            halfWrap,
            elevation,
            direction: before.parity,
            beforeReach: Math.min(beforeAvailable, support),
            afterReach: Math.min(afterAvailable, support),
            influence,
        };
        before.endFold = fold;
        after.startFold = fold;
        elevation += 2 * radius * fold.direction;
        after.elevation = elevation;
        folds.push(fold);
    }
    return { sections, folds, length };
}

function sectionAt(path, distance) {
    let low = 0;
    let high = path.sections.length - 1;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (distance <= path.sections[mid].end) high = mid;
        else low = mid + 1;
    }
    return path.sections[low];
}

/** The flat material frame uses opposite V directions on opposite faces. */
export function sampleFoldFrame(path, distance) {
    const clamped = Math.max(0, Math.min(path.length, distance));
    const section = sectionAt(path, clamped);
    const t = Math.max(0, Math.min(1, (clamped - section.start) / section.length));
    const point = section.curve.getPointAt(t);
    point.z = section.elevation;
    const tangent = sectionTangent(section, t);
    const widthDirection = new Vector3(-tangent.y, tangent.x, 0).multiplyScalar(section.parity);
    const binormal = new Vector3().crossVectors(tangent, widthDirection).normalize();
    return { point, tangent, normal: widthDirection, widthDirection, binormal,
        arcLength: clamped, globalT: clamped / path.length, curvature: 0 };
}

function foldWeight(distance, reach, influence) {
    if (distance >= reach) return 0;
    const core = Math.min(influence, reach * 0.85);
    if (distance <= core) return 1;
    const t = (distance - core) / (reach - core);
    return 1 - t * t * (3 - 2 * t);
}

/** Map a material point through a diagonal half-cylinder rather than banking a cross-section. */
export function setFoldedRibbonVertex(target, path, frame, acrossDistance, wavePhase, scratch) {
    const section = sectionAt(path, frame.arcLength);
    scratch.animatedNormal.copy(frame.widthDirection).applyAxisAngle(frame.tangent, wavePhase);
    target.copy(frame.point).addScaledVector(scratch.animatedNormal, acrossDistance);
    const atStart = section.startFold && frame.arcLength - section.start < section.startFold.afterReach;
    const fold = atStart ? section.startFold : section.endFold;
    if (!fold) return target;
    const distance = Math.abs(frame.arcLength - fold.distance);
    const weight = foldWeight(distance, atStart ? fold.afterReach : fold.beforeReach, fold.influence);
    if (!weight) return target;

    // A point on the outgoing face is first reflected into the unfolded
    // material plane. Its coordinate perpendicular to the crease determines
    // the wrap angle, so different V positions enter the cylinder at different U.
    const x = frame.point.x + frame.widthDirection.x * acrossDistance - fold.center.x;
    const y = frame.point.y + frame.widthDirection.y * acrossDistance - fold.center.y;
    const along = x * fold.axis.x + y * fold.axis.y;
    const transverse = (x * fold.transverse.x + y * fold.transverse.y) * (atStart ? -1 : 1);
    const angle = Math.max(0, Math.min(Math.PI, (transverse + fold.halfWrap) / fold.radius));
    const acrossCrease = transverse <= -fold.halfWrap ? transverse
        : transverse >= fold.halfWrap ? -transverse : -fold.halfWrap + fold.radius * Math.sin(angle);
    scratch.widthDirection.set(
        fold.center.x + along * fold.axis.x + acrossCrease * fold.transverse.x,
        fold.center.y + along * fold.axis.y + acrossCrease * fold.transverse.y,
        fold.elevation + fold.direction * fold.radius * (1 - Math.cos(angle)),
    );
    return target.lerp(scratch.widthDirection, weight);
}
