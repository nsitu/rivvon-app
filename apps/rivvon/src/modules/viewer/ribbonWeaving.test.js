import { describe, expect, it } from 'vitest';
import { LineCurve3, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { RibbonSeries } from './ribbonSeries.js';
import { splitAtCusps3D } from './cuspSplitter.js';
import { buildRibbonWeaveProfiles, sampleRibbonWeave } from './ribbonWeaving.js';

const point = (x, y) => new Vector3(x, y, 0);
const line = (ax, ay, bx, by) => {
    const curve = new LineCurve3(point(ax, ay), point(bx, by));
    curve.faceOnRibbon = true;
    return { curve, closed: false };
};
const options = { ribbonWeavingHeight: 1, ribbonWeavingTransitionLength: 1 };

function makeSeries() {
    const series = new RibbonSeries(new Scene());
    const material = new MeshBasicMaterial();
    series.setTileManager({
        getMaterial: () => material,
        getOrCreateMaterialForSegment: () => material,
        isFlowEnabled: () => true,
        getFlowSpeed: () => 0.25,
        getTileFlowOffset: () => 2,
    });
    series.setHelixOptions({ faceOnRibbonEnabled: true, ribbonWeavingEnabled: true, undulationEnabled: false });
    return { series, material };
}

describe('ribbon weaving profiles', () => {
    it('keeps the first pass planar and alternates over and under a shared crossing', () => {
        const paths = [line(-5, 0, 5, 0), line(0, -5, 0, 5), line(-5, -5, 5, 5), line(-5, 5, 5, -5)];
        const profiles = buildRibbonWeaveProfiles(paths, 1, options);
        expect(profiles[0]).toEqual([]);
        expect(profiles.map((profile, index) => sampleRibbonWeave(profile, paths[index].curve.getLength() / 2,
            paths[index].curve.getLength(), false).offset)).toEqual([0, 1, -1, 2]);
        const [overpass] = profiles[1];
        expect(sampleRibbonWeave(profiles[1], overpass.center, 10, false).slope).toBe(0);
        expect(sampleRibbonWeave(profiles[1], overpass.center - overpass.beforeReach, 10, false).offset).toBeCloseTo(0);
        expect(sampleRibbonWeave(profiles[1], overpass.center + overpass.afterReach, 10, false).offset).toBeCloseTo(0);
        const approach = sampleRibbonWeave(profiles[1], overpass.center - (overpass.beforeReach + overpass.beforePlateau) / 2, 10, false);
        expect(approach.offset).toBeCloseTo(0.5);
        expect(approach.slope).toBeGreaterThan(0);
        expect(sampleRibbonWeave(profiles[1], 0, 10, false).offset).toBe(0);
        expect(sampleRibbonWeave(profiles[1], 10, 10, false).offset).toBe(0);
    });

    it('uses wider clearance at shallow crossing angles and scales elevation and ramps with width', () => {
        const horizontal = line(-6, 0, 6, 0);
        const perpendicular = line(0, -6, 0, 6);
        const diagonal = line(-6, -2, 6, 2);
        const [orthogonal] = buildRibbonWeaveProfiles([horizontal, perpendicular], 1, options)[1];
        const [shallow] = buildRibbonWeaveProfiles([horizontal, diagonal], 1, options)[1];
        expect(shallow.beforePlateau).toBeGreaterThan(orthogonal.beforePlateau);
        const [wide] = buildRibbonWeaveProfiles([horizontal, perpendicular], 2, {
            ...options, ribbonWeavingHeight: 0.5, ribbonWeavingTransitionLength: 2,
        })[1];
        expect(wide.height).toBeCloseTo(1);
        expect(wide.beforePlateau).toBeCloseTo(orthogonal.beforePlateau * 2);
        expect(wide.beforeReach - wide.beforePlateau).toBeCloseTo(4);
    });

    it('groups nearby visits into one stack and keeps closed crossing profiles seamless', () => {
        const paths = [line(-5, 0, 5, 0), line(0, -5, 0, 5), line(-4, 4.2, 4, -3.8)];
        const profiles = buildRibbonWeaveProfiles(paths, 1, options);
        expect(profiles[2]).toHaveLength(1);
        expect(profiles[2][0].height).toBe(-1);

        const length = Math.PI * 4;
        const circle = {
            closed: true,
            curve: {
                faceOnRibbon: true,
                getLength: () => length,
                getPoint: t => point(2 * Math.cos(t * Math.PI * 2), 2 * Math.sin(t * Math.PI * 2)),
            },
        };
        const [, closedProfile] = buildRibbonWeaveProfiles([line(-5, 0, 5, 0), circle], 1, options);
        expect(closedProfile).toHaveLength(2);
        expect(sampleRibbonWeave(closedProfile, 0, length, true)).toEqual({ offset: 1, slope: 0 });
        expect(sampleRibbonWeave(closedProfile, length, length, true)).toEqual({ offset: 1, slope: 0 });
        expect(sampleRibbonWeave(closedProfile, length / 4, length, true).offset).toBeCloseTo(0);
    });

    it('assigns a self-crossing to the later visit on the same path', () => {
        const { series, material } = makeSeries();
        try {
            series.buildFromMultiplePaths([[point(-4, -3), point(4, 3), point(-4, 3), point(4, -3)]], 0.75, 0);
            const ribbon = series.ribbons[0];
            expect(ribbon.weaveProfile).toHaveLength(1);
            const curve = ribbon.createCurveFromPoints(ribbon.lastPoints);
            const length = curve.getLength();
            const [pass] = ribbon.weaveProfile;
            const frames = ribbon.createFrameSamples(curve, 201, ribbon.lastWidth);
            const elevated = ribbon._sampleFrame(curve, frames, pass.center / length);
            expect(elevated.point.z).toBeCloseTo(0.75, 5);
            expect(pass.center / length).toBeGreaterThan(0.5);
            expect(ribbon._sampleFrame(curve, frames, 0).point.z).toBeCloseTo(0);
            expect(ribbon._sampleFrame(curve, frames, 1).point.z).toBeCloseTo(0);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('keeps split cusps separate from crossings and optionally offsets the two caps', () => {
        const { series, material } = makeSeries();
        const paths = splitAtCusps3D([point(-4, 0), point(0, 0), point(-3, 1)]);
        try {
            expect(paths).toHaveLength(2);
            series.buildFromMultiplePaths(paths, 1, 0);
            expect(series.ribbons.map(ribbon => ribbon.weaveProfile.length)).toEqual([0, 0]);
            const layout = series.ribbons.map(ribbon => ribbon.meshSegments.length);
            series.setHelixOptions({ ribbonWeavingAtCusps: true });
            series.rebuildUpdate(0);
            expect(series.ribbons.map(ribbon => ribbon.meshSegments.length)).toEqual(layout);
            const [incoming, outgoing] = series.ribbons;
            expect(incoming.weaveProfile[0].height).toBe(0.5);
            expect(outgoing.weaveProfile[0].height).toBe(-0.5);
            const curve = incoming.createCurveFromPoints(incoming.lastPoints);
            const frames = incoming.createFrameSamples(curve, 101, 1);
            expect(incoming._sampleFrame(curve, frames, 1).point.z).toBeCloseTo(0.5);
            expect(incoming._sampleFrame(curve, frames, 0).point.z).toBeCloseTo(0);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('can lift and dip either side of a split cusp while meeting at the shared planar point', () => {
        const { series, material } = makeSeries();
        const paths = splitAtCusps3D([point(-4, 0), point(0, 0), point(-3, 1)]);
        // Include an independent crossing to check that its elevation is unchanged.
        paths.push([point(4, 0), point(8, 0)], [point(6, -2), point(6, 2)]);
        const layout = () => series.ribbons.flatMap(ribbon => ribbon.meshSegments).map(mesh => ({
            tile: mesh.userData.tapeTileIndex, uv: Array.from(mesh.geometry.attributes.uv.array),
        }));
        const frameAt = (ribbon, t) => {
            const curve = ribbon.createCurveFromPoints(ribbon.lastPoints);
            return ribbon._sampleFrame(curve, ribbon.createFrameSamples(curve, 101, ribbon.lastWidth), t);
        };
        try {
            series.setHelixOptions({ ribbonWeavingAtCusps: true });
            series.buildFromMultiplePaths(paths, 1, 0);
            const separatedProfile = series.ribbons[3].weaveProfile;
            const originalLayout = layout();
            expect(frameAt(series.ribbons[0], 1).point.z).toBeCloseTo(0.5);
            expect(frameAt(series.ribbons[1], 0).point.z).toBeCloseTo(-0.5);

            series.setHelixOptions({ ribbonWeavingMeetAtCusps: true });
            series.rebuildUpdate(0);
            const [incoming, outgoing] = series.ribbons;
            const end = frameAt(incoming, 1);
            const start = frameAt(outgoing, 0);
            expect(end.point.distanceTo(start.point)).toBeLessThan(1e-7);
            expect(end.point.z).toBeCloseTo(0, 7);
            expect(end.tangent.z).toBeCloseTo(0, 7);
            expect(start.tangent.z).toBeCloseTo(0, 7);
            expect(incoming.weaveProfile[0].center).toBeLessThan(incoming.pathLength);
            expect(outgoing.weaveProfile[0].center).toBeGreaterThan(0);
            expect(frameAt(incoming, incoming.weaveProfile[0].center / incoming.pathLength).point.z).toBeCloseTo(0.5);
            expect(frameAt(outgoing, outgoing.weaveProfile[0].center / outgoing.pathLength).point.z).toBeCloseTo(-0.5);
            expect(frameAt(incoming, 0.99).point.z).toBeGreaterThan(0);
            expect(frameAt(outgoing, 0.01).point.z).toBeLessThan(0);
            expect(incoming._segmentCache.at(-1).basePositions.at(-1).distanceTo(
                outgoing._segmentCache[0].basePositions[0],
            )).toBeLessThan(1e-7);
            expect(series.ribbons[3].weaveProfile).toEqual(separatedProfile);
            expect(layout()).toEqual(originalLayout);

            series.setHelixOptions({ ribbonWeavingMeetAtCusps: false });
            series.rebuildUpdate(0);
            expect(frameAt(series.ribbons[0], 1).point.z).toBeCloseTo(0.5);
            expect(frameAt(series.ribbons[1], 0).point.z).toBeCloseTo(-0.5);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('keeps both ends of a short ribbon planar between consecutive split cusps', () => {
        const middle = line(0, 0, 0.3, 0);
        middle.splitCusps = { start: true, end: true };
        const [profile] = buildRibbonWeaveProfiles([middle], 1, {
            ...options, ribbonWeavingAtCusps: true, ribbonWeavingMeetAtCusps: true,
        });
        expect(profile).toHaveLength(2);
        expect(sampleRibbonWeave(profile, 0, 0.3, false).offset).toBeCloseTo(0);
        expect(sampleRibbonWeave(profile, 0.3, 0.3, false).offset).toBeCloseTo(0);
        expect(sampleRibbonWeave(profile, profile[0].center, 0.3, false).offset).toBeCloseTo(-0.5);
        expect(sampleRibbonWeave(profile, profile[1].center, 0.3, false).offset).toBeCloseTo(0.5);
    });

    it('preserves UVs and conveyor flow and caches the elevated geometry for undulation', () => {
        const { series, material } = makeSeries();
        const paths = [[point(-5, 0), point(5, 0)], [point(0, -5), point(0, 5)]];
        const meshes = () => series.ribbons.flatMap(ribbon => ribbon.meshSegments);
        const layout = () => meshes().map(mesh => ({ index: mesh.userData.tapeTileIndex, uv: Array.from(mesh.geometry.attributes.uv.array) }));
        const positions = () => meshes().map(mesh => Array.from(mesh.geometry.attributes.position.array));
        try {
            series.setHelixOptions({ ribbonWeavingEnabled: false });
            series.buildFromMultiplePaths(paths, 1, 0);
            series.initFlowMaterials();
            const planar = positions();
            const initialLayout = layout();
            series.setHelixOptions({ ribbonWeavingEnabled: true });
            series.rebuildUpdate(0);
            expect(layout()).toEqual(initialLayout);
            expect(series._flowWasActive).toBe(true);
            expect(series._lastTileOffset).toBe(2);
            expect(positions()).not.toEqual(planar);
            expect(Math.max(...series.ribbons[1]._segmentCache.flatMap(cache => cache.basePositions.map(position => position.z)))).toBeCloseTo(1);

            series.setHelixOptions({ undulationEnabled: true, adaptiveCornerTwistEnabled: true });
            series.rebuildUpdate(0.5);
            const animated = positions();
            series.ribbons.forEach(ribbon => ribbon.updateWaveAnimation(1));
            expect(positions()).not.toEqual(animated);
            series.ribbons.forEach(ribbon => ribbon.updateWaveAnimation(0.5));
            expect(positions()).toEqual(animated);

            series.setHelixOptions({ ribbonWeavingEnabled: false, undulationEnabled: false });
            series.rebuildUpdate(0);
            expect(positions()).toEqual(planar);
        } finally {
            series.dispose();
            material.dispose();
        }
    });
});
