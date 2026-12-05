import { describe, expect, it } from 'vitest';
import { createAudioCaptionTrack } from './audioCaptionTrack.js';

describe('moving audio captions', () => {
    it('moves left continuously and appends overlapping cues when they start', () => {
        const captions = [
            { start: 1, end: 1.8, text: 'First' },
            { start: 1.2, end: 2, text: 'A longer phrase' },
        ];
        const track = createAudioCaptionTrack(captions, 300, text => text.length * 10, 10);
        expect(track(0.99)).toEqual([]);
        expect(track(1)[0].x).toBe(250);
        expect(track(1.1)[0].x).toBeCloseTo(170);
        expect(track(1.19)).toHaveLength(1);
        const [first, second] = track(1.2);
        expect(first.opacity).toBe(1);
        expect(first.x + first.width + 10).toBe(second.x);
        expect(second.x + second.width).toBe(300);
        expect(track(1.3)[1].x).toBeLessThan(second.x);
        expect(track(4)).toEqual([]);
        expect(track(1.1)[0].x).toBeCloseTo(170);
    });

    it('keeps cues in order when they share a start time', () => {
        const captions = [
            { start: 1, end: 2, text: 'One' },
            { start: 1, end: 3, text: 'Two' },
        ];
        const track = createAudioCaptionTrack(captions, 300, () => 40, 10);
        expect(track(1).map(cue => [cue.text, cue.x])).toEqual([['One', 210], ['Two', 260]]);
        expect(track(2.25)[0].opacity).toBeLessThan(1);
        expect(track(2.25)[1].opacity).toBe(1);
    });

    it('keeps a fixed gap across uneven arrivals and starts at the right after a pause', () => {
        const captions = [
            { start: 1, end: 1.25, text: 'One' },
            { start: 1.9, end: 2, text: 'Two' },
            { start: 2.15, end: 2.4, text: 'Three' },
            { start: 4.5, end: 5, text: 'Restart' },
        ];
        const track = createAudioCaptionTrack(captions, 300, () => 40, 10);
        const [one, two] = track(1.9);
        expect(two.x - (one.x + one.width)).toBeCloseTo(10);
        expect(two.x + two.width).toBeCloseTo(260);
        const [, previous, three] = track(2.15);
        expect(three.x - (previous.x + previous.width)).toBeCloseTo(10);
        expect(three.x + three.width).toBeCloseTo(285);
        expect(track(4.4)).toEqual([]);
        expect(track(4.5)).toMatchObject([{ text: 'Restart', x: 260 }]);
    });

    it('starts a marked phrase at the right even when the earlier cue has no punctuation', () => {
        const captions = [
            { start: 1, end: 2.2, text: 'earlier' },
            { start: 2, end: 2.4, text: 'Next', phraseStart: true },
            { start: 2.7, end: 3, text: 'phrase' },
        ];
        const track = createAudioCaptionTrack(captions, 300, () => 40, 10);
        expect(track(1.99)).toHaveLength(1);
        const [previous, next] = track(2);
        expect(next.x + next.width).toBe(300);
        expect(next.x - (previous.x + previous.width)).toBeGreaterThan(10);
        expect(previous.x).toBeCloseTo(track(1.999)[0].x, 0);
        const [, middle, last] = track(2.7);
        expect(last.x - (middle.x + middle.width)).toBeCloseTo(10);
    });

    it('keeps the usual gap across punctuation inside a phrase', () => {
        const captions = [
            { start: 1, end: 2.2, text: 'Done.' },
            { start: 2, end: 2.4, text: 'next' },
        ];
        const track = createAudioCaptionTrack(captions, 300, () => 40, 10);
        const [first, second] = track(2);
        expect(second.x - (first.x + first.width)).toBe(10);
        expect(second.x + second.width).toBeLessThan(300);
    });
});
