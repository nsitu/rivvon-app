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
});
