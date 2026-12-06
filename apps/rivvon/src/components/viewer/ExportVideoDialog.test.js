import { afterEach, describe, expect, it } from 'vitest';
import { createRenderer, createSSRApp, h, nextTick, ref, ssrContextKey } from 'vue';
import { renderToString } from 'vue/server-renderer';
import PrimeVue from 'primevue/config';
import { createPinia } from 'pinia';
import ExportVideoDialog from './ExportVideoDialog.vue';
import { VIEWER_AUDIO_KEY } from '../../modules/viewer/audioReactivity.js';
import { getSceneLoopPlan } from '../../modules/viewer/backgroundAnimation.js';

// Exercise the actual setup/watchers without requiring browser encoder or DOM APIs.
const renderer = createRenderer({
    createComment: () => ({}),
    insert() {},
    remove() {},
    parentNode: () => null,
    nextSibling: () => null,
});

let app;
afterEach(() => app?.unmount());

async function mountWorkflow(initialSettings = null, audioState = null, ribbonInfo = { seamlessLoopDuration: 5 }) {
    let form;
    let rememberedSettings;
    const visible = ref(true);
    const component = { ...ExportVideoDialog, render() { form = this.$.setupState; return null; } };
    app = renderer.createApp({
        setup: () => () => visible.value ? h(component, {
            visible: true,
            initialSettings: { ...rememberedSettings, ...initialSettings },
            exportInfo: { hasWebCodecs: true, modes: { ribbons: ribbonInfo } },
            onSettingsChange: settings => { rememberedSettings = settings; },
            'onUpdate:visible': value => { visible.value = value; },
            onRequestCancel: () => { visible.value = false; },
        }) : null,
    });
    app.use(createPinia());
    app.provide(ssrContextKey, {});
    if (audioState) app.provide(VIEWER_AUDIO_KEY, { state: audioState });
    app.mount({});
    await nextTick();
    return {
        get form() { return form; },
        async reopen() { visible.value = true; await nextTick(); },
    };
}

describe('video export settings', () => {
    it('fits the suggested duration to whole loops and keeps their applied rates', async () => {
        const plan = getSceneLoopPlan({
            app: { backgroundFlowEnabled: true, backgroundFlowSpeed: 2, backgroundWaterEnabled: true },
            tileManager: { value: { getSeamlessLoopDuration: () => 6, getEffectiveTileCount: () => 8 } },
        });
        const { form } = await mountWorkflow(null, null, { seamlessLoopDuration: 6, loopPlans: { none: plan } });
        expect(form.videoDuration).toBe(12);
        expect(form.loopDetailsSummary).toContain('extends the 6.00s base loop to 12.0s');
        expect(form.exportLoopDetails.cycleDetails).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: 'Background Flow', detail: expect.stringContaining('Applied 2.00 tiles/s') }),
            expect.objectContaining({ label: 'Procedural Water', duration: 12 }),
        ]));
        Object.assign(form, { durationMode: 'custom', customDuration: 5 });
        expect(form.videoDuration).toBe(12);
        expect(form.exportLoopDetails.cycleDetails).toContainEqual(expect.objectContaining({
            label: 'Background Flow', duration: 4, detail: expect.stringContaining('Applied 2.00 tiles/s'),
        }));
        form.customDuration = 58;
        expect(form.getExportSettings()).toMatchObject({ targetDuration: 58, resolvedDuration: 60, totalFrames: 1800 });
        form.customDuration = null;
        expect(form.canEncode).toBe(false);
    });
    it.each([true, false])('shows the live encoder indicator with preflight set to %s', async isPreflighting => {
        const instance = createSSRApp(ExportVideoDialog, {
            visible: true, isEncoding: true, isPreflighting,
            activeEncoder: { label: 'WebCodecs · Prefer hardware → Prefer software', detail: 'Backend unreported.' },
            exportInfo: { hasWebCodecs: true, modes: { ribbons: { seamlessLoopDuration: 5 } } },
        });
        instance.use(createPinia()).use(PrimeVue);
        const html = await renderToString(instance);
        expect(html).toContain('WebCodecs · Prefer hardware → Prefer software');
        expect(html).toContain('Backend unreported.');
    });

    it('shows the soundtrack length and its fit in the expected video', async () => {
        const instance = createSSRApp(ExportVideoDialog, {
            visible: true,
            initialSettings: { loopCount: 2 },
            exportInfo: { hasWebCodecs: true, modes: { ribbons: { seamlessLoopDuration: 5 } } },
        });
        instance.use(createPinia()).use(PrimeVue);
        instance.provide(VIEWER_AUDIO_KEY, { state: {
            track: { id: 'audio', name: 'Sample track', playback_url: '/track.m4a', duration: 3 },
            duration: 6, loop: false,
        } });
        const html = await renderToString(instance);
        expect(html).toContain('Include soundtrack · Sample track');
        expect(html).toContain('· 6.00s');
        expect(html).toContain('Expected video · 10.00s');
        expect(html).toContain('2 artwork loops of 5.00s each');
        expect(html).toContain('The full soundtrack plays once, followed by 4.00s of silence.');
    });

    it('updates playback implications when video length or playback mode changes', async () => {
        const audioState = {
            track: { id: 'audio', playback_url: '/track.m4a', duration: 6 }, loop: true,
        };
        const { form } = await mountWorkflow(null, audioState);
        expect(form.soundtrackPlaybackDetails).toContain('ends mid-track with 1.00s of soundtrack left');
        form.cycleCount = 2;
        expect(form.soundtrackPlaybackDetails).toContain('plays once in full, then plays the first 4.00s again');
        form.soundtrackLoops = false;
        expect(form.soundtrackPlaybackDetails).toContain('4.00s of silence');
        Object.assign(form, { durationMode: 'custom', customDuration: 8.01 });
        expect(form.soundtrackPlaybackDetails).toContain('4.00s of silence');
        form.customDuration = 6;
        expect(form.soundtrackPlaybackDetails).toContain('ends mid-track with 1.00s of soundtrack left');
        Object.assign(form, { soundtrackLoops: true, customDuration: 18 });
        expect(form.soundtrackPlaybackDetails).toContain('plays 3 times in full, then plays the first 2.00s again');
    });

    it('offers Publish after encoding without inline publication fields', async () => {
        const instance = createSSRApp(ExportVideoDialog, {
            visible: true, encodedFilename: 'loop.mp4', canPublish: true,
            exportInfo: { hasWebCodecs: true, modes: { ribbons: { seamlessLoopDuration: 5 } } },
        });
        instance.use(createPinia()).use(PrimeVue);
        const html = await renderToString(instance);
        expect(html).toContain('Publish');
        expect(html).not.toContain('publish-video-card');
        expect(html).not.toContain('publish-video-name');
        expect(html).not.toContain('publish-video-description');
        expect(html).not.toContain('Publish video publicly');
    });

    it('defaults to MP4 AV1 with hardware, QP and limited colour range', async () => {
        const workflow = await mountWorkflow();
        expect(workflow.form.formatSelection).toBe('mp4-av1');
        expect(workflow.form.formatOptions.find(option => option.value === 'mp4-av1').label).toBe('MP4 (AV1)');
        expect(workflow.form.getExportSettings()).toMatchObject({
            format: 'mp4', videoCodec: 'av1', encodingMethod: 'webcodecs',
            hardwareAcceleration: 'prefer-hardware', bitrateMode: 'quantizer', videoRange: 'limited', videoTransfer: 'srgb', videoMatrix: 'bt709',
        });
    });

    it('keeps WebCodecs for RGB, offers H.264 explicitly, and restores the selected fallback', async () => {
        const workflow = await mountWorkflow();
        workflow.form.matrixSelection = 'rgb';
        await nextTick();
        expect(workflow.form.getExportSettings()).toMatchObject({
            format: 'mp4', videoCodec: 'av1', encodingMethod: 'webcodecs', videoMatrix: 'rgb',
            videoTransfer: 'srgb', videoRange: 'full', yuvConversion: null,
        });
        workflow.form.selectedEncodingMethod = 'ffmpeg';
        workflow.form.videoTransfer = 'bt709';
        await nextTick();
        expect(workflow.form.getExportSettings()).toMatchObject({
            format: 'mp4', videoCodec: 'avc', encodingMethod: 'ffmpeg', videoMatrix: 'rgb',
            videoTransfer: 'bt709', videoRange: 'full', yuvConversion: null,
        });
        workflow.form.handleCancel();
        await nextTick();
        await workflow.reopen();
        expect(workflow.form.matrixSelection).toBe('rgb');
        expect(workflow.form.videoTransfer).toBe('bt709');
        workflow.form.formatSelection = 'mp4-av1';
        await nextTick();
        expect(workflow.form.getExportSettings()).toMatchObject({ videoCodec: 'av1', encodingMethod: 'webcodecs', videoMatrix: 'rgb' });
    });

    it('selects HEVC through WebCodecs and keeps its Main profile controls on reopening', async () => {
        const workflow = await mountWorkflow();
        workflow.form.matrixSelection = 'rgb';
        workflow.form.formatSelection = 'mp4-hevc';
        await nextTick();
        expect(workflow.form.getExportSettings()).toMatchObject({
            format: 'mp4', videoCodec: 'hevc', encodingMethod: 'webcodecs',
            videoRange: 'limited', videoTransfer: 'srgb', videoMatrix: 'bt709',
        });
        expect(workflow.form.colourMatrixOptions.find(option => option.value === 'rgb').disabled).toBe(true);
        expect(workflow.form.encodingMethodOptions.find(option => option.value === 'ffmpeg').disabled).toBe(true);
        workflow.form.handleCancel();
        await nextTick();
        await workflow.reopen();
        expect(workflow.form.formatSelection).toBe('mp4-hevc');
    });

    it.each(['handleCancel', 'handleClose'])('restores encoder choices after %s and reopening', async action => {
        const workflow = await mountWorkflow();
        Object.assign(workflow.form, {
            hardwareAcceleration: 'prefer-software', videoRange: 'full', yuvConversion: 'cpu',
            bitrateMode: 'quantizer', quantizer: 140, fps: 60,
            durationMode: 'custom', customDuration: 12, backgroundInterpolation: 'rife',
        });
        await nextTick();
        const settings = workflow.form.getExportSettings();
        workflow.form[action]();
        await nextTick();
        await workflow.reopen();
        expect(workflow.form.getExportSettings()).toEqual(settings);
    });

    it('restores an H.264 FFmpeg bitrate configuration instead of replacing it with defaults', async () => {
        const workflow = await mountWorkflow();
        Object.assign(workflow.form, {
            formatSelection: 'mp4', selectedEncodingMethod: 'ffmpeg',
            bitrateMode: 'variable', bitrateMbps: 24, encoderPreset: 'slow', cycleCount: 3,
        });
        await nextTick();
        const settings = workflow.form.getExportSettings();
        workflow.form.handleCancel();
        await nextTick();
        await workflow.reopen();
        expect(workflow.form.getExportSettings()).toEqual(settings);
        expect(workflow.form.getExportSettings()).toMatchObject({
            videoCodec: 'avc', encodingMethod: 'ffmpeg', bitrateMode: 'variable', bitrate: 24_000_000, encoderPreset: 'slow',
        });
    });
});
