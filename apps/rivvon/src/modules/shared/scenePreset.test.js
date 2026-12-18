import { BLEND_MODES } from '../../../../../packages/shared-types/src/blendModes.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useViewerStore } from '../../stores/viewerStore.js';
import { ARTWORK_DEFAULTS, normalizeScenePreset } from '../../../../../packages/shared-types/src/scenePreset.js';

export function sampleScene() {
    return { schemaVersion: 1, geometry: { paths: [[{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }]], kind: 'gesture', title: 'Ribbon', width: 1.2 },
        artwork: { ...ARTWORK_DEFAULTS }, textures: [{ id: 'texture', name: 'Texture', tileCount: 1, tileResolution: 512, layerCount: 60, variant: 'waves' }],
        camera: { position: [0, 0, 5], target: [0, 0, 0], up: [0, 1, 0], quaternion: [0, 0, 0, 1], fov: 45 } };
}

describe('elliptical tilt presets', () => {
    it('round trips independent angles and preserves defaults for existing circular tilt presets', () => {
        const input = sampleScene();
        input.artwork = { artworkMotionMode: 'circularTilt', artworkTiltHorizontalDegrees: 0, artworkTiltVerticalDegrees: 48.5 };
        const saved = normalizeScenePreset(input);
        expect(saved.artwork).toMatchObject(input.artwork);
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
        input.artwork = { artworkMotionMode: 'circularTilt' };
        expect(normalizeScenePreset(input).artwork).toMatchObject({
            artworkMotionMode: 'circularTilt', artworkTiltHorizontalDegrees: 30, artworkTiltVerticalDegrees: 22.5,
        });
    });

    it.each([-0.5, 90.5, NaN, Infinity, '20'])('rejects invalid persisted tilt angle %s', value => {
        for (const key of ['artworkTiltHorizontalDegrees', 'artworkTiltVerticalDegrees']) {
            const input = sampleScene();
            input.artwork[key] = value;
            expect(() => normalizeScenePreset(input)).toThrow(`Invalid ${key}`);
        }
    });
});

describe('scene preset contract', () => {
    it.each(BLEND_MODES.filter(mode => mode !== 'normal'))('round trips %s artwork blend independently from background blending and defaults legacy presets to Normal', mode => {
        const input = sampleScene(); input.artwork.artworkBlendMode = mode; input.artwork.backgroundTextureBlendMode = mode;
        input.artwork.artworkBlendStrength = 0.25; input.artwork.backgroundTextureBlendStrength = 0.75;
        expect(normalizeScenePreset(normalizeScenePreset(input)).artwork).toMatchObject({ artworkBlendMode: mode, backgroundTextureBlendMode: mode, artworkBlendStrength: 0.25, backgroundTextureBlendStrength: 0.75 });
        expect(normalizeScenePreset({ ...input, artwork: {} }).artwork.artworkBlendMode).toBe('normal');
        input.artwork.artworkBlendMode = 'unknown'; expect(() => normalizeScenePreset(input)).toThrow('Invalid artworkBlendMode');
    });
    it('preserves independent gradient map mixes, defaults older presets to full strength, and rejects invalid mixes', () => {
        const input = sampleScene();
        input.artwork.gradientMapMix = 0;
        input.artwork.backgroundTextureGradientMapMix = 0.5;
        const saved = normalizeScenePreset(input);
        expect(saved.artwork).toMatchObject({ gradientMapMix: 0, backgroundTextureGradientMapMix: 0.5 });
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
        expect(normalizeScenePreset({ ...input, artwork: {} }).artwork).toMatchObject({ gradientMapMix: 1, backgroundTextureGradientMapMix: 1, artworkBlendStrength: 1, backgroundTextureBlendStrength: 1 });
        for (const key of ['gradientMapMix', 'backgroundTextureGradientMapMix', 'artworkBlendStrength', 'backgroundTextureBlendStrength']) {
            for (const value of [-0.01, 1.01, NaN, '0.5']) {
                expect(() => normalizeScenePreset({ ...input, artwork: { [key]: value } })).toThrow(`Invalid ${key}`);
            }
        }
    });
    it('round trips an independent static texture treatment and defaults older artwork to neutral', () => {
        const input = sampleScene();
        input.artwork = {
            backgroundTexture: 'cenote', backgroundTextureEnabled: true,
            backgroundTextureContrast: 1.8, backgroundTextureSaturation: 0,
            backgroundTextureVerticalAlignment: 0.2,
            backgroundTextureGradientMapEnabled: true,
            backgroundTextureGradientMapStops: [{ id: 'low', position: 0.1, color: '#123456' }, { id: 'high', position: 0.8, color: '#abcdef' }],
        };
        const saved = normalizeScenePreset(input);
        expect(saved.artwork).toMatchObject(input.artwork);
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
        expect(saved.artwork.gradientMapStops).not.toEqual(saved.artwork.backgroundTextureGradientMapStops);
        expect(normalizeScenePreset({ ...input, artwork: {} }).artwork).toMatchObject({
            backgroundTextureContrast: 1, backgroundTextureSaturation: 1, backgroundTextureGradientMapEnabled: false,
            backgroundTextureVerticalAlignment: 0.5,
        });
        input.artwork.backgroundTextureContrast = 3;
        expect(() => normalizeScenePreset(input)).toThrow('Invalid backgroundTextureContrast');
        input.artwork.backgroundTextureContrast = 1;
        input.artwork.backgroundTextureGradientMapStops[0].color = 'invalid';
        expect(() => normalizeScenePreset(input)).toThrow('Invalid gradient color');
    });

    it.each([-0.01, 1.01, NaN, '0.5'])('rejects invalid static texture vertical alignment %s', value => {
        expect(() => normalizeScenePreset({ ...sampleScene(), artwork: { backgroundTextureVerticalAlignment: value } })).toThrow('Invalid backgroundTextureVerticalAlignment');
    });
    it('round trips the grid recipe without expanding saved source paths and defaults older presets off', () => {
        const input = sampleScene();
        input.artwork = { gridRepeatEnabled: true, gridRepeatRows: 2, gridRepeatColumns: 3, gridRepeatCheckerboard: true, gridRepeatColumnSpacing: -5, gridRepeatRowSpacing: -2.35 };
        const saved = normalizeScenePreset(input);
        expect(saved.geometry.paths).toHaveLength(1);
        expect(saved.artwork).toMatchObject(input.artwork);
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
        const legacy = sampleScene();
        legacy.artwork = {};
        expect(normalizeScenePreset(legacy).artwork).toMatchObject({ gridRepeatEnabled: false, gridRepeatRows: 3, gridRepeatColumns: 3, gridRepeatCheckerboard: false, gridRepeatColumnSpacing: 1, gridRepeatRowSpacing: 1 });
        expect(normalizeScenePreset({ ...input, artwork: { gridRepeatEnabled: true } }).artwork).toMatchObject({ gridRepeatColumnSpacing: 1, gridRepeatRowSpacing: 1 });
    });

    it.each([0, 13, 2.5, NaN, Infinity, '3'])('rejects invalid persisted grid counts: %s', value => {
        for (const key of ['gridRepeatRows', 'gridRepeatColumns']) {
            const input = sampleScene();
            input.artwork[key] = value;
            expect(() => normalizeScenePreset(input)).toThrow(`Invalid ${key}`);
        }
    });

    it.each([-5.05, 5.05, NaN, Infinity, '1'])('rejects invalid persisted grid spacing: %s', value => {
        for (const key of ['gridRepeatRowSpacing', 'gridRepeatColumnSpacing']) {
            const input = sampleScene();
            input.artwork[key] = value;
            expect(() => normalizeScenePreset(input)).toThrow(`Invalid ${key}`);
        }
    });

    it.each(['gridRepeatRowSpacing', 'gridRepeatColumnSpacing'])('tracks %s changes independently and restores the setting', key => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setGridRepeatSpacing(key, 2.35);
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(store.getViewerSettingsSnapshot()[key]).toBe(2.35);
        store.resetToolbarSettingsToDefaults();
        expect(store[key]).toBe(1);
        store.applyArtworkSettingsSnapshot(saved);
        expect(store[key]).toBe(2.35);
    });

    it('persists zero-height artwork aspect ratios', () => {
        const input = sampleScene();
        input.artwork.sphericalProjectionArtworkAspectRatio = 0;
        expect(normalizeScenePreset(input).artwork.sphericalProjectionArtworkAspectRatio).toBe(0);
    });
    it('retains SVG anchors, closure and interpretation while validating portable node data', () => {
        const scene = sampleScene();
        scene.geometry.kind = 'svg';
        scene.geometry.source = { fileName: 'triangle.svg', svgSmoothNodesEnabled: true,
            svgNodes: [{ closed: true, points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }] }] };
        scene.artwork.svgSmoothNodesEnabled = true;
        const saved = normalizeScenePreset(scene);
        expect(saved.geometry.source.svgNodes[0].closed).toBe(true);
        expect(saved.geometry.source.svgNodes[0].points[0]).toEqual({ x: 0, y: 0, z: 0 });
        expect(saved.artwork.svgSmoothNodesEnabled).toBe(true);
        expect(saved.geometry.source.svgSmoothNodesEnabled).toBe(true);
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
        scene.geometry.source.svgNodes[0].points[0].x = Infinity;
        expect(() => normalizeScenePreset(scene)).toThrow('Invalid SVG node coordinate');
        expect(normalizeScenePreset(sampleScene()).artwork.svgSmoothNodesEnabled).toBe(false);
    });
    let preferences;
    beforeEach(() => {
        preferences = new Map();
        vi.stubGlobal('window', { localStorage: { getItem: key => preferences.get(key) || null, setItem: (key, value) => preferences.set(key, value) } });
        setActivePinia(createPinia());
    });
    afterEach(() => vi.unstubAllGlobals());

    it('tracks grid settings in Tools changes, snapshots, default reset, and artwork restoration', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setGridRepeatEnabled(true);
        store.setGridRepeatCount('gridRepeatRows', 2);
        store.setGridRepeatCount('gridRepeatColumns', 4);
        store.setGridRepeatCheckerboard(true);
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(store.getViewerSettingsSnapshot()).toMatchObject({ gridRepeatEnabled: true, gridRepeatRows: 2, gridRepeatColumns: 4, gridRepeatCheckerboard: true });
        const before = [...preferences];
        store.resetToolbarSettingsToDefaults();
        expect(store.gridRepeatEnabled).toBe(false);
        expect(store.gridRepeatRows).toBe(3);
        const resetPreferences = [...preferences];
        store.applyArtworkSettingsSnapshot(saved);
        expect(store.gridRepeatRows).toBe(2);
        expect(store.gridRepeatCheckerboard).toBe(true);
        expect([...preferences]).toEqual(resetPreferences);
        expect(before).toEqual([]);
    });

    it('round trips artwork without capturing or changing device preferences or localStorage', () => {
        const store = useViewerStore();
        store.setContrast(1.8);
        store.setCapStyle('swallowtail');
        store.tubeTextureJoinOffsetDegrees = 120;
        store.sceneColoredShadowsEnabled = true;
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved).not.toHaveProperty('rendererType');
        expect(saved).not.toHaveProperty('preferredTextureMaxResolution');
        expect(saved).not.toHaveProperty('screenWakeLockEnabled');
        expect(saved).not.toHaveProperty('viewerControlMode');
        const before = [...preferences];
        store.$patch({ contrast: 0.4, rendererType: 'webgpu', screenWakeLockEnabled: false, preferredTextureMaxResolution: 256, viewerControlMode: 'mouseTilt' });
        store.applyArtworkSettingsSnapshot({ ...saved, rendererType: 'webgl', screenWakeLockEnabled: true });
        expect(store.contrast).toBe(1.8);
        expect(store.capStyle).toBe('swallowtail');
        expect(store.tubeTextureJoinOffsetDegrees).toBe(120);
        expect(store.sceneColoredShadowsEnabled).toBe(true);
        expect(store.rendererType).toBe('webgpu');
        expect(store.viewerControlMode).toBe('mouseTilt');
        expect(store.screenWakeLockEnabled).toBe(false);
        expect(store.preferredTextureMaxResolution).toBe(256);
        expect([...preferences]).toEqual(before);
    });

    it('saves Join Offset animation settings and only activates them for Tube', () => {
        const store = useViewerStore();
        store.setSurfaceMode('tube');
        store.captureToolsPanelOriginalState();
        expect(store.hasToolsPanelChanges()).toBe(false);
        store.setTubeJoinOffsetAnimationEnabled(true);
        store.setTubeJoinOffsetSpeed(120);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.isTubeJoinOffsetAnimating).toBe(true);

        const artwork = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() }).artwork;
        store.setSurfaceMode('ribbon');
        expect(store.isTubeJoinOffsetAnimating).toBe(false);
        store.applyArtworkSettingsSnapshot(artwork);
        expect(store.isTubeJoinOffsetAnimating).toBe(true);
        expect(store.tubeJoinOffsetSpeed).toBe(120);
        expect(normalizeScenePreset(sampleScene()).artwork.tubeJoinOffsetAnimationEnabled).toBe(false);
    });

    it('round-trips the selected tube end style and defaults older scenes to open', () => {
        const store = useViewerStore();
        store.setSurfaceMode('tube');
        store.captureToolsPanelOriginalState();
        store.setTubeEndStyle('tapered');
        expect(store.hasToolsPanelChanges()).toBe(true);

        const artwork = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() }).artwork;
        store.setTubeEndStyle('open');
        store.applyArtworkSettingsSnapshot(artwork);
        expect(store.helixOptions.tubeEndStyle).toBe('tapered');
        expect(normalizeScenePreset(sampleScene()).artwork.tubeEndStyle).toBe('open');
    });

    it('round-trips face-on ribbon orientation and defaults older scenes to the existing orientation', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.faceOnRibbonEnabled = true;
        expect(store.hasToolsPanelChanges()).toBe(true);
        const artwork = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() }).artwork;
        store.faceOnRibbonEnabled = false;
        store.applyArtworkSettingsSnapshot(artwork);
        expect(store.helixOptions.faceOnRibbonEnabled).toBe(true);
        expect(normalizeScenePreset(sampleScene()).artwork.faceOnRibbonEnabled).toBe(false);
    });

    it('round-trips adaptive corner twist settings with the experiment disabled for older scenes', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.adaptiveCornerTwistEnabled = true;
        store.adaptiveCornerTwistStrength = 0.65;
        store.adaptiveCornerTwistThreshold = 0.8;
        store.adaptiveCornerTwistTransitionLength = 1.2;
        store.adaptiveCornerTwistAtCusps = false;
        expect(store.hasToolsPanelChanges()).toBe(true);
        const artwork = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() }).artwork;
        store.adaptiveCornerTwistEnabled = false;
        store.adaptiveCornerTwistStrength = 1;
        store.adaptiveCornerTwistThreshold = 0.35;
        store.adaptiveCornerTwistTransitionLength = 0.5;
        store.adaptiveCornerTwistAtCusps = true;
        store.applyArtworkSettingsSnapshot(artwork);
        expect(store.helixOptions.adaptiveCornerTwistEnabled).toBe(true);
        expect(store.helixOptions.adaptiveCornerTwistStrength).toBe(0.65);
        expect(store.helixOptions.adaptiveCornerTwistThreshold).toBe(0.8);
        expect(store.helixOptions.adaptiveCornerTwistTransitionLength).toBe(1.2);
        expect(store.helixOptions.adaptiveCornerTwistAtCusps).toBe(false);
        expect(normalizeScenePreset(sampleScene()).artwork.adaptiveCornerTwistEnabled).toBe(false);
    });

    it('round-trips ribbon weaving settings with weaving disabled for older scenes', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.ribbonWeavingEnabled = true;
        store.ribbonWeavingHeight = 1.4;
        store.ribbonWeavingTransitionLength = 0.75;
        store.ribbonWeavingAtCusps = true;
        store.ribbonWeavingMeetAtCusps = true;
        expect(store.hasToolsPanelChanges()).toBe(true);
        const artwork = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() }).artwork;
        store.ribbonWeavingEnabled = false;
        store.ribbonWeavingAtCusps = false;
        store.ribbonWeavingMeetAtCusps = false;
        store.applyArtworkSettingsSnapshot(artwork);
        expect(store.helixOptions).toMatchObject({
            ribbonWeavingEnabled: true, ribbonWeavingHeight: 1.4,
            ribbonWeavingTransitionLength: 0.75, ribbonWeavingAtCusps: true,
            ribbonWeavingMeetAtCusps: true,
        });
        expect(normalizeScenePreset(sampleScene()).artwork.ribbonWeavingEnabled).toBe(false);
        expect(normalizeScenePreset(sampleScene()).artwork.ribbonWeavingMeetAtCusps).toBe(false);
    });

    it('round-trips smoothing amount, including from an older scene with full smoothing by default', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.svgSmoothNodesEnabled = true;
        store.pathSmoothingAmount = 0.3;
        expect(store.hasToolsPanelChanges()).toBe(true);
        const scene = sampleScene();
        scene.geometry.source = { svgSmoothNodesEnabled: true, pathSmoothingAmount: 0.3 };
        scene.artwork = store.getArtworkSettingsSnapshot();
        const saved = normalizeScenePreset(scene);
        store.pathSmoothingAmount = 1;
        store.applyArtworkSettingsSnapshot(saved.artwork);
        expect(store.helixOptions.pathSmoothingAmount).toBe(0.3);
        expect(saved.geometry.source.pathSmoothingAmount).toBe(0.3);
        expect(normalizeScenePreset(sampleScene()).artwork.pathSmoothingAmount).toBe(1);
    });

    it('round-trips cusp split angle and capture control paths', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.cuspSplitAngle = 110;
        store.cuspSplittingEnabled = false;
        store.cuspFoldEnabled = true;
        store.cuspFoldRadius = 0.4;
        expect(store.hasToolsPanelChanges()).toBe(true);
        const scene = sampleScene();
        scene.geometry.source = { captureControlPaths: [{ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], passthrough: true }] };
        scene.artwork = store.getArtworkSettingsSnapshot();
        const saved = normalizeScenePreset(scene);
        store.cuspSplitAngle = 60;
        store.cuspSplittingEnabled = true;
        store.cuspFoldEnabled = false;
        store.cuspFoldRadius = 0.15;
        store.applyArtworkSettingsSnapshot(saved.artwork);
        expect(store.helixOptions.cuspSplitAngle).toBe(110);
        expect(store.helixOptions.cuspSplittingEnabled).toBe(false);
        expect(store.helixOptions.cuspFoldEnabled).toBe(true);
        expect(store.helixOptions.cuspFoldRadius).toBe(0.4);
        expect(saved.geometry.source.captureControlPaths).toEqual([{
            points: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 0 }], passthrough: true,
        }]);
        expect(normalizeScenePreset(sampleScene()).artwork.cuspSplitAngle).toBe(60);
        expect(normalizeScenePreset(sampleScene()).artwork.cuspSplittingEnabled).toBe(true);
        expect(normalizeScenePreset(sampleScene()).artwork.cuspFoldEnabled).toBe(false);
        expect(normalizeScenePreset(sampleScene()).artwork.cuspFoldRadius).toBe(0.15);
    });

    it('round-trips adaptive cusp mode and its independent angle ranges', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.$patch({ cuspSplittingEnabled: false, cuspAdaptiveEnabled: true,
            cuspAdaptiveFoldAngle: 25, cuspAdaptiveSplitAngle: 85, cuspFoldRadius: 0.4 });
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() });
        store.$patch({ cuspAdaptiveEnabled: false, cuspAdaptiveFoldAngle: 30, cuspAdaptiveSplitAngle: 60 });
        store.applyArtworkSettingsSnapshot(saved.artwork);
        expect(store.helixOptions).toMatchObject({
            cuspAdaptiveEnabled: true, cuspAdaptiveFoldAngle: 25, cuspAdaptiveSplitAngle: 85, cuspFoldRadius: 0.4,
        });
        expect(normalizeScenePreset(sampleScene()).artwork).toMatchObject({
            cuspAdaptiveEnabled: false, cuspAdaptiveFoldAngle: 30, cuspAdaptiveSplitAngle: 60,
        });
    });

    it('persists Circular Joint treatment with the shared cusp threshold', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.$patch({ faceOnRibbonEnabled: true, cuspSplittingEnabled: false, cuspJointEnabled: true, cuspSplitAngle: 80 });
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = normalizeScenePreset({ ...sampleScene(), artwork: store.getArtworkSettingsSnapshot() });
        store.resetToolbarSettingsToDefaults('Geometry');
        expect(store.cuspJointEnabled).toBe(false);
        store.applyArtworkSettingsSnapshot(saved.artwork);
        expect(store.helixOptions).toMatchObject({ cuspJointEnabled: true, cuspSplitAngle: 80 });
        expect(normalizeScenePreset(sampleScene()).artwork.cuspJointEnabled).toBe(false);
    });

    it('clones saved paths, stops and source settings, with fixed defaults for absent artwork values', () => {
        const input = sampleScene();
        input.geometry.source = { text: 'Hello' };
        input.artwork = { contrast: 1.5 };
        const saved = normalizeScenePreset(input);
        input.geometry.paths[0][0].x = 50;
        input.geometry.source.text = 'Changed';
        expect(saved.geometry.paths[0][0].x).toBe(0);
        expect(saved.geometry.source.text).toBe('Hello');
        expect(saved.artwork.filmstripAperture).toBe(0.23);
        expect(saved.artwork.contrast).toBe(1.5);
        expect(normalizeScenePreset(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    });

    it('rejects unknown versions, incomplete assets and malformed camera/geometry before restoration', () => {
        expect(() => normalizeScenePreset({ ...sampleScene(), schemaVersion: 999 })).toThrow('version');
        expect(() => normalizeScenePreset({ ...sampleScene(), textures: [] })).toThrow('textures');
        const input = sampleScene(); input.camera.fov = Infinity;
        expect(() => normalizeScenePreset(input)).toThrow('field of view');
        input.camera.fov = 45; input.geometry.paths[0][0].x = NaN;
        expect(() => normalizeScenePreset(input)).toThrow('point');
    });

    it('retains fractional artwork motion rates and usable gradient stop identifiers', () => {
        const input = sampleScene(); input.artwork.viewerMotionLoopCount = 1 / 3;
        input.artwork.gradientMapStops = [{ id: 'same', position: 0, color: '#000000' }, { id: 'same', position: 1, color: '#ffffff' }];
        const saved = normalizeScenePreset(input);
        expect(saved.artwork.viewerMotionLoopCount).toBe(1 / 3);
        expect(new Set(saved.artwork.gradientMapStops.map(stop => stop.id)).size).toBe(2);
    });

    it('discards credentials and URLs from authoring metadata and rejects excessive render complexity', () => {
        const input = sampleScene(); input.geometry.source = { text: 'Hello', accessToken: 'secret', url: 'https://example.test', settings: { radius: 2, refreshToken: 'secret' } };
        expect(normalizeScenePreset(input).geometry.source).toEqual({ text: 'Hello', settings: { radius: 2 } });
        input.artwork.tubeRadialSegments = 100000;
        expect(() => normalizeScenePreset(input)).toThrow('tubeRadialSegments');
    });
});
