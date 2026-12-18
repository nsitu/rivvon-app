import { Box3, CatmullRomCurve3, Vector3 } from 'three';
import SvgPath from 'svgpath';
import { normalizeSvgNodes } from '../../../../../packages/shared-types/src/svgNodes.js';
import { DEFAULT_CUSP_SPLIT_ANGLE, resolveCuspPaths } from './cuspSplitter.js';
import { rdpSimplify } from './strokeSmoothing.js';

// Expand arcs to cubic spans first so circles/ellipses retain quadrant anchors.
// Bézier handles are deliberately excluded: this mode interpolates endpoints.
export function svgPathDataToNodes(pathData) {
    const paths = [];
    let current = null;
    let x = 0;
    let y = 0;
    const finish = () => {
        if (!current) return;
        if (current.closed && current.points.length > 1) {
            const first = current.points[0];
            const last = current.points.at(-1);
            if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-9) current.points.pop();
        }
        if (current.points.length >= 2) paths.push(current);
        current = null;
    };
    new SvgPath(pathData).abs().unshort().unarc().iterate((segment) => {
        const command = segment[0];
        if (command === 'Z' || command === 'z') {
            if (current) {
                current.closed = true;
                x = current.points[0].x;
                y = current.points[0].y;
            }
            finish();
            return;
        }
        if (command === 'M') finish();
        // SVG allows drawing commands directly after closepath; they start at
        // the previous subpath's start position.
        if (!current && command !== 'M') current = { closed: false, points: [{ x, y, z: 0 }] };
        if (command === 'H') x = segment[1];
        else if (command === 'V') y = segment[1];
        else {
            x = segment.at(-2);
            y = segment.at(-1);
        }
        if (!current) current = { closed: false, points: [] };
        const last = current.points.at(-1);
        if (!last || Math.hypot(last.x - x, last.y - y) > 1e-9) {
            current.points.push({ x, y, z: 0 });
        }
    });
    finish();
    return paths;
}

// Densify before non-linear projection. The ribbon renderer then uses the same
// closed spline semantics for positions/tangents at the seam.
export function sampleSvgNodes(input) {
    return (normalizeSvgNodes(input) || []).map(({ points, closed }) => {
        const nodes = [];
        for (const point of points) {
            const vector = new Vector3(point.x, point.y, point.z);
            if (!nodes.length || vector.distanceToSquared(nodes.at(-1)) > 1e-16) nodes.push(vector);
        }
        if (closed && nodes.length > 2 && nodes[0].distanceToSquared(nodes.at(-1)) < 1e-16) nodes.pop();
        if (nodes.length < 2) return null;
        if (nodes.length === 2) return { points: nodes, nodes, closed: false };
        const curve = new CatmullRomCurve3(nodes, closed, 'centripetal');
        const divisions = Math.min(2000, Math.max(50, nodes.length * 16));
        curve.arcLengthDivisions = Math.max(200, divisions * 2);
        return { points: curve.getSpacedPoints(divisions), nodes, closed };
    }).filter(Boolean);
}

/** Recover a sparse set of anchors from artwork without original SVG nodes. */
export function sampleSmoothDrawingPaths(sourcePaths, captureControlPaths = null) {
    const paths = captureControlPaths?.length
        ? captureControlPaths.map(path => ({
            points: path.points.map(point => new Vector3(point.x, point.y, point.z ?? 0)),
            simplify: path.passthrough,
        }))
        : resolveCuspPaths(sourcePaths, DEFAULT_CUSP_SPLIT_ANGLE, false)
            .map(path => ({ points: path.points, simplify: true }));

    const nodePaths = paths.filter(path => path.points.length >= 2)
        .map(({ points, simplify }) => deriveSmoothPathNodes(points, simplify));
    return sampleSvgNodes(nodePaths);
}

/** Recover anchors for a whole outline or an individual cusp-split section. */
export function deriveSmoothPathNodes(points, simplify = true, closed = points.length > 2 && points[0].distanceToSquared(points.at(-1)) < 1e-12) {
    const size = new Box3().setFromPoints(points).getSize(new Vector3());
    // Use a small fraction of each outline's size so densely sampled
    // straight segments collapse back to corner anchors while curved
    // outlines and small details keep enough control points.
    const tolerance = Math.max(size.x, size.y) * 0.005;
    const simplified = simplify && size.z < 1e-8 && tolerance > 0
        ? rdpSimplify(points, tolerance) : points;
    // Closed splines need at least three distinct anchors. Keep the
    // source points if simplifying a very thin loop collapses it.
    const nodes = closed && simplified.length < 4 ? points : simplified;
    return { points: nodes, closed };
}
