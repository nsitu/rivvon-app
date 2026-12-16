import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvasVideoExport } from './canvasVideoExport.js';
import { createSdrVideoExport } from './sdrVideoExport.js';
import { inspectMp4Colour } from './videoColourMetadata.js';
import { repairMissingSpsColour } from './repairWebCodecsColour.js';
import { createGpuYuvConversion } from './gpuYuvConversion.js';
import { getSdrBitrate } from './exportColour.js';

const mocks = vi.hoisted(() => ({ outputs: [], sources: [], samples: [], overlay: vi.fn(), canEncodeVideo: vi.fn() }));
vi.mock('./sdrVideoExport.js', () => ({ createSdrVideoExport: vi.fn().mockResolvedValue({ software: true }) }));
vi.mock('./videoColourMetadata.js', () => ({ inspectMp4Colour: vi.fn() }));
vi.mock('./repairWebCodecsColour.js', () => ({ repairMissingSpsColour: vi.fn() }));
vi.mock('./gpuYuvConversion.js', () => ({ createGpuYuvConversion: vi.fn() }));
vi.mock('./exportLogoOverlay.js', () => ({ drawExportLogoOverlay: mocks.overlay, loadExportLogoAsset: async () => ({ image: {}, aspectRatio: 1 }) }));
vi.mock('mediabunny', () => ({
    Output: class {
        constructor(options) { this.options = options; this.target = { buffer: new ArrayBuffer(8) }; mocks.outputs.push(this); }
        start = vi.fn(); cancel = vi.fn(); finalize = vi.fn(); addVideoTrack = vi.fn(); addAudioTrack = vi.fn();
    },
    CanvasSource: class {
        constructor(canvas, config) { this.canvas = canvas; this.config = config; mocks.sources.push(this); }
        add = vi.fn();
        close = vi.fn();
    },
    canEncodeAudio: async () => true,
    canEncodeVideo: mocks.canEncodeVideo,
    AudioBufferSource: class {
        constructor(config) { this.config = config; }
        add = vi.fn().mockResolvedValue(undefined);
        close = vi.fn();
    },
    VideoSampleSource: class {
        constructor(config) { this.config = config; mocks.sources.push(this); }
        add = vi.fn();
    },
    VideoSample: class {
        constructor(frame) { this.frame = frame; mocks.samples.push(this); }
        close = vi.fn();
    },
    Mp4OutputFormat: class { constructor(options) { this.options = options; } }, WebMOutputFormat: class {}, BufferTarget: class {}, NullTarget: class {},
    Quality: class { constructor(options) { this.options = options; } },
    QUALITY_VERY_LOW: 'very-low', QUALITY_LOW: 'low', QUALITY_MEDIUM: 'medium', QUALITY_HIGH: 'high', QUALITY_VERY_HIGH: 'very-high',
}));
let frameClose;
beforeEach(() => {
    mocks.canEncodeVideo.mockResolvedValue(true);
    vi.clearAllMocks(); mocks.outputs.length = 0; mocks.sources.length = 0; mocks.samples.length = 0;
    createGpuYuvConversion.mockImplementation(() => { throw new Error('WebGL2 unavailable'); });
    frameClose = vi.fn();
    vi.stubGlobal('VideoEncoder', class {});
    vi.stubGlobal('VideoFrame', class {
        format = 'RGBA'; colorSpace = { toJSON: () => ({ primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'rgb', fullRange: true }) };
        constructor(data, config) {
            this.data = data;
            this.config = config;
            if (config.format) { this.format = config.format; this.colorSpace = { toJSON: () => config.colorSpace }; }
        }
        close = frameClose;
    });
    inspectMp4Colour.mockReturnValue({ container: [{ primaries: 1, transfer: 13, matrix: 1, fullRange: true }], sps: [] });
    repairMissingSpsColour.mockImplementation(async data => ({ data, repair: { status: 'not-needed' } }));
});
afterEach(() => vi.unstubAllGlobals());
const options = { width: 320, height: 240, fps: 30, format: 'mp4', encodingMethod: 'webcodecs' };
describe('encoder selection and final reports', () => {
    it.each([['mp4', 'aac'], ['webm', 'opus']])('muxes the soundtrack with %s video', async (format, codec) => {
        const soundtrack = { sampleRate: 48_000, numberOfChannels: 2 };
        const writer = await createCanvasVideoExport({}, { ...options, format, soundtrack });
        const output = mocks.outputs[0];
        const [source] = output.addAudioTrack.mock.calls[0];
        expect(source.config.codec).toBe(codec);
        expect(source.add).toHaveBeenCalledWith(soundtrack);
        await writer.add(0, 1 / 30);
        const blob = await writer.finalize();
        expect(source.close).toHaveBeenCalledOnce();
        expect(blob.type).toBe(`video/${format}`);
    });

    it('encodes a branded WebGL frame directly in Auto range', async () => {
        const canvas = {};
        const document = { createElement: vi.fn() };
        const reports = vi.fn();
        vi.stubGlobal('document', document);
        const writer = await createCanvasVideoExport(canvas, {
            ...options, logoOverlayEnabled: true, logoOverlayRendered: true, onColourMetadata: reports,
        });
        await writer.add(0, 1 / 30);
        expect(mocks.sources[0].canvas).toBe(canvas);
        expect(document.createElement).not.toHaveBeenCalled();
        expect(mocks.overlay).not.toHaveBeenCalled();
        expect(reports).toHaveBeenCalledWith(expect.objectContaining({ logo: true }));
        await writer.dispose();
    });

    it('composites anchored captions before encoding and restarts them with the soundtrack', async () => {
        const context = { clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn() };
        const stripContext = {
            clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
            letterSpacing: '0px',
            measureText: (text) => ({ width: text.length * (8 + parseFloat(stripContext.letterSpacing)) }),
        };
        const strip = { getContext: () => stripContext };
        const compositor = { getContext: () => context };
        const loadFont = vi.fn().mockResolvedValue([]);
        const link = new EventTarget();
        const createCanvas = vi.fn().mockReturnValueOnce(strip).mockReturnValue(compositor);
        vi.stubGlobal('document', {
            createElement: tag => tag === 'link' ? link : createCanvas(),
            head: { append: stylesheet => {
                expect(loadFont).not.toHaveBeenCalled();
                stylesheet.dispatchEvent(new Event('load'));
            } },
            fonts: { load: loadFont },
        });
        const writer = await createCanvasVideoExport({}, {
            ...options,
            captionTrack: { cues: [{ start: 0, end: 0.5, text: 'Hello', letterTimings: [[1, 0.08], [2, 0.2], [3, 0.3], [4, 0.42]] },
                { start: 0.5, end: 1, text: 'world', letterTimings: [[1, 0.6], [2, 0.7], [3, 0.8], [4, 0.9]] }],
                duration: 2, loop: true },
            captionAppearance: { font: 'Fira Code', textColor: '#ffeeaa', backgroundEnabled: true, backgroundColor: '#112233',
                lineHeight: 2, letterSpacing: 0.25 },
        });
        const source = mocks.sources[0];
        expect(source.canvas).toBe(compositor);
        expect(new URL(link.href).searchParams.get('family')).toBe('Fira Code:wght@500');
        expect(loadFont).toHaveBeenCalledWith('500 16px "Fira Code", monospace', ' •Helowrd');
        stripContext.fillRect.mockImplementation(() => expect(stripContext.fillStyle).toBe('#112233'));
        source.add.mockImplementationOnce(() => expect(context.drawImage).toHaveBeenLastCalledWith(
            strip, expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)));
        await writer.add(0, 1 / 30);
        const [initial, landing] = stripContext.fillText.mock.calls.at(-1);
        expect(initial).toBe('H');
        expect(stripContext.letterSpacing).toBe('4px');
        expect(strip.height).toBe(44);
        expect(stripContext.fillStyle).toBe('#ffeeaa');
        await writer.add(0.12, 1 / 30);
        const [prefix, prefixCenter] = stripContext.fillText.mock.calls.at(-1);
        expect(prefix).toBe('He');
        expect(landing - prefixCenter).toBeCloseTo(6);
        await writer.add(0.45, 1 / 30);
        expect(stripContext.fillText.mock.calls.at(-1)[1]).toBeLessThan(landing);

        await writer.add(0.5, 1 / 30);
        const [first, second] = stripContext.fillText.mock.calls.slice(-2);
        expect(first[0]).toBe('Hello');
        expect(second[0]).toBe('w');
        expect(second[1]).toBeCloseTo(landing);
        expect(stripContext.fillRect.mock.calls.at(-1)[2]).toBeGreaterThan(stripContext.fillRect.mock.calls[0][2]);

        await writer.add(1.7, 1 / 30);
        expect(context.globalAlpha).toBeGreaterThan(0);
        expect(context.globalAlpha).toBeLessThan(1);
        stripContext.fillText.mockClear();
        await writer.add(1.96, 1 / 30);
        expect(stripContext.fillText).not.toHaveBeenCalled();
        await writer.add(2, 1 / 30);
        expect(stripContext.fillText).toHaveBeenCalledExactlyOnceWith('H', landing, expect.any(Number));
        await writer.dispose();
    });

    it.each(['ffmpeg', 'webcodecs'])('starts preflight timing after %s initialization', async encodingMethod => {
        const ready = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, encodingMethod, onEncodingReady: ready });
        expect(ready).toHaveBeenCalledOnce();
        if (encodingMethod === 'webcodecs') expect(mocks.outputs[0].start).toHaveBeenCalledOnce();
        else expect(createSdrVideoExport).toHaveBeenCalledOnce();
        await writer.dispose?.();
    });
    it.each(['quantizer', 'variable'])('lets Mediabunny choose Basic %s mode and reports the selected controls', async selectedMode => {
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, bitrateMode: 'basic', quality: 'medium',
            bitrate: 99_000_000, quantizer: 0, onColourMetadata: reports });
        const config = mocks.sources[0].config;
        expect(config.quality.options).toBe('medium');
        config.onEncoderConfig({ bitrateMode: selectedMode, ...(selectedMode === 'variable' ? { bitrate: 6_000_000 } : {}) });
        await writer.add(0, 1 / 30); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ requestedRateControl: 'basic', qualityLevel: 'medium',
            bitrateMode: selectedMode, quantizer: selectedMode === 'quantizer' ? 29 : null,
            targetBitrate: selectedMode === 'variable' ? 6_000_000 : null });
    });
    it('measures encoded packet bytes without retaining a file or running file metadata repair', async () => {
        const writer = await createCanvasVideoExport({}, { ...options, measurementOnly: true, bitrateMode: 'quantizer', quantizer: 24 });
        expect(mocks.outputs[0].options.target.constructor.name).toBe('NullTarget');
        expect(mocks.outputs[0].options.format.options).toEqual({ fastStart: false });
        await writer.add(0, 1 / 30);
        await writer.add(1 / 30, 1 / 30);
        mocks.sources[0].config.onEncodedPacket({ data: new Uint8Array(1000) });
        mocks.sources[0].config.onEncodedPacket({ data: new Uint8Array(500) });
        expect(await writer.finalize()).toEqual({ measurementOnly: true, size: 1500, duration: 2 / 30, frames: 2 });
        expect(inspectMp4Colour).not.toHaveBeenCalled();
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
    });
    it('exports AV1 in MP4 using explicit limited I420, preserving native bytes without H.264 repair', async () => {
        yuvContext(); const reports = vi.fn();
        const colour = { primaries: 1, transfer: 1, matrix: 1, fullRange: false };
        inspectMp4Colour.mockReturnValue({ container: [colour], sps: [], sampleEntries: ['av01'] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoCodec: 'av1',
            encodingMethod: 'ffmpeg', videoRange: 'limited', repairSpsColour: true, onColourMetadata: reports });
        expect(createSdrVideoExport).not.toHaveBeenCalled();
        expect(mocks.sources[0].config.codec).toBe('av1');
        await writer.add(0, 1 / 30);
        const packet = Uint8Array.from('12000a0d00000002afff9b5f2202020208320d1000a800000240000003d2c6e4'.match(/../g), h => parseInt(h, 16));
        mocks.sources[0].config.onEncodedPacket({ data: packet });
        const blob = await writer.finalize();
        expect(blob.type).toBe('video/mp4');
        expect(await blob.arrayBuffer()).toEqual(mocks.outputs[0].target.buffer);
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ videoCodec: 'av1', encodingMethod: 'webcodecs',
            sequenceHeaders: [{ fullRange: false, primaries: 1, transfer: 1, matrix: 1 }], verification: { matchesRequestedColour: true } });
        expect(reports.mock.calls.at(-1)[0]).not.toHaveProperty('spsRepair');
    });
    it('rejects malformed AV1 encoded OBUs', async () => {
        yuvContext();
        inspectMp4Colour.mockReturnValue({ container: [{ primaries: 1, transfer: 1, matrix: 1, fullRange: false }], sps: [] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoCodec: 'av1', videoRange: 'limited' });
        await writer.add(0, 1 / 30);
        mocks.sources[0].config.onEncodedPacket({ data: Uint8Array.from([0x0a, 0x01, 0]) });
        await expect(writer.finalize()).rejects.toThrow('requested BT.709 limited-range');
    });
    it('rejects an AV1 full-range bitstream returned for limited-range input', async () => {
        yuvContext();
        inspectMp4Colour.mockReturnValue({ container: [{ primaries: 1, transfer: 1, matrix: 1, fullRange: false }], sps: [] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoCodec: 'av1', videoRange: 'limited' });
        await writer.add(0, 1 / 30);
        const packet = Uint8Array.from('12000a0d00000002afff9b5f2204040308320d1000a80000024000002c2f9880'.match(/../g), h => parseInt(h, 16));
        mocks.sources[0].config.onEncodedPacket({ data: packet });
        await expect(writer.finalize()).rejects.toThrow('requested BT.709 limited-range');
    });
    it('measures the completed output across submitted frame timestamps, including a nonzero start', async () => {
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, onColourMetadata: reports });
        await writer.add(4, 0.5); await writer.add(4.5, 0.5);
        await writer.finalize();
        expect(reports.mock.calls.at(-1)[0].output).toEqual({ bytes: 8, duration: 1, averageBitrate: 64 });
    });
    it.each(['variable', 'constant'])('sends the exact selected %s bitrate to Mediabunny', async bitrateMode => {
        const writer = await createCanvasVideoExport({}, { ...options, bitrateMode, bitrate: 14_000_000 });
        expect(mocks.sources[0].config.quality.options).toEqual({ bitrate: 14_000_000, bitrateMode });
        await writer.dispose();
    });
    it('sends the explicit quantizer alone and reports it as QP, including zero', async () => {
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, bitrateMode: 'quantizer', quantizer: 0,
            bitrate: 14_000_000, onColourMetadata: reports });
        expect(mocks.sources[0].config.quality.options).toEqual({ quantizer: 0 });
        await writer.add(0, 1 / 30); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ bitrateMode: 'quantizer', quantizer: 0, targetBitrate: null });
    });
    it.each(['mp4', 'webm'])('uses an explicit resolution-aware bitrate rather than fixed quantizer quality for %s', async format => {
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, width: 2160, height: 2160,
            format, quality: 'very-high', hardwareAcceleration: 'prefer-hardware', onColourMetadata: reports });
        const targetBitrate = getSdrBitrate(2160, 2160, 'very-high');
        expect(mocks.sources[0].config.quality.options).toEqual({ bitrate: targetBitrate, bitrateMode: 'variable' });
        expect(mocks.sources[0].config.bitrate).toBeUndefined();
        expect(mocks.outputs[0].addVideoTrack).toHaveBeenCalledWith(mocks.sources[0], { frameRate: 30 });
        await writer.add(0, 1 / 30); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ targetBitrate, bitrateMode: 'variable' });
    });
    it('encodes shader-produced I420 and releases the GPU converter after finalization', async () => {
        const context = yuvContext(), reports = vi.fn();
        context.getImageData = vi.fn(() => { throw new Error('RGBA readback should not run'); });
        const gpu = { readbackBytesPerFrame: 8, convert: vi.fn((_canvas, target) => target.set([235,235,16,16,128,128])), dispose: vi.fn() };
        createGpuYuvConversion.mockReturnValue(gpu);
        const colour = { primaries: 1, transfer: 1, matrix: 1, fullRange: false };
        inspectMp4Colour.mockReturnValue({ container: [colour], sps: [{ ...colour, chromaFormat: 1, bitDepthLuma: 8, bitDepthChroma: 8 }] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited', onColourMetadata: reports });
        await writer.add(0, 1 / 30); await writer.finalize(); await writer.dispose();
        expect([...mocks.samples[0].frame.data]).toEqual([235,235,16,16,128,128]);
        expect(context.getImageData).not.toHaveBeenCalled();
        expect(gpu.dispose).toHaveBeenCalledOnce();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ yuvConversion: { requestedMethod: 'gpu', method: 'gpu' }, verification: { matchesRequestedColour: true } });
    });
    function yuvContext() {
        const rgba = Uint8ClampedArray.from([255,255,255,255, 255,255,255,255, 0,0,0,255, 0,0,0,255]);
        const context = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(),
            getContextAttributes: () => ({ colorSpace: 'srgb' }), getImageData: () => ({ data: rgba }) };
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
        return context;
    }
    it('preserves RGB planes and verifies AV1 High Profile when hardware falls back to browser software', async () => {
        const isConfigSupported = vi.fn(async config => ({ supported: config.hardwareAcceleration === 'prefer-software' }));
        vi.stubGlobal('VideoEncoder', { isConfigSupported });
        const context = yuvContext();
        context.getImageData = () => ({ data: new Uint8Array([1,2,3,255, 4,5,6,255, 7,8,9,255, 10,11,12,255]) });
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
        inspectMp4Colour.mockReturnValue({ container: [{ primaries: 1, transfer: 13, matrix: 0, fullRange: true }] });
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoCodec: 'av1',
            videoMatrix: 'rgb', videoTransfer: 'srgb', hardwareAcceleration: 'prefer-hardware', onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        const [{ frame }] = mocks.samples;
        expect([...frame.data]).toEqual([2,5,8,11, 3,6,9,12, 1,4,7,10]);
        expect(frame.config).toMatchObject({ format: 'I444', colorSpace: { matrix: 'rgb', fullRange: true } });
        const [{ config }] = mocks.sources;
        expect(config).toMatchObject({ fullCodecString: 'av01.1.31M.08.0.000.01.13.00.1', hardwareAcceleration: 'prefer-software' });
        expect(isConfigSupported.mock.calls.map(([probe]) => probe.hardwareAcceleration)).toEqual(['prefer-hardware', 'prefer-software']);
        config.onEncodedPacket({ data: Uint8Array.from('12000a0c20000002a7ff0069010d00203216104a00082082100020b29405c2601571726eaf0b9818'.match(/../g), x => parseInt(x, 16)) });
        await writer.finalize();
        expect(reports.mock.calls[0][0]).toMatchObject({
            phase: 'encoding',
            encoderSupportChecks: [
                { hardwareAcceleration: 'prefer-hardware', supported: false },
                { hardwareAcceleration: 'prefer-software', supported: true },
            ],
        });
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ requestedHardwareAcceleration: 'prefer-hardware',
            verification: { matchesRequestedColour: true } });
    });

    it('checks HEVC Main output during a limited sRGB preflight', async () => {
        vi.stubGlobal('document', { createElement: () => ({ getContext: () => yuvContext() }) });
        inspectMp4Colour.mockReturnValue({
            container: [{ primaries: 1, transfer: 13, matrix: 1, fullRange: false }],
            hevcConfigs: [{ profile: 1, chromaFormat: 1, bitDepthLuma: 8, bitDepthChroma: 8 }],
        });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoCodec: 'hevc',
            videoRange: 'limited', videoTransfer: 'srgb', measurementOnly: true });
        expect(mocks.canEncodeVideo).toHaveBeenCalledWith('hevc', expect.objectContaining({ width: 2, height: 2 }));
        expect(mocks.sources[0].config.codec).toBe('hevc');
        await writer.add(0, 1 / 30);
        mocks.sources[0].config.onEncodedPacket({ data: new Uint8Array(12) });
        await expect(writer.finalize()).resolves.toMatchObject({ measurementOnly: true, size: 12, frames: 1 });
        expect(inspectMp4Colour).toHaveBeenCalled();
    });

    it('reports unavailable HEVC support before allocating export resources', async () => {
        mocks.canEncodeVideo.mockResolvedValue(false);
        await expect(createCanvasVideoExport({}, { ...options, videoCodec: 'hevc' })).rejects.toThrow('cannot encode H.265/HEVC');
        expect(mocks.outputs).toHaveLength(0);
    });

    it('offers the explicit WASM fallback if no browser encoder can use AV1 RGB', async () => {
        vi.stubGlobal('VideoEncoder', { isConfigSupported: async () => ({ supported: false }) });
        await expect(createCanvasVideoExport({}, { ...options, videoCodec: 'av1', videoMatrix: 'rgb' }))
            .rejects.toThrow('Choose FFmpeg WASM');
        expect(createSdrVideoExport).not.toHaveBeenCalled();
    });

    it.each(['limited', 'full'])('encodes real %s I420 pixels and keeps the hardware preference', async videoRange => {
        const context = yuvContext(), reports = vi.fn(), fullRange = videoRange === 'full';
        const colour = { primaries: 1, transfer: 1, matrix: 1, fullRange };
        inspectMp4Colour.mockReturnValue({ container: [colour], sps: [{ ...colour, chromaFormat: 1, bitDepthLuma: 8, bitDepthChroma: 8 }] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange, hardwareAcceleration: 'prefer-hardware', onColourMetadata: reports });
        await writer.add(0.5, 1 / 30); await writer.finalize();
        const sample = mocks.samples[0];
        expect([...sample.frame.data]).toEqual(fullRange ? [255,255,0,0,128,128] : [235,235,16,16,128,128]);
        expect(sample.frame.config).toMatchObject({ format: 'I420', timestamp: 500000, duration: 33333, colorSpace: { fullRange, transfer: 'bt709' } });
        expect(mocks.sources[0].config.hardwareAcceleration).toBe('prefer-hardware');
        expect(context.fillRect).toHaveBeenCalledBefore(context.drawImage);
        expect(sample.close).toHaveBeenCalledOnce(); expect(frameClose).toHaveBeenCalledOnce();
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ videoRange, explicitYuv: true, verification: { matchesRequestedColour: true } });
    });
    it('rejects a backend that returns a different range without marking export complete', async () => {
        yuvContext(); const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited', onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        await expect(writer.finalize()).rejects.toThrow('requested BT.709 limited-range');
        expect(reports.mock.calls.some(([report]) => report.phase === 'complete')).toBe(false);
    });
    it.each([null, 2])('downloads limited-range output with unspecified SPS colour (%s), without loading repair', async missing => {
        yuvContext(); const reports = vi.fn();
        const colour = { primaries: 1, transfer: 1, matrix: 1, fullRange: false };
        inspectMp4Colour.mockReturnValue({ container: [colour], sps: [{
            primaries: missing, transfer: missing, matrix: missing, fullRange: null,
            chromaFormat: 1, bitDepthLuma: 8, bitDepthChroma: 8,
        }] });
        repairMissingSpsColour.mockRejectedValue(new RangeError('Array buffer allocation failed'));
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited', onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        const blob = await writer.finalize();
        expect(await blob.arrayBuffer()).toEqual(mocks.outputs[0].target.buffer);
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
        const report = reports.mock.calls.at(-1)[0];
        expect(report).toMatchObject({ phase: 'complete', spsRepair: { status: 'not-requested' },
            verification: { matchesRequestedColour: false, conflictsWithRequestedColour: false, containerAndBitstream: 'incomplete' } });
        expect(report.verification.warnings.join()).toContain('player interpretation may vary');
    });
    it('retains strict full-range verification when SPS declarations are missing', async () => {
        yuvContext();
        inspectMp4Colour.mockReturnValue({ container: [{ primaries: 1, transfer: 1, matrix: 1, fullRange: true }], sps: [] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'full' });
        await writer.add(0, 1 / 30);
        await expect(writer.finalize()).rejects.toThrow('requested BT.709 full-range');
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
    });
    it('rejects known encoder range conflicts even when file metadata is incomplete', async () => {
        yuvContext();
        inspectMp4Colour.mockReturnValue({ container: [], sps: [] });
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited' });
        await writer.add(0, 1 / 30);
        mocks.sources[0].config.onEncodedPacket(null, { decoderConfig: { colorSpace: { fullRange: true } } });
        await expect(writer.finalize()).rejects.toThrow('requested BT.709 limited-range');
    });
    it('closes raw frames and samples if the native encoder rejects them', async () => {
        yuvContext();
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited' });
        mocks.sources[0].add.mockRejectedValue(new Error('unsupported input'));
        await expect(writer.add(0, 1 / 30)).rejects.toThrow('unsupported input');
        expect(mocks.samples[0].close).toHaveBeenCalledOnce(); expect(frameClose).toHaveBeenCalledOnce();
        await writer.dispose(); expect(mocks.outputs[0].cancel).toHaveBeenCalledOnce();
    });
    it('requires even dimensions for explicit YUV and rejects unknown ranges', async () => {
        await expect(createCanvasVideoExport({}, { ...options, width: 321, videoRange: 'limited' })).rejects.toThrow('even');
        await expect(createCanvasVideoExport({}, { ...options, videoRange: 'wrong' })).rejects.toThrow('Unknown video colour range');
    });
    it('composites the logo before reading and converting YUV pixels, and supports cancellation', async () => {
        const context = yuvContext(), controller = new AbortController();
        const writer = await createCanvasVideoExport({}, { ...options, width: 2, height: 2, videoRange: 'limited', logoOverlayEnabled: true, signal: controller.signal });
        await writer.add(0, 1 / 30);
        expect(context.drawImage).toHaveBeenCalledBefore(mocks.overlay);
        controller.abort(); await writer.dispose();
        await expect(writer.add(1 / 30, 1 / 30)).rejects.toMatchObject({ name: 'AbortError' });
        expect(mocks.outputs[0].cancel).toHaveBeenCalledOnce();
    });
    it('keeps deterministic software encoding as the MP4 default', async () => {
        const canvas = {};
        await createCanvasVideoExport(canvas, { format: 'mp4' });
        expect(createSdrVideoExport).toHaveBeenCalledWith(canvas, { format: 'mp4' });
        expect(mocks.sources).toHaveLength(0);
    });
    it('restores AVC CanvasSource, captures input/first useful output, and reports missing SPS', async () => {
        const canvas = {}, reports = vi.fn();
        const writer = await createCanvasVideoExport(canvas, { ...options, hardwareAcceleration: 'prefer-hardware', onColourMetadata: reports });
        const source = mocks.sources[0];
        expect(source.canvas).toBe(canvas);
        expect(source.config).toMatchObject({ codec: 'avc', hardwareAcceleration: 'prefer-hardware' });
        await writer.add(0, 1 / 30);
        source.config.onEncoderConfig({ codec: 'avc1.640028', hardwareAcceleration: 'prefer-hardware' });
        source.config.onEncodedPacket(null, { decoderConfig: { codec: 'avc1.640028' } });
        const colour = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true };
        source.config.onEncodedPacket(null, { decoderConfig: { codec: 'avc1.640028', colorSpace: colour } });
        source.config.onEncodedPacket(null, { decoderConfig: { colorSpace: { ...colour, fullRange: false } } });
        const blob = await writer.finalize(); await writer.dispose();
        expect(blob.type).toBe('video/mp4');
        expect(reports.mock.calls.at(-1)[0]).toMatchObject({ phase: 'complete', encodingMethod: 'webcodecs',
            videoFrame: { format: 'RGBA' }, decoderConfig: { colorSpace: colour }, verification: { matchesSdrTarget: false } });
        expect(frameClose).toHaveBeenCalledOnce();
        expect(mocks.outputs[0].cancel).not.toHaveBeenCalled();
    });
    it('reports inspection failure while allowing the explicitly chosen native file', async () => {
        inspectMp4Colour.mockImplementation(() => { throw new Error('malformed colour'); });
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, onColourMetadata: reports });
        await writer.add(0, 1 / 30); await writer.finalize();
        expect(reports.mock.calls.at(-1)[0].verification.warnings.join()).toContain('malformed colour');
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
    });
    it('retains WebM and reports that its bitstream is uninspected', async () => {
        const reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, format: 'webm', encodingMethod: 'ffmpeg', onColourMetadata: reports });
        expect(mocks.sources[0].config.codec).toBe('vp9');
        await writer.add(0, 1 / 30);
        expect((await writer.finalize()).type).toBe('video/webm');
        expect(inspectMp4Colour).not.toHaveBeenCalled();
        expect(repairMissingSpsColour).not.toHaveBeenCalled();
        expect(reports.mock.calls.at(-1)[0].verification.warnings.join()).toContain('not independently inspected');
    });
    it('returns repaired bytes, preserves an exact original comparison copy, and reports the repair', async () => {
        const repaired = Uint8Array.from([1,2,3]), before = vi.fn(), reports = vi.fn();
        repairMissingSpsColour.mockResolvedValue({ data: repaired, repair: { status: 'added', sampleConversion: false } });
        const writer = await createCanvasVideoExport({}, { ...options, repairSpsColour: true, onBeforeSpsRepair: before, onColourMetadata: reports });
        await writer.add(0, 1 / 30); const blob = await writer.finalize();
        expect(new Uint8Array(await blob.arrayBuffer())).toEqual(repaired);
        expect((await before.mock.calls[0][0].arrayBuffer()).byteLength).toBe(8);
        expect(repairMissingSpsColour).toHaveBeenCalledWith(expect.any(Uint8Array), expect.objectContaining({ decoderColourSpaces: [] }));
        expect(reports.mock.calls.at(-1)[0].spsRepair).toMatchObject({ status: 'added', sampleConversion: false });
    });
    it('fails export if an attempted repair fails verification', async () => {
        repairMissingSpsColour.mockRejectedValue(new Error('Timing changed'));
        const reports = vi.fn(), writer = await createCanvasVideoExport({}, { ...options, repairSpsColour: true, onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        await expect(writer.finalize()).rejects.toThrow('Timing changed');
        expect(reports.mock.calls.some(([report]) => report.phase === 'complete')).toBe(false);
    });
    it('reuses the repaired worker Blob for the download', async () => {
        const data = new Uint8Array([1, 2, 3]), blob = new Blob([data], { type: 'video/mp4' });
        repairMissingSpsColour.mockResolvedValue({ data, blob, repair: { status: 'added' } });
        const writer = await createCanvasVideoExport({}, { ...options, repairSpsColour: true });
        await writer.add(0, 1 / 30);
        expect(await writer.finalize()).toBe(blob);
    });
    it.each(['signal', 'dispose'])('cancels the repair stage through %s without returning a completed export', async method => {
        const controller = new AbortController(), reports = vi.fn();
        let started;
        const executing = new Promise(resolve => { started = resolve; });
        repairMissingSpsColour.mockImplementation((_data, { signal }) => new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true });
            started();
        }));
        const writer = await createCanvasVideoExport({}, { ...options, repairSpsColour: true, signal: controller.signal, onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        const rejected = expect(writer.finalize()).rejects.toMatchObject({ name: 'AbortError' });
        await executing;
        if (method === 'signal') controller.abort(); else await writer.dispose();
        await rejected;
        expect(mocks.outputs[0].cancel).not.toHaveBeenCalled();
        expect(reports.mock.calls.some(([report]) => report.phase === 'complete')).toBe(false);
    });
    it('preserves the native logo compositor and cancellation cleanup', async () => {
        const context = { clearRect: vi.fn(), drawImage: vi.fn() }, overlay = { getContext: () => context };
        vi.stubGlobal('document', { createElement: () => overlay });
        const controller = new AbortController(), reports = vi.fn();
        const writer = await createCanvasVideoExport({}, { ...options, logoOverlayEnabled: true, signal: controller.signal, onColourMetadata: reports });
        await writer.add(0, 1 / 30);
        expect(mocks.overlay).toHaveBeenCalledOnce(); expect(mocks.sources[0].canvas).toBe(overlay);
        controller.abort(); await writer.dispose();
        await expect(writer.add(1 / 30, 1 / 30)).rejects.toMatchObject({ name: 'AbortError' });
        expect(mocks.outputs[0].cancel).toHaveBeenCalledOnce();
        expect(reports.mock.calls.some(([report]) => report.phase === 'complete')).toBe(false);
    });
});
