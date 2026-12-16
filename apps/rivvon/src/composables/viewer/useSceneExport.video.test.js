import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { useSceneExport } from './useSceneExport.js';
import { createCanvasVideoExport } from '../../modules/viewer/canvasVideoExport.js';
import { createExportLogoPass } from '../../modules/viewer/exportLogoPass.js';
import { prepareVideoExportAudio } from '../../modules/viewer/videoExportAudio.js';

vi.mock('../../modules/viewer/canvasVideoExport.js', () => ({ createCanvasVideoExport: vi.fn() }));
vi.mock('../../modules/viewer/exportLogoPass.js', () => ({ createExportLogoPass: vi.fn() }));
vi.mock('../../modules/viewer/videoExportAudio.js', async importOriginal => ({
    ...await importOriginal(), prepareVideoExportAudio: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());
function fixture(loopDuration = 3) {
    const camera = new PerspectiveCamera(40, 2, 0.1, 100); camera.position.set(1,2,3);
    let pixelRatio = 2;
    const renderer = { domElement:{ width:800,height:400 },getPixelRatio:() => pixelRatio,
        setPixelRatio:vi.fn(value => { pixelRatio = value; }),
        setSize:vi.fn((width, height) => { renderer.domElement.width = width * pixelRatio; renderer.domElement.height = height * pixelRatio; }) };
    const ctx = { renderer:{ value:renderer },scene:{ value:{} },camera:{ value:camera },
        app:{},tileManager:{ value:{ getSeamlessLoopDuration: () => loopDuration, resetAnimationState:vi.fn(),tickDeterministic:vi.fn() } },tileManagers:{ value:[] },
        controls:{ value:{ target:new Vector3(),enabled:false,update:vi.fn() } },ribbonSeries:{ value:null },
        audio:{ setBlocked:vi.fn() },cinematicCamera:{ hasROIs:{ value:false } } };
    const deps = { renderScene:vi.fn(),pauseRenderLoop:vi.fn(),resumeRenderLoop:vi.fn(),restoreLightingPreview:vi.fn() };
    const writer = { add:vi.fn(),finalize:vi.fn().mockResolvedValue(new Blob(['mp4'])),dispose:vi.fn() };
    createCanvasVideoExport.mockResolvedValue(writer);
    return { ctx,deps,writer,exporter:useSceneExport(ctx,deps) };
}
describe('scene video export timing and restoration', () => {
    it.each([false, true])('uses the soundtrack timeline for zoom (preflight: %s)', async measurementOnly => {
        const { ctx, deps, writer, exporter } = fixture(4);
        const track = { id: 'track', playback_url: '/track.m4a' };
        ctx.audio.state = { track };
        const preparedDuration = measurementOnly ? 2 : 4;
        const samples = new Float32Array(4800 * preparedDuration).fill(0.5);
        const soundtrack = { sampleRate: 4800, numberOfChannels: 1, getChannelData: () => samples };
        prepareVideoExportAudio.mockResolvedValueOnce(soundtrack);

        await exporter.exportVideo({ duration: 4, fps: 8, measurementOnly,
            audioTrackId: track.id, audioLoop: measurementOnly, audioSensitivity: 3, audioZoomAmount: 0.2 });

        expect(prepareVideoExportAudio).toHaveBeenCalledWith(track,
            expect.objectContaining({ duration: preparedDuration, loop: measurementOnly }));
        const encoderOptions = createCanvasVideoExport.mock.calls[0][1];
        expect(encoderOptions.soundtrack).toBe(measurementOnly ? undefined : soundtrack);
        const frames = deps.renderScene.mock.calls.map(([frame]) => frame);
        expect(frames.map(frame => frame.timeSeconds)).toEqual(writer.add.mock.calls.map(([time]) => time));
        expect(frames[0]).toMatchObject({ audioReactive: false, audioZoomAmplitude: 0, audioZoomAmount: 0.2 });
        expect(frames[1].audioZoomAmplitude).toBeGreaterThan(0);
        expect(frames[1].audioZoomAmplitude).toBeLessThan(0.3);
        expect(frames[4].audioZoomAmplitude).toBeGreaterThan(0.9);
        if (measurementOnly) {
            expect(frames.at(-1).audioZoomAmplitude).toBeGreaterThan(0.9);
        } else {
            expect(frames.at(-2).audioZoomAmplitude).toBeGreaterThan(0);
            expect(frames.at(-2).audioZoomAmplitude).toBeLessThan(0.3);
            expect(frames.at(-1).audioZoomAmplitude).toBe(0);
        }
    });

    it.each([true, false])('passes captions to the encoder only when enabled (%s)', async audioCaptions => {
        const { ctx, exporter } = fixture();
        ctx.app.captionAppearance = { font: 'Poppins', backgroundEnabled: false, textColor: '#ffeecc' };
        ctx.audio.state = { track: { id: 'track', playback_url: '/track.m4a', duration: 2,
            captions: [{ start: 0, end: 0.5, text: 'Hello' }] } };
        prepareVideoExportAudio.mockImplementationOnce(async (_track, options) => {
            options.onSourceDuration?.(2.1);
            return {};
        });

        await exporter.exportVideo({ duration: 4, fps: 10, audioTrackId: 'track', audioLoop: true, audioCaptions });
        const { captionTrack, captionAppearance, captionPixelScale } = createCanvasVideoExport.mock.calls[0][1];
        if (audioCaptions) {
            expect(captionTrack).toEqual({ cues: ctx.audio.state.track.captions, duration: 2.1, loop: true });
            expect(captionAppearance).toEqual(ctx.app.captionAppearance);
            expect(captionPixelScale).toBe(1080 / 200);
        } else {
            expect(captionTrack).toBeUndefined();
            expect(captionAppearance).toBeUndefined();
            expect(captionPixelScale).toBeUndefined();
        }
    });

    it('renders immersive surroundings with the scene and sends only the active text to the encoder overlay', async () => {
        const { ctx, deps, exporter } = fixture(1);
        const backdropAlphas = [];
        const backdropContext = {
            measureText: text => ({ width: text.length * 4 }), save: vi.fn(), restore: vi.fn(),
            clearRect: vi.fn(), fillText() { backdropAlphas.push(this.globalAlpha); },
        };
        const canvas = { getContext: () => backdropContext };
        vi.stubGlobal('document', { createElement: () => canvas });
        ctx.app.captionAppearance = {
            immersive: true, backgroundEnabled: false, sceneBlendMode: 'difference',
            revealXPercent: 65, revealYPercent: 70, pastOpacityPercent: 35, futureOpacityPercent: 60,
        };
        ctx.audio.state = { track: { id: 'track', playback_url: '/track.m4a', duration: 1,
            captions: [{ start: 0, end: 0.5, text: 'Hello' }] } };
        prepareVideoExportAudio.mockResolvedValueOnce({});

        await exporter.exportVideo({ width: 100, height: 80, duration: 1, fps: 4,
            audioTrackId: 'track', audioCaptions: true });

        expect(deps.renderScene.mock.calls[0][0].captionBackdrop).toEqual({ canvas, blendMode: 'difference' });
        expect(new Set(backdropAlphas)).toEqual(new Set([0.35, 0.6]));
        const { paintCaption } = createCanvasVideoExport.mock.calls[0][1];
        const foreground = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn() };
        paintCaption(foreground, 0.25);
        expect(foreground.fillText).toHaveBeenCalledExactlyOnceWith('Hello', 45, 56);
    });

    it('draws the logo after the scene and before encoding each frame, then disposes the pass', async () => {
        const { ctx, deps, writer, exporter } = fixture(1);
        const events = [];
        const logoPass = { render: vi.fn(() => events.push('logo')), dispose: vi.fn() };
        createExportLogoPass.mockResolvedValueOnce(logoPass);
        deps.renderScene.mockImplementation(() => events.push('scene'));
        writer.add.mockImplementation(() => events.push('encode'));

        await exporter.exportVideo({ width: 320, height: 240, duration: 1, fps: 2, logoOverlayCorner: 'topRight' });

        expect(createExportLogoPass).toHaveBeenCalledWith(ctx.renderer.value, 320, 240, true, 'topRight');
        expect(createCanvasVideoExport).toHaveBeenCalledWith(ctx.renderer.value.domElement,
            expect.objectContaining({ logoOverlayEnabled: true, logoOverlayRendered: true }));
        expect(events).toEqual(['scene', 'logo', 'encode', 'scene', 'logo', 'encode']);
        expect(logoPass.dispose).toHaveBeenCalledOnce();
    });

    it('forwards x264 CRF and preset to the shared writer', async () => {
        const { ctx, exporter } = fixture();
        await exporter.exportVideo({ duration: 1, fps: 2, bitrateMode: 'crf', crf: 21.5, encoderPreset: 'fast' });
        expect(createCanvasVideoExport).toHaveBeenCalledWith(ctx.renderer.value.domElement,
            expect.objectContaining({ bitrateMode: 'crf', crf: 21.5, encoderPreset: 'fast' }));
    });
    it('samples the prefix without changing the full clip timing and restores the renderer', async () => {
        const { ctx, deps, writer, exporter } = fixture();
        ctx.app.backgroundTextureEnabled = true;
        ctx.app.backgroundTextureSource = { kind: 'clip', id: 'clip' };
        const prepareFrame = vi.fn();
        deps.beginBackgroundMediaExport = vi.fn(async () => ({ prepareFrame, dispose: vi.fn() }));
        const onEncodingReady = vi.fn();
        await exporter.exportVideo({ duration: 120, fps: 2, measurementOnly: true, bitrateMode: 'variable', bitrate: 17_000_000, onEncodingReady });
        expect(deps.beginBackgroundMediaExport).toHaveBeenCalledWith(expect.objectContaining({ targetDuration: 3, fps: 2 }));
        expect(writer.add).toHaveBeenCalledTimes(4);
        expect(prepareFrame.mock.calls.map(([t]) => t)).toEqual([0, 0.5, 1, 1.5]);
        expect(createCanvasVideoExport).toHaveBeenCalledWith(ctx.renderer.value.domElement,
            expect.objectContaining({ measurementOnly: true, totalFrames: 4, bitrateMode: 'variable', bitrate: 17_000_000, onEncodingReady }));
        expect(ctx.renderer.value.domElement).toMatchObject({ width: 800, height: 400 });
        expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
    });
    it('prepares aligned clip pixels before rendering at every timestamp and quantizes repeated cycles once', async () => {
        const { ctx, deps, writer, exporter } = fixture();
        ctx.app.backgroundTextureEnabled = true;
        ctx.app.backgroundTextureSource = { kind: 'clip', id: 'clip' };
        ctx.app.backgroundClipPlaybackMode = 'alignLoop';
        ctx.tileManager.value.getSeamlessLoopDuration = () => 1.01;
        const events = [];
        const clip = { prepareFrame: vi.fn(async t => { await Promise.resolve(); events.push(`decode:${t}`); }), dispose: vi.fn() };
        deps.beginBackgroundMediaExport = vi.fn(async () => clip);
        deps.renderScene.mockImplementation(options => events.push(`render:${options.timeSeconds}`));
        writer.add.mockImplementation(t => events.push(`encode:${t}`));
        await exporter.exportVideo({ fps: 2, loopCount: 2 });
        expect(deps.beginBackgroundMediaExport).toHaveBeenCalledWith(expect.objectContaining({ targetDuration: 1.5, playbackMode: 'alignLoop' }));
        expect(clip.prepareFrame.mock.calls.map(([t]) => t)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
        expect(events.slice(0, 3)).toEqual(['decode:0', 'render:0', 'encode:0']);
        expect(clip.dispose).toHaveBeenCalledOnce();
        expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
    });
    it('restores clip playback and the scene after a decode failure', async () => {
        const { deps, exporter } = fixture();
        const clip = { prepareFrame: vi.fn().mockRejectedValue(new Error('Decode failed')), dispose: vi.fn() };
        deps.beginBackgroundMediaExport = vi.fn(async () => clip);
        await expect(exporter.exportVideo({ duration: 1, fps: 2 })).rejects.toThrow('Decode failed');
        expect(clip.dispose).toHaveBeenCalledOnce(); expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
        expect(deps.renderScene).not.toHaveBeenCalled();
    });
    it('fits whole Join Offset turns into the encoded loop after rounding to frames', async () => {
        const { ctx, exporter } = fixture();
        ctx.app.isTubeJoinOffsetAnimating = true;
        ctx.app.tubeJoinOffsetSpeed = 60;
        ctx.tileManager.value.getSeamlessLoopDuration = () => 1.01;
        const update = vi.fn();
        ctx.ribbonSeries.value = { update };

        await exporter.exportVideo({ fps: 2, loopCount: 2 });

        const angles = update.mock.calls.map(([, angle]) => angle);
        const expected = [0, 120, 240, 0, 120, 240];
        expect(angles).toHaveLength(expected.length);
        expected.forEach((angle, index) => expect(angles[index]).toBeCloseTo(angle));
    });
    it.each([[0, 35], [40, 0], [12.5, 50]])('exports independent %s° horizontal and %s° vertical tilt and restores the artwork', async (horizontal, vertical) => {
        const { ctx, deps, exporter } = fixture();
        ctx.camera.value.position.set(0, 0, 5);
        ctx.tileManager.value.getSeamlessLoopDuration = () => 1;
        ctx.app.artworkTiltHorizontalDegrees = horizontal;
        ctx.app.artworkTiltVerticalDegrees = vertical;
        const root = new Object3D();
        ctx.ribbonSeries.value = { getTransformRoot: () => root, update: vi.fn() };
        const frames = [];
        deps.renderScene.mockImplementation(() => frames.push(root.quaternion.clone()));
        await exporter.exportVideo({ fps: 4, duration: 1, artworkMotionMode: 'circularTilt' });
        const expected = [
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), horizontal * Math.PI / 180),
            new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), vertical * Math.PI / 180),
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -horizontal * Math.PI / 180),
            new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -vertical * Math.PI / 180),
        ];
        expect(frames).toHaveLength(4);
        frames.forEach((frame, index) => expect(frame.angleTo(expected[index])).toBeCloseTo(0, 7));
        expect(root.quaternion.equals(new Quaternion())).toBe(true);
        expect(root.position.equals(new Vector3())).toBe(true);
    });
    it('waits for background readiness and refuses still/video exports if the selected image failed', async () => {
        const { deps, exporter } = fixture();
        deps.ensureBackgroundReady = vi.fn().mockRejectedValue(new Error('Selected image unavailable'));
        await expect(exporter.captureImageBlobWithSettings()).rejects.toThrow('Selected image unavailable');
        await expect(exporter.exportVideo({ duration: 1 / 30 })).rejects.toThrow('Selected image unavailable');
        await expect(exporter.exportVideoLegacy()).rejects.toThrow('Selected image unavailable');
        expect(deps.renderScene).not.toHaveBeenCalled();
        expect(createCanvasVideoExport).not.toHaveBeenCalled();
    });
    it('awaits generated background pixels at each synthetic timestamp, then restores preview and disposes on success', async () => {
        const { deps, writer, exporter } = fixture(2 / 30);
        const events = [];
        const interpolation = {
            prepareFrame: vi.fn(async options => {
                events.push(`prepare:${options.timeSeconds}`);
                await Promise.resolve();
                return { generatedAt: options.timeSeconds };
            }),
            dispose: vi.fn(),
        };
        deps.createBackgroundExportInterpolation = vi.fn(async () => interpolation);
        deps.restoreBackgroundPreview = vi.fn();
        deps.renderScene.mockImplementation(options => {
            expect(options.backgroundFrame.generatedAt).toBe(options.timeSeconds);
            events.push(`render:${options.timeSeconds}`);
        });
        writer.add.mockImplementation(time => events.push(`encode:${time}`));
        await exporter.exportVideo({ fps: 30, duration: 2 / 30, backgroundInterpolation: 'rife' });
        expect(events).toEqual(['prepare:0', 'render:0', 'encode:0', `prepare:${1 / 30}`, `render:${1 / 30}`, `encode:${1 / 30}`]);
        expect(interpolation.prepareFrame.mock.calls[0][0]).toMatchObject({
            timeSeconds: 0, deterministicBackground: true, backgroundLoopDuration: 2 / 30,
        });
        expect(interpolation.dispose).toHaveBeenCalledOnce();
        expect(deps.restoreBackgroundPreview).toHaveBeenCalledOnce();
        expect(deps.restoreBackgroundPreview.mock.invocationCallOrder[0]).toBeLessThan(deps.resumeRenderLoop.mock.invocationCallOrder[0]);
    });

    it.each(['cancel', 'failure'])('restores preview if interpolation ends with %s before a frame is encoded', async mode => {
        const { deps, writer, exporter } = fixture(), controller = new AbortController();
        const interpolation = { prepareFrame: vi.fn(async () => {
            if (mode === 'cancel') controller.abort();
            else throw new Error('RIFE inference failed');
        }), dispose: vi.fn().mockRejectedValue(new Error('Cleanup failed')) };
        deps.createBackgroundExportInterpolation = vi.fn(async () => interpolation);
        deps.restoreBackgroundPreview = vi.fn();
        const result = exporter.exportVideo({ duration: 1, backgroundInterpolation: 'rife', signal: controller.signal });
        if (mode === 'cancel') expect(await result).toBeNull();
        else await expect(result).rejects.toThrow('RIFE inference failed');
        expect(deps.renderScene).not.toHaveBeenCalled();
        expect(writer.add).not.toHaveBeenCalled();
        expect(writer.finalize).not.toHaveBeenCalled();
        expect(writer.dispose).toHaveBeenCalledOnce();
        expect(interpolation.dispose).toHaveBeenCalledOnce();
        expect(deps.restoreBackgroundPreview).toHaveBeenCalledOnce();
        expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
    });

    it('does not create a model or decoder for crossfade exports', async () => {
        const { deps, exporter } = fixture();
        deps.createBackgroundExportInterpolation = vi.fn();
        await exporter.exportVideo({ duration: 1 / 30 });
        expect(deps.createBackgroundExportInterpolation).not.toHaveBeenCalled();
    });

    it('uses export-quality backgrounds for still images and restores the viewport', async () => {
        const { ctx, deps, exporter } = fixture();
        deps.restoreLightingPreview.mockImplementation(() => {
            expect(ctx.renderer.value.domElement).toMatchObject({ width: 800, height: 400 });
        });
        const canvas = { getContext: () => ({ drawImage: vi.fn() }), toBlob: callback => callback(new Blob(['png'])) };
        vi.stubGlobal('document', { createElement: () => canvas });
        const capture = await exporter.captureImageBlobWithSettings({ width: 1920, height: 1080, logoOverlayEnabled: false });
        expect(capture).toBeTruthy();
        expect(deps.renderScene).toHaveBeenCalledWith(expect.objectContaining({ blurMode: 'export', width: 1920, height: 1080 }));
        expect(ctx.renderer.value.setPixelRatio).toHaveBeenLastCalledWith(2);
        expect(ctx.renderer.value.setSize).toHaveBeenLastCalledWith(400, 200, false);
        expect(ctx.camera.value.aspect).toBe(2);
        expect(deps.restoreLightingPreview).toHaveBeenCalledOnce();
    });

    it.each([[1920, 1080], [2160, 2160]])('passes the actual %i × %i video dimensions to lighting and restores it before resuming', async (width, height) => {
        const { deps, exporter } = fixture(2 / 30);
        await exporter.exportVideo({ width, height, fps: 30 });
        expect(deps.renderScene).toHaveBeenCalledTimes(2);
        for (const [options] of deps.renderScene.mock.calls) {
            expect(options).toMatchObject({ blurMode: 'export', width, height });
        }
        expect(deps.restoreLightingPreview).toHaveBeenCalledOnce();
        expect(deps.restoreLightingPreview.mock.invocationCallOrder[0]).toBeLessThan(deps.resumeRenderLoop.mock.invocationCallOrder[0]);
    });

    it('restores lighting and the viewport after a still image render fails', async () => {
        const { ctx, deps, exporter } = fixture();
        deps.renderScene.mockImplementationOnce(() => { throw new Error('Projection render failed'); });
        expect(await exporter.captureImageBlobWithSettings({ width: 2160, height: 2160, logoOverlayEnabled: false })).toBeNull();
        expect(deps.restoreLightingPreview).toHaveBeenCalledOnce();
        expect(ctx.renderer.value.domElement).toMatchObject({ width: 800, height: 400 });
        expect(ctx.camera.value.aspect).toBe(2);
    });

    it('passes one background period per loop to synthetic frames, independent of the export loop count', async () => {
        const { ctx, deps, exporter } = fixture();
        ctx.tileManager.value.getSeamlessLoopDuration = () => 0.2;
        await exporter.exportVideo({ fps: 30, loopCount: 2 });
        expect(deps.renderScene.mock.calls).toHaveLength(12);
        expect(deps.renderScene.mock.calls[0][0]).toMatchObject({
            timeSeconds: 0, deterministicBackground: true, backgroundLoopDuration: 0.2, blurMode: 'export',
        });
        expect(deps.renderScene.mock.calls.at(-1)[0].timeSeconds).toBeCloseTo(11 / 30);
    });

    it('extends the export for background flow and retimes the simulation after frame rounding', async () => {
        const { ctx, deps, writer, exporter } = fixture();
        Object.assign(ctx.app, { backgroundFlowEnabled: true, backgroundFlowSpeed: 2 });
        ctx.tileManager.value.getSeamlessLoopDuration = () => 2.01;
        ctx.tileManager.value.getEffectiveTileCount = () => 8;
        await exporter.exportVideo({ fps: 2, loopCount: 2 });

        const frames = deps.renderScene.mock.calls.map(([frame]) => frame);
        expect(frames).toHaveLength(18);
        expect(frames[9]).toMatchObject({
            timeSeconds: 4.5, backgroundTimeSeconds: 4.02, backgroundLoopDuration: 4.02,
            backgroundLoopPlan: { flowRepeats: 1 },
        });
        const deltas = ctx.tileManager.value.tickDeterministic.mock.calls.slice(0, 10);
        expect(deltas.reduce((total, [delta]) => total + delta, 0)).toBeCloseTo(4.02);
        expect(writer.add.mock.calls[9][0]).toBe(4.5);
    });

    it('uses the duration hint to select repeated whole cycles and keeps clock hands fixed in the export', async () => {
        const { ctx, writer, exporter } = fixture(1.01);
        ctx.app.proceduralPathMode = 'clock';
        const updateProcedural = vi.fn();
        ctx.ribbonSeries.value = { updateProcedural, update: vi.fn() };
        await exporter.exportVideo({ fps: 2, targetDuration: 3.2 });
        expect(writer.add.mock.calls.map(([time]) => time)).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
        expect(updateProcedural.mock.calls).toEqual(Array.from({ length: 6 }, () => [0, 1.01]));
    });

    it.each([
        [{ loopCount: 2 }, 14, 2],
        [{ duration: 0.21 }, 7, 1],
    ])('fits image pan and zoom to the encoded frames for %j', async (options, frames, loops) => {
        const { ctx, deps, exporter } = fixture();
        ctx.tileManager.value.getSeamlessLoopDuration = () => 0.21;
        await exporter.exportVideo({ fps: 30, ...options });
        expect(deps.renderScene.mock.calls).toHaveLength(frames);
        expect(deps.renderScene.mock.calls[0][0].backgroundImageMotionDuration).toBeCloseTo(frames / 30 / loops);
    });

    it('includes slower artwork motion in the synchronized export period', async () => {
        const { ctx, deps, exporter } = fixture();
        ctx.tileManager.value.getSeamlessLoopDuration = () => 0.2;
        ctx.app.artworkMotionMode = 'circularOrbit';
        ctx.app.viewerMotionLoopCount = 2;
        await exporter.exportVideo({ fps: 30, artworkMotionMode: 'circularOrbit' });
        expect(deps.renderScene.mock.calls).toHaveLength(12);
        expect(deps.renderScene.mock.calls[0][0].backgroundLoopDuration).toBe(0.4);
    });
    it('forwards the native encoder choice and final report callback', async () => {
        vi.stubGlobal('VideoEncoder', class {});
        const { exporter } = fixture(), report = vi.fn();
        await exporter.exportVideo({ width:320,height:240,fps:30,duration:0.1,videoCodec:'av1',encodingMethod:'webcodecs',hardwareAcceleration:'prefer-software',videoRange:'limited',videoTransfer:'srgb',videoMatrix:'bt709',yuvConversion:'cpu',onColourMetadata:report });
        expect(createCanvasVideoExport).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({ videoCodec:'av1',encodingMethod:'webcodecs',hardwareAcceleration:'prefer-software',videoRange:'limited',videoTransfer:'srgb',videoMatrix:'bt709',yuvConversion:'cpu',onColourMetadata:report }));
    });
    it.each(['ffmpeg', 'webcodecs'])('forwards explicit rate control through the scene export to %s', async encodingMethod => {
        vi.stubGlobal('VideoEncoder', class {});
        const { exporter } = fixture();
        await exporter.exportVideo({ duration: 1 / 30, encodingMethod, bitrateMode: 'quantizer', quantizer: 19 });
        expect(createCanvasVideoExport).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
            encodingMethod, bitrateMode: 'quantizer', quantizer: 19,
        }));
    });
    it.each(['ffmpeg', 'webcodecs'])('includes frame metrics and elapsed time in %s encoder statuses', async (encodingMethod) => {
        vi.stubGlobal('VideoEncoder', class {});
        const { writer, exporter } = fixture(1 / 30), onStatus = vi.fn();
        createCanvasVideoExport.mockImplementationOnce(async (_canvas, options) => {
            options.onStatus('Loading encoder…');
            writer.add.mockImplementationOnce(() => options.onStatus('Encoding SDR frames 1–1…'));
            writer.finalize.mockImplementationOnce(async () => {
                options.onStatus('Verifying video…');
                return new Blob(['video']);
            });
            return writer;
        });
        await exporter.exportVideo({ duration: 1 / 30, encodingMethod, onStatus });
        const statuses = onStatus.mock.calls.map(([value]) => value);
        expect(statuses.every(value => / · \d+% · Frames \d\/1 · \d+\.\d fps · Elapsed \d+:\d{2}$/.test(value))).toBe(true);
        expect(statuses.some(value => value.startsWith('Encoding SDR frames 1–1… · 0% · Frames 0/1'))).toBe(true);
        expect(statuses.some(value => value.startsWith('Verifying video… · 95% · Frames 1/1'))).toBe(true);
        expect(statuses.at(-1)).toMatch(/^Export complete\. · 100% · Frames 1\/1/);
    });
    it('rounds a fractional scene cycle to frames without adding a duplicate endpoint', async () => {
        vi.stubGlobal('VideoEncoder',undefined); // MP4 no longer relies on WebCodecs.
        const { ctx,deps,writer,exporter } = fixture(0.101), progress = vi.fn();
        await exporter.exportVideo({ width:320,height:240,fps:30,duration:0.101,onProgress:progress });
        expect(writer.add.mock.calls).toEqual([[0,1/30],[1/30,1/30],[2/30,1/30],[3/30,1/30]]);
        const deltas = ctx.tileManager.value.tickDeterministic.mock.calls;
        expect(deltas[0]).toEqual([0]);
        deltas.slice(1).forEach(([delta]) => expect(delta).toBeCloseTo(0.101 / 4));
        expect(createCanvasVideoExport).toHaveBeenCalledWith(ctx.renderer.value.domElement,expect.objectContaining({ width:320,height:240,format:'mp4' }));
        expect(progress.mock.calls.at(-1)).toEqual([1]);
        expect(writer.dispose).toHaveBeenCalledOnce(); expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
        expect(ctx.renderer.value.setPixelRatio).toHaveBeenLastCalledWith(2);
        expect(ctx.renderer.value.setSize).toHaveBeenLastCalledWith(400,200);
        expect(ctx.camera.value.aspect).toBe(2);
        expect(ctx.audio.setBlocked.mock.calls).toEqual([['scene-export',true],['scene-export',false]]);
    });
    it.each([false, true])('cancels without finalizing and restores renderer and audio (measurement=%s)', async measurementOnly => {
        const { ctx,deps,writer,exporter } = fixture(), controller = new AbortController();
        writer.add.mockImplementationOnce(() => { controller.abort(); throw new DOMException('Cancelled','AbortError'); });
        expect(await exporter.exportVideo({ duration:1,signal:controller.signal,measurementOnly })).toBeNull();
        expect(writer.finalize).not.toHaveBeenCalled(); expect(writer.dispose).toHaveBeenCalledOnce();
        expect(deps.restoreLightingPreview).toHaveBeenCalledOnce();
        expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
        expect(ctx.audio.setBlocked).toHaveBeenLastCalledWith('scene-export',false);
    });
    it('restores the scene if the encoder fails its colour validation', async () => {
        const { ctx,deps,writer,exporter } = fixture();
        writer.finalize.mockRejectedValue(new Error('MP4 nclx and H.264 VUI colour metadata disagree.'));
        await expect(exporter.exportVideo({ duration:1/30 })).rejects.toThrow('disagree');
        expect(deps.restoreLightingPreview).toHaveBeenCalledOnce();
        expect(writer.dispose).toHaveBeenCalledOnce(); expect(deps.resumeRenderLoop).toHaveBeenCalledOnce();
        expect(ctx.audio.setBlocked).toHaveBeenLastCalledWith('scene-export',false);
    });
});
