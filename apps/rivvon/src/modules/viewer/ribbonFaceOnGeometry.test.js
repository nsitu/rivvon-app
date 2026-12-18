import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Scene, Vector3 } from 'three';
import { Ribbon } from './ribbon.js';
import { RibbonSeries } from './ribbonSeries.js';
import { getSplitCuspEndpoints, splitAtCusps3D } from './cuspSplitter.js';

describe('face-on ribbon geometry', () => {
    it.each([0.4, 1.2])('reorients the full strip at width %s while preserving tile layout and flow', (width) => {
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        const paths = [
            [new Vector3(-2, 0, 0), new Vector3(0, 1, 0), new Vector3(2, 0, 0)],
            [new Vector3(2, 0, 0), new Vector3(2, -2, 0)],
            [new Vector3(2, -3, 0), new Vector3(-2, -3, 0)],
        ];
        series.setTileManager({
            getMaterial: () => material,
            getOrCreateMaterialForSegment: () => material,
            isFlowEnabled: () => true,
            getFlowSpeed: () => 0.25,
            getTileFlowOffset: () => 3,
        });
        series.setNormalizeTextureOrientation(true);
        series.setHelixOptions({ undulationEnabled: false, cornerNarrowingEnabled: true });
        const meshes = () => series.ribbons.flatMap(ribbon => ribbon.meshSegments);
        const layout = () => meshes().map(mesh => ({
            tile: mesh.userData.tapeTileIndex,
            uvs: Array.from(mesh.geometry.attributes.uv.array),
            start: mesh.userData.visibleStartDistance,
            end: mesh.userData.visibleEndDistance,
        }));
        const maxDepth = () => Math.max(...meshes().map(mesh => {
            const positions = mesh.geometry.attributes.position;
            let depth = 0;
            for (let i = 0; i < positions.count; i++) depth = Math.max(depth, Math.abs(positions.getZ(i)));
            return depth;
        }));
        try {
            series.buildFromMultiplePaths(paths, width, 0);
            series.initFlowMaterials();
            const initialLayout = layout();
            const flowIndices = series._flowMaterials.map(entry => entry.baseIndex);
            expect(maxDepth()).toBeGreaterThan(0.1);

            series.setHelixOptions({ faceOnRibbonEnabled: true });
            series.rebuildUpdate(0);
            expect(maxDepth()).toBeLessThan(1e-7);
            expect(layout()).toEqual(initialLayout);
            expect(series._flowMaterials.map(entry => entry.baseIndex)).toEqual(flowIndices);
            expect(series._flowWasActive).toBe(true);
            expect(series._lastTileOffset).toBe(3);
            expect(series.ribbons[0].textureOrientationMirrorY).toBe(false);
            expect(series.ribbons[2].textureOrientationMirrorY).toBe(true);

            series.setHelixOptions({ undulationEnabled: true });
            series.rebuildUpdate(0);
            series.ribbons.forEach(ribbon => ribbon.updateWaveAnimation(0.6));
            expect(maxDepth()).toBeGreaterThan(0.001);
            expect(maxDepth()).toBeLessThan(width * 0.1);

            series.setHelixOptions({ faceOnRibbonEnabled: false, undulationEnabled: false });
            series.rebuildUpdate(0);
            expect(maxDepth()).toBeGreaterThan(0.1);
            expect(layout()).toEqual(initialLayout);
        } finally {
            series.dispose();
            material.dispose();
        }
    });
});

describe('adaptive corner twist', () => {
    it('uses the curvature threshold and transition length independently', () => {
        const ribbon = new Ribbon(new Scene());
        ribbon.setHelixOptions({ faceOnRibbonEnabled: true, adaptiveCornerTwistEnabled: true });
        const points = [
            new Vector3(-4, 0, 0), new Vector3(-2, 0, 0), new Vector3(0, 0, 0),
            new Vector3(0.5, 0.3, 0), new Vector3(0.7, 1, 0),
            new Vector3(0.7, 3, 0), new Vector3(0.7, 5, 0),
        ];
        const curve = ribbon.createCurveFromPoints(points);
        const twists = () => ribbon.createFrameSamples(curve, 401, 1.2).map(frame => Math.abs(frame.cornerTwist));
        ribbon.setHelixOptions({ adaptiveCornerTwistThreshold: 0.15, adaptiveCornerTwistTransitionLength: 0 });
        const short = twists();
        ribbon.setHelixOptions({ adaptiveCornerTwistTransitionLength: 1.5 });
        const long = twists();
        expect(Math.max(...short)).toBeGreaterThan(0.5);
        expect(Math.max(...long)).toBeCloseTo(Math.max(...short), 6);
        expect(long.filter(angle => angle > 0.01).length).toBeGreaterThan(short.filter(angle => angle > 0.01).length);
        expect(long[0]).toBeCloseTo(0, 6);
        expect(long.at(-1)).toBeCloseTo(0, 6);

        ribbon.setHelixOptions({ adaptiveCornerTwistThreshold: 2 });
        const highThreshold = twists();
        expect(Math.max(...highThreshold)).toBeLessThan(Math.max(...long));
        expect(highThreshold.filter(angle => angle > 0.01).length).toBeLessThan(long.filter(angle => angle > 0.01).length);
        ribbon.dispose();
    });

    it('keeps split caps face-on when excluded and preserves bends elsewhere across grid repeats', () => {
        const point = (x, y) => new Vector3(x, y, 0);
        const split = splitAtCusps3D([
            point(-4, 0), point(-2, 0), point(-1, 0), point(-0.45, 0.1), point(-0.1, 0.5),
            point(0, 1), point(-0.45, 0.75), point(-0.9, 0.8), point(-3, 0.8),
        ]);
        expect(split).toHaveLength(2);
        const continuous = [point(-3, -3), point(-1, -3), point(-0.5, -2.7), point(-0.3, -2), point(-0.3, 0)];
        const paths = [...split, continuous];
        expect(getSplitCuspEndpoints(paths)).toEqual([
            { start: false, end: true }, { start: true, end: false }, { start: false, end: false },
        ]);
        expect(getSplitCuspEndpoints([[point(-1, 0), point(0, 0)], [point(0, 0), point(1, 0)]])).toEqual([
            { start: false, end: false }, { start: false, end: false },
        ]);
        const series = new RibbonSeries(new Scene());
        const material = new MeshBasicMaterial();
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({
            faceOnRibbonEnabled: true, adaptiveCornerTwistEnabled: true, undulationEnabled: false,
            adaptiveCornerTwistThreshold: 0.1, gridRepeatEnabled: true, gridRepeatColumns: 2,
            gridRepeatRows: 1, gridRepeatCheckerboard: true,
        });
        const directionAt = (ribbon, t) => {
            const curve = ribbon.createCurveFromPoints(ribbon.lastPoints);
            return ribbon._sampleFrame(curve, ribbon.createFrameSamples(curve, 301, ribbon.lastWidth), t).widthDirection;
        };
        try {
            series.buildFromMultiplePaths(paths, 1.2, 0);
            expect(series.ribbons).toHaveLength(6);
            const maxNearCusp = (ribbon, end) => Math.max(...Array.from({ length: 21 }, (_, i) =>
                Math.abs(directionAt(ribbon, end ? 1 - i / 100 : i / 100).z)));
            expect(maxNearCusp(series.ribbons[0], true)).toBeGreaterThan(0.1);
            const unaffected = directionAt(series.ribbons[2], 0.45);
            series.setHelixOptions({ adaptiveCornerTwistAtCusps: false });
            series.rebuildUpdate(0);
            for (const index of [0, 3]) {
                expect(series.ribbons[index].splitCusps.end).toBe(true);
                expect(maxNearCusp(series.ribbons[index], true)).toBeLessThan(1e-6);
                expect(series.ribbons[index + 1].splitCusps.start).toBe(true);
                expect(maxNearCusp(series.ribbons[index + 1], false)).toBeLessThan(1e-6);
            }
            expect(directionAt(series.ribbons[2], 0.45).distanceTo(unaffected)).toBeLessThan(1e-6);
            series.setHelixOptions({ adaptiveCornerTwistAtCusps: true });
            series.rebuildUpdate(0);
            expect(maxNearCusp(series.ribbons[0], true)).toBeGreaterThan(0.1);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('banks proportionally to width and strength while retaining the full cross-section', () => {
        const ribbon = new Ribbon(new Scene());
        const points = Array.from({ length: 25 }, (_, index) => {
            const angle = index / 24 * Math.PI / 2;
            return new Vector3(Math.sin(angle), 1 - Math.cos(angle), 0);
        });
        ribbon.setHelixOptions({ faceOnRibbonEnabled: true, adaptiveCornerTwistEnabled: true });
        const curve = ribbon.createCurveFromPoints(points);
        const sampleBend = width => ribbon._sampleFrame(curve, ribbon.createFrameSamples(curve, 201, width), 0.5);
        const narrow = sampleBend(0.4);
        const wide = sampleBend(2.4);
        expect(narrow.widthDirection.z).toBeCloseTo(0, 6);
        expect(wide.widthDirection.z).toBeGreaterThan(0.8);
        expect(wide.widthDirection.length()).toBeCloseTo(1, 6);
        expect(wide.widthDirection.dot(wide.tangent)).toBeCloseTo(0, 6);
        expect(1.2 * Math.hypot(wide.widthDirection.x, wide.widthDirection.y)).toBeLessThan(1);

        ribbon.setHelixOptions({ adaptiveCornerTwistStrength: 0.5 });
        expect(Math.asin(sampleBend(2.4).widthDirection.z)).toBeCloseTo(Math.asin(wide.widthDirection.z) / 2, 5);
        ribbon.setHelixOptions({ adaptiveCornerTwistStrength: 0 });
        expect(sampleBend(2.4).widthDirection.z).toBeCloseTo(0, 6);
        ribbon.dispose();
    });

    it('keeps banks continuous at closed seams and lifts the inside edge in either path direction', () => {
        const ribbon = new Ribbon(new Scene());
        ribbon.closedSpline = true;
        ribbon.setHelixOptions({ faceOnRibbonEnabled: true, adaptiveCornerTwistEnabled: true });
        const points = Array.from({ length: 32 }, (_, index) => {
            const angle = index / 32 * Math.PI * 2;
            return new Vector3(Math.cos(angle), Math.sin(angle), 0);
        });
        for (const direction of [1, -1]) {
            const curve = ribbon.createCurveFromPoints(direction === 1 ? points : [...points].reverse());
            const frames = ribbon.createFrameSamples(curve, 201, 2.4);
            const start = ribbon._sampleFrame(curve, frames, 0);
            const end = ribbon._sampleFrame(curve, frames, 1);
            expect(start.widthDirection.distanceTo(end.widthDirection)).toBeLessThan(1e-6);
            expect(start.widthDirection.z * direction).toBeGreaterThan(0.5);
        }
        ribbon.dispose();
    });

    it('preserves tile UVs and cached resting banks when the ribbon is rebuilt or animated', () => {
        const series = new RibbonSeries(new Scene());
        const material = new MeshBasicMaterial();
        const points = [
            new Vector3(-4, 0, 0), new Vector3(-2, 0, 0), new Vector3(0, 0, 0),
            new Vector3(0.5, 0.3, 0), new Vector3(0.7, 1, 0),
            new Vector3(0.7, 3, 0), new Vector3(0.7, 5, 0),
        ];
        series.setTileManager({ getMaterial: () => material, getOrCreateMaterialForSegment: () => material });
        series.setHelixOptions({ faceOnRibbonEnabled: true, undulationEnabled: false });
        series.buildFromMultiplePaths([points], 1.2, 0);
        const geometry = () => series.ribbons[0].meshSegments.map(mesh => mesh.geometry);
        const layout = () => geometry().map(geom => Array.from(geom.attributes.uv.array));
        const positions = () => geometry().map(geom => Array.from(geom.attributes.position.array));
        const plain = positions();
        const initialLayout = layout();
        try {
            series.setHelixOptions({ adaptiveCornerTwistEnabled: true });
            series.rebuildUpdate(0);
            expect(layout()).toEqual(initialLayout);
            const banked = positions();
            expect(banked).not.toEqual(plain);
            const first = series.ribbons[0]._segmentCache[0].widthDirections[0];
            expect(first.z).toBeCloseTo(0, 6);
            expect(series.ribbons[0]._segmentCache.some(cache => cache.widthDirections.some(direction => Math.abs(direction.z) > 0.5))).toBe(true);

            series.setHelixOptions({ undulationEnabled: true });
            series.rebuildUpdate(0.5);
            const animated = positions();
            series.ribbons[0].updateWaveAnimation(1);
            expect(positions()).not.toEqual(animated);
            series.ribbons[0].updateWaveAnimation(0.5);
            expect(positions()).toEqual(animated);

            series.setHelixOptions({ adaptiveCornerTwistEnabled: false, undulationEnabled: false });
            series.rebuildUpdate(0);
            expect(positions()).toEqual(plain);
        } finally {
            series.dispose();
            material.dispose();
        }
    });
});
