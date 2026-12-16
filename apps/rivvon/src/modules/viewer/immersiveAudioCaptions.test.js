import { describe, expect, it, vi } from 'vitest';
import { createImmersiveCaptionLayout, paintImmersiveCaptions } from './immersiveAudioCaptions.js';
import { createExportCaptionPainter } from './exportAudioCaptions.js';
import { createCaptionTextSpacing } from './captionTextSpacing.js';

const captions = [
    { start: 1, end: 2, text: 'ABC', letterTimings: [[1, 1.2], [2, 1.6]] },
    { start: 2.5, end: 3, text: 'DEF', phraseStart: true },
];
const measure = text => text.length * 5;
const centerRow = (frame, layer = 'foreground') => frame[layer].rows.find(row => row.y === 40);

describe('immersive audio captions', () => {
    it('measures and paints whole graphemes with tracking on older canvas implementations', () => {
        const context = {
            textAlign: 'center', measureText: () => ({ width: 5 }), fillText: vi.fn(),
        };
        const spacing = createCaptionTextSpacing(context, 2);
        expect(spacing.measure('e\u0301x')).toBe(14);
        spacing.paint('e\u0301x', 20, 10);
        expect(context.fillText.mock.calls).toEqual([['e\u0301', 13, 10], ['x', 20, 10]]);
        expect(context.textAlign).toBe('center');
    });

    it('paints the visible portion of a large glyph at the reveal point on a narrow screen', () => {
        const sample = createImmersiveCaptionLayout([
            { start: 1, end: 2, text: 'AB', letterTimings: [[1, 1.5]] },
        ], 320, 600, 512, text => text === ' ' ? 128 : text.length * 300);

        const center = sample(1).foreground.rows.find(row => row.y === 300);
        expect(center.runs).toContainEqual({ text: 'A', x: -140, width: 300, opacity: 1 });
    });

    it('moves the revealed letters through the center and fills both sides with dim transcript copies', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const before = sample(0);
        expect(before.backdrop.rows[0].runs.some(run => run.opacity === 0.5)).toBe(true);
        expect(before.backdrop.rows.at(-1).runs.some(run => run.opacity === 0.25)).toBe(true);
        expect(before.foreground.rows).toEqual([]);

        const first = sample(1);
        const second = sample(1.2);
        const highlighted = centerRow(second).runs.find(run => run.opacity === 1);
        const past = centerRow(second, 'backdrop').runs.find(run => run.opacity === 0.5);
        const future = centerRow(second, 'backdrop').runs.find(run => run.opacity === 0.25);
        expect(highlighted).toEqual({ x: 40, width: 10, text: 'AB', opacity: 1 });
        expect(past.text).toMatch(/AB$/);
        expect(past.x + past.width).toBe(50);
        expect(future).toMatchObject({ x: 50, text: expect.stringMatching(/^C DEF/) });
        expect(first.activeText).toBe('ABC');
        expect(second.foreground.rows.flatMap(row => row.runs)).toEqual([highlighted]);
        expect(sample(1.1)).toEqual(first);
        expect(sample(1.2)).toEqual(second);
    });

    it('keeps ended phrases visible and highlights only the latest active phrase', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const gap = sample(2.2);
        expect(gap.activeText).toBe('');
        expect(centerRow(sample(2.5)).runs.find(run => run.opacity === 1).text).toBe('DEF');
        expect(centerRow(sample(2.75), 'backdrop').runs.find(run => run.opacity === 0.5).text).toMatch(/ABC DEF$/);
        const finished = sample(5);
        expect(finished.activeText).toBe('');
        expect(centerRow(finished, 'backdrop').runs.map(run => run.opacity)).toEqual([0.5, 0.25]);
    });

    it('fades the completed phrase gradually in letter order between caption events', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        expect(centerRow(sample(2)).runs.find(run => run.opacity === 1).text).toBe('ABC');

        const letterOpacities = time => centerRow(sample(time)).runs
            .filter(run => /^[ABC]$/.test(run.text)).map(run => run.opacity);
        const [earlyA, earlyB, earlyC] = letterOpacities(2.2);
        const [lateA, lateB, lateC] = letterOpacities(2.4);
        expect(earlyA).toBeLessThan(earlyB);
        expect(earlyB).toBeLessThan(earlyC);
        expect(earlyC).toBe(1);
        expect(lateA).toBeGreaterThan(0);
        expect(lateA).toBeLessThan(earlyA);
        expect(lateB).toBeLessThan(earlyB);
        expect(lateC).toBeLessThan(earlyC);
        expect(letterOpacities(2.2)).toEqual([earlyA, earlyB, earlyC]);
    });

    it('holds the transcript still within a phrase when reduced motion is enabled', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const frame = sample(1, true);
        expect(centerRow(frame).runs.find(run => run.opacity === 1).text).toBe('ABC');
        expect(sample(1.9, true)).toEqual(frame);
        const gap = sample(2, true);
        expect(centerRow(gap).runs).toEqual([]);
        expect(centerRow(gap, 'backdrop').runs.find(run => run.opacity === 0.5).text).toMatch(/ABC$/);
        expect(sample(2.5, true).activeText).toBe('DEF');
    });

    it('paints the highlight and surrounding text at their assigned opacities', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const alphas = [];
        const context = {
            save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), strokeText: vi.fn(),
            fillText: vi.fn(() => alphas.push(context.globalAlpha)),
        };
        paintImmersiveCaptions(context, sample(1.2), '500 10px sans-serif', {
            backgroundEnabled: true, backgroundColor: '#111111', textColor: '#ffffff',
        });
        expect(new Set(alphas)).toEqual(new Set([0.5, 0.25, 1]));
        expect(context.fillRect).toHaveBeenCalledExactlyOnceWith(40, 33.25, 10, 13.5);
        expect(context.strokeText).toHaveBeenCalled();
        expect(context.restore).toHaveBeenCalledTimes(2);
    });

    it('keeps the dim copy stable behind the artwork while the foreground fades to transparent', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const context = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn() };
        const font = '500 10px sans-serif';
        const appearance = { backgroundEnabled: false, textColor: '#ffffff' };
        paintImmersiveCaptions(context, sample(1.2), font, appearance, 0, 'foreground');
        expect(context.fillText).toHaveBeenCalledExactlyOnceWith('AB', 40, 40);
        context.fillText.mockClear();
        const start = sample(2);
        const fading = sample(2.2);
        expect(fading.backdrop).toBe(start.backdrop);
        paintImmersiveCaptions(context, start, font, appearance, 0, 'foreground');
        expect(context.fillText).toHaveBeenCalledExactlyOnceWith('ABC', 35, 40);
        context.fillText.mockClear();
        paintImmersiveCaptions(context, fading, font, appearance, 0, 'backdrop');
        const dimmed = centerRow(fading, 'backdrop').runs.find(run => run.text.endsWith('ABC'));
        expect(dimmed.opacity).toBe(0.5);
        expect(context.fillText).toHaveBeenCalledWith(dimmed.text, dimmed.x, 40);
        context.fillText.mockClear();
        paintImmersiveCaptions(context, sample(2.75), font, appearance, 0, 'foreground');
        expect(context.fillText).toHaveBeenCalledExactlyOnceWith('DEF', 35, 40);
    });

    it('paints the surround at the start of a looping video and highlights the same phrase after a loop', async () => {
        const measurementContext = {
            letterSpacing: '0px',
            measureText: text => ({ width: measure(text) + text.length * parseFloat(measurementContext.letterSpacing) }),
        };
        const measurementCanvas = { getContext: () => measurementContext };
        vi.stubGlobal('document', { createElement: () => measurementCanvas });
        try {
            const paint = await createExportCaptionPainter({ cues: captions, duration: 4, loop: true },
                100, 80, { immersive: true, backgroundEnabled: false, fontSizePercent: 125, lineHeight: 2, letterSpacing: 0.1 }, 8, 1.5);
            const highlights = [];
            const context = {
                letterSpacing: '0px', save: vi.fn(), restore: vi.fn(), fillText(text) {
                    if (this.globalAlpha === 1) highlights.push(text);
                },
            };
            const draw = vi.spyOn(context, 'fillText');
            paint(context, 0);
            expect(draw).toHaveBeenCalled();
            expect(context.font).toBe('500 30px system-ui, sans-serif');
            expect(measurementContext.letterSpacing).toBe('3px');
            expect(context.letterSpacing).toBe('3px');
            expect([...new Set(draw.mock.calls.map(([, , y]) => y))]).toEqual([-20, 40, 100]);
            expect(highlights).toEqual([]);
            paint(context, 1.25);
            paint(context, 5.25);
            expect(highlights).toEqual(['AB', 'AB']);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
