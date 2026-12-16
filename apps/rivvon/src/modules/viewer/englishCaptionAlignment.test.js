import { describe, expect, it } from 'vitest';
import { CTC_VOCABULARY_SIZE, alignEnglishTranscript, prepareEnglishTranscript } from './englishCaptionAlignment.js';
import { formatAudioCaptions, parseAudioCaptions } from './audioCaptions.js';
import { createAudioCaptionTrack } from './audioCaptionTrack.js';

function makeEmissions(ids) {
    const emissions = new Float32Array(ids.length * CTC_VOCABULARY_SIZE).fill(-15);
    ids.forEach((id, frame) => { emissions[frame * CTC_VOCABULARY_SIZE + id] = 0; });
    return emissions;
}

describe('English caption alignment', () => {
    it('matches repeated characters, preserves the visible text, and leaves a gap between lines', () => {
        const transcript = prepareEnglishTranscript('See!\nMe?');
        const [s, e, , space, m] = transcript.tokens;
        const frames = [0, s, e, 0, e, space, ...Array(10).fill(0), m, e, 0, 0];
        const { cues, review } = alignEnglishTranscript(transcript, makeEmissions(frames), 0.4);
        expect(review).toEqual([]);
        expect(cues).toEqual([
            { start: 0.02, end: 0.10500000000000001, text: 'See!', phraseStart: true, letterTimings: [[1, 0.04], [2, 0.08]] },
            { start: 0.32, end: 0.36500000000000005, text: 'Me?', phraseStart: true, letterTimings: [[1, 0.34]] },
        ]);
        expect(parseAudioCaptions(formatAudioCaptions(cues), 0.4).map(cue => cue.text)).toEqual(['See!', 'Me?']);
    });

    it('normalizes numbers and punctuation for the acoustic model and preserves them in the caption', () => {
        const transcript = prepareEnglishTranscript('We’re at 12.5!');
        expect(transcript.tokens).toEqual(prepareEnglishTranscript("We're at twelve point five").tokens);
        expect(transcript.captions.map(cue => cue.text)).toEqual(['We’re', 'at', '12.5!']);
    });

    it('preserves punctuation, cue windows, and the transcript’s phrase breaks', () => {
        const singleLine = prepareEnglishTranscript('I — see 12.5!');
        const transcript = prepareEnglishTranscript('I — see\r\n\r\n12.5!');
        expect(transcript.tokens).toEqual(singleLine.tokens);
        const frames = transcript.tokens.flatMap(id => [0, id]);
        const duration = frames.length * 0.02 + 0.01;
        const { cues, review } = alignEnglishTranscript(transcript, makeEmissions(frames), duration);
        expect(review).toEqual([]);
        expect(cues.map(cue => cue.text)).toEqual(['I —', 'see', '12.5!']);
        expect(cues.map(cue => cue.phraseStart)).toEqual([true, undefined, true]);
        expect(cues[0].start).toBeCloseTo(0.02);
        expect(cues[1].start).toBeCloseTo(0.10);
        expect(cues[2].start).toBeCloseTo(0.26);
        expect(cues[2].end).toBeCloseTo(0.925, 3);
        const editorText = formatAudioCaptions(cues);
        expect(parseAudioCaptions(editorText, duration).map(cue => cue.phraseStart)).toEqual([true, undefined, true]);
    });

    it('uses the irregular CTC token starts for repeated and accented letters in WebVTT', () => {
        const transcript = prepareEnglishTranscript('«See\u0301!»');
        const [s, e] = transcript.tokens;
        const frames = [0, s, s, e, e, 0, 0, 0, e, 0];
        const { cues } = alignEnglishTranscript(transcript, makeEmissions(frames), 0.2);
        expect(cues[0]).toMatchObject({ text: '«See\u0301!»', letterTimings: [[2, 0.06], [3, 0.16]] });
        const imported = parseAudioCaptions(formatAudioCaptions(cues), 0.2);
        expect(imported[0].letterTimings).toEqual(cues[0].letterTimings);
        const sample = createAudioCaptionTrack(imported, 300, () => 60);
        expect(sample(0.05).cues[0].text).toBe('«S');
        expect(sample(0.09).cues[0].text).toBe('«Se');
        expect(sample(0.15).cues[0].text).toBe('«Se');
        expect(sample(0.16).cues[0].text).toBe('«See\u0301!»');
    });

    it('projects letters after a spoken number to their own token frames', () => {
        const transcript = prepareEnglishTranscript('A12BC!');
        const frames = transcript.tokens.flatMap(id => [0, id]);
        const { cues } = alignEnglishTranscript(transcript, makeEmissions(frames), 1);
        expect(cues[0].letterTimings).toEqual([[1, 0.1], [3, 0.38], [4, 0.42]]);
    });

    it('identifies weak individual cues and rejects a transcript with no matching speech', () => {
        const transcript = prepareEnglishTranscript('First caption\nX.');
        const frames = transcript.tokens.slice(0, -1).flatMap(id => [0, id]).concat([0, 0, 0]);
        expect(alignEnglishTranscript(transcript, makeEmissions(frames), 1).review).toEqual([3]);
        expect(() => alignEnglishTranscript(transcript, makeEmissions(frames.map(() => 0)), 1)).toThrow('could not be matched');
    });

    it('rejects an already timed transcript or one too dense to fit in the available frames', () => {
        expect(() => prepareEnglishTranscript('00:00.100 --> 00:00.200\nHello.')).toThrow('untimed');
        expect(() => alignEnglishTranscript(prepareEnglishTranscript('Hello'), makeEmissions([0, 0]), 0.04)).toThrow('too many words');
    });
});
