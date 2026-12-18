import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Scene, Vector3 } from 'three';
import { createFoldedPath, sampleFoldFrame, setFoldedRibbonVertex, FOLD_ACROSS_SEGMENTS } from './ribbonFoldGeometry.js';
import { RibbonSeries } from './ribbonSeries.js';
import { splitAtCusps3D } from './cuspSplitter.js';
import { smoothSimplifiedStroke } from './strokeSmoothing.js';

const p = (x, y) => new Vector3(x, y, 0);
const corner = [p(-4, 0), p(0, 0), p(0, 4)];

function vertexAt(path, distance, across = 0) {
    return setFoldedRibbonVertex(new Vector3(), path, sampleFoldFrame(path, distance), across, 0, {
        animatedNormal: new Vector3(), widthDirection: new Vector3(),
    });
}

describe('rounded cusp folds', () => {
    it('wraps through a diagonal crease and reverses the material face without a seam', () => {
        const path = createFoldedPath(corner, [1], 1, 0.2, 'center');
        const [fold] = path.folds;
        expect(path.length).toBeCloseTo(8);
        expect(fold.axis.x).toBeCloseTo(Math.SQRT1_2);
        expect(fold.axis.y).toBeCloseTo(Math.SQRT1_2);
        expect(vertexAt(path, 4).z).toBeCloseTo(0.2);
        expect(vertexAt(path, 7).z).toBeCloseTo(0.4);
        expect(sampleFoldFrame(path, 1).binormal.z).toBeCloseTo(1);
        expect(sampleFoldFrame(path, 7).binormal.z).toBeCloseTo(-1);
        for (const across of [-0.5, -0.25, 0, 0.25, 0.5]) {
            expect(vertexAt(path, 4 - 1e-6, across).distanceTo(vertexAt(path, 4 + 1e-6, across))).toBeLessThan(1e-5);
        }
        expect(vertexAt(path, 4, -0.5).z).not.toBeCloseTo(vertexAt(path, 4, 0.5).z);
    });

    it('handles a full reversal, successive folds and locally constrained radius', () => {
        const path = createFoldedPath([p(-4, 0), p(0, 0), p(-4, 0), p(-4, 4)], [1, 2], 1, 0.2, 'center');
        expect(path.folds).toHaveLength(2);
        expect(path.folds[0].axis.x).toBeCloseTo(0);
        expect(vertexAt(path, 6).z).toBeCloseTo(0.4);
        expect(vertexAt(path, 11).z).toBeCloseTo(0);
        expect(sampleFoldFrame(path, 11).binormal.z).toBeCloseTo(1);
        const close = createFoldedPath([p(-1, 0), p(0, 0), p(-0.1, 0)], [1], 1, 1.5, 'center');
        expect(close.folds[0].radius).toBeLessThan(0.1);
        expect(vertexAt(close, 1).toArray().every(Number.isFinite)).toBe(true);
    });

    it('switches treatments and changes fold radius while preserving tile layout and UVs', () => {
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        series.setTileManager({
            getMaterial: () => material,
            getOrCreateMaterialForSegment: () => material,
            isFlowEnabled: () => true,
            getFlowSpeed: () => 1,
            getTileFlowOffset: () => 2,
        });
        series.setHelixOptions({
            faceOnRibbonEnabled: true, cuspFoldEnabled: true, cuspSplittingEnabled: false,
            cuspSplitAngle: 105, cuspFoldRadius: 0.2, undulationEnabled: false,
        });
        try {
            series.buildFromMultiplePaths([corner], 1, 0);
            expect(series.ribbons).toHaveLength(1);
            const [ribbon] = series.ribbons;
            expect(ribbon.foldedPath.folds).toHaveLength(1);
            expect(ribbon.meshSegments).toHaveLength(8);
            const getUVs = r => r.meshSegments.map(mesh => Array.from(mesh.geometry.attributes.uv.array));
            const uvs = getUVs(ribbon);
            const stride = FOLD_ACROSS_SEGMENTS + 1;
            expect(uvs[0][1]).toBe(0);
            expect(uvs[0][2 * (stride - 1) + 1]).toBe(1);
            expect(ribbon.meshSegments[0].geometry.attributes.position.count).toBeGreaterThan(stride);
            expect(ribbon.meshSegments.map(mesh => mesh.userData.tapeTileIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
            for (let i = 1; i < ribbon.meshSegments.length; i++) {
                const previous = ribbon.meshSegments[i - 1].geometry.attributes.position;
                const next = ribbon.meshSegments[i].geometry.attributes.position;
                for (let j = 0; j < stride; j++) {
                    expect(new Vector3().fromBufferAttribute(previous, previous.count - stride + j)
                        .distanceTo(new Vector3().fromBufferAttribute(next, j))).toBeLessThan(1e-6);
                }
            }
            expect(ribbon.meshSegments[0].geometry.attributes.normal.getZ(0))
                .toBeCloseTo(-ribbon.meshSegments.at(-1).geometry.attributes.normal.getZ(0));
            const before = vertexAt(ribbon.foldedPath, 7).z;
            series.setHelixOptions({ cuspFoldRadius: 0.4 });
            series.rebuildUpdate(0);
            expect(vertexAt(series.ribbons[0].foldedPath, 7).z).toBeGreaterThan(before);
            expect(getUVs(series.ribbons[0])).toEqual(uvs);
            expect(series._flowWasActive).toBe(true);
            expect(series._lastTileOffset).toBe(2);
            expect(series._flowMaterials.map(entry => entry.baseIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
            series.setHelixOptions({ cuspFoldEnabled: false, cuspSplittingEnabled: true });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(2);
            expect(series.ribbons[0].foldedPath).toBeNull();
            series.setHelixOptions({ cuspSplittingEnabled: false });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            expect(series.ribbons[0].foldedPath).toBeNull();
            expect(series.sourcePathsPoints).toEqual([corner]);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('recovers legacy split cusps while keeping smoothing and threshold adjustable', () => {
        const source = splitAtCusps3D([p(-4, 0), p(0, 0), p(-3, 1)]);
        const series = new RibbonSeries(new Scene());
        series.setHelixOptions({
            faceOnRibbonEnabled: true, cuspFoldEnabled: true, cuspSplittingEnabled: false,
            svgSmoothNodesEnabled: true, pathSmoothingAmount: 0.35,
        });
        try {
            const folded = series._resolveGeometryPaths(source, 1);
            expect(folded.resolvedPaths).toHaveLength(1);
            expect(folded.foldedPaths[0].folds).toHaveLength(1);
            const continuous = series._resolveGeometryPaths(source, 1, { ...series._helixOptions, cuspSplitAngle: 10 });
            expect(continuous.resolvedPaths).toHaveLength(1);
            expect(continuous.foldedPaths[0]).toBeNull();
        } finally {
            series.dispose();
        }
    });
});

describe('adaptive cusp treatment', () => {
    const mixedPath = [0, 160, 25, 65, 225, 90].reduce((points, degrees) => {
        const angle = degrees * Math.PI / 180;
        points.push(points.at(-1).clone().add(p(4 * Math.cos(angle), 4 * Math.sin(angle))));
        return points;
    }, [p(0, 0)]);

    function createSeries() {
        const series = new RibbonSeries(new Scene());
        series.setHelixOptions({
            faceOnRibbonEnabled: true, cuspAdaptiveEnabled: true, cuspSplittingEnabled: false,
            cuspAdaptiveFoldAngle: 30, cuspAdaptiveSplitAngle: 60, cuspSplitAngle: 10,
            undulationEnabled: false,
        });
        return series;
    }

    it('folds sharp corners, splits intermediate corners and retains gentler bends in one drawing', () => {
        const source = splitAtCusps3D(mixedPath);
        expect(source).toHaveLength(5);
        const material = new MeshBasicMaterial();
        const series = createSeries();
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        try {
            series.buildFromMultiplePaths(source, 1, 0);
            expect(series.ribbons).toHaveLength(3);
            expect(series.ribbons.map(ribbon => ribbon.foldedPath?.folds.length ?? 0)).toEqual([1, 1, 0]);
            expect(series.ribbons.map(ribbon => ribbon.splitCusps)).toEqual([
                { start: false, end: true }, { start: true, end: true }, { start: true, end: false },
            ]);
            expect(series.lastPathsPoints[1]).toEqual(mixedPath.slice(2, 6));
            expect(series.ribbons.flatMap(ribbon => ribbon.meshSegments.map(mesh => mesh.userData.tapeTileIndex)))
                .toEqual(Array.from({ length: series.totalSegmentCount }, (_, index) => index));
            expect(series.sourcePathsPoints).toEqual(source);

            series.setHelixOptions({ cuspAdaptiveFoldAngle: 60 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            expect(series.ribbons[0].foldedPath.folds).toHaveLength(4);

            series.setHelixOptions({ cuspAdaptiveFoldAngle: 5 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(5);
            expect(series.ribbons.every(ribbon => !ribbon.foldedPath)).toBe(true);

            series.setHelixOptions({ cuspAdaptiveSplitAngle: 10 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            expect(series.ribbons[0].foldedPath).toBeNull();
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('classifies captured corners before smoothing and keeps their treatments when smoothing changes', () => {
        const series = createSeries();
        const source = smoothSimplifiedStroke(mixedPath).map(part => part.map(point => p(point.x, point.y)));
        series.captureControlPaths = [{ points: mixedPath, passthrough: false }];
        try {
            for (const amount of [0, 0.35, 1]) {
                const prepared = series._resolveGeometryPaths(source, 1, {
                    ...series._helixOptions, svgSmoothNodesEnabled: true, pathSmoothingAmount: amount,
                });
                expect(prepared.resolvedPaths).toHaveLength(3);
                expect(prepared.foldedPaths.map(path => path?.folds.length ?? 0)).toEqual([1, 1, 0]);
                expect(prepared.splitCusps).toEqual([
                    { start: false, end: true }, { start: true, end: true }, { start: true, end: false },
                ]);
            }
        } finally {
            series.dispose();
        }
    });
});
