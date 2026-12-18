import { CatmullRomCurve3, LineCurve3, Vector3 } from 'three';

const EPSILON = 1e-8;

/** Join sections of the same stroke while retaining the treated cusp locations. */
export function groupCuspSections(descriptors) {
    const groups = [];
    for (const path of descriptors) {
        const previous = groups.at(-1);
        if (path.foldAtStart !== false && path.splitCusps?.start && previous?.splitCusps?.end
            && previous.points.length >= 2 && path.points.length >= 2
            && previous.points.at(-1).distanceToSquared(path.points[0]) < EPSILON ** 2) {
            previous.cuspIndices.push(previous.points.length - 1);
            previous.points = previous.points.concat(path.points.slice(1));
            previous.splineNodes = null;
            previous.closed = false;
            previous.splitCusps = { start: previous.splitCusps.start, end: path.splitCusps.end };
        } else {
            groups.push({ ...path, cuspIndices: [] });
        }
    }
    return groups.map(path => path.cuspIndices.length && !path.splitCusps.start && !path.splitCusps.end
        ? { ...path, splitCusps: null } : path);
}

/** Sample each side independently so the spline cannot round off the cusp. */
export function createCuspSections(points, cuspIndices) {
    if (!cuspIndices?.length || !points.every(point => Math.abs(point.z - points[0].z) < EPSILON)) return null;
    const sections = [];
    const limits = [0, ...cuspIndices, points.length - 1];
    let length = 0;
    for (let i = 0; i < limits.length - 1; i++) {
        const sectionPoints = points.slice(limits[i], limits[i + 1] + 1);
        const curve = sectionPoints.length === 2
            ? new LineCurve3(sectionPoints[0], sectionPoints[1])
            : new CatmullRomCurve3(sectionPoints, false, 'centripetal');
        curve.arcLengthDivisions = Math.max(200, sectionPoints.length * 2);
        const sectionLength = curve.getLength();
        if (!Number.isFinite(sectionLength) || sectionLength < EPSILON) return null;
        sections.push({ curve, length: sectionLength, start: length, end: length + sectionLength });
        length += sectionLength;
    }
    return { sections, length };
}

export function sectionTangent(section, t) {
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

/** The bisector of the travel tangents, with a transverse axis at a reversal. */
export function cuspAxis(incoming, outgoing) {
    const axis = incoming.clone().add(outgoing);
    if (axis.lengthSq() < EPSILON ** 2) axis.set(-incoming.y, incoming.x, 0);
    return axis.normalize();
}
