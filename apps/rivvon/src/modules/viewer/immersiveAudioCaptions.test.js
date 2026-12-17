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
    it('moves at a fixed track-wide speed through reveals and silence', () => {
        const cues = [{ start: 1, end: 3, text: 'A B C D', letterTimings: [[2, 1.1], [4, 1.25], [6, 2.5]] }];
        const options = { continuousFlow: true, fixedFlowSpeed: true, showSilenceBullets: false };
        const sample = createImmersiveCaptionLayout(cues, 24, 80, 10, measure, options);
        const getX = time => centerRow(sample(time), 'backdrop').runs.find(run => run.text === 'B').x;
        expect(getX(1.1) - getX(1.2)).toBeCloseTo(2);
        expect(getX(1.8) - getX(1.9)).toBeCloseTo(2);
        expect(getX(1.1) + 5).not.toBeCloseTo(12);
        const highlight = time => sample(time).foreground.rows.flatMap(row => row.runs.map(run => run.text));
        expect(highlight(1.09)).not.toContain('B');
        expect(highlight(1.1)).toContain('B');
        const settings = createImmersiveCaptionLayout(cues, 24, 80, 10, measure, {
            ...options, flowSmoothingMs: 2000, flowRevealTrackingPercent: 100,
        });
        expect(settings(1.1)).toEqual(sample(1.1));
    });

    it('paces automatic bullets from speech in continuous flow and respects the minimum pause', () => {
        const options = { continuousFlow: true, automaticBulletPace: true };
        const automatic = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, options);
        const fixed = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { continuousFlow: true });
        const countBullets = frame => frame.foreground.rows.flatMap(row => row.runs).filter(run => run.text === '•').length;
        expect(countBullets(fixed(1.9))).toBeGreaterThan(0);
        expect(countBullets(automatic(1.9))).toBe(0);
        const paced = automatic(2.45);
        expect(countBullets(paced)).toBeGreaterThan(0);
        const differentFixedRate = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { ...options, silenceBulletsPerSecond: 30 });
        expect(differentFixedRate(2.45)).toEqual(paced);
        const minimumPause = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { ...options, minimumSilencePauseSeconds: 1 });
        expect(countBullets(minimumPause(2.45))).toBe(0);
    });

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

    it('fits an oversized glyph at the reveal point in both layers', () => {
        const cues = [
            { start: 1, end: 2, text: 'AB', letterTimings: [[1, 1.5]] },
        ];
        const measureWide = text => text === ' ' ? 128 : text.length * 300;
        const frame = createImmersiveCaptionLayout(cues, 320, 600, 512, measureWide, { horizontalPaddingPercent: 12.5 })(1);
        const highlight = { text: 'A', x: 40, width: 120, opacity: 1, scaleX: 0.4 };
        expect(frame.foreground.rows[0].runs).toContainEqual(highlight);
        expect(frame.backdrop.rows[0].runs).toContainEqual({ ...highlight, opacity: 0.5 });

        const context = { save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), fillText: vi.fn() };
        paintImmersiveCaptions(context, frame, '500 512px sans-serif', { textColor: '#ffffff' }, 0, 'foreground');
        expect(context.translate).toHaveBeenCalledExactlyOnceWith(40, 0);
        expect(context.scale).toHaveBeenCalledExactlyOnceWith(0.4, 1);
        expect(context.fillText).toHaveBeenCalledExactlyOnceWith('A', 0, 300);

        const wholeWords = createImmersiveCaptionLayout(cues, 320, 600, 512, measureWide, { keepWordsTogether: true })(1);
        expect(wholeWords.foreground.rows[0].runs).toContainEqual({ text: 'A', x: -140, width: 300, opacity: 1 });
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
        const past = centerRow(second, 'backdrop').runs.filter(run => run.opacity === 0.5).at(-1);
        const future = centerRow(second, 'backdrop').runs.find(run => run.opacity === 0.25);
        expect(highlighted).toEqual({ x: 40, width: 10, text: 'AB', opacity: 1 });
        expect(past.text).toMatch(/AB$/);
        expect(past.x + past.width).toBe(50);
        expect(future).toMatchObject({ x: 50, text: 'C' });
        expect(first.activeText).toBe('ABC');
        expect(second.foreground.rows.flatMap(row => row.runs)).toEqual([highlighted]);
        expect(sample(1.1)).toEqual(first);
        expect(sample(1.2)).toEqual(second);
    });

    it('tweens a character into the reveal and hands the same glyph from one row to the row above', () => {
        const cues = [{ start: 1, end: 2, text: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', letterTimings: [[1, 1.2], [2, 1.6]] }];
        const sample = createImmersiveCaptionLayout(cues, 60, 80, 10, measure, { horizontalPaddingPercent: 10 });
        const midway = sample(1.155);
        const clip = { x: 6, width: 48, height: 80 };
        expect(midway.foreground.clip).toBe(midway.backdrop.clip);
        expect(midway.backdrop.clip).toEqual(clip);

        const middle = centerRow(midway, 'backdrop');
        const above = midway.backdrop.rows.find(row => row.y === 26.5);
        const leaving = middle.runs.find(run => run.text === 'X');
        const arriving = above.runs.find(run => run.text === 'X');
        expect(leaving.x).toBeCloseTo(3.5);
        expect(arriving.x).toBeCloseTo(51.5);
        const incoming = middle.runs.find(run => run.text === 'B');
        expect(incoming.x).toBeCloseTo(27.5);
        expect(incoming.opacity).toBe(0.25);
        const highlight = centerRow(midway).runs.at(-1);
        expect(highlight.text).toBe('A');
        expect(middle.runs).toContainEqual({ ...highlight, opacity: 0.5 });

        const landed = centerRow(sample(1.2)).runs.at(-1);
        expect(landed.text.endsWith('B')).toBe(true);
        expect(landed.x + landed.width).toBeCloseTo(30);
        expect(sample(1.155)).toEqual(midway);
        expect(sample(1.155, true).backdrop.clip).toBeUndefined();

        const context = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillText: vi.fn() };
        paintImmersiveCaptions(context, midway, '500 10px sans-serif', { textColor: '#ffffff' });
        expect(context.rect.mock.calls).toEqual([[6, 0, 48, 80], [6, 0, 48, 80]]);
        expect(context.clip).toHaveBeenCalledTimes(2);
    });

    it('starts longer transitions earlier and keeps characters on their timed reveals', () => {
        const normal = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const slower = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { characterTransitionMs: 250 });
        const instant = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { characterTransitionMs: 0 });

        expect(normal(1.1).foreground.clip).toBeUndefined();
        expect(slower(1.1).foreground.clip).toBeDefined();
        expect(centerRow(slower(1.1)).runs.map(run => run.text)).toEqual(['A']);
        expect(centerRow(slower(1.2))).toEqual(centerRow(normal(1.2)));
        expect(instant(1.155)).toEqual(instant(1.1));
    });

    it('flows at a smooth shared pace while highlights follow their own clock', () => {
        const cues = [{ start: 1, end: 3, text: 'A B C D', letterTimings: [[2, 1.1], [4, 1.25], [6, 2.5]] }];
        const sample = createImmersiveCaptionLayout(cues, 24, 80, 10, measure, { continuousFlow: true });
        const getX = (time, letter, y = 40) => sample(time).backdrop.rows.find(row => row.y === y)
            .runs.find(run => run.text === letter).x;
        const highlights = time => sample(time).foreground.rows.flatMap(row => row.runs.map(run => run.text));

        expect(highlights(1.099)).not.toContain('B');
        expect(highlights(1.1)).toContain('B');
        const before = getX(1.099, 'B');
        const reveal = getX(1.1, 'B');
        const after = getX(1.101, 'B');
        expect(before - reveal).toBeGreaterThan(0);
        expect(before - reveal).toBeCloseTo(reveal - after, 3);
        expect(getX(1.101, 'C') - after).toBeCloseTo(10);

        const handoff = sample(1.175);
        expect(handoff.foreground.clip).toBe(handoff.backdrop.clip);
        const leaving = getX(1.175, 'A');
        expect(leaving).toBeLessThan(0);
        expect(leaving + 5).toBeGreaterThan(0);
        expect(getX(1.175, 'A', 26.5)).toBeCloseTo(leaving + 24);
        expect(sample(1.8)).toBe(sample(2));
        expect(sample(1.175)).toEqual(handoff);
        expect(sample(1.175, true).backdrop.clip).toBeUndefined();

        const widerWindow = createImmersiveCaptionLayout(cues, 24, 80, 10, measure, { continuousFlow: true, flowSmoothingMs: 1800 });
        expect(sample(0.4)).toEqual(sample(0));
        expect(widerWindow(0.4).backdrop.rows).not.toEqual(widerWindow(0).backdrop.rows);
        expect(widerWindow(0.4).foreground.rows).toEqual([]);

        const tracking = percent => createImmersiveCaptionLayout(cues, 24, 80, 10, measure, {
            continuousFlow: true, flowRevealTrackingPercent: percent,
        });
        const edgeOfB = (layout, time) => {
            const { x, width } = centerRow(layout(time), 'backdrop').runs.find(run => run.text === 'B');
            return x + width;
        };
        const tight = tracking(100);
        const original = edgeOfB(sample, 1.1);
        expect(original).not.toBeCloseTo(12);
        expect(edgeOfB(tight, 1.1)).toBeCloseTo(12);
        expect(edgeOfB(tracking(50), 1.1)).toBeCloseTo((original + 12) / 2);
        const beforeReveal = edgeOfB(tight, 1.099);
        const afterReveal = edgeOfB(tight, 1.101);
        expect(beforeReveal).toBeGreaterThan(12);
        expect(afterReveal).toBeLessThan(12);
        expect(beforeReveal - 12).toBeCloseTo(12 - afterReveal);
        expect(tight(1.099).foreground.rows.flatMap(row => row.runs.map(run => run.text))).not.toContain('B');
    });

    it('justifies both edges with optional whole-word wrapping and preserves the centered reveal', () => {
        const words = ['Alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'];
        const captions = [
            { start: 1, end: 2, text: words.join(' '), letterTimings: [[1, 1.2]] },
        ];
        const frame = createImmersiveCaptionLayout(captions, 140, 80, 10, measure, { keepWordsTogether: true })(1);
        const split = createImmersiveCaptionLayout(captions, 140, 80, 10, measure)(1);
        for (const { y, runs } of frame.backdrop.rows) {
            expect(runs[0].x).toBeCloseTo(0);
            expect(runs.at(-1).x + runs.at(-1).width).toBeCloseTo(140);
            if (y !== 40) expect(runs.every(run => words.includes(run.text))).toBe(true);
        }
        const [highlight] = centerRow(frame).runs;
        expect(highlight.x + highlight.width).toBe(70);
        expect(centerRow(frame, 'backdrop').runs).toContainEqual({ ...highlight, opacity: 0.5 });
        expect(split.backdrop.rows.filter(row => row.y !== 40)
            .some(row => row.runs.some(run => !words.includes(run.text)))).toBe(true);
    });

    it('shifts every row by one character through reveals with different glyph widths', () => {
        const text = 'Abcdef Wghij Klmnop Qrstuv Xyz';
        const timings = [...text.matchAll(/\S/g)].map(({ index }, order) => [index, 1 + order / 10]);
        const measureVariable = text => [...text].reduce((width, char) => width + (/[A-Z]/.test(char) ? 15 : 5), 0);
        const sample = createImmersiveCaptionLayout([{ start: 1, end: 5, text, letterTimings: timings }],
            100, 160, 10, measureVariable);
        const transcript = text.replaceAll(' ', '');
        const repeated = transcript.repeat(3);
        const rowText = row => row.runs.map(run => run.text).join('');
        for (const [index, [, time]] of timings.slice(1).entries()) {
            const previous = sample(timings[index][1]).backdrop.rows;
            const current = sample(time).backdrop.rows;
            expect(previous.length).toBeGreaterThan(10);
            for (const [rowIndex, oldRow] of previous.entries()) {
                const before = rowText(oldRow);
                const start = repeated.indexOf(before);
                expect(start).toBeGreaterThanOrEqual(0);
                expect(rowText(current[rowIndex])).toBe(repeated.slice(start + 1, start + 1 + before.length));
                const { y, runs } = current[rowIndex];
                expect(runs[0].x).toBeCloseTo(0);
                expect(runs.at(-1).x + runs.at(-1).width).toBeCloseTo(100);
                if (y === 80) {
                    const lastRevealed = runs.filter(run => run.opacity === 0.5).at(-1);
                    expect(lastRevealed.x + lastRevealed.width).toBeCloseTo(50);
                }
            }
        }
    });

    it('places the reveal at the selected percentages and fills the rows above and below it', () => {
        const sample = createImmersiveCaptionLayout(captions, 200, 120, 10, measure, { revealXPercent: 68, revealYPercent: 25 });
        const frame = sample(1.2);
        const row = frame.foreground.rows.find(row => row.y === 30);
        const highlight = row.runs.at(-1);
        expect(highlight.x + highlight.width).toBeCloseTo(136);
        expect(frame.backdrop.rows[0].y).toBe(3);
        expect(frame.backdrop.rows.at(-1).y).toBe(124.5);
    });

    it('handles reveal points at the corners without reserving space outside the viewport', () => {
        const atTopRight = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { revealXPercent: 100, revealYPercent: 0 });
        const top = atTopRight(1.2);
        const topHighlight = top.foreground.rows.find(row => row.y === 0).runs.at(-1);
        expect(topHighlight.x + topHighlight.width).toBe(100);
        expect(top.backdrop.rows[0].y).toBe(0);

        const atBottomLeft = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { revealXPercent: 0, revealYPercent: 100 });
        const bottom = atBottomLeft(1.2);
        const bottomRow = bottom.backdrop.rows.at(-1);
        expect(bottomRow.y).toBe(80);
        expect(bottomRow.runs[0]).toMatchObject({ x: 0, text: 'C' });
        expect(bottomRow.runs.at(-1).x + bottomRow.runs.at(-1).width).toBe(100);
        expect(bottom.foreground.rows.at(-1).y).toBe(66.5);
    });

    it('leaves the requested padding on both sides and keeps the reveal inside it', () => {
        const sample = createImmersiveCaptionLayout(captions, 200, 80, 10, measure, {
            horizontalPaddingPercent: 10, revealXPercent: 100,
        });
        const frame = sample(1.2);
        for (const { runs } of frame.backdrop.rows) {
            expect(runs[0].x).toBeCloseTo(20);
            expect(runs.at(-1).x + runs.at(-1).width).toBeCloseTo(180);
        }
        const highlight = centerRow(frame).runs.at(-1);
        expect(highlight.x + highlight.width).toBeCloseTo(180);
    });

    it('keeps ended phrases visible and highlights only the latest active phrase', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { showSilenceBullets: false });
        const gap = sample(2.2);
        expect(gap.activeText).toBe('');
        expect(centerRow(sample(2.5)).runs.find(run => run.opacity === 1).text).toBe('DEF');
        expect(centerRow(sample(2.75), 'backdrop').runs.filter(run => run.opacity === 0.5).map(run => run.text))
            .toEqual(['F', 'ABC', 'DEF']);
        const finished = sample(5);
        expect(finished.activeText).toBe('');
        expect(new Set(centerRow(finished, 'backdrop').runs.map(run => run.opacity))).toEqual(new Set([0.5, 0.25]));
    });

    it('fades the completed phrase gradually in letter order between caption events', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { showSilenceBullets: false });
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
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { showSilenceBullets: false });
        const frame = sample(1, true);
        expect(centerRow(frame).runs.find(run => run.opacity === 1).text).toBe('ABC');
        expect(sample(1.9, true)).toEqual(frame);
        const gap = sample(2, true);
        expect(centerRow(gap).runs).toEqual([]);
        expect(centerRow(gap, 'backdrop').runs.filter(run => run.opacity === 0.5).at(-1).text).toBe('ABC');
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

    it('hides transparent past text and paints upcoming text at its own opacity', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { pastOpacityPercent: 0, futureOpacityPercent: 70 });
        const frame = sample(1.2);
        const alphas = [];
        const context = { save: vi.fn(), restore: vi.fn(), fillText: vi.fn(() => alphas.push(context.globalAlpha)) };
        const appearance = { backgroundEnabled: false, textColor: '#ffffff' };
        paintImmersiveCaptions(context, frame, '500 10px sans-serif', appearance, 0, 'backdrop');
        expect(new Set(alphas)).toEqual(new Set([0.7]));
        alphas.length = 0;
        paintImmersiveCaptions(context, frame, '500 10px sans-serif', appearance, 0, 'foreground');
        expect(alphas).toEqual([1]);
    });

    it('keeps the dim copy stable behind the artwork while the foreground fades to transparent', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { showSilenceBullets: false });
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

    it('advances silence bullets through the reveal with no bullet text for assistive technology', () => {
        const sample = createImmersiveCaptionLayout(captions, 100, 80, 10, measure);
        const highlights = time => sample(time).foreground.rows.flatMap(row => row.runs)
            .filter(run => run.opacity === 1 && run.text === '•');
        expect(highlights(1.84)).toHaveLength(0);
        expect(highlights(1.85)).toHaveLength(1);
        expect(highlights(2.1)).toHaveLength(2);
        expect(highlights(2.35)).toHaveLength(3);
        expect(sample(2.35).activeText).toBe('');
        expect(sample(2.5).activeText).toBe('DEF');

        const slower = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { silenceBulletsPerSecond: 2 });
        const hasBullet = time => slower(time).foreground.rows.some(row => row.runs.some(run => run.text === '•'));
        expect(hasBullet(2.09)).toBe(false);
        expect(hasBullet(2.1)).toBe(true);

        const delayed = createImmersiveCaptionLayout(captions, 100, 80, 10, measure, { minimumSilencePauseSeconds: 0.7 });
        const foregroundHasBullet = time => delayed(time).foreground.rows.some(row => row.runs.some(run => run.text === '•'));
        expect(foregroundHasBullet(2.29)).toBe(false);
        expect(foregroundHasBullet(2.31)).toBe(true);

        const singlePhrase = [captions[0], { ...captions[1], phraseStart: false }];
        const atPause = options => createImmersiveCaptionLayout(singlePhrase, 100, 80, 10, measure, options)(2.1);
        const bullets = frame => frame.foreground.rows.flatMap(row => row.runs).filter(run => run.text === '•');
        expect(bullets(atPause())).toHaveLength(0);
        expect(bullets(atPause({ includePausesWithinPhrases: true }))).toHaveLength(2);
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
                100, 80, { immersive: true, backgroundEnabled: false, fontSizePercent: 125, lineHeight: 2, letterSpacing: 0.1,
                    characterTransitionMs: 180 }, 8, 1.5);
            const highlights = [];
            const context = {
                letterSpacing: '0px', save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
                translate: vi.fn(), scale: vi.fn(), fillText(text) {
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
            paint(context, 1.05);
            paint(context, 5.05);
            expect(context.clip).toHaveBeenCalledTimes(4);
            expect(highlights).toEqual(['A', 'A']);
            paint(context, 1.25);
            paint(context, 5.25);
            expect(highlights).toEqual(['A', 'A', 'AB', 'AB']);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
