import { getOnnxRuntimeWasmPaths } from '../modules/shared/runtimeAssets.js';
import {
    ALIGNMENT_SAMPLE_RATE, CTC_FRAME_SAMPLES, CTC_VOCABULARY_SIZE, alignEnglishTranscript, checkAlignmentSize,
} from '../modules/viewer/englishCaptionAlignment.js';

const MODEL_URL = 'https://huggingface.co/Xenova/wav2vec2-base-960h/resolve/a19f851b3d42865797e410752b4c570c871e4825/onnx/model_quantized.onnx';
// The encoder sees two seconds of context around each 12-second portion.
const CORE_FRAMES = 12 * ALIGNMENT_SAMPLE_RATE / CTC_FRAME_SAMPLES;
const CONTEXT_FRAMES = 2 * ALIGNMENT_SAMPLE_RATE / CTC_FRAME_SAMPLES;

async function createSession() {
    self.postMessage({ status: 'Loading the English speech model…' });
    const response = await fetch(MODEL_URL, { cache: 'force-cache', credentials: 'omit' });
    if (!response.ok) throw new Error(`Could not download the speech model (HTTP ${response.status}).`);
    const model = await response.arrayBuffer();
    const ort = await import('onnxruntime-web');
    ort.env.wasm.wasmPaths = getOnnxRuntimeWasmPaths();
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
    return { ort, session };
}

function normalizeAudio(samples) {
    const mean = samples.reduce((sum, sample) => sum + sample, 0) / samples.length;
    const variance = samples.reduce((sum, sample) => sum + (sample - mean) ** 2, 0) / samples.length;
    const deviation = Math.sqrt(variance + 1e-7);
    return samples.map(sample => (sample - mean) / deviation);
}

function writeLogProbabilities(logits, firstFrame, frameCount, target, targetFrame) {
    for (let frame = 0; frame < frameCount; frame++) {
        const source = (firstFrame + frame) * CTC_VOCABULARY_SIZE;
        const destination = (targetFrame + frame) * CTC_VOCABULARY_SIZE;
        const row = logits.subarray(source, source + CTC_VOCABULARY_SIZE);
        const max = Math.max(...row);
        const normalizer = max + Math.log(row.reduce((sum, value) => sum + Math.exp(value - max), 0));
        for (let token = 0; token < row.length; token++) target[destination + token] = row[token] - normalizer;
    }
}

async function align(audio, transcript, duration) {
    const frames = Math.max(0, Math.floor((audio.length - 400) / CTC_FRAME_SAMPLES) + 1);
    checkAlignmentSize(transcript.tokens, frames);
    const { ort, session } = await createSession();
    const emissions = new Float32Array(frames * CTC_VOCABULARY_SIZE);
    try {
        for (let first = 0; first < frames; first += CORE_FRAMES) {
            self.postMessage({ status: `Analyzing speech… ${Math.round(100 * first / frames)}%` });
            const windowStart = Math.max(0, first - CONTEXT_FRAMES);
            const windowEnd = (first + CORE_FRAMES + CONTEXT_FRAMES) * CTC_FRAME_SAMPLES;
            const samples = normalizeAudio(audio.subarray(windowStart * CTC_FRAME_SAMPLES, windowEnd));
            const { logits } = await session.run({ input_values: new ort.Tensor('float32', samples, [1, samples.length]) });
            const count = Math.min(CORE_FRAMES, frames - first);
            if (logits.dims[2] !== CTC_VOCABULARY_SIZE || logits.dims[1] < first - windowStart + count) {
                throw new Error('The speech model returned unexpected frame data.');
            }
            writeLogProbabilities(logits.data, first - windowStart, count, emissions, first);
        }
        self.postMessage({ status: 'Matching the transcript to the audio…' });
        return alignEnglishTranscript(transcript, emissions, duration);
    } finally {
        await session.release();
    }
}

self.onmessage = async ({ data: { audio, transcript, duration } }) => {
    try {
        self.postMessage({ result: await align(audio, transcript, duration) });
    } catch (error) {
        self.postMessage({ error: error.message || 'Automatic timing failed.' });
    }
};
