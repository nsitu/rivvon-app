import { describe, expect, it } from 'vitest';
import { formatAudioCaptions, getActiveCaption, parseAudioCaptions, trimAudioCaptions } from './audioCaptions.js';
import { createExportCaptionLookup } from './exportAudioCaptions.js';

describe('audio caption timing', () => {
    it('round-trips editable phrase markers and exports standard numbered SRT', () => {
        const captions = [{ start: 1.001, end: 1.125, text: 'Start', phraseStart: true },
            { start: 1.125, end: 2.001, text: '[New phrase]' }];
        const editorText = formatAudioCaptions(captions, { includePhraseMarkers: true });
        expect(parseAudioCaptions(editorText, 3)).toEqual(captions);
        expect(parseAudioCaptions(editorText.replace('[New phrase]\n', ''), 3)[0].phraseStart).toBeUndefined();
        expect(formatAudioCaptions(captions, { numbered: true })).toBe(
            '1\n00:00:01,001 --> 00:00:01,125\nStart\n\n2\n00:00:01,125 --> 00:00:02,001\n[New phrase]');
    });

    it('retains a phrase boundary when its first word falls outside the trim', () => {
        const captions = [
            { start: 0, end: 0.5, text: 'One', phraseStart: true },
            { start: 0.5, end: 1, text: 'phrase' },
            { start: 1, end: 1.5, text: 'Another', phraseStart: true },
            { start: 1.5, end: 2, text: 'phrase' },
        ];
        expect(trimAudioCaptions(captions, 0.5, 2, 2)).toEqual([
            { start: 0, end: 0.25, text: 'phrase', phraseStart: true },
            { start: 0.25, end: 0.5, text: 'Another', phraseStart: true },
            { start: 0.5, end: 0.75, text: 'phrase' },
        ]);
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

    it('shows simultaneous cues and repeats them only when the export soundtrack loops', () => {
        const cues = [
            { start: 0, end: 1, text: 'First' },
            { start: 0.5, end: 1.5, text: 'Second' },
        ];
        const looping = createExportCaptionLookup(cues, 2, true);
        expect(looping(0.5)).toBe('First\nSecond');
        expect(looping(1)).toBe('Second');
        expect(looping(1.5)).toBe('');
        expect(looping(2)).toBe('First');
        expect(createExportCaptionLookup(cues, 2, false)(2.5)).toBe('');
    });
});
