import { BLEND_MODES } from '../../../../packages/shared-types/src/blendModes.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useViewerStore } from './viewerStore.js';
import { DEFAULT_CAPTION_APPEARANCE, getCaptionFontSize, getCaptionFontSizePercent } from '../modules/viewer/captionAppearance.js';

describe('viewer preferences', () => {
    let preferences;

    beforeEach(() => {
        preferences = new Map();
        vi.stubGlobal('window', {
            localStorage: {
                getItem: (key) => preferences.get(key) ?? null,
                setItem: (key, value) => preferences.set(key, value),
            },
        });
        setActivePinia(createPinia());
    });

    afterEach(() => vi.unstubAllGlobals());

    it('restores caption choices and resets them with the Audio settings', () => {
        const store = useViewerStore();
        expect(store.captionAppearance).toEqual(DEFAULT_CAPTION_APPEARANCE);
        preferences.set('rivvon.viewer.preferences', JSON.stringify({ captionAppearance: { font: 'Poppins' } }));
        expect(useViewerStore(createPinia()).captionAppearance).toMatchObject({
            font: 'Poppins', fontSizePercent: 100, lineHeight: 1.35, letterSpacing: 0, revealXPercent: 50, revealYPercent: 50,
            pastOpacityPercent: 50, futureOpacityPercent: 25, keepWordsTogether: false, horizontalPaddingPercent: 0,
            showSilenceBullets: true, includePausesWithinPhrases: false, silenceBulletsPerSecond: 4, backgroundEnabled: false,
            minimumSilencePauseSeconds: 0,
            characterTransitionMs: 90,
            continuousFlow: false,
            fixedFlowSpeed: false,
            flowSmoothingMs: 900,
            flowRevealTrackingPercent: 0,
            automaticBulletPace: false,
        });
        store.setCaptionAppearance({ font: 'Noto Sans Arabic', backgroundColor: { hexa: '20304080' }, textColor: '#ffeedd' });
        store.setCaptionAppearance({ backgroundEnabled: true, fontSizePercent: 150, immersive: true, continuousFlow: true, flowSmoothingMs: 1600,
            flowRevealTrackingPercent: 65, automaticBulletPace: true, fixedFlowSpeed: true,
            lineHeight: 1.8, letterSpacing: -0.04, sceneBlendMode: 'screen', revealXPercent: 0, revealYPercent: 80, characterTransitionMs: 240,
            pastOpacityPercent: 0, futureOpacityPercent: 65, keepWordsTogether: true, horizontalPaddingPercent: 12.5,
            showSilenceBullets: false, includePausesWithinPhrases: true, silenceBulletsPerSecond: 8, minimumSilencePauseSeconds: 0.75 });
        store.setCaptionAppearance({ font: 'Unknown Font', textColor: 'invalid', fontSizePercent: -1, lineHeight: 0, letterSpacing: 2,
            sceneBlendMode: 'invalid', revealYPercent: 101, futureOpacityPercent: -1, horizontalPaddingPercent: 50,
            silenceBulletsPerSecond: 0, minimumSilencePauseSeconds: -1, characterTransitionMs: 501 });

        const restored = useViewerStore(createPinia());
        expect(restored.captionAppearance).toEqual({
            font: 'Noto Sans Arabic', fontSizePercent: 150, immersive: true, lineHeight: 1.8, letterSpacing: -0.04, sceneBlendMode: 'screen',
            revealXPercent: 0, revealYPercent: 80, pastOpacityPercent: 0, futureOpacityPercent: 65, keepWordsTogether: true,
            horizontalPaddingPercent: 12.5, showSilenceBullets: false, includePausesWithinPhrases: true, silenceBulletsPerSecond: 8,
            minimumSilencePauseSeconds: 0.75,
            characterTransitionMs: 240,
            continuousFlow: true,
            fixedFlowSpeed: true,
            flowSmoothingMs: 1600,
            flowRevealTrackingPercent: 65,
            automaticBulletPace: true,
            backgroundEnabled: true, backgroundColor: '#20304080', textColor: '#ffeedd',
        });
        restored.resetToolbarSettingsToDefaults('Audio');
        expect(restored.captionAppearance).toEqual(DEFAULT_CAPTION_APPEARANCE);
        expect(useViewerStore(createPinia()).captionAppearance).toEqual(DEFAULT_CAPTION_APPEARANCE);
    });

    it('saves caption sizes up to 512 px without changing the stored unit', () => {
        const store = useViewerStore();
        store.setCaptionAppearance({ fontSizePercent: getCaptionFontSizePercent(512) });
        expect(getCaptionFontSize(useViewerStore(createPinia()).captionAppearance.fontSizePercent)).toBe(512);
        store.setCaptionAppearance({ fontSizePercent: getCaptionFontSizePercent(513) });
        expect(getCaptionFontSize(store.captionAppearance.fontSizePercent)).toBe(512);
    });

    it('resets Animation without changing other sections in memory or storage', () => {
        const store = useViewerStore();
        store.setFlowState('backward');
        store.setFlowSpeed(1.5);
        store.setArtworkMotionMode('circularTilt');
        store.setTextureAnimationEnabled(false);
        store.setAnimatedBackgroundEnabled(true);
        store.setTransparentShadowsEnabled(true);
        store.setContrast(1.2);

        store.resetToolbarSettingsToDefaults('Animation');

        expect(store).toMatchObject({
            flowState: 'off',
            lastFlowDirection: 'forward',
            isFlowTransitioning: false,
            flowSpeed: 0.25,
            artworkMotionMode: 'none',
            textureAnimationEnabled: true,
            animatedBackgroundEnabled: true,
            transparentShadowsEnabled: true,
            contrast: 1.2,
        });
        setActivePinia(createPinia());
        expect(useViewerStore()).toMatchObject({
            artworkMotionMode: 'none',
            textureAnimationEnabled: true,
            animatedBackgroundEnabled: true,
            transparentShadowsEnabled: true,
            contrast: 1.2,
        });
    });

    it('resets all Geometry settings together and keeps Transparency settings', () => {
        const store = useViewerStore();
        store.setRibbonWidthScale(1.5);
        store.setRibbonPathAlignmentMode('outside');
        store.setSphericalProjectionEnabled(true);
        store.setGridRepeatEnabled(true);
        store.setGridRepeatCount('gridRepeatColumns', 6);
        store.$patch({
            svgSmoothNodesEnabled: true,
            pathSmoothingAmount: 0.35,
            cuspSplittingEnabled: false,
            cuspAdaptiveEnabled: true,
            cuspAdaptiveFoldAngle: 20,
            cuspAdaptiveSplitAngle: 95,
            cuspFoldRadius: 0.6,
            faceOnRibbonEnabled: true,
            adaptiveCornerTwistEnabled: true,
            ribbonWeavingEnabled: true,
        });
        store.updateSphericalProjectionArtworkAspectRatio(2);
        store.setCapStyle('square');
        store.setFilmstripStyleEnabled(true);

        store.resetToolbarSettingsToDefaults('Geometry');
        expect(store).toMatchObject({
            gridRepeatEnabled: false,
            gridRepeatColumns: 3,
            svgSmoothNodesEnabled: false,
            pathSmoothingAmount: 1,
            cuspSplittingEnabled: true,
            cuspAdaptiveEnabled: false,
            cuspAdaptiveFoldAngle: 30,
            cuspAdaptiveSplitAngle: 60,
            cuspFoldRadius: 0.15,
            faceOnRibbonEnabled: false,
            adaptiveCornerTwistEnabled: false,
            ribbonWeavingEnabled: false,
            ribbonWidthScale: 1,
            ribbonPathAlignmentMode: 'center',
            sphericalProjectionEnabled: false,
            sphericalProjectionArtworkAspectRatio: 2,
            capStyle: 'square',
            filmstripStyleEnabled: true,
        });
        setActivePinia(createPinia());
        expect(useViewerStore()).toMatchObject({
            ribbonWidthScale: 1,
            ribbonPathAlignmentMode: 'center',
            filmstripStyleEnabled: true,
        });
    });

    it('initializes and resets export dimensions to square 2160', () => {
        const store = useViewerStore();
        expect(store.exportAspectRatioPreset).toBe('square');
        expect(store.exportResolutionPreset).toBe('square-2160');
        store.setExportDimensionSettings({ aspectRatioPreset: 'landscape', resolutionPreset: '1080p' });
        expect(store.exportAspectRatioPreset).toBe('landscape');
        store.resetToolbarSettingsToDefaults();
        expect(store.exportAspectRatioPreset).toBe('square');
        expect(store.exportResolutionPreset).toBe('square-2160');
    });

    it.each([
        ['artworkTiltHorizontalDegrees', 'artworkTiltVerticalDegrees', 30],
        ['artworkTiltVerticalDegrees', 'artworkTiltHorizontalDegrees', 22.5],
    ])('persists and tracks independent tilt setting %s through reset and presets', (key, otherKey, fallback) => {
        const store = useViewerStore();
        const setter = `set${key[0].toUpperCase()}${key.slice(1)}`;
        const otherValue = store[otherKey];
        store.captureToolsPanelOriginalState();
        store[setter](0);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.toolsPanelOriginalState[key]).toBe(fallback);
        expect(store.getViewerSettingsSnapshot()[key]).toBe(0);
        expect(store[otherKey]).toBe(otherValue);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved[key]).toBe(0);
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored[key]).toBe(0);
        restored.resetToolbarSettingsToDefaults();
        expect(restored[key]).toBe(fallback);
        setActivePinia(createPinia());
        expect(useViewerStore()[key]).toBe(fallback);
        const before = [...preferences];
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored[key]).toBe(0);
        expect([...preferences]).toEqual(before);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored[key]).toBe(fallback);
        for (const [value, expected] of [[-1, 0], [91, 90], [12.5, 12.5], [NaN, fallback], [undefined, fallback]]) {
            restored[setter](value);
            expect(restored[key]).toBe(expected);
        }
    });

    it('persists independent artwork blending through preferences, Tools tracking, presets and reset', () => {
        const app = useViewerStore();
        expect(app.artworkBlendMode).toBe('normal'); app.captureToolsPanelOriginalState();
        app.setArtworkBlendMode('softLight');
        expect(app.hasToolsPanelChanges()).toBe(true);
        expect(app.toolsPanelOriginalState.artworkBlendMode).toBe('normal');
        expect(app.backgroundTextureBlendMode).toBe('softLight');
        const saved = app.getArtworkSettingsSnapshot(); expect(saved.artworkBlendMode).toBe('softLight');
        setActivePinia(createPinia()); const restored = useViewerStore();
        expect(restored.artworkBlendMode).toBe('softLight'); restored.resetToolbarSettingsToDefaults();
        expect(restored.artworkBlendMode).toBe('normal');
        const previousPreferences = [...preferences]; restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.artworkBlendMode).toBe('softLight'); expect([...preferences]).toEqual(previousPreferences);
        restored.applyArtworkSettingsSnapshot({}); expect(restored.artworkBlendMode).toBe('normal');
    });

    it.each(BLEND_MODES.filter(mode => mode !== 'normal'))('persists independent %s modes across reloads and presets', mode => {
        const app = useViewerStore();
        app.setArtworkBlendMode(mode); app.setBackgroundTextureBlendMode(mode);
        const saved = app.getArtworkSettingsSnapshot();
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.artworkBlendMode).toBe(mode);
        expect(restored.backgroundTextureBlendMode).toBe(mode);
        restored.resetToolbarSettingsToDefaults();
        expect(restored.artworkBlendMode).toBe('normal');
        expect(restored.backgroundTextureBlendMode).toBe('softLight');
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.artworkBlendMode).toBe(mode);
        expect(restored.backgroundTextureBlendMode).toBe(mode);
        restored.setArtworkBlendMode('invalid'); restored.setBackgroundTextureBlendMode('invalid');
        expect(restored.artworkBlendMode).toBe('normal');
        expect(restored.backgroundTextureBlendMode).toBe('softLight');
    });

    it('persists clip timing, detects timing-only Tools changes, and restores/reset snapshots', () => {
        const store = useViewerStore(); store.setBackgroundTextureSource({ kind: 'clip', id: 'clip-123' });
        store.captureToolsPanelOriginalState(); store.setBackgroundClipPlaybackMode('alignLoop');
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved.backgroundClipPlaybackMode).toBe('alignLoop');
        expect(saved).not.toHaveProperty('backgroundClipDuration');
        setActivePinia(createPinia()); const restored = useViewerStore();
        expect(restored.backgroundClipPlaybackMode).toBe('alignLoop');
        expect(restored.backgroundTextureSource).toEqual({ kind: 'clip', id: 'clip-123' });
        restored.resetToolbarSettingsToDefaults(); expect(restored.backgroundClipPlaybackMode).toBe('native');
        restored.applyArtworkSettingsSnapshot(saved); expect(restored.backgroundClipPlaybackMode).toBe('alignLoop');
    });
    it('persists image selection and blend independently, includes them in Tools snapshots and resets them', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setBackgroundTextureSource({ kind: 'image', id: 'uploaded-image' }, { presetId: 'source-preset' });
        store.setBackgroundTextureBlendMode('normal');
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.toolsPanelOriginalState.backgroundTextureSource).toEqual({ kind: 'builtin', id: 'card' });
        const artwork = store.getArtworkSettingsSnapshot();
        expect(artwork.backgroundTextureSource).toEqual({ kind: 'image', id: 'uploaded-image' });
        expect(artwork.backgroundTextureBlendMode).toBe('normal');
        expect(artwork).not.toHaveProperty('backgroundImagePresetId');
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.backgroundImagePresetId).toBe('source-preset');
        expect(restored.backgroundTextureSource).toEqual(artwork.backgroundTextureSource);
        restored.setBackgroundTextureEnabled(false);
        expect(restored.backgroundTextureSource).toEqual(artwork.backgroundTextureSource);
        restored.resetToolbarSettingsToDefaults();
        expect(restored.backgroundTextureBlendMode).toBe('softLight');
        expect(restored.backgroundTextureSource).toEqual({ kind: 'builtin', id: 'card' });
    });

    it('switches between image and video backgrounds while retaining the alternate selection', () => {
        const store = useViewerStore();
        const video = { kind: 'clip', id: 'clip-123' };
        store.setBackgroundTextureSource(video, { presetId: 'video-preset' });
        store.setBackgroundTextureEnabled(true);

        store.setBackgroundMediaEnabled('image', true);
        expect(store.backgroundTextureEnabled).toBe(true);
        expect(store.backgroundTextureSource).toEqual({ kind: 'builtin', id: 'card' });
        store.setBackgroundMediaEnabled('clip', false);
        expect(store.backgroundTextureEnabled).toBe(true);
        const image = { kind: 'image', id: 'uploaded-image' };
        store.setBackgroundTextureSource(image);

        setActivePinia(createPinia());
        const restored = useViewerStore();
        restored.setBackgroundMediaEnabled('clip', true);
        expect(restored.backgroundTextureEnabled).toBe(true);
        expect(restored.backgroundTextureSource).toEqual(video);
        expect(restored.backgroundImagePresetId).toBe('video-preset');
        restored.setBackgroundMediaEnabled('clip', false);
        expect(restored.backgroundTextureEnabled).toBe(false);
        expect(restored.backgroundTextureSource).toEqual(video);
        restored.setBackgroundMediaEnabled('image', true);
        expect(restored.backgroundTextureEnabled).toBe(true);
        expect(restored.backgroundTextureSource).toEqual(image);
    });

    it('keeps the image active when the video toggle needs a first selection', () => {
        const store = useViewerStore();
        store.setBackgroundMediaEnabled('image', true);
        expect(store.setBackgroundMediaEnabled('clip', true)).toBe(false);
        expect(store.backgroundTextureEnabled).toBe(true);
        expect(store.backgroundTextureSource.kind).toBe('builtin');
    });

    it('persists image motion endpoints in viewer preferences and artwork settings', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setBackgroundImageMotion({ mode: 'kenBurns', staticPosition: 'bottomLeft', startPosition: 'bottomCenter', endZoom: 0.85 });
        const artwork = store.getArtworkSettingsSnapshot();
        expect(artwork.backgroundImageMotion).toMatchObject({
            mode: 'kenBurns', staticPosition: 'bottomLeft', startPosition: 'bottomCenter', endZoom: 0.85,
        });
        expect(store.hasToolsPanelChanges()).toBe(true);

        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.backgroundImageMotion).toEqual(artwork.backgroundImageMotion);
        restored.resetToolbarSettingsToDefaults('Background');
        expect(restored.backgroundImageMotion.mode).toBe('off');
        restored.applyArtworkSettingsSnapshot(artwork);
        expect(restored.backgroundImageMotion).toEqual(artwork.backgroundImageMotion);
    });

    it.each(['gradientMapMix', 'backgroundTextureGradientMapMix', 'artworkBlendStrength', 'backgroundTextureBlendStrength'])('persists and restores independent %s including zero and legacy defaults', key => {
        const store = useViewerStore();
        const setter = `set${key[0].toUpperCase()}${key.slice(1)}`;
        const otherKey = key === 'gradientMapMix' ? 'backgroundTextureGradientMapMix' : 'gradientMapMix';
        expect(store[key]).toBe(1);
        store.captureToolsPanelOriginalState();
        store[setter](0);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.toolsPanelOriginalState[key]).toBe(1);
        expect(store.getViewerSettingsSnapshot()[key]).toBe(0);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved[key]).toBe(0);
        expect(store[otherKey]).toBe(1);
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored[key]).toBe(0);
        restored.resetToolbarSettingsToDefaults();
        expect(restored[key]).toBe(1);
        setActivePinia(createPinia());
        expect(useViewerStore()[key]).toBe(1);
        const before = [...preferences];
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored[key]).toBe(0);
        expect([...preferences]).toEqual(before);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored[key]).toBe(1);
        for (const [value, expected] of [[0.5, 0.5], [-1, 0], [2, 1], [NaN, 1], [undefined, 1]]) {
            restored[setter](value);
            expect(restored[key]).toBe(expected);
        }
    });

    it.each([
        ['backgroundTextureGradientMapEnabled', true],
        ['backgroundTextureGradientMapStops', [{ id: 'dark', position: 0, color: '#123456' }, { id: 'light', position: 1, color: '#abcdef' }]],
        ['backgroundTextureContrast', 1.7],
        ['backgroundTextureSaturation', 0.3],
        ['backgroundTextureVerticalAlignment', 0.2],
    ])('persists, tracks, and restores independent static texture setting %s', (key, value) => {
        const store = useViewerStore();
        const original = store.getArtworkSettingsSnapshot();
        store.captureToolsPanelOriginalState();
        store[`set${key[0].toUpperCase()}${key.slice(1)}`](value);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.getViewerSettingsSnapshot()[key]).toEqual(value);
        expect(store.toolsPanelOriginalState[key]).toEqual(original[key]);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved[key]).toEqual(value);
        expect(saved.contrast).toBe(1);
        expect(saved.saturation).toBe(1);
        expect(saved.renderFilterMode).toBe('none');
        expect(saved.gradientMapStops).toEqual(original.gradientMapStops);
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored[key]).toEqual(value);
        restored.resetToolbarSettingsToDefaults();
        expect(restored[key]).toEqual(original[key]);
        setActivePinia(createPinia());
        expect(useViewerStore()[key]).toEqual(original[key]);
        const before = [...preferences];
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored[key]).toEqual(value);
        expect([...preferences]).toEqual(before);
        restored.applyArtworkSettingsSnapshot({});
        if (key === 'backgroundTextureGradientMapStops') {
            expect(restored[key].map(({ id, ...stop }) => stop)).toEqual(original[key].map(({ id, ...stop }) => stop));
        } else expect(restored[key]).toEqual(original[key]);
    });

    it('clamps static texture adjustments independently and preserves Cenote in presets', () => {
        const store = useViewerStore();
        store.setBackgroundTexture('cenote');
        store.setBackgroundTextureContrast(99);
        store.setBackgroundTextureSaturation(-1);
        expect(store.getArtworkSettingsSnapshot()).toMatchObject({
            backgroundTexture: 'cenote', backgroundTextureContrast: 2, backgroundTextureSaturation: 0,
        });
        store.setBackgroundTextureContrast(NaN);
        store.setBackgroundTextureSaturation(Infinity);
        expect(store.backgroundTextureContrast).toBe(1);
        expect(store.backgroundTextureSaturation).toBe(1);
        store.setBackgroundTextureVerticalAlignment(99);
        expect(store.backgroundTextureVerticalAlignment).toBe(1);
        store.setBackgroundTextureVerticalAlignment(-1);
        expect(store.backgroundTextureVerticalAlignment).toBe(0);
        store.setBackgroundTextureVerticalAlignment(NaN);
        expect(store.backgroundTextureVerticalAlignment).toBe(0.5);
    });

    it.each([256, 512, 'full'])('persists the %s projection preview choice as a device preference', resolution => {
        const store = useViewerStore();
        expect(store.sceneProjectionPreviewResolution).toBe(512);
        store.captureToolsPanelOriginalState();
        store.setSceneProjectionPreviewResolution(resolution);
        expect(store.getViewerSettingsSnapshot().sceneProjectionPreviewResolution).toBe(resolution);
        expect(store.toolsPanelOriginalState.sceneProjectionPreviewResolution).toBe(512);
        expect(store.getArtworkSettingsSnapshot()).not.toHaveProperty('sceneProjectionPreviewResolution');
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.sceneProjectionPreviewResolution).toBe(resolution);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored.sceneProjectionPreviewResolution).toBe(resolution);
        restored.resetToolbarSettingsToDefaults();
        setActivePinia(createPinia());
        expect(useViewerStore().sceneProjectionPreviewResolution).toBe(512);
    });

    it('defaults touch projection previews to 256 and normalizes invalid stored choices', () => {
        window.matchMedia = () => ({ matches: true });
        preferences.set('rivvon.viewer.preferences', JSON.stringify({ sceneProjectionPreviewResolution: 1024 }));
        const store = useViewerStore();
        expect(store.sceneProjectionPreviewResolution).toBe(256);
        expect(store.setSceneProjectionPreviewResolution('full')).toBe('full');
        expect(store.setSceneProjectionPreviewResolution('invalid')).toBe(256);
        store.resetToolbarSettingsToDefaults();
        expect(store.sceneProjectionPreviewResolution).toBe(256);
    });

    it('persists an opaque base color independently from the overlay and defaults older presets', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setBackgroundBaseColor('#246');
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved).toMatchObject({ backgroundBaseColor: '#224466', backgroundOverlayColor: '#ffffff' });
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.backgroundBaseColor).toBe('#224466');
        restored.applyArtworkSettingsSnapshot({});
        expect(restored.backgroundBaseColor).toBe('#1a1a2e');
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.backgroundBaseColor).toBe('#224466');
        expect(() => restored.applyArtworkSettingsSnapshot({ backgroundBaseColor: '#22446680' }))
            .toThrow('Invalid backgroundBaseColor');
    });

    it('persists gradient controls, round-trips artwork, and restores texture mode for older presets', () => {
        const store = useViewerStore();
        store.captureToolsPanelOriginalState();
        store.setBackgroundMode('gradient');
        store.setBackgroundGradientInfluence(0.75);
        store.setBackgroundGradientFalloff(3);
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved).toMatchObject({ backgroundMode: 'gradient', backgroundGradientInfluence: 0.75, backgroundGradientFalloff: 3 });
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.getArtworkSettingsSnapshot()).toMatchObject(saved);
        restored.resetToolbarSettingsToDefaults();
        expect(restored.backgroundMode).toBe('texture');
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.backgroundMode).toBe('gradient');
        restored.applyArtworkSettingsSnapshot({});
        expect(restored.backgroundMode).toBe('texture');
        restored.setBackgroundGradientInfluence(0);
        restored.setBackgroundGradientFalloff(100);
        expect(restored.backgroundGradientInfluence).toBe(0.15);
        expect(restored.backgroundGradientFalloff).toBe(6);
    });

    it.each(['Horizontal', 'Vertical'])('persists and resets the independent %s background flip', (axis) => {
        const key = `backgroundFlip${axis}`;
        const otherKey = `backgroundFlip${axis === 'Horizontal' ? 'Vertical' : 'Horizontal'}`;
        const store = useViewerStore();
        expect(store[key]).toBe(false);
        store.captureToolsPanelOriginalState();
        store[`setBackgroundFlip${axis}`](true);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store[otherKey]).toBe(false);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved[key]).toBe(true);
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.getViewerSettingsSnapshot()[key]).toBe(true);
        restored.resetToolbarSettingsToDefaults();
        expect(restored[key]).toBe(false);
        setActivePinia(createPinia());
        expect(useViewerStore()[key]).toBe(false);
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored[key]).toBe(true);
        expect(restored[otherKey]).toBe(false);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored[key]).toBe(false);
    });

    it('persists background timing, tracks changes, and resets to synchronized playback', () => {
        const store = useViewerStore();
        expect(store.backgroundAnimationSyncEnabled).toBe(true);
        store.captureToolsPanelOriginalState();
        store.setBackgroundAnimationSyncEnabled(false);
        store.setBackgroundCycleDuration(36);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.getArtworkSettingsSnapshot()).toMatchObject({
            backgroundAnimationSyncEnabled: false, backgroundCycleDuration: 36,
        });
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.getViewerSettingsSnapshot()).toMatchObject({
            backgroundAnimationSyncEnabled: false, backgroundCycleDuration: 36,
        });
        expect(restored.setBackgroundCycleDuration(Infinity)).toBe(12);
        expect(restored.setBackgroundCycleDuration(500)).toBe(120);
        expect(restored.setBackgroundCycleDuration(0)).toBe(0.25);
        restored.applyArtworkSettingsSnapshot({ backgroundAnimationSyncEnabled: false, backgroundCycleDuration: 24 });
        expect(restored.backgroundCycleDuration).toBe(24);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored.backgroundAnimationSyncEnabled).toBe(true);
        expect(restored.backgroundCycleDuration).toBe(12);
    });

    it('persists Natural mode without losing Custom timing', () => {
        const store = useViewerStore();
        expect(store.backgroundCycleDurationMode).toBe('custom');
        store.setBackgroundAnimationSyncEnabled(false);
        store.setBackgroundCycleDuration(24);
        store.captureToolsPanelOriginalState();
        store.setBackgroundCycleDurationMode('natural');
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved.backgroundCycleDurationMode).toBe('natural');

        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.getViewerSettingsSnapshot()).toMatchObject({
            backgroundCycleDurationMode: 'natural',
            backgroundAnimationSyncEnabled: false,
            backgroundCycleDuration: 24,
        });
        restored.setBackgroundCycleDurationMode('custom');
        expect(restored.backgroundAnimationSyncEnabled).toBe(false);
        expect(restored.backgroundCycleDuration).toBe(24);
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.backgroundCycleDurationMode).toBe('natural');
        restored.applyArtworkSettingsSnapshot({ backgroundCycleDuration: 36 });
        expect(restored.backgroundCycleDurationMode).toBe('custom');
        expect(restored.backgroundCycleDuration).toBe(36);
    });

    it('persists the layer rate target and uses the source rate for older scenes and defaults', () => {
        const store = useViewerStore();
        expect(store.backgroundLayerTargetFps).toBe(0);
        store.captureToolsPanelOriginalState();
        store.setBackgroundLayerTargetFps(24);
        expect(store.hasToolsPanelChanges()).toBe(true);
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved.backgroundLayerTargetFps).toBe(24);
        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.backgroundLayerTargetFps).toBe(24);
        restored.applyArtworkSettingsSnapshot({});
        expect(restored.backgroundLayerTargetFps).toBe(0);
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.backgroundLayerTargetFps).toBe(24);
    });

    it('saves the background flow direction independently from ribbon flow', () => {
        const store = useViewerStore();
        store.setFlowState('forward');
        store.captureToolsPanelOriginalState();
        store.setBackgroundFlowReversed(true);
        expect(store.hasToolsPanelChanges()).toBe(true);
        expect(store.flowState).toBe('forward');
        const saved = store.getArtworkSettingsSnapshot();
        expect(saved.backgroundFlowReversed).toBe(true);

        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.backgroundFlowReversed).toBe(true);
        restored.resetToolbarSettingsToDefaults('Background');
        expect(restored.backgroundFlowReversed).toBe(false);
        restored.applyArtworkSettingsSnapshot(saved);
        expect(restored.backgroundFlowReversed).toBe(true);
        restored.applyArtworkSettingsSnapshot({ backgroundFlowEnabled: true });
        expect(restored.backgroundFlowReversed).toBe(false);
    });

    it('restores saturation transparency, range, and reverse after reload', () => {
        const store = useViewerStore();
        store.setTransparencyMethod('saturation');
        store.setTransparencyMode('highlights');
        store.setTransparentShadowsThresholdRange([0.2, 0.6]);

        setActivePinia(createPinia());
        const restored = useViewerStore();
        expect(restored.transparencyMethod).toBe('saturation');
        expect(restored.transparencyMode).toBe('highlights');
        expect(restored.transparentShadowsThresholdMin).toBe(0.2);
        expect(restored.transparentShadowsThresholdMax).toBe(0.6);
        expect(restored.captureToolsPanelOriginalState({ store: false })).toMatchObject({
            transparencyMethod: 'saturation',
            transparencyMode: 'highlights',
            transparentShadowsThresholdMin: 0.2,
            transparentShadowsThresholdMax: 0.6,
        });
    });

    it('retains the brightness default for missing or unsupported methods', () => {
        expect(useViewerStore().transparencyMethod).toBe('brightness');
        useViewerStore().setTransparencyMethod('unknown');
        setActivePinia(createPinia());
        expect(useViewerStore().transparencyMethod).toBe('brightness');
    });

    it('persists filmstrip motion and captures it in viewer settings', () => {
        const store = useViewerStore();
        expect(store.filmstripMotionEnabled).toBe(false);
        expect(store.filmstripMotionSpeed).toBe(1);
        store.captureToolsPanelOriginalState();
        store.setFilmstripMotionEnabled(true);
        store.setFilmstripMotionSpeed(1.7);
        expect(store.hasToolsPanelChanges()).toBe(true);
        setActivePinia(createPinia());
        expect(useViewerStore().captureToolsPanelOriginalState({ store: false })).toMatchObject({
            filmstripMotionEnabled: true,
            filmstripMotionSpeed: 1.7,
        });
    });

    it('resets filmstrip motion and normalizes unsupported speeds', () => {
        const store = useViewerStore();
        expect(store.setFilmstripMotionSpeed(Infinity)).toBe(1);
        expect(store.setFilmstripMotionSpeed(-1)).toBe(0.1);
        expect(store.setFilmstripMotionSpeed(20)).toBe(3);
        store.setFilmstripMotionEnabled(true);
        store.resetToolbarSettingsToDefaults();
        setActivePinia(createPinia());
        expect(useViewerStore().filmstripMotionEnabled).toBe(false);
        expect(useViewerStore().filmstripMotionSpeed).toBe(1);
    });
});
