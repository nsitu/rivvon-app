const EPSILON = 1e-7;

function turn(a, b, c) {
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

function polygon(vertices) {
    const axes = [];
    for (let i = 0; i < vertices.length; i++) {
        const a = vertices[i];
        const b = vertices[(i + 1) % vertices.length];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length <= EPSILON) continue;
        const x = -(b.y - a.y) / length;
        const y = (b.x - a.x) / length;
        const projections = vertices.map(point => point.x * x + point.y * y);
        axes.push({ x, y, min: Math.min(...projections), max: Math.max(...projections) });
    }
    return { vertices, axes };
}

function footprint(a, b) {
    const vertices = [a.left, a.right, b.right, b.left];
    const turns = vertices.map((point, index) => turn(point, vertices[(index + 1) % 4], vertices[(index + 2) % 4]));
    const positive = turns.some(value => value > EPSILON ** 2);
    const negative = turns.some(value => value < -(EPSILON ** 2));
    // At a tight bend a swept quad can fold. Use the same two triangles as
    // Ribbon's mesh in that case instead of treating it as a convex polygon.
    const polygons = positive && negative
        ? [[a.left, a.right, b.left], [a.right, b.right, b.left]]
            .filter(triangle => Math.abs(turn(...triangle)) > EPSILON ** 2).map(polygon)
        : positive || negative ? [polygon(vertices)] : [];
    return {
        polygons,
        minX: Math.min(...vertices.map(point => point.x)),
        maxX: Math.max(...vertices.map(point => point.x)),
        minY: Math.min(...vertices.map(point => point.y)),
        maxY: Math.max(...vertices.map(point => point.y)),
    };
}

/** Sample the nominal face-on strip with the same across-width alignment as Ribbon. */
export function sampleStripSegments(path, pathIndex, divisions, width, alignment) {
    const points = Array.from({ length: divisions + 1 }, (_, index) => path.curve.getPoint(index / divisions));
    const shift = alignment === 'inside' ? -width / 2 : alignment === 'outside' ? width / 2 : 0;
    const sections = points.map((point, index) => {
        const before = points[index === 0 && path.closed ? divisions - 1 : Math.max(0, index - 1)];
        const after = points[index === divisions && path.closed ? 1 : Math.min(divisions, index + 1)];
        const tangent = path.curve.getTangent?.(index / divisions) || { x: after.x - before.x, y: after.y - before.y };
        let dx = tangent.x;
        let dy = tangent.y;
        if (Math.hypot(dx, dy) <= EPSILON) {
            dx = after.x - point.x;
            dy = after.y - point.y;
            if (Math.hypot(dx, dy) <= EPSILON) {
                dx = point.x - before.x;
                dy = point.y - before.y;
            }
        }
        const length = Math.hypot(dx, dy) || 1;
        const edge = distance => ({ x: point.x - dy / length * distance, y: point.y + dx / length * distance });
        return { left: edge(shift - width / 2), right: edge(shift + width / 2) };
    });
    return sections.slice(0, -1).map((section, index) => {
        const start = points[index];
        const end = points[index + 1];
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        return { pathIndex, index, divisions, pathLength: path.length, start, dx, dy,
            length: Math.hypot(dx, dy), ...footprint(section, sections[index + 1]) };
    });
}

function separated(a, b) {
    return a.axes.some(axis => {
        const projections = b.vertices.map(point => point.x * axis.x + point.y * axis.y);
        // Merely touching an edge is not a surface overlap.
        return Math.min(...projections) >= axis.max - EPSILON || Math.max(...projections) <= axis.min + EPSILON;
    });
}

export function stripsOverlap(a, b) {
    if (a.maxX <= b.minX + EPSILON || b.maxX <= a.minX + EPSILON
        || a.maxY <= b.minY + EPSILON || b.maxY <= a.minY + EPSILON) return false;
    return a.polygons.some(first => b.polygons.some(second => !separated(first, second) && !separated(second, first)));
}

export function recordStripOverlap(pairs, a, b) {
    const key = `${a.pathIndex},${b.pathIndex}`;
    if (!pairs.has(key)) pairs.set(key, {
        pathA: a.pathIndex, pathB: b.pathIndex, divisionsA: a.divisions, divisionsB: b.divisions, contacts: new Set(),
    });
    pairs.get(key).contacts.add(a.index * b.divisions + b.index);
}

function arcSpan(indices, path, divisions, pathIndex) {
    const sorted = [...indices].sort((a, b) => a - b);
    let start = sorted[0];
    let end = sorted.at(-1) + 1;
    if (path.closed && sorted.length < divisions) {
        // Unwrap the shortest circular interval of sampled cells, including
        // an overlap that spans the endpoint of a closed path.
        let largestGap = 0;
        for (let i = 0; i < sorted.length; i++) {
            const next = sorted[(i + 1) % sorted.length] + (i === sorted.length - 1 ? divisions : 0);
            const gap = next - sorted[i] - 1;
            if (gap > largestGap) {
                largestGap = gap;
                start = next % divisions;
                end = start + divisions - gap;
            }
        }
    }
    const distance = path.length / divisions;
    return {
        pathIndex,
        center: ((start + end) / 2 * distance) % path.length,
        halfLength: (end - start) / 2 * distance,
        orderDistance: end > divisions ? 0 : (start + end) / 2 * distance,
    };
}

/** Join contiguous cells in the two-dimensional space of the two path visits. */
export function collectStripOverlapRegions(pairs, paths) {
    const regions = [];
    for (const pair of pairs.values()) {
        const { pathA, pathB, divisionsA, divisionsB, contacts } = pair;
        const first = paths[pathA];
        const second = paths[pathB];
        const remaining = new Set(contacts);
        const wrap = (index, divisions, path) => path.closed ? (index + divisions) % divisions : index;
        while (remaining.size) {
            const key = remaining.values().next().value;
            remaining.delete(key);
            const pending = [[Math.floor(key / divisionsB), key % divisionsB]];
            const indicesA = new Set();
            const indicesB = new Set();
            while (pending.length) {
                const [a, b] = pending.pop();
                indicesA.add(a);
                indicesB.add(b);
                for (let da = -1; da <= 1; da++) {
                    for (let db = -1; db <= 1; db++) {
                        const nextA = wrap(a + da, divisionsA, first);
                        const nextB = wrap(b + db, divisionsB, second);
                        if (nextA < 0 || nextA >= divisionsA || nextB < 0 || nextB >= divisionsB) continue;
                        const nextKey = pathA === pathB && nextA > nextB
                            ? nextB * divisionsB + nextA : nextA * divisionsB + nextB;
                        if (remaining.delete(nextKey)) pending.push([nextA, nextB]);
                    }
                }
            }
            const a = arcSpan(indicesA, first, divisionsA, pathA);
            const b = arcSpan(indicesB, second, divisionsB, pathB);
            regions.push([a, b]);
        }
    }
    return regions;
}
