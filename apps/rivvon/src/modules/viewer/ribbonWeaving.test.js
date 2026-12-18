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
            const curve = ribbon.createCurveFromPoints(ribbon.lastPoints);
            const length = curve.getLength();
            // The two tight bends may also overlap by width. The actual
            // centerline crossing still belongs to the later visit.
            const pass = ribbon.weaveProfile.find(event => event.center / length > 0.75);
            expect(pass).toBeDefined();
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

    it('weaves the full length of a parallel width-only overlap and returns to the plane on either side', () => {
        const paths = [line(-2, 0, 2, 0), line(-6, 0.75, 6, 0.75)];
        const profiles = buildRibbonWeaveProfiles(paths, 1, options);
        expect(profiles[0]).toEqual([]);
        expect(profiles[1]).toHaveLength(1);
        expect(profiles[1][0].height).toBe(1);
        for (const distance of [4, 5, 6, 7, 8]) {
            expect(sampleRibbonWeave(profiles[1], distance, 12, false).offset).toBeCloseTo(1);
        }
        expect(sampleRibbonWeave(profiles[1], 3, 12, false).offset).toBeCloseTo(0);
        expect(sampleRibbonWeave(profiles[1], 9, 12, false).offset).toBeCloseTo(0);
        expect(buildRibbonWeaveProfiles(paths, 0.5, options)).toEqual([[], []]);
        expect(buildRibbonWeaveProfiles([paths[0], line(-6, 1, 6, 1)], 1, options)).toEqual([[], []]);
    });

    it('assigns alternating elevations to stacked width overlaps and uses actual path alignment', () => {
        const paths = [line(-5, 0, 5, 0), line(-5, 0.35, 5, 0.35), line(-5, 0.7, 5, 0.7)];
        const profiles = buildRibbonWeaveProfiles(paths, 1, options);
        expect(profiles.map(profile => profile.length)).toEqual([0, 1, 1]);
        expect(profiles.map(profile => sampleRibbonWeave(profile, 5, 10, false).offset)).toEqual([0, 1, -1]);

        const opposing = [line(-5, 0, 5, 0), line(5, 1.5, -5, 1.5)];
        expect(buildRibbonWeaveProfiles(opposing, 1, options)).toEqual([[], []]);
        expect(buildRibbonWeaveProfiles(opposing, 1, { ...options, ribbonPathAlignmentMode: 'inside' })).toEqual([[], []]);
        expect(buildRibbonWeaveProfiles(opposing, 1, { ...options, ribbonPathAlignmentMode: 'outside' })[1]).toHaveLength(1);
    });

    it('ignores the neighbouring sections of a non-overlapping curved ribbon', () => {
        const length = 4 * Math.PI;
        const circle = { closed: true, curve: {
            faceOnRibbon: true, getLength: () => length,
            getPoint: t => point(2 * Math.cos(t * Math.PI * 2), 2 * Math.sin(t * Math.PI * 2)),
        } };
        expect(buildRibbonWeaveProfiles([circle], 1, options)).toEqual([[]]);
    });

    it('keeps a fully overlapping closed ribbon elevated through its entire seam', () => {
        const circle = radius => ({ closed: true, curve: {
            faceOnRibbon: true, getLength: () => Math.PI * 2 * radius,
            getPoint: t => point(radius * Math.cos(t * Math.PI * 2), radius * Math.sin(t * Math.PI * 2)),
        } });
        const paths = [circle(2), circle(2.4)];
        const profiles = buildRibbonWeaveProfiles(paths, 1, options);
        expect(profiles[0]).toEqual([]);
        expect(profiles[1]).toHaveLength(1);
        const length = paths[1].curve.getLength();
        for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
            expect(sampleRibbonWeave(profiles[1], length * fraction, length, true).offset).toBeCloseTo(1);
        }
    });

    it('lifts the returning leg of a continuous hairpin whose centerline never crosses', () => {
        const { series, material } = makeSeries();
        const points = [point(-5, 0), point(0, 0), point(0.45, 0.3), point(0, 0.6), point(-5, 0.6)];
        try {
            series.setHelixOptions({ cuspSplittingEnabled: false, adaptiveCornerTwistEnabled: true });
            series.buildFromMultiplePaths([points], 1, 0);
            expect(series.ribbons).toHaveLength(1);
            const ribbon = series.ribbons[0];
            const curve = ribbon.createCurveFromPoints(points);
            const length = curve.getLength();
            const frames = ribbon.createFrameSamples(curve, 201, 1);
            const incoming = ribbon._sampleFrame(curve, frames, 0.2);
            const outgoing = ribbon._sampleFrame(curve, frames, 0.8);
            expect(incoming.point.z).toBeCloseTo(0);
            expect(outgoing.point.z).toBeGreaterThan(0.5);
            expect(ribbon.weaveProfile.length).toBeGreaterThan(0);
            expect(ribbon.splitCusps).toEqual({ start: false, end: false });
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
