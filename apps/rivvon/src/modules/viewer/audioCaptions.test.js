import { describe, expect, it } from 'vitest';
import { formatAudioCaptions, getActiveCaption, parseAudioCaptions, trimAudioCaptions } from './audioCaptions.js';

describe('audio caption timing', () => {
    it('round-trips WebVTT timings, grouping, and literal markup', () => {
        const captions = [{ start: 1.001, end: 1.5, text: 'e\u0301lan & <em>', phraseStart: true, letterTimings: [[2, 1.12], [3, 1.32]] },
            { start: 1.5, end: 2.001, text: '[New phrase]' }];
        const vtt = formatAudioCaptions(captions);
        expect(vtt).toMatch(/^WEBVTT\n\nSTYLE/);
        expect(vtt).toContain('<c>e\u0301</c><00:00:01.120><c>l</c><00:00:01.320><c>an &amp; &lt;em&gt;</c>');
        expect(parseAudioCaptions(vtt, 3)).toEqual(captions);
        expect(parseAudioCaptions(vtt.replace('rivvon-phrase-1\n', ''), 3)[0].phraseStart).toBeUndefined();
    });

    it('retains a phrase boundary when its first word falls outside the trim', () => {
        const captions = [
            { start: 0, end: 0.5, text: 'One', phraseStart: true },
            { start: 0.5, end: 1, text: 'phrase', revealLetters: true },
            { start: 1, end: 1.5, text: 'Another', phraseStart: true },
            { start: 1.5, end: 2, text: 'phrase' },
        ];
        expect(trimAudioCaptions(captions, 0.5, 2, 2)).toEqual([
            { start: 0, end: 0.25, text: 'phrase', phraseStart: true, revealLetters: true },
            { start: 0.25, end: 0.5, text: 'Another', phraseStart: true },
            { start: 0.5, end: 0.75, text: 'phrase' },
        ]);
    });

    it('reads external WebVTT cue identifiers, settings, and inline timestamps', () => {
        const vtt = 'WEBVTT\r\n\r\nNOTE timing sample\r\n\r\nhello\r\n00:01.000 --> 00:02.000 align:start\r\n<v Narrator>H<00:01.125>ey!</v>';
        expect(parseAudioCaptions(vtt, 3)).toEqual([{ start: 1, end: 2, text: 'Hey!', letterTimings: [[1, 1.125]] }]);
        expect(() => parseAudioCaptions(vtt.replace('01.125>', '02.125>'), 3)).toThrow('inline times');
    });

    it('writes explicit WebVTT timestamps for previously saved estimated reveals', () => {
        const captions = [{ start: 1, end: 2, text: 'Hey', revealLetters: true }];
        expect(parseAudioCaptions(formatAudioCaptions(captions), 2))
            .toEqual([{ start: 1, end: 2, text: 'Hey', letterTimings: [[1, 1.425], [2, 1.85]] }]);
    });

    it('shifts and scales the remaining inline times and drops text beyond a trim', () => {
        const cues = [{ start: 1, end: 2, text: 'Hello', letterTimings: [[1, 1.125], [2, 1.25], [3, 1.5], [4, 1.75]] }];
        expect(trimAudioCaptions(cues, 1.25, 1.75, 2))
            .toEqual([{ start: 0, end: 0.25, text: 'Hell', letterTimings: [[3, 0.125]] }]);
    });

    it('parses pasted SRT and clips, shifts, and scales captions to match the saved trim', () => {
        const captions = parseAudioCaptions(
            '1\r\n00:00:01,000 --> 00:00:03,500\r\nFirst line\r\nSecond line\r\n\r\n2\r\n00:04.000 --> 00:08.000\r\nLast line', 8);
        const trimmed = trimAudioCaptions(captions, 2, 6, 2);
        expect(trimmed).toEqual([
            { start: 0, end: 0.75, text: 'First line\nSecond line' },
            { start: 1, end: 2, text: 'Last line' },
        ]);
        expect(parseAudioCaptions(formatAudioCaptions(trimmed), 2)).toEqual(trimmed);
        expect(getActiveCaption(trimmed, 0.75)).toBe('');
        expect(getActiveCaption(trimmed, 1)).toBe('Last line');
    });

    it('rejects reversed ranges and captions past the end of the source', () => {
        expect(() => parseAudioCaptions('00:03 --> 00:01\nReversed', 4)).toThrow('Caption 1');
        expect(() => parseAudioCaptions('00:03 --> 00:05\nPast the end', 4)).toThrow('Caption 1');
    });

    it('shows simultaneous cues until each cue ends', () => {
        const cues = [
            { start: 0, end: 1, text: 'First' },
            { start: 0.5, end: 1.5, text: 'Second' },
        ];
        expect(getActiveCaption(cues, 0.5)).toBe('First\nSecond');
        expect(getActiveCaption(cues, 1)).toBe('Second');
        expect(getActiveCaption(cues, 1.5)).toBe('');
    });
});
