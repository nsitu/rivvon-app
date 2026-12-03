import { getX264EncoderPreset, resolveFfmpegVideoRateControl } from './videoRateControl.js';
export { getDefaultVideoBitrate as getSdrBitrate } from './videoRateControl.js';

// Canvas bytes are display-referred sRGB, including the legacy numeric-RGB shaders.
// Apply the requested transfer before packing the RGB or Y'CbCr channels.
export const SDR_VIDEO_COLOUR = Object.freeze({ primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false });

export function getExportColourTarget({ videoTransfer = 'bt709', videoMatrix = 'bt709', videoRange = 'limited' } = {}) {
    if (!['srgb', 'bt709'].includes(videoTransfer) || !['rgb', 'bt709'].includes(videoMatrix)
        || !['auto', 'limited', 'full'].includes(videoRange)) throw new Error('Unknown export colour setting.');
    const rgb = videoMatrix === 'rgb';
    return {
        primaries: 1, matrix: rgb ? 0 : 1, transfer: videoTransfer === 'srgb' ? 13 : 1,
        fullRange: rgb || videoRange === 'full', chromaFormat: rgb ? 3 : 1, bitDepthLuma: 8, bitDepthChroma: 8,
    };
}

export function validateSdrDimensions(width, height, fps) {
    if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n % 2 === 0)) {
        throw new Error('SDR MP4 requires even pixel dimensions. Choose an even width and height; dimensions are never rounded.');
    }
    if (!Number.isFinite(fps) || fps <= 0 || fps > 120) throw new Error('Export frame rate must be between 0 and 120 fps.');
    if (Math.abs(Math.round(fps * 1_000_000) / 1_000_000 - fps) > 1e-9) throw new Error('Export frame rate supports up to six decimal places.');
}

export function srgbToBt709(value) {
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return linear < 0.018 ? linear * 4.5 : 1.099 * linear ** 0.45 - 0.099;
}

export const exportTransferLuts = {
    bt709: Float64Array.from({ length: 256 }, (_, i) => srgbToBt709(i / 255)),
    srgb: Float64Array.from({ length: 256 }, (_, i) => i / 255),
};

export function rgbaToExportRgb(rgba, target, transfer) {
    const lut = exportTransferLuts[transfer];
    for (let src = 0, dst = 0; src < rgba.length; src += 4) {
        target[dst++] = Math.round(lut[rgba[src]] * 255);
        target[dst++] = Math.round(lut[rgba[src + 1]] * 255);
        target[dst++] = Math.round(lut[rgba[src + 2]] * 255);
    }
}
const byte = (value, min, max) => Math.max(min, Math.min(max, Math.round(value)));

// Input must be opaque, unpremultiplied sRGB RGBA. Chroma is a 2x2 box average,
// centred (chroma_sample_loc_type=1), with only one final quantization per sample.
// Full range changes the actual YUV quantization as well as its frame metadata.
export function rgbaToBt709I420(rgba, width, height, target = new Uint8Array(width * height * 3 / 2), { fullRange = false, transfer = 'bt709' } = {}) {
    const transferLut = exportTransferLuts[transfer];
    validateSdrDimensions(width, height, 30);
    if (rgba.length !== width * height * 4 || target.length !== width * height * 3 / 2) throw new Error('Invalid frame buffer size.');
    const pixels = width * height;
    const yOffset = fullRange ? 0 : 16, yScale = fullRange ? 255 : 219;
    const chromaScale = (fullRange ? 255 : 224) / 4;
    let chroma = 0;
    for (let y = 0; y < height; y += 2) {
        for (let x = 0; x < width; x += 2) {
            let cb = 0, cr = 0;
            for (let dy = 0; dy < 2; dy++) {
                for (let dx = 0; dx < 2; dx++) {
                    const pixel = (y + dy) * width + x + dx;
                    const r = transferLut[rgba[pixel * 4]];
                    const g = transferLut[rgba[pixel * 4 + 1]];
                    const b = transferLut[rgba[pixel * 4 + 2]];
                    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    target[pixel] = byte(yOffset + yScale * luma, yOffset, yOffset + yScale);
                    cb += (b - luma) / 1.8556;
                    cr += (r - luma) / 1.5748;
                }
            }
            target[pixels + chroma] = byte(128 + chromaScale * cb, fullRange ? 0 : 16, fullRange ? 255 : 240);
            target[pixels * 5 / 4 + chroma++] = byte(128 + chromaScale * cr, fullRange ? 0 : 16, fullRange ? 255 : 240);
        }
    }
    return target;
}

function frameRateFraction(fps) {
    // Explicit rational avoids FFmpeg's named-rate snapping (29.97 → 30000/1001).
    const scale = 1_000_000;
    let numerator = Math.round(fps * scale), denominator = scale;
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    const divisor = gcd(numerator, denominator);
    numerator /= divisor; denominator /= divisor;
    return `${numerator}/${denominator}`;
}

// WebCodecs I444 uses three planes. With an identity matrix, those
// planes carry G, B and R respectively rather than luma and chroma.
export function rgbaToIdentityI444(rgba, target, transfer) {
    const lut = exportTransferLuts[transfer];
    const pixels = target.length / 3;
    for (let src = 0, pixel = 0; pixel < pixels; src += 4, pixel++) {
        target[pixel] = Math.round(lut[rgba[src + 1]] * 255);
        target[pixels + pixel] = Math.round(lut[rgba[src + 2]] * 255);
        target[2 * pixels + pixel] = Math.round(lut[rgba[src]] * 255);
    }
}

function getFfmpegColourArgs(target) {
    const range = target.fullRange ? 'pc' : 'tv';
    const transfer = target.transfer === 13 ? 'iec61966-2-1' : 'bt709';
    const matrix = target.matrix === 0 ? '0' : 'bt709';
    return ['-color_range', range, '-colorspace', matrix, '-color_primaries', 'bt709', '-color_trc', transfer];
}

export function getSdrEncodeArgs({ width, height, fps, frames, quality, bitrateMode, bitrate, quantizer, crf, encoderPreset, ...colour }) {
    validateSdrDimensions(width, height, fps);
    const control = resolveFfmpegVideoRateControl({ width, height, quality, bitrateMode, bitrate, quantizer, crf, encoderPreset });
    const target = getExportColourTarget(colour);
    const rgb = target.matrix === 0;
    const pixelFormat = rgb ? 'rgb24' : 'yuv420p';
    return ['-f', 'rawvideo', '-pixel_format', pixelFormat, '-video_size', `${width}x${height}`,
        '-framerate', frameRateFraction(fps), '-i', 'frames.yuv', '-frames:v', String(frames), '-an',
        '-c:v', rgb ? 'libx264rgb' : 'libx264', '-preset', getX264EncoderPreset(encoderPreset), '-threads', '1',
        ...(control.bitrateMode === 'crf' ? ['-crf', String(control.crf)]
            : control.bitrateMode === 'quantizer' ? ['-qp', String(control.quantizer)] : ['-b:v', String(control.bitrate)]),
        '-pix_fmt', pixelFormat, '-bf', '0', ...getFfmpegColourArgs(target),
        ...(rgb ? [] : ['-chroma_sample_location', 'center', '-x264-params', 'chromaloc=1']),
        '-f', 'h264', 'chunk.h264'];
}

export function getSdrMuxArgs(fps, audioBitrate = null, colour = {}) {
    // No B frames: raw AVC timestamps can be generated exactly at the input rate.
    const numerator = Number(frameRateFraction(fps).split('/')[0]);
    const timescale = String(numerator * 1000 <= 2_147_483_647 ? numerator * 1000 : numerator);
    return ['-r', frameRateFraction(fps), '-i', 'video.h264',
        ...(audioBitrate ? ['-i', 'soundtrack.wav'] : []), '-map', '0:v:0', '-c:v', 'copy',
        ...(audioBitrate ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', String(audioBitrate)] : []),
        ...getFfmpegColourArgs(getExportColourTarget(colour)),
        '-video_track_timescale', timescale, '-movie_timescale', timescale, '-movflags', '+faststart+write_colr', 'video.mp4'];
}
