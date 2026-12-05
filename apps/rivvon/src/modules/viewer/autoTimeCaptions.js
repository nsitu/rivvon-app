import { decodeAudioForAlignment } from './audioProcessing.js';
import {
    ALIGNMENT_SAMPLE_RATE, CTC_FRAME_SAMPLES, MAX_ALIGNMENT_DURATION, checkAlignmentSize, prepareEnglishTranscript,
} from './englishCaptionAlignment.js';

export async function autoTimeCaptions({ source, duration, text, timing, signal, onStatus = () => {} }) {
    if (!(duration > 0) || duration > MAX_ALIGNMENT_DURATION) {
        throw new Error('Automatic timing supports audio up to five minutes long.');
    }
    const transcript = prepareEnglishTranscript(text, timing);
    checkAlignmentSize(transcript.tokens, Math.floor(duration * ALIGNMENT_SAMPLE_RATE / CTC_FRAME_SAMPLES));
    signal.throwIfAborted();
    let file = source;
    if (typeof source === 'string') {
        onStatus('Loading soundtrack…');
        const response = await fetch(source, { signal });
        if (!response.ok) throw new Error(`Could not load the soundtrack (HTTP ${response.status}).`);
        file = await response.blob();
    }
    onStatus('Decoding soundtrack…');
    const audio = await decodeAudioForAlignment(file, duration, signal);
    signal.throwIfAborted();

    const worker = new Worker(new URL('../../workers/captionAlignmentWorker.js', import.meta.url), { type: 'module' });
    let abort;
    try {
        return await new Promise((resolve, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
            worker.onmessage = ({ data }) => {
                if (data.status) onStatus(data.status);
                else if (data.error) reject(new Error(data.error));
                else resolve(data.result);
            };
            worker.onerror = () => reject(new Error('The speech model could not run in this browser.'));
            worker.postMessage({ audio, transcript, duration }, [audio.buffer]);
        });
    } finally {
        signal.removeEventListener('abort', abort);
        worker.terminate();
    }
}
