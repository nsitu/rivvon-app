import { afterEach, expect, it, vi } from 'vitest';
import { reactive, ref, shallowRef } from 'vue';
import { TileManager } from '../../modules/viewer/tileManager.js';
import { useRenderLoop } from './useRenderLoop.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('keeps the Join Offset on the scene loop when stepping and seeking', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    vi.stubGlobal('document', new EventTarget());
    let nextFrame;
    vi.stubGlobal('requestAnimationFrame', callback => { nextFrame = callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const app = reactive({
        showPlaybackControls: true,
        isTubeJoinOffsetAnimating: true,
        tubeJoinOffsetSpeed: 130,
        artworkMotionMode: 'circularOrbit',
        viewerMotionLoopCount: 2,
    });
    const update = vi.fn();
    const loop = useRenderLoop({
        app, renderer: ref({}), scene: ref({}), camera: ref({}), controls: ref(null),
        cinematicCamera: { isPlaying: ref(false) },
        tileManager: shallowRef({ getSeamlessLoopDuration: () => 4 }),
        tileManagers: ref([]), ribbonSeries: ref({ update }),
    }, { renderScene: vi.fn() });

    loop.setArtworkTime(0);
    loop.startRenderLoop(() => {});
    expect(update).toHaveBeenLastCalledWith(0, 0);
    loop.stepPlayback(30);
    nextFrame();
    expect(update).toHaveBeenLastCalledWith(1, 135);
    loop.stepPlayback(-60);
    nextFrame();
    expect(update).toHaveBeenLastCalledWith(-1, 225);
    loop.setArtworkTime(8);
    nextFrame();
    expect(update).toHaveBeenLastCalledWith(8, 0);
    app.isTubeJoinOffsetAnimating = false;
    nextFrame();
    expect(update).toHaveBeenLastCalledWith(8, null);
    loop.stopRenderLoop();
    loop.cleanupVisibility();
});

it.each([1, -1])('holds, steps, and resumes animation in flow direction %i', direction => {
    let now = 1000;
    let nextFrame;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('requestAnimationFrame', callback => { nextFrame = callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { nextFrame = null; });
    const advance = milliseconds => { now += milliseconds; nextFrame(); };
    const app = reactive({ showPlaybackControls: false, viewerControlMode: 'orbit' });
    const manager = new TileManager({ flowAlignmentEnabled: false, layerAnimationReversed: direction < 0 });
    manager.layerCount = 9;
    manager.setFlowSpeed(direction);
    manager.setFlowEnabled(true);
    const updateFlowMaterials = () => {
        const wrap = manager.getPendingFlowWrapTiles();
        if (wrap) manager.wrapFlowOffset(wrap);
    };
    const orbitUpdate = vi.fn();
    const render = vi.fn();
    const loop = useRenderLoop({
        app, renderer: ref({}), scene: ref({}), camera: ref({}), controls: ref({ update: orbitUpdate }),
        cinematicCamera: { isPlaying: ref(false) },
        tileManager: shallowRef(manager), tileManagers: ref([]), ribbonSeries: ref({ update: vi.fn(), updateFlowMaterials }),
    }, { renderScene: render });

    loop.startRenderLoop(() => {});
    expect(loop.stepPlayback(1)).toBe(false);
    app.showPlaybackControls = true;
    expect(loop.stepPlayback(-1)).toBe(true);
    advance(16);
    expect(loop.playbackPaused.value).toBe(true);
    expect(loop.getArtworkTime()).toBeCloseTo(1 - 1 / 30);
    expect(manager.getLayerDebugInfo().layerCycleFrame).toBe(direction > 0 ? 15 : 1);
    expect(manager.getFlowOffset()).toBeCloseTo(direction * (1 - 1 / 30));

    advance(1000);
    expect(render.mock.lastCall[0].timeSeconds).toBeCloseTo(1 - 1 / 30);
    expect(orbitUpdate).toHaveBeenCalledTimes(3);
    expect(loop.stepPlayback(5)).toBe(true);
    advance(16);
    expect(manager.getLayerDebugInfo().layerCycleFrame).toBe(direction > 0 ? 4 : 12);
    expect(manager.getFlowOffset()).toBeCloseTo(direction * (4 / 30));

    loop.pauseRenderLoop();
    expect(loop.stepPlayback(-5)).toBe(false);
    now += 1000;
    loop.resumeRenderLoop();
    expect(loop.getArtworkTime()).toBeCloseTo(1 + 4 / 30);
    app.showPlaybackControls = false;
    expect(loop.playbackPaused.value).toBe(false);
    advance(16);
    expect(manager.getFlowOffset()).toBeCloseTo(direction * (4 / 30 + 0.016));
    expect(loop.getArtworkTime()).toBeCloseTo(1 + 4 / 30 + 0.016);
    loop.stopRenderLoop();
    loop.cleanupVisibility();
});
