import { getAudioPlaybackUrl } from './audioPlayback.js';
import { getAmplitudeTarget, getAudioRms, smoothAudioAmplitude } from './audioReactivity.js';

export const EXPORT_AUDIO_BITRATE = 128_000;
const SAMPLE_RATE = 48_000;
const ANALYSER_WINDOW = 1024;
const ZOOM_FADE_SECONDS = 0.5;

export async function prepareVideoExportAudio(track, { duration, loop, signal, onSourceDuration }) {
    signal?.throwIfAborted();
    const response = await fetch(getAudioPlaybackUrl(track.playback_url), {
        credentials: track.sourcePresetId ? 'include' : 'same-origin',
        signal,
    });
    if (!response.ok) throw new Error(`Could not load the export soundtrack (${response.status}).`);
    const bytes = await response.arrayBuffer();
    signal?.throwIfAborted();

    const OfflineContext = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!OfflineContext) throw new Error('Soundtrack export requires offline audio processing.');
    const decoded = await new OfflineContext(1, 1, SAMPLE_RATE).decodeAudioData(bytes);
    signal?.throwIfAborted();
    onSourceDuration?.(decoded.duration);

    const exportSamples = Math.max(1, Math.floor(duration * decoded.sampleRate));
    // The offline render fills the remainder with silence when a non-looping source ends.
    const context = new OfflineContext(Math.min(2, decoded.numberOfChannels), exportSamples, decoded.sampleRate);
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.loop = loop;
    source.connect(context.destination);
    source.start(0);
    const soundtrack = await context.startRendering();
    signal?.throwIfAborted();
    return soundtrack;
}

export function createExportAudioEnvelope(soundtrack, sensitivity, lastFrameTime) {
    const channels = Array.from({ length: soundtrack.numberOfChannels }, (_, channel) => soundtrack.getChannelData(channel));
    const fadeDuration = Math.min(ZOOM_FADE_SECONDS, lastFrameTime / 2);
    let amplitude = 0;
    return (time, deltaSeconds) => {
        if (fadeDuration <= 0) return 0;
        // Match the live analyser's trailing time-domain window on the export clock.
        const end = Math.round(time * soundtrack.sampleRate);
        const first = Math.max(0, end - ANALYSER_WINDOW);
        const rms = getAudioRms(channels.map(channel => channel.subarray(first, end)));
        amplitude = smoothAudioAmplitude(amplitude, getAmplitudeTarget(rms, sensitivity), deltaSeconds);
        // Ease back to the base camera on the last rendered frame.
        const edge = Math.max(0, Math.min(1, time / fadeDuration, (lastFrameTime - time) / fadeDuration));
        return amplitude * edge * edge * (3 - 2 * edge);
    };
}

export function encodeExportAudioWav(buffer) {
    const { sampleRate, numberOfChannels, length } = buffer;
    const blockSize = numberOfChannels * 2;
    const dataSize = length * blockSize;
    const bytes = new Uint8Array(44 + dataSize);
    const view = new DataView(bytes.buffer);
    const encoder = new TextEncoder();
    bytes.set(encoder.encode('RIFF'), 0);
    view.setUint32(4, 36 + dataSize, true);
    bytes.set(encoder.encode('WAVEfmt '), 8);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numberOfChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * blockSize, true);
    view.setUint16(32, blockSize, true);
    view.setUint16(34, 16, true);
    bytes.set(encoder.encode('data'), 36);
    view.setUint32(40, dataSize, true);
    for (let channel = 0; channel < numberOfChannels; channel += 1) {
        const samples = buffer.getChannelData(channel);
        for (let sample = 0; sample < length; sample += 1) {
            view.setInt16(44 + sample * blockSize + channel * 2,
                Math.round(Math.max(-32768, Math.min(32767, samples[sample] * 32768))), true);
        }
    }
    return bytes;
}
