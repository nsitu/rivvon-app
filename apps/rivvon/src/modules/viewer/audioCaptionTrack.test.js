import { describe, expect, it } from 'vitest';
import { createAudioCaptionTrack } from './audioCaptionTrack.js';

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

    it('reveals whole graphemes on the playback clock without resizing the word', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 2, text: 'e\u0301lan', revealLetters: true },
            { start: 1.5, end: 2.2, text: 'again' },
        ], 300, () => 50);

        const first = track(1).cues[0];
        expect(first.text.slice(0, first.visibleEnd)).toBe('e\u0301');
        const middle = track(1.18).cues[0];
        expect(middle.text.slice(0, middle.visibleEnd)).toBe('e\u0301l');
        expect(middle.width).toBe(first.width);
        expect(middle.x).toBe(first.x);
        expect(track(1.44).cues[0].visibleEnd).toBeUndefined();
        expect(track(1.5).cues[1].visibleEnd).toBeUndefined();
        expect(track(1).cues[0]).toEqual(first);
    });

    it('holds and fades the phrase together, then returns to the anchor after a pause', () => {
        const track = createAudioCaptionTrack([
            { start: 1, end: 1.2, text: 'One' },
            { start: 1.2, end: 2, text: 'Two' },
            { start: 3.5, end: 4, text: 'Restart' },
        ], 300, () => 40);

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
