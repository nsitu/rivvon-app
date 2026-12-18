// Weaving is evaluated in the original drawing's XY plane and arc-length
// coordinates. Elevation is applied later by the ribbon frame sampler.
const EPSILON = 1e-7;
const SAMPLES_PER_WIDTH = 16;

function cross(ax, ay, bx, by) {
    return ax * by - ay * bx;
}

function intersectSegments(a, b) {
    const determinant = cross(a.dx, a.dy, b.dx, b.dy);
    if (Math.abs(determinant) <= EPSILON * a.length * b.length) return null;
    const dx = b.start.x - a.start.x;
    const dy = b.start.y - a.start.y;
    const u = cross(dx, dy, b.dx, b.dy) / determinant;
    const v = cross(dx, dy, a.dx, a.dy) / determinant;
    if (u < -EPSILON || u > 1 + EPSILON || v < -EPSILON || v > 1 + EPSILON) return null;
    const alongA = Math.max(0, Math.min(1, u));
    const alongB = Math.max(0, Math.min(1, v));
    return {
        x: a.start.x + a.dx * alongA,
        y: a.start.y + a.dy * alongA,
        z: a.start.z,
        distanceA: a.pathLength * (a.index + alongA) / a.divisions,
        distanceB: b.pathLength * (b.index + alongB) / b.divisions,
        sinAngle: Math.abs(determinant) / (a.length * b.length),
        cosAngle: Math.abs(a.dx * b.dx + a.dy * b.dy) / (a.length * b.length),
    };
}

function signedDistance(distance, center, length, closed) {
    let delta = distance - center;
    if (closed) {
        if (delta > length / 2) delta -= length;
        else if (delta < -length / 2) delta += length;
    }
    return delta;
}

function isSharedSplitEndpoint(a, b, crossing, paths) {
    return a.pathIndex + 1 === b.pathIndex
        && paths[a.pathIndex].splitCusps?.end && paths[b.pathIndex].splitCusps?.start
        && Math.abs(crossing.distanceA - a.pathLength) < EPSILON
        && crossing.distanceB < EPSILON;
}

function registerPass(group, pathIndex, distance, halfLength, paths, mergeDistance, exclude = null) {
    const path = paths[pathIndex];
    if (path.closed && Math.abs(distance - path.length) < EPSILON) distance = 0;
    const existing = group.passes.find(pass => pass !== exclude && pass.pathIndex === pathIndex
        && Math.abs(signedDistance(distance, pass.center, path.length, path.closed)) <= mergeDistance * 2);
    if (existing) {
        // The same visit can intersect multiple other passes. Cover all of
        // those intersections with one span and one elevation assignment.
        const delta = signedDistance(distance, existing.center, path.length, path.closed);
        existing.halfLength = Math.max(existing.halfLength, halfLength + Math.abs(delta));
        return existing;
    }
    const pass = { pathIndex, center: distance, halfLength };
    group.passes.push(pass);
    return pass;
}

function collectCrossings(paths, width, edgeReach) {
    const segmentsByCell = new Map();
    const groupsByCell = new Map();
    const groups = [];
    const mergeDistance = Math.max(EPSILON, width * 0.25);

    function addCrossing(a, b, crossing) {
        const cx = Math.floor(crossing.x / mergeDistance);
        const cy = Math.floor(crossing.y / mergeDistance);
        let group;
        for (let dx = -1; dx <= 1 && !group; dx++) {
            for (let dy = -1; dy <= 1 && !group; dy++) {
                group = groupsByCell.get(`${cx + dx},${cy + dy}`)?.find(candidate =>
                    Math.abs(candidate.z - crossing.z) < EPSILON &&
                    Math.hypot(candidate.x - crossing.x, candidate.y - crossing.y) <= mergeDistance);
            }
        }
        if (!group) {
            group = { x: crossing.x, y: crossing.y, z: crossing.z, passes: [] };
            const key = `${cx},${cy}`;
            if (!groupsByCell.has(key)) groupsByCell.set(key, []);
            groupsByCell.get(key).push(group);
            groups.push(group);
        }
        // At shallow angles the projected footprint extends farther along
        // both ribbons. Include the width of both intersecting strips.
        const halfLength = edgeReach * (1 + crossing.cosAngle) / crossing.sinAngle;
        const first = registerPass(group, a.pathIndex, crossing.distanceA, halfLength, paths, mergeDistance);
        registerPass(group, b.pathIndex, crossing.distanceB, halfLength, paths, mergeDistance, first);
    }

    paths.forEach((path, pathIndex) => {
        if (!path.curve?.faceOnRibbon || path.length <= EPSILON) return;
        const divisions = Math.max(16, Math.ceil(path.length / width * SAMPLES_PER_WIDTH));
        let start = path.curve.getPoint(0);
        const sharesSeam = path.closed || start.distanceToSquared(path.curve.getPoint(1)) < EPSILON ** 2;
        for (let index = 0; index < divisions; index++) {
            const end = path.curve.getPoint((index + 1) / divisions);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const length = Math.hypot(dx, dy);
            const segment = { pathIndex, index, divisions, pathLength: path.length, start, dx, dy, length };
            start = end;
            if (length <= EPSILON) continue;

            const minX = Math.floor(Math.min(segment.start.x, end.x) / width);
            const maxX = Math.floor(Math.max(segment.start.x, end.x) / width);
            const minY = Math.floor(Math.min(segment.start.y, end.y) / width);
            const maxY = Math.floor(Math.max(segment.start.y, end.y) / width);
            const candidates = new Set();
            for (let x = minX; x <= maxX; x++) {
                for (let y = minY; y <= maxY; y++) {
                    const key = `${x},${y}`;
                    if (!segmentsByCell.has(key)) segmentsByCell.set(key, []);
                    const bucket = segmentsByCell.get(key);
                    for (const candidate of bucket) candidates.add(candidate);
                    bucket.push(segment);
                }
            }
            for (const other of candidates) {
                if (Math.abs(other.start.z - segment.start.z) >= EPSILON) continue;
                if (other.pathIndex === pathIndex) {
                    if (index - other.index <= 1) continue;
                    if (sharesSeam && other.index === 0 && index === divisions - 1) continue;
                }
                const crossing = intersectSegments(other, segment);
                if (!crossing || isSharedSplitEndpoint(other, segment, crossing, paths)) continue;
                addCrossing(other, segment, crossing);
            }
        }
    });
    return groups;
}

function createProfile(anchors, pathLength, closed, transitionLength) {
    anchors.sort((a, b) => a.center - b.center);
    return anchors.flatMap((anchor, index) => {
        if (!anchor.height) return [];
        // Clip adjacent ramps at the midpoint between crossing visits. This
        // preserves the assigned elevations, even for closely spaced crossings.
        const previous = index > 0 ? anchors[index - 1].center : closed ? anchors.at(-1).center - pathLength : -Infinity;
        const next = index + 1 < anchors.length ? anchors[index + 1].center : closed ? anchors[0].center + pathLength : Infinity;
        const totalReach = anchor.halfLength + transitionLength;
        // A cusp landing has a planar endpoint anchor. Use the entire
        // approach to that anchor, so the ramp settles exactly at the cusp.
        const beforeReach = anchor.landingAt === previous
            ? anchor.center - previous : Math.min(totalReach, (anchor.center - previous) / 2);
        const afterReach = anchor.landingAt === next
            ? next - anchor.center : Math.min(totalReach, (next - anchor.center) / 2);
        const plateauFraction = anchor.halfLength / totalReach;
        return [{
            center: anchor.center,
            height: anchor.height,
            beforeReach,
            afterReach,
            beforePlateau: beforeReach * plateauFraction,
            afterPlateau: afterReach * plateauFraction,
        }];
    });
}

/** Assign local elevations in path order, then in order of travel on each path. */
export function buildRibbonWeaveProfiles(descriptors, width, options) {
    const paths = descriptors.map(path => ({ ...path, length: path.curve?.getLength() || 0 }));
    const anchors = paths.map(() => []);
    const height = width * (options.ribbonWeavingHeight ?? 1);
    const transitionLength = width * (options.ribbonWeavingTransitionLength ?? 1);
    const edgeReach = width * (options.ribbonPathAlignmentMode === 'center' || !options.ribbonPathAlignmentMode ? 0.5 : 1);
    const groups = collectCrossings(paths, width, edgeReach);
    for (const group of groups) {
        group.passes.sort((a, b) => a.pathIndex - b.pathIndex || a.center - b.center);
        group.passes.forEach((pass, index) => {
            const level = Math.ceil(index / 2) * (index % 2 ? 1 : -1);
            anchors[pass.pathIndex].push({ ...pass, height: level * height });
        });
    }
    if (options.ribbonWeavingAtCusps) {
        paths.forEach((path, index) => {
            if (!path.curve?.faceOnRibbon || !path.splitCusps || path.closed || path.length <= EPSILON) return;
            const halfLength = Math.min(width, path.length / 2);
            const addCap = (center, capHeight) => {
                const pathAnchors = anchors[index];
                const existing = pathAnchors.filter(anchor => Math.abs(anchor.center - center) < EPSILON);
                if (!options.ribbonWeavingMeetAtCusps) {
                    if (!existing.length) pathAnchors.push({ center, halfLength, height: capHeight });
                    return;
                }

                // Reserve the shared cusp at zero elevation and place the
                // lift/dip peak on its own side of the junction. Keep the
                // peak between the cusp and the next crossing, if any.
                if (!existing.length) pathAnchors.push({ center, halfLength: 0, height: 0 });
                for (const anchor of existing) {
                    anchor.center = center;
                    anchor.height = 0;
                }
                let peakDistance = Math.min(halfLength / 2, transitionLength);
                for (const anchor of pathAnchors) {
                    const distance = Math.abs(anchor.center - center);
                    if (distance > EPSILON) peakDistance = Math.min(peakDistance, distance / 2);
                }
                if (peakDistance <= EPSILON) return;
                const peak = center === 0 ? peakDistance : center - peakDistance;
                pathAnchors.push({ center: peak, halfLength: 0, height: capHeight, landingAt: center });
            };
            if (path.splitCusps.start) addCap(0, -height / 2);
            if (path.splitCusps.end) addCap(path.length, height / 2);
        });
    }
    return paths.map((path, index) => createProfile(anchors[index], path.length, path.closed, transitionLength));
}

/** Sample the smooth elevation and its slope with respect to planar arc length. */
export function sampleRibbonWeave(profile, distance, length, closed) {
    if (!profile.length) return { offset: 0, slope: 0 };
    let low = 0;
    let high = profile.length;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (profile[mid].center < distance) low = mid + 1;
        else high = mid;
    }
    // Only the adjacent crossing visits can influence this position.
    const before = profile[low - 1] || (closed ? profile.at(-1) : null);
    const after = profile[low] || (closed ? profile[0] : null);
    for (const event of [before, after]) {
        if (!event) continue;
        const delta = signedDistance(distance, event.center, length, closed);
        const reach = delta < 0 ? event.beforeReach : event.afterReach;
        const plateau = delta < 0 ? event.beforePlateau : event.afterPlateau;
        const absolute = Math.abs(delta);
        if (absolute <= plateau) return { offset: event.height, slope: 0 };
        if (absolute >= reach) continue;
        const rampLength = reach - plateau;
        const u = (absolute - plateau) / rampLength;
        return {
            offset: event.height * (1 - u * u * (3 - 2 * u)),
            slope: -event.height * Math.sign(delta) * 6 * u * (1 - u) / rampLength,
        };
    }
    return { offset: 0, slope: 0 };
}
