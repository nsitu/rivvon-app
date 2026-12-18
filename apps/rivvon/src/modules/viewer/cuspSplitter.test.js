import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Scene, Vector3 } from 'three';
import { resolveCuspPaths, splitAtCusps3D } from './cuspSplitter.js';
import { finalizeCapturedDrawing, finalizeCapturedPaths } from './pathFinalizer.js';
import { normalizePointsMultiPath } from './svgPathToPoints.js';
import { smoothStrokes } from './strokeSmoothing.js';
import { RibbonSeries } from './ribbonSeries.js';

const point = (x, y) => new Vector3(x, y, 0);

describe('adjustable cusp splitting', () => {
    it('rejoins existing split cusps and splits gentler corners at higher thresholds', () => {
        const source = splitAtCusps3D([point(-4, 0), point(0, 0), point(-3, 1), point(-3, 4)]);
        expect(source).toHaveLength(2);
        expect(resolveCuspPaths(source, 60).map(path => path.points)).toEqual(source);
        expect(resolveCuspPaths(source, 10)).toHaveLength(1);
        const wider = resolveCuspPaths(source, 120);
        expect(wider).toHaveLength(3);
        expect(wider.map(path => path.splitCusps)).toEqual([
            { start: false, end: true }, { start: true, end: true }, { start: true, end: false },
        ]);
        expect(source).toHaveLength(2);
        expect(resolveCuspPaths(source, 60).map(path => path.points)).toEqual(source);
    });

    it('disables splitting even at a full reversal and preserves separate strokes', () => {
        const original = [point(-4, 0), point(0, 0), point(-4, 0)];
        const separate = [point(1, 1), point(2, 1)];
        const source = [...splitAtCusps3D(original), separate];
        expect(resolveCuspPaths(source, 0)).toHaveLength(3);
        expect(resolveCuspPaths(source, 0, false)).toEqual([
            { points: original, splitCusps: { start: false, end: false } },
            { points: separate, splitCusps: { start: false, end: false } },
        ]);
        expect(resolveCuspPaths(source, 175, false).map(path => path.points)).toEqual([original, separate]);
        expect(resolveCuspPaths(source, 60).map(path => path.points)).toEqual(source);
    });

    it('rebuilds an older split drawing as one ribbon with active corner banking', () => {
        const source = splitAtCusps3D([point(-4, 0), point(0, 0), point(-3, 1), point(-3, 4)]);
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({ faceOnRibbonEnabled: true, adaptiveCornerTwistEnabled: true,
            ribbonWeavingEnabled: true, ribbonWeavingAtCusps: true, undulationEnabled: false });
        try {
            series.buildFromMultiplePaths(source, 1.2, 0);
            expect(series.ribbons).toHaveLength(2);
            expect(series.ribbons[0].splitCusps.end).toBe(true);
            series.setHelixOptions({ cuspSplittingEnabled: false });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            const [ribbon] = series.ribbons;
            expect(ribbon.splitCusps).toEqual({ start: false, end: false });
            expect(ribbon._segmentCache.some(cache => cache.widthDirections.some(direction => Math.abs(direction.z) > 0.5))).toBe(true);
            expect(series.sourcePathsPoints).toEqual(source);
            series.setHelixOptions({ cuspSplittingEnabled: true });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(2);
            expect(series.ribbons[0].splitCusps.end).toBe(true);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('retains the pre-rounding controls of newly captured drawings and preserves straight strokes', () => {
        const raw = [[point(-10, 0), point(0, 0), point(0, 10)], [point(4, -4), point(5, -3.9), point(15, -4)]];
        const captured = finalizeCapturedDrawing(raw);
        expect(captured.points).toEqual(smoothStrokes(raw));
        expect(finalizeCapturedPaths(raw)).toEqual(captured.points);
        expect(captured.controlPaths[0].passthrough).toBe(false);
        expect(captured.controlPaths[1].passthrough).toBe(true);
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({ faceOnRibbonEnabled: true, ribbonWeavingEnabled: true, ribbonWeavingAtCusps: true, undulationEnabled: false });
        const original = normalizePointsMultiPath(captured.points.map(path => path.map(p => point(p.x, p.y))));
        series.captureControlPaths = normalizePointsMultiPath(captured.controlPaths.map(path => path.points), 8, captured.points)
            .map((points, index) => ({ points, passthrough: captured.controlPaths[index].passthrough }));
        try {
            series.buildFromMultiplePaths(original, 1, 0);
            expect(series.lastPathsPoints).toEqual(original);
            expect(series.ribbons).toHaveLength(2);
            series.setHelixOptions({ cuspSplitAngle: 100 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(3);
            expect(series.ribbons[0].splitCusps.end).toBe(true);
            expect(series.ribbons[1].splitCusps.start).toBe(true);
            expect(series.ribbons[0].weaveProfile[0].height).toBeGreaterThan(0);
            expect(series.ribbons[1].weaveProfile[0].height).toBeLessThan(0);
            expect(series.lastPathsPoints.at(-1)).toEqual(original.at(-1));
            expect(series.sourcePathsPoints).toEqual(original);
            const cuspPoint = series.lastPathsPoints[0].at(-1).clone();
            series.setHelixOptions({ svgSmoothNodesEnabled: true, pathSmoothingAmount: 0.35 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(3);
            expect(series.lastPathsPoints[0].at(-1).distanceTo(cuspPoint)).toBeLessThan(1e-7);
            expect(series.lastPathsPoints[1][0].distanceTo(cuspPoint)).toBeLessThan(1e-7);
            expect(series.ribbons[0].splitCusps.end).toBe(true);
            expect(series.ribbons[1].splitCusps.start).toBe(true);
            series.setHelixOptions({ svgSmoothNodesEnabled: false });
            series.setHelixOptions({ cuspSplittingEnabled: false });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(2);
            expect(series.ribbons[0].splitCusps).toEqual({ start: false, end: false });
            expect(series.ribbons[0].weaveProfile).toEqual([]);
            series.setHelixOptions({ cuspSplittingEnabled: true });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(3);
            series.setHelixOptions({ cuspSplitAngle: 60 });
            series.rebuildUpdate(0);
            expect(series.lastPathsPoints).toEqual(original);
        } finally {
            series.dispose();
            material.dispose();
        }
    });
});
