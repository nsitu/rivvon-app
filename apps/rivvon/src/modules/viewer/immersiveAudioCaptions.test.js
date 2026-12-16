import { describe, expect, it, vi } from 'vitest';
import { createImmersiveCaptionLayout, paintImmersiveCaptions } from './immersiveAudioCaptions.js';
import { createExportCaptionPainter } from './exportAudioCaptions.js';

const captions = [
    { start: 1, end: 2, text: 'ABC', letterTimings: [[1, 1.2], [2, 1.6]] },
    { start: 2.5, end: 3, text: 'DEF', phraseStart: true },
];
const measure = text => text.length * 5;
const centerRow = frame => frame.rows.find(row => row.y === 40);

describe('immersive audio captions', () => {
    it('moves the revealed letters through the center and fills both sides with dim transcript copies', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const before = sample(0);
        expect(before.rows[0].runs.some(run => run.opacity === 0.5)).toBe(true);
        expect(before.rows.at(-1).runs.some(run => run.opacity === 0.25)).toBe(true);
        expect(before.rows.flatMap(row => row.runs).some(run => run.opacity === 1)).toBe(false);

        const first = sample(1);
        const second = sample(1.2);
        const highlighted = centerRow(second).runs.find(run => run.opacity === 1);
        const past = centerRow(second).runs.find(run => run.opacity === 0.5);
        const future = centerRow(second).runs.find(run => run.opacity === 0.25);
        expect(highlighted).toEqual({ x: 40, width: 10, text: 'AB', opacity: 1 });
        expect(past.x + past.width).toBeLessThan(highlighted.x);
        expect(future).toMatchObject({ x: 50, text: expect.stringMatching(/^C DEF/) });
        expect(first.activeText).toBe('ABC');
        expect(second.rows.flatMap(row => row.runs).filter(run => run.opacity === 1)).toEqual([highlighted]);
        expect(sample(1.1)).toEqual(first);
        expect(sample(1.2)).toEqual(second);
    });

    it('keeps ended phrases visible and highlights only the latest active phrase', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const gap = sample(2.2);
        expect(gap.activeText).toBe('');
        expect(centerRow(gap).runs.find(run => run.opacity === 0.5).text).toMatch(/ABC$/);
        expect(centerRow(sample(2.5)).runs.find(run => run.opacity === 1).text).toBe('DEF');
        const finished = sample(5);
        expect(finished.activeText).toBe('');
        expect(centerRow(finished).runs.map(run => run.opacity)).toEqual([0.5, 0.25]);
    });

    it('holds the transcript still within a phrase when reduced motion is enabled', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const frame = sample(1, true);
        expect(centerRow(frame).runs.find(run => run.opacity === 1).text).toBe('ABC');
        expect(sample(1.9, true)).toEqual(frame);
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
        expect(context.restore).toHaveBeenCalledOnce();
    });

    it('paints the surround at the start of a looping video and highlights the same phrase after a loop', async () => {
        const measurementCanvas = { getContext: () => ({ measureText: text => ({ width: measure(text) }) }) };
        vi.stubGlobal('document', { createElement: () => measurementCanvas });
        try {
            const paint = await createExportCaptionPainter({ cues: captions, duration: 4, loop: true },
                100, 80, { immersive: true, backgroundEnabled: false }, 8);
            const highlights = [];
            const context = {
                save: vi.fn(), restore: vi.fn(), fillText(text) {
                    if (this.globalAlpha === 1) highlights.push(text);
                },
            };
            const draw = vi.spyOn(context, 'fillText');
            paint(context, 0);
            expect(draw).toHaveBeenCalled();
            expect(highlights).toEqual([]);
            paint(context, 1.25);
            paint(context, 5.25);
            expect(highlights).toEqual(['AB', 'AB']);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
