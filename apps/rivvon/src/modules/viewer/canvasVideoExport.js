import { createSdrVideoExport } from './sdrVideoExport.js';
import { drawExportLogoOverlay, loadExportLogoAsset } from './exportLogoOverlay.js';
import { collectExportEnvironment, completeExportColourReport } from './exportColourReport.js';
import { inspectMp4Colour } from './videoColourMetadata.js';
import { getExportColourTarget, rgbaToIdentityI444, SDR_VIDEO_COLOUR, validateSdrDimensions } from './exportColour.js';
import { getBasicVideoQuality, getVideoCodecLabel, resolveVideoRateControl } from './videoRateControl.js';
import { createExportYuvConversion } from './exportYuvConversion.js';
import { createExportBlob } from './exportBlob.js';
import { inspectAv1ColourObus } from './av1ColourMetadata.js';
import { EXPORT_AUDIO_BITRATE } from './videoExportAudio.js';
import { createExportCaptionPainter } from './exportAudioCaptions.js';

// Shared encoder choice and diagnostics for all three public video entry points.
export async function createCanvasVideoExport(canvas, options) {
    const writer = await createCanvasVideoEncoder(canvas, options);
    options.onEncodingReady?.();
    return writer;
}

const rgbFallback = 'Choose FFmpeg WASM to export this colour setting as H.264 RGB 4:4:4.';

async function getRgbEncoderPreference(config) {
    const alternate = config.hardwareAcceleration === 'prefer-software' ? 'no-preference' : 'prefer-software';
    const attempts = [];
    for (const hardwareAcceleration of [config.hardwareAcceleration, alternate]) {
        try {
            const { supported } = await VideoEncoder.isConfigSupported({ ...config, hardwareAcceleration });
            attempts.push({ hardwareAcceleration, supported });
            if (supported) return { hardwareAcceleration, attempts };
        } catch (error) {
            attempts.push({ hardwareAcceleration, supported: false, error: error.message });
        }
    }
    const withError = attempts.find(attempt => attempt.error);
    const detail = withError ? ` Browser response: ${withError.error}` : '';
    throw new Error(`This browser declined AV1 High Profile, RGB 4:4:4 at ${config.width} × ${config.height}, ${config.framerate} fps with both encoder preferences.${detail} ${rgbFallback}`);
}

async function createCanvasVideoEncoder(canvas, options) {
    const format = options.format ?? 'mp4';
    const videoCodec = options.videoCodec ?? (format === 'webm' ? 'vp9' : 'avc');
    if (!(format === 'mp4' ? ['avc', 'av1', 'hevc'] : format === 'webm' ? ['vp9'] : []).includes(videoCodec)) throw new Error('Unsupported video format and codec combination.');
    const hevc = videoCodec === 'hevc';
    const encodingMethod = format === 'webm' || videoCodec === 'av1' || hevc ? 'webcodecs' : (options.encodingMethod ?? 'ffmpeg');
    if (!['ffmpeg', 'webcodecs'].includes(encodingMethod)) throw new Error('Unknown video encoding method.');
    if (format === 'mp4' && encodingMethod === 'ffmpeg') return createSdrVideoExport(canvas, options);
    if (typeof VideoEncoder === 'undefined') throw new Error('WebCodecs API is not available in this browser.');
    const { width, height, fps, quality, logoOverlayEnabled, logoOverlayCorner, signal, onColourMetadata } = options;
    const videoMatrix = options.videoMatrix ?? 'bt709';
    const rgb = videoMatrix === 'rgb';
    if (rgb && videoCodec !== 'av1') throw new Error(`Choose AV1 for RGB 4:4:4 with WebCodecs. ${rgbFallback}`);
    const videoRange = rgb ? 'full' : format === 'mp4' ? (options.videoRange ?? 'auto') : 'auto';
    if (!['auto', 'limited', 'full'].includes(videoRange)) throw new Error('Unknown video colour range.');
    const explicitYuv = !rgb && videoRange !== 'auto';
    const explicitPixels = rgb || explicitYuv;
    const videoTransfer = options.videoTransfer ?? (rgb ? 'srgb' : 'bt709');
    const requestedColour = explicitPixels ? getExportColourTarget({ videoTransfer, videoMatrix, videoRange }) : null;
    const transfer = videoTransfer === 'srgb' ? 'iec61966-2-1' : 'bt709';
    if (explicitPixels) validateSdrDimensions(width, height, fps);
    if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
    const control = resolveVideoRateControl({ ...options, format, encodingMethod });
    const requestedHardwareAcceleration = options.hardwareAcceleration ?? 'no-preference';
    // Profile 1, unconstrained level, 8 bit, 4:4:4, full range. The actual
    // colour and sampling are independently checked in the encoded headers.
    const fullCodecString = rgb ? `av01.1.31M.08.0.000.01.${String(requestedColour.transfer).padStart(2, '0')}.00.1` : undefined;
    const selection = rgb
        ? await getRgbEncoderPreference({ codec: fullCodecString, width, height, framerate: fps,
            ...(control.bitrate == null ? {} : { bitrate: control.bitrate }), hardwareAcceleration: requestedHardwareAcceleration })
        : null;
    const hardwareAcceleration = selection?.hardwareAcceleration ?? requestedHardwareAcceleration;
    if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
    const MB = await import('mediabunny');
    const encodingQuality = new MB.Quality(control.bitrateMode === 'basic' ? control.quality : control.bitrateMode === 'quantizer'
        ? { quantizer: control.quantizer } : { bitrate: control.bitrate, bitrateMode: control.bitrateMode });
    if (hevc && !await MB.canEncodeVideo(videoCodec, { width, height, frameRate: fps, hardwareAcceleration, quality: encodingQuality })) {
        throw new Error('This browser cannot encode H.265/HEVC with these settings. Try a different encoder preference, or choose AV1 or H.264.');
    }
    if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
    const soundtrack = options.measurementOnly ? null : options.soundtrack;
    const audioCodec = format === 'webm' ? 'opus' : 'aac';
    const audioConfig = { codec: audioCodec, bitrate: EXPORT_AUDIO_BITRATE };
    if (soundtrack && !await MB.canEncodeAudio(audioCodec, {
        sampleRate: soundtrack.sampleRate, numberOfChannels: soundtrack.numberOfChannels, bitrate: audioConfig.bitrate,
    })) {
        throw new Error(format === 'mp4'
            ? 'This browser cannot encode AAC audio with WebCodecs. Choose H.264 MP4 with FFmpeg to include the soundtrack.'
            : 'This browser cannot encode Opus audio for WebM. Choose MP4 to include the soundtrack.');
    }
    const report = { schemaVersion: 1, phase: 'encoding', encodingMethod, format, videoCodec,
        pipeline: explicitPixels ? `sRGB → ${videoTransfer === 'srgb' ? 'sRGB' : 'BT.709'} transfer → ${rgb ? 'full RGB 4:4:4' : `${videoRange} I420`} → browser encoder → Mediabunny`
            : 'Canvas → VideoFrame → browser encoder → Mediabunny', encoder: 'WebCodecs (implementation not exposed)',
        videoRange, explicitYuv, requestedColour, ...(explicitPixels ? { videoTransfer, videoMatrix } : {}),
        width, height, fps, targetBitrate: control.bitrate, bitrateMode: control.bitrateMode, quantizer: control.quantizer,
        ...(control.bitrateMode === 'basic' ? { requestedRateControl: 'basic', qualityLevel: control.quality } : {}),
        logo: Boolean(logoOverlayEnabled), hardwareAcceleration,
        ...(hardwareAcceleration !== requestedHardwareAcceleration ? { requestedHardwareAcceleration } : {}),
        ...(selection ? { encoderSupportChecks: selection.attempts } : {}),
        environment: await collectExportEnvironment(options.renderContext), videoFrame: null, decoderConfig: null, encoderConfig: null,
        decoderColourSpaces: [], ...(videoCodec === 'av1' ? { sequenceHeaders: [] } : {}) };
    onColourMetadata?.({ ...report });
    let av1InspectionError = null;
    const logo = logoOverlayEnabled && !options.logoOverlayRendered ? await loadExportLogoAsset() : null;
    let sourceCanvas = canvas, context;
    const paintCaption = options.paintCaption ?? (options.captionTrack
        ? await createExportCaptionPainter(options.captionTrack, width, height, options.captionAppearance,
            (options.totalFrames - 1) / fps, options.captionPixelScale) : null);
    if (logo || explicitPixels || paintCaption) {
        sourceCanvas = document.createElement('canvas'); sourceCanvas.width = width; sourceCanvas.height = height;
        context = sourceCanvas.getContext('2d', { alpha: !explicitPixels, colorSpace: 'srgb', willReadFrequently: rgb || (explicitYuv && options.yuvConversion === 'cpu') });
        if (!context) throw new Error('Failed to create export overlay compositor.');
        if (explicitPixels && context.getContextAttributes?.().colorSpace !== 'srgb') throw new Error('An sRGB export canvas is required.');
    }
    const discardSample = options.measurementOnly && !hevc;
    let measuredBytes = 0;
    const output = new MB.Output({ format: format === 'webm' ? new MB.WebMOutputFormat()
        : new MB.Mp4OutputFormat(discardSample ? { fastStart: false } : {}),
        target: discardSample ? new MB.NullTarget() : new MB.BufferTarget() });
    const config = { codec: videoCodec, ...(fullCodecString ? { fullCodecString } : {}),
        quality: encodingQuality,
        hardwareAcceleration: report.hardwareAcceleration,
        onEncoderConfig(config) {
            report.encoderConfig = { ...config };
            if (control.bitrateMode === 'basic') {
                report.bitrateMode = config.bitrateMode;
                report.targetBitrate = config.bitrate ?? null;
                report.quantizer = config.bitrateMode === 'quantizer'
                    ? getBasicVideoQuality(control.quality, { videoCodec, width, height }).quantizer : null;
            }
            onColourMetadata?.({ ...report });
        },
        onEncodedPacket(_packet, meta) {
            if (options.measurementOnly) { measuredBytes += _packet.data.byteLength; if (!rgb && !hevc) return; }
            if (videoCodec === 'av1' && !av1InspectionError) {
                try {
                    for (const header of inspectAv1ColourObus(_packet.data)) {
                        if (!report.sequenceHeaders.some(existing => JSON.stringify(existing) === JSON.stringify(header))) report.sequenceHeaders.push(header);
                    }
                } catch (error) { av1InspectionError = error.message; }
            }
            const cfg = meta?.decoderConfig;
            if (cfg?.colorSpace && !report.decoderColourSpaces.some(c => JSON.stringify(c) === JSON.stringify(cfg.colorSpace))) {
                report.decoderColourSpaces.push({ ...cfg.colorSpace });
            }
            // Preserve the first decoder config that actually declares colour.
            if (cfg && (!report.decoderConfig || (!report.decoderConfig.colorSpace && cfg.colorSpace))) {
                report.decoderConfig = { codec: cfg.codec, codedWidth: cfg.codedWidth, codedHeight: cfg.codedHeight,
                    colorSpace: cfg.colorSpace ? { ...cfg.colorSpace } : null };
            }
        },
    };
    const source = explicitPixels ? new MB.VideoSampleSource(config) : new MB.CanvasSource(sourceCanvas, config);
    const frameBytes = explicitPixels ? new Uint8Array(width * height * (rgb ? 3 : 1.5)) : null;
    output.addVideoTrack(source, { frameRate: fps });
    const audioSource = soundtrack ? new MB.AudioBufferSource(audioConfig) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    const repairController = new AbortController();
    let disposed = false, converter = null, firstTimestamp = Infinity, endTimestamp = -Infinity;
    const recordFrame = (time, duration) => {
        firstTimestamp = Math.min(firstTimestamp, time);
        endTimestamp = Math.max(endTimestamp, time + duration);
    };
    const dispose = async () => {
        repairController.abort();
        converter?.dispose();
        signal?.removeEventListener('abort', abort);
        if (!disposed) { disposed = true; await output.cancel(); }
    };
    const abort = () => { void dispose(); };
    signal?.addEventListener('abort', abort, { once: true });
    try {
        if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
        if (explicitYuv) {
            converter = createExportYuvConversion(width, height, { method: options.yuvConversion ?? 'gpu', fullRange: requestedColour.fullRange, transfer: videoTransfer });
            report.yuvConversion = converter.info;
        }
        await output.start();
        let audioError;
        const audioEncoding = audioSource?.add(soundtrack)
            .then(() => audioSource.close())
            .catch(error => { audioError = error; });
        return {
            async add(time, duration) {
                if (signal?.aborted || disposed) throw new DOMException('Video export cancelled', 'AbortError');
                if (audioError) throw audioError;
                if (context) {
                    if (explicitPixels) { context.fillStyle = '#000'; context.fillRect(0, 0, width, height); }
                    else context.clearRect(0, 0, width, height);
                    context.drawImage(canvas, 0, 0, width, height);
                    if (logo) drawExportLogoOverlay(context, logo.image, width, height, logo.aspectRatio, logoOverlayCorner);
                    paintCaption?.(context, time);
                }
                if (explicitPixels) {
                    if (rgb) {
                        rgbaToIdentityI444(context.getImageData(0, 0, width, height).data, frameBytes, videoTransfer);
                    } else {
                        converter.convert(sourceCanvas, frameBytes);
                        const previousMethod = report.yuvConversion.method;
                        report.yuvConversion = converter.info;
                        if (previousMethod !== report.yuvConversion.method) onColourMetadata?.({ ...report });
                    }
                    const frame = new VideoFrame(frameBytes, { format: rgb ? 'I444' : 'I420', codedWidth: width, codedHeight: height,
                        timestamp: Math.round(time * 1e6), duration: Math.round(duration * 1e6) || undefined,
                        colorSpace: { ...SDR_VIDEO_COLOUR, fullRange: requestedColour.fullRange, transfer, matrix: videoMatrix } });
                    let sample;
                    try {
                        if (!report.videoFrame) {
                            report.videoFrame = { format: frame.format, colorSpace: frame.colorSpace.toJSON() };
                            onColourMetadata?.({ ...report });
                        }
                        sample = new MB.VideoSample(frame);
                        await source.add(sample);
                        recordFrame(time, duration);
                    } finally { sample?.close(); frame.close(); }
                    return;
                }
                if (!report.videoFrame) {
                    // Observe the same canvas constructor/options used by CanvasSource;
                    // do not override or relabel the source's colour space.
                    const frame = new VideoFrame(sourceCanvas, { timestamp: Math.trunc(time * 1e6), duration: Math.trunc(duration * 1e6) || undefined });
                    try { report.videoFrame = { format: frame.format, colorSpace: frame.colorSpace.toJSON() }; }
                    finally { frame.close(); }
                    onColourMetadata?.({ ...report });
                }
                await source.add(time, duration);
                recordFrame(time, duration);
            },
            async finalize() {
                if (audioEncoding) {
                    source.close();
                    await audioEncoding;
                    if (audioError) throw audioError;
                }
                await output.finalize();
                converter?.dispose();
                if (signal?.aborted) throw new DOMException('Video export cancelled', 'AbortError');
                disposed = true;
                if (discardSample) {
                    signal?.removeEventListener('abort', abort);
                    if (rgb && (av1InspectionError || !report.sequenceHeaders.length || report.sequenceHeaders.some(header =>
                        Object.entries(requestedColour).some(([key, value]) => header[key] !== value)))) {
                        throw new Error(`The browser did not encode the requested AV1 RGB 4:4:4 output. ${rgbFallback}`);
                    }
                    return { measurementOnly: true, size: measuredBytes, duration: endTimestamp - firstTimestamp,
                        frames: Math.round((endTimestamp - firstTimestamp) * fps) };
                }
                let metadata = null, inspectionError = null, repairedBlob = null;
                let data = new Uint8Array(output.target.buffer);
                if (format === 'mp4') {
                    options.onStatus?.(`Checking ${getVideoCodecLabel(videoCodec)} colour declarations…`);
                    try { metadata = inspectMp4Colour(data); }
                    catch (error) { inspectionError = error.message; }
                    if (hevc && (!metadata?.hevcConfigs?.length || metadata.hevcConfigs.some(config =>
                        config.profile !== 1 || config.chromaFormat !== 1 || config.bitDepthLuma !== 8 || config.bitDepthChroma !== 8))) {
                        throw new Error('The browser did not produce an identifiable 8-bit HEVC Main 4:2:0 video.');
                    }
                    // Developer comparison hook: this is the identical encoded
                    // stream before metadata repair, rather than another encode.
                    if (options.onBeforeSpsRepair) {
                        await options.onBeforeSpsRepair(await createExportBlob(data, { signal: repairController.signal }), metadata);
                    }
                    if (signal?.aborted || repairController.signal.aborted) throw new DOMException('Video export cancelled', 'AbortError');
                    if (videoCodec === 'avc' && !inspectionError && options.repairSpsColour === true) {
                        // Diagnostic comparisons may opt in; normal exports
                        // retain the original bytes without a WASM remux/copy.
                        const { repairMissingSpsColour } = await import('./repairWebCodecsColour.js');
                        const result = await repairMissingSpsColour(data, { decoderColourSpaces: report.decoderColourSpaces,
                            signal: repairController.signal, onStatus: options.onStatus });
                        data = result.data; report.spsRepair = result.repair;
                        repairedBlob = result.blob;
                        if (result.repair.status === 'added') report.pipeline += ' → FFmpeg h264_metadata (stream copy)';
                        metadata = inspectMp4Colour(data);
                    } else if (videoCodec === 'avc') report.spsRepair = inspectionError
                        ? { status: 'skipped', reason: 'The completed MP4 could not be inspected.' }
                        : { status: 'not-requested', reason: 'Original encoder output retained; automatic metadata repair is disabled.' };
                }
                if (signal?.aborted || repairController.signal.aborted) throw new DOMException('Video export cancelled', 'AbortError');
                inspectionError ??= av1InspectionError;
                const finalReport = completeExportColourReport({ ...report,
                    output: { bytes: data.byteLength, duration: endTimestamp - firstTimestamp },
                }, metadata, inspectionError ?? av1InspectionError);
                if (explicitPixels && (inspectionError || finalReport.verification.conflictsWithRequestedColour
                    || ((hevc || videoRange === 'full' || videoTransfer === 'srgb') && !finalReport.verification.matchesRequestedColour))) {
                    if (rgb) throw new Error(`The browser did not establish the requested AV1 RGB 4:4:4 output. ${rgbFallback}`);
                    throw new Error(`The browser did not establish the requested ${videoTransfer === 'srgb' ? 'sRGB' : 'BT.709'} ${videoRange}-range output. Try another encoder preference or H.264 with FFmpeg WASM.`);
                }
                if (options.measurementOnly) {
                    signal?.removeEventListener('abort', abort);
                    return { measurementOnly: true, size: measuredBytes, duration: endTimestamp - firstTimestamp,
                        frames: Math.round((endTimestamp - firstTimestamp) * fps) };
                }
                const blob = repairedBlob ?? await createExportBlob(data, {
                    type: format === 'webm' ? 'video/webm' : 'video/mp4', signal: repairController.signal,
                });
                signal?.removeEventListener('abort', abort);
                onColourMetadata?.(finalReport);
                if (import.meta.env.DEV) console.info('[Rivvon export colour]', finalReport);
                return blob;
            },
            dispose,
        };
    } catch (error) { await dispose(); throw error; }
}
