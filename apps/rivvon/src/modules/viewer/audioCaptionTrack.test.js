import { describe, expect, it } from 'vitest';
import { createAudioCaptionTrack, createCaptionRenderCues } from './audioCaptionTrack.js';
import { formatAudioCaptions } from './audioCaptions.js';

describe('anchored audio captions', () => {
    it('holds still, then nudges the phrase before the next cue arrives flush at the anchor', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 1.5, text: 'First' },
            { start: 1.5, end: 2, text: 'Next' },
        ], 300, text => text.length * 10, 5);

        expect(track(0.99)).toBeNull();
        const first = track(1);
        expect(first.cues[0].x).toBeCloseTo(168);
        expect(first.background.x).toBeCloseTo(163);
        expect(first.background.width).toBeCloseTo(60);
        expect(track(1.3)).toEqual(first);

        const nudging = track(1.425);
        expect(nudging.cues).toHaveLength(1);
        expect(nudging.cues[0].x).toBeCloseTo(143);
        expect(nudging.background.width).toBeCloseTo(80);

        const { cues: [earlier, newest], background } = track(1.5);
        expect(earlier.x + earlier.width).toBeCloseTo(newest.x);
        expect(newest.x).toBeCloseTo(168);
        expect(background.x).toBeCloseTo(earlier.x - 5);
        expect(background.x + background.width).toBeCloseTo(newest.x + newest.width + 5);
        expect(track(1.425)).toEqual(nudging);
    });

    it('shows simultaneous cues in input order with a single background', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 2, text: 'One' },
            { start: 1, end: 3, text: 'Two' },
        ], 300, () => 40);

        const { cues, background, opacity } = track(1);
        expect(cues.map(cue => cue.text)).toEqual(['One', 'Two']);
        expect(cues[1].x).toBeCloseTo(168);
        expect(cues[0].x + cues[0].width).toBeCloseTo(cues[1].x);
        expect(background.width).toBeCloseTo(80);
        expect(opacity).toBe(1);
        expect(track(2.9).cues).toEqual(cues);
    });

    it('grows to the measured width of each revealed grapheme and adds the next word one letter at a time', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 2, text: 'e\u0301lan', revealLetters: true },
            { start: 1.5, end: 2.2, text: 'again', letterTimings: [[1, 1.6], [2, 1.7], [3, 1.8], [4, 1.9]] },
        ], 300, text => text.normalize('NFC').length * 10 + 6);

        const first = track(1).cues[0];
        expect(first).toMatchObject({ text: 'e\u0301', width: 16 });
        const middle = track(1.18).cues[0];
        expect(middle).toMatchObject({ text: 'e\u0301l', width: 26 });
        expect(first.x - middle.x).toBeCloseTo(10);
        expect(track(1.18).background.width - track(1).background.width).toBeCloseTo(10);

        const finished = track(1.44).cues[0];
        expect(finished.text).toBe('e\u0301lan');
        expect(track(1.49).cues[0]).toEqual(finished);
        const [previous, newest] = track(1.5).cues;
        expect(newest).toMatchObject({ text: 'a', width: 16 });
        expect(previous.x + previous.width).toBeCloseTo(newest.x);
        expect(finished.x - previous.x).toBeCloseTo(newest.width);
        expect(track(1.6).cues[1]).toMatchObject({ text: 'ag', width: 26 });
        expect(track(1).cues[0]).toEqual(first);
    });

    it('keeps the growing edge fixed when a long reveal needs to wrap', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 2, text: 'Longword', letterTimings: [[1, 1.1], [4, 1.4]] },
        ], 80, text => text.length * 10, 4);

        const [starting] = track(1).cues;
        const [complete] = track(1.4).cues;
        expect(complete.x).toBeCloseTo(4);
        expect(complete.x + complete.width).toBeCloseTo(starting.x + starting.width);
    });

    it('holds and fades the phrase together, then returns to the anchor after a pause', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 1.2, text: 'One' },
            { start: 1.2, end: 2, text: 'Two' },
            { start: 3.5, end: 4, text: 'Restart' },
        ], 300, () => 40, 0, { showSilenceBullets: false });

        const settled = track(2);
        expect(track(2.4)).toEqual(settled);
        const fading = track(2.6);
        expect(fading.opacity).toBeCloseTo(2 / 3);
        expect(fading.cues).toEqual(settled.cues);
        expect(fading.background).toEqual(settled.background);
        expect(track(3.4)).toBeNull();
        const { cues, background } = track(3.5);
        expect(cues.map(cue => cue.text)).toEqual(['Restart']);
        expect(cues[0].x).toBeCloseTo(168);
        expect(background.width).toBeCloseTo(40);
    });

    it('reveals visual bullets every quarter second between words without changing the source captions', () => {
        const captions = [
            { start: 1, end: 2, text: 'Hi all', letterTimings: [[1, 1.125], [3, 1.75], [4, 1.875]] },
            { start: 2.5, end: 3, text: 'Again', phraseStart: true },
        ];
        const vtt = formatAudioCaptions(captions);
        const track = createAudioCaptionTrack(captions, 300, text => text.length * 8, 0, { includePausesWithinPhrases: true });
        const textAt = time => track(time).cues.map(cue => cue.text);

        expect(textAt(1.374)).toEqual(['Hi']);
        expect(textAt(1.375)).toEqual(['Hi', '•']);
        expect(textAt(1.625)).toEqual(['Hi', '•', '•']);
        expect(textAt(1.75)).toEqual(['Hi', '•', '•', 'a']);
        expect(textAt(1.875)).toEqual(['Hi', '•', '•', 'all']);
        expect(textAt(2.125)).toEqual(['•']);
        expect(track(2.375).cues).toEqual([expect.objectContaining({ silenceBullet: true }), expect.objectContaining({ silenceBullet: true })]);
        expect(textAt(2.5)).toEqual(['Again']);
        expect(formatAudioCaptions(captions)).toBe(vtt);
        expect(vtt).not.toContain('•');
        expect(createCaptionRenderCues(captions, { showSilenceBullets: false })).toBe(captions);

        const fasterTrack = createAudioCaptionTrack(captions, 300, text => text.length * 8, 0, {
            includePausesWithinPhrases: true, silenceBulletsPerSecond: 8,
        });
        expect(fasterTrack(1.249).cues.map(cue => cue.text)).toEqual(['Hi']);
        expect(fasterTrack(1.25).cues.map(cue => cue.text)).toEqual(['Hi', '•']);
        expect(fasterTrack(1.375).cues.map(cue => cue.text)).toEqual(['Hi', '•', '•']);
    });

    it('waits for the minimum pause before revealing bullets and keeps the configured cadence', () => {
        const captions = [
            { start: 1, end: 2, text: 'Hi all', letterTimings: [[1, 1.125], [3, 1.75], [4, 1.875]] },
            { start: 3, end: 4, text: 'Again', phraseStart: true },
        ];
        const appearance = { includePausesWithinPhrases: true, minimumSilencePauseSeconds: 0.625 };
        const track = createAudioCaptionTrack(captions, 300, text => text.length * 8, 0, appearance);
        const countBullets = time => track(time).cues.filter(cue => cue.silenceBullet).length;

        expect(countBullets(1.749)).toBe(0);
        expect(countBullets(1.75)).toBe(0);
        expect(countBullets(2.499)).toBe(0);
        expect(countBullets(2.5)).toBe(1);
        expect(countBullets(2.749)).toBe(1);
        expect(countBullets(2.75)).toBe(2);
        expect(countBullets(3)).toBe(0);

        const cues = createCaptionRenderCues(captions, { ...appearance, minimumSilencePauseSeconds: 0.5 });
        expect(cues.find(cue => cue.silenceBullet)?.start).toBe(1.625);
    });

    it('defaults to bullets at phrase breaks, including those inferred from cue gaps', () => {
        const captions = [
            { start: 1, end: 2, text: 'Hi all', letterTimings: [[1, 1.125], [3, 1.75], [4, 1.875]] },
            { start: 2.5, end: 3, text: 'Again' },
            { start: 4, end: 4.5, text: 'New phrase' },
            { start: 5, end: 5.5, text: 'Marked phrase', phraseStart: true },
        ];
        const bulletsAt = options => createCaptionRenderCues(captions, options)
            .filter(cue => cue.silenceBullet).map(cue => cue.start);

        expect(bulletsAt()).toEqual([3.25, 3.5, 3.75, 4.75]);
        expect(bulletsAt({ includePausesWithinPhrases: true }))
            .toEqual([1.375, 1.625, 2.125, 2.375, 3.25, 3.5, 3.75, 4.75]);
        expect(bulletsAt({ showSilenceBullets: false, includePausesWithinPhrases: true })).toEqual([]);
    });

    it('leaves overlapping cues and gaps of a quarter second or less as speech only', () => {
        const captions = [
            { start: 1, end: 1.75, text: 'One' },
            { start: 1.5, end: 2, text: 'Two' },
            { start: 2.25, end: 3, text: 'Three' },
        ];
        expect(createCaptionRenderCues(captions)).toEqual(captions);
    });

    it('resets at a marked phrase boundary and keeps punctuation inside a phrase', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 2.2, text: 'earlier' },
            { start: 2, end: 2.4, text: 'Next.', phraseStart: true },
            { start: 2.4, end: 3, text: 'word' },
        ], 300, () => 40);

        expect(track(1.99)).toEqual(track(1));
        expect(track(2).cues.map(cue => cue.text)).toEqual(['Next.']);
        const [first, second] = track(2.4).cues;
        expect(first.x + first.width).toBeCloseTo(second.x);
        expect(second.x).toBeCloseTo(168);
    });

    it('keeps wide cues and the background inside a narrow viewport', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 1.2, text: 'One' },
            { start: 1.2, end: 2, text: 'Two' },
            { start: 2, end: 3, text: 'A long caption' },
        ], 80, text => text.length * 10, 4);

        const { cues: [first, second], background } = track(1.2);
        expect(first.x).toBeCloseTo(14.8);
        expect(second.x + second.width).toBeCloseTo(74.8);
        expect(background.width).toBeCloseTo(68);
        const wide = track(2);
        expect(wide.cues.at(-1)).toMatchObject({ x: 4, width: 72, text: 'A long caption' });
        expect(wide.background).toEqual({ x: 0, width: 80 });
    });
});
