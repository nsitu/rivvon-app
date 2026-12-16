import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSdrVideoExport } from './sdrVideoExport.js';
import { createSdrEncoderPool } from './sdrEncoderPool.js';
import { restoreCfrMp4Timing, assertSdrMp4 } from './videoColourMetadata.js';

vi.mock('./sdrEncoderPool.js', () => ({ createSdrEncoderPool: vi.fn() }));
vi.mock('./exportColour.js', async importOriginal => ({
    ...await importOriginal(),
    rgbaToBt709I420: (data, _width, _height, target) => { target[0] = data[0]; },
}));
vi.mock('./videoColourMetadata.js', () => ({
    restoreCfrMp4Timing: vi.fn(), assertSdrMp4: vi.fn(() => ({ verified: true })),
}));

let pool, context, nextFrame;
beforeEach(() => {
    vi.clearAllMocks();
    nextFrame = 1;
    context = { getContextAttributes: () => ({ colorSpace: 'srgb' }), fillRect: vi.fn(), drawImage: vi.fn(),
        getImageData: () => ({ data: new Uint8Array([nextFrame++]) }) };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    pool = { workerLimit: 3, workerCount: 3, check: vi.fn(), dispose: vi.fn(),
        mux: vi.fn(async () => new Uint8Array([1, 2, 3])),
        submit: vi.fn(async (readFrames, frames) => {
            const data = readFrames();
            return { frames, first: data[0], last: data[data.length - data.length / frames], bytes: data.length };
        }) };
    createSdrEncoderPool.mockResolvedValue(pool);
});
afterEach(() => vi.unstubAllGlobals());

describe('pooled SDR canvas export', () => {
    it('paints captions before reading pixels for the software encoder', async () => {
        Object.assign(context, { save: vi.fn(), restore: vi.fn() });
        const stripContext = {
            clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
            measureText: (text) => ({ width: text.length * 8 }),
        };
        const strip = { getContext: () => stripContext };
        document.createElement = vi.fn().mockReturnValueOnce(strip).mockReturnValue({ getContext: () => context });
        const read = context.getImageData;
        context.getImageData = vi.fn(() => {
            expect(context.drawImage).toHaveBeenLastCalledWith(strip, expect.any(Number),
                expect.any(Number), expect.any(Number), expect.any(Number));
            return read();
        });
        const writer = await createSdrVideoExport({}, {
            width: 320, height: 240, logoOverlayEnabled: false,
            yuvConversion: 'cpu',
            captionTrack: { cues: [{ start: 0, end: 0.5, text: 'Hello' }], duration: 1, loop: false },
            captionAppearance: { backgroundEnabled: false, fontSizePercent: 150 },
            captionPixelScale: 1.5,
        });
        await writer.add(0);
        expect(stripContext.fillText).toHaveBeenCalledWith('Hello', expect.any(Number), expect.any(Number));
        expect(stripContext.font).toBe('500 36px system-ui, sans-serif');
        expect(stripContext.fillRect).not.toHaveBeenCalled();
        expect(context.getImageData).toHaveBeenCalledOnce();
        context.getImageData.mockImplementation(read);
        stripContext.fillText.mockClear();
        await writer.add(1);
        expect(stripContext.fillText).not.toHaveBeenCalled();
        writer.dispose();
    });

    it('forwards x264 CRF and its speed preset independently of QP or bitrate', async () => {
        const reports = vi.fn();
        const writer = await createSdrVideoExport({}, { width: 2, height: 2, bitrateMode: 'crf', crf: 23.5, encoderPreset: 'fast',
            bitrate: 99_000_000, quantizer: 0, logoOverlayEnabled: false, onColourMetadata: reports });
        expect(createSdrEncoderPool).toHaveBeenCalledWith(expect.objectContaining({ bitrateMode: 'crf', crf: 23.5, quantizer: null, bitrate: null, encoderPreset: 'fast' }));
        await writer.add(); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ bitrateMode: 'crf', crf: 23.5, quantizer: null, encoderPreset: 'fast' });
        expect(reports.mock.calls.at(-1)[0]).not.toHaveProperty('qualityLevel');
    });
    it('drains a measurement without muxing or allocating the final MP4', async () => {
        pool.measure = vi.fn(async () => ({ measurementOnly: true, size: 1234, duration: 1 / 30, frames: 1 }));
        const writer = await createSdrVideoExport({}, { width: 2, height: 2, measurementOnly: true, logoOverlayEnabled: false });
        await writer.add();
        expect(await writer.finalize()).toMatchObject({ measurementOnly: true, size: 1234 });
        expect(pool.mux).not.toHaveBeenCalled();
        expect(pool.submit).toHaveBeenCalledOnce();
        expect(pool.dispose).toHaveBeenCalledOnce();
    });
    it('forwards an explicit QP through the pool and into the final report', async () => {
        const reports = vi.fn();
        const writer = await createSdrVideoExport({}, { width: 2, height: 2, bitrateMode: 'quantizer', quantizer: 19,
            logoOverlayEnabled: false, onColourMetadata: reports });
        expect(createSdrEncoderPool).toHaveBeenCalledWith(expect.objectContaining({ bitrateMode: 'quantizer', quantizer: 19, bitrate: null }));
        await writer.add(); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ bitrateMode: 'quantizer', quantizer: 19, targetBitrate: null });
    });
    it('submits full and partial batches, drains before verification, and reports worker counts', async () => {
        const onColourMetadata = vi.fn(), onStatus = vi.fn();
        const writer = await createSdrVideoExport({}, { width: 2048, height: 2048, fps: 30,
            totalFrames: 12, onColourMetadata, onStatus, logoOverlayEnabled: false });
        expect(createSdrEncoderPool).toHaveBeenCalledWith(expect.objectContaining({ workerLimit: 3, onStatus }));
        for (let n = 0; n < 12; n++) await writer.add();
        expect(pool.submit).toHaveBeenCalledTimes(2);
        const blob = await writer.finalize();
        expect(await blob.arrayBuffer()).toEqual(new Uint8Array([1, 2, 3]).buffer);
        const batches = await Promise.all(pool.submit.mock.results.map(result => result.value));
        expect(batches.map(({ frames, first, last }) => ({ frames, first, last }))).toEqual([
            { frames: 5, first: 1, last: 5 }, { frames: 5, first: 6, last: 10 }, { frames: 2, first: 11, last: 12 },
        ]);
        expect(batches.every(batch => batch.bytes <= 32 * 1024 * 1024)).toBe(true);
        expect(pool.mux).toHaveBeenCalledOnce();
        expect(restoreCfrMp4Timing).toHaveBeenCalledWith(expect.any(Uint8Array), { fps: 30, frames: 12 });
        expect(assertSdrMp4).toHaveBeenCalledWith(expect.any(Uint8Array), expect.objectContaining({ width: 2048, height: 2048, fps: 30, frames: 12 }));
        expect(onColourMetadata.mock.calls.at(-1)[0]).toMatchObject({ phase: 'complete', workerCount: 3, workerLimit: 3,
            output: { bytes: 3, duration: 0.4, averageBitrate: 60 } });
        expect(pool.dispose).toHaveBeenCalledOnce();
    });

    it('limits short exports to one worker and rejects empty exports', async () => {
        const writer = await createSdrVideoExport({}, { width: 2, height: 2, totalFrames: 1, logoOverlayEnabled: false });
        expect(createSdrEncoderPool).toHaveBeenCalledWith(expect.objectContaining({ workerLimit: 1 }));
        await expect(writer.finalize()).rejects.toThrow('empty video');
        expect(pool.mux).not.toHaveBeenCalled();
        expect(pool.dispose).toHaveBeenCalledOnce();
    });

    it('stops the pool on cancellation and refuses further frames', async () => {
        const controller = new AbortController();
        const writer = await createSdrVideoExport({}, { width: 2, height: 2, totalFrames: 1,
            signal: controller.signal, logoOverlayEnabled: false });
        controller.abort();
        await expect(writer.add()).rejects.toMatchObject({ name: 'AbortError' });
        await expect(writer.finalize()).rejects.toMatchObject({ name: 'AbortError' });
        expect(pool.submit).not.toHaveBeenCalled();
        expect(pool.dispose).toHaveBeenCalledOnce();
    });
});
