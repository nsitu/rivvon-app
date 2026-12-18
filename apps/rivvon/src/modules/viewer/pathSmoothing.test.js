import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Scene, Vector3 } from 'three';
import { samplePathSmoothing } from './pathSmoothing.js';
import { sampleSmoothDrawingPaths, sampleSvgNodes } from './svgNodes.js';
import { RibbonSeries } from './ribbonSeries.js';
import { splitAtCusps3D } from './cuspSplitter.js';

const point = (x, y) => new Vector3(x, y, 0);

describe('path smoothing amount', () => {
    it('blends a corner from the source outline to the established full smoothing', () => {
        const outline = [
            ...Array.from({ length: 21 }, (_, i) => point(-4 + i / 5, 0)),
            ...Array.from({ length: 20 }, (_, i) => point(0, (i + 1) / 5)),
        ];
        const [original] = samplePathSmoothing([outline], null, null, 0);
        const [subtle] = samplePathSmoothing([outline], null, null, 0.25);
        const [full] = samplePathSmoothing([outline], null, null, 1);
        const minY = path => Math.min(...path.points.map(p => p.y));
        expect(full).toEqual(sampleSmoothDrawingPaths([outline])[0]);
        expect(minY(original)).toBeCloseTo(0, 6);
        expect(minY(subtle)).toBeLessThan(0);
        expect(minY(subtle)).toBeGreaterThan(minY(full));
        expect(minY(subtle)).toBeCloseTo(minY(full) * 0.25, 3);
        expect(subtle.points.some(p => p.distanceTo(point(0, 0)) < 1e-6)).toBe(true);
        expect(subtle.points[0]).toEqual(outline[0]);
        expect(subtle.points.at(-1)).toEqual(outline.at(-1));
    });

    it('retains sampled curves when partially smoothing through authored SVG nodes', () => {
        const outline = [point(-4, 0), point(-2, 2), point(0, 3), point(2, 2), point(4, 0)];
        const nodes = [{ closed: false, points: [outline[0], outline.at(-1)] }];
        const [original] = samplePathSmoothing([outline], nodes, null, 0);
        const [subtle] = samplePathSmoothing([outline], nodes, null, 0.25);
        const [full] = samplePathSmoothing([outline], nodes, null, 1);
        const maxY = path => Math.max(...path.points.map(p => p.y));
        expect(maxY(original)).toBeCloseTo(3);
        expect(maxY(subtle)).toBeCloseTo(2.25);
        expect(maxY(full)).toBeCloseTo(0);
        expect(full).toEqual(sampleSvgNodes(nodes)[0]);
    });

    it('keeps unmatched outlines and closed seams intact at partial strength', () => {
        const square = [point(-2, -2), point(2, -2), point(2, 2), point(-2, 2), point(-2, -2)];
        const detail = [point(4, 0), point(5, 0)];
        const nodes = [{ closed: true, points: square.slice(0, -1) }];
        const paths = samplePathSmoothing([square, detail], nodes, null, 0.35);
        expect(paths).toHaveLength(2);
        expect(paths[0].closed).toBe(true);
        expect(paths[0].points[0]).toEqual(paths[0].points.at(-1));
        expect(paths[1].points[0]).toEqual(detail[0]);
        expect(paths[1].points.at(-1)).toEqual(detail.at(-1));
    });

    it('preserves the separate stroke identities of captured paths at a shared sharp endpoint', () => {
        const first = [point(-2, 0), point(0, 0)];
        const second = [point(0, 0), point(-2, 1)];
        const controls = [first, second].map(points => ({ points, passthrough: true }));
        const paths = samplePathSmoothing([first, second], null, controls, 0.25);
        expect(paths).toHaveLength(2);
        expect(paths[0].points.at(-1)).toEqual(first.at(-1));
        expect(paths[1].points[0]).toEqual(second[0]);
    });

    it('rebuilds the continuous geometry from the original paths when changing strength', () => {
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        const source = splitAtCusps3D([point(-4, 0), point(0, 0), point(-3, 1), point(-3, 4)]);
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({ svgSmoothNodesEnabled: true, cuspSplittingEnabled: false, undulationEnabled: false });
        try {
            series.buildFromMultiplePaths(source, 1, 0);
            expect(series.ribbons).toHaveLength(1);
            const full = series.lastPathsPoints[0].map(p => p.clone());
            series.setHelixOptions({ pathSmoothingAmount: 0.25 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            expect(series.sourcePathsPoints).toEqual(source);
            expect(series.lastPathsPoints[0]).not.toEqual(full);
            series.setHelixOptions({ pathSmoothingAmount: 1 });
            series.rebuildUpdate(0);
            expect(series.lastPathsPoints[0]).toEqual(full);
            series.setHelixOptions({ svgSmoothNodesEnabled: false, cuspSplittingEnabled: true });
            series.rebuildUpdate(0);
            expect(series.lastPathsPoints).toEqual(source);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('rounds gentler corners while keeping the selected cusp as two shared capped endpoints', () => {
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        const sharpCusp = point(2, 2);
        const outline = [point(-5, 0), point(-2, 0), point(0, 2), sharpCusp, point(0, 3), point(0, 5)];
        const source = splitAtCusps3D(outline);
        expect(source).toHaveLength(2);
        series.svgNodes = [{ points: outline, closed: false }];
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({ svgSmoothNodesEnabled: true, cuspSplittingEnabled: true,
            cuspSplitAngle: 60, pathSmoothingAmount: 0.3, faceOnRibbonEnabled: true,
            ribbonWeavingEnabled: true, ribbonWeavingAtCusps: true, undulationEnabled: false });
        try {
            series.buildFromMultiplePaths(source, 1, 0);
            for (const amount of [0.3, 0, 1]) {
                series.setHelixOptions({ pathSmoothingAmount: amount });
                series.rebuildUpdate(0);
                expect(series.ribbons).toHaveLength(2);
                expect(series.ribbons[0].splitCusps).toEqual({ start: false, end: true });
                expect(series.ribbons[1].splitCusps).toEqual({ start: true, end: false });
                expect(series.lastPathsPoints[0].at(-1).distanceTo(sharpCusp)).toBeLessThan(1e-7);
                expect(series.lastPathsPoints[1][0].distanceTo(sharpCusp)).toBeLessThan(1e-7);
                expect(series.ribbons[0].weaveProfile[0].height).toBeGreaterThan(0);
                expect(series.ribbons[1].weaveProfile[0].height).toBeLessThan(0);
                expect(series.sourcePathsPoints).toEqual(source);
                if (amount === 0) expect(series.lastPathsPoints).toEqual(source);
            }
            series.setHelixOptions({ pathSmoothingAmount: 0.3, cuspSplittingEnabled: false });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            expect(series.ribbons[0].splitCusps).toBeNull();

            series.setHelixOptions({ cuspSplittingEnabled: true, cuspSplitAngle: 10 });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(1);
            series.setHelixOptions({ cuspSplitAngle: 120 });
            series.rebuildUpdate(0);
            expect(series.ribbons.length).toBeGreaterThan(2);
            expect(series._helixOptions.pathSmoothingAmount).toBe(0.3);
        } finally {
            series.dispose();
            material.dispose();
        }
    });
});
