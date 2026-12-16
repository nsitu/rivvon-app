import { startsCaptionPhrase } from './audioCaptionTrack.js';
import { captionGraphemes, getCaptionLetterTimings } from './audioCaptions.js';
import { DEFAULT_CAPTION_APPEARANCE } from './captionAppearance.js';
import { createCaptionTextSpacing } from './captionTextSpacing.js';

const PAST_OPACITY = 0.5;
const FUTURE_OPACITY = 0.25;
export const CAPTION_BACKDROP_KEY = Symbol('caption-backdrop');
const GLYPH_FADE_SECONDS = 0.45;
const PHRASE_STAGGER_SECONDS = 0.3;
export const IMMERSIVE_CAPTION_FADE_SECONDS = GLYPH_FADE_SECONDS + PHRASE_STAGGER_SECONDS;

function findBoundary(items, isAfter) {
    let low = 0;
    let high = items.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (isAfter(items[middle])) high = middle;
        else low = middle + 1;
    }
    return low;
}

function measureTranscript(captions, measure) {
    const glyphs = [];
    const phrases = [];
    const events = [];
    const space = Math.max(1, measure(' '));
    let position = 0;
    let wordId = 0;
    let phrase;
    for (const [index, cue] of captions.entries()) {
        if (startsCaptionPhrase(cue, captions[index - 1]?.start, phrase?.end)) {
            phrase = { start: cue.start, end: cue.end, left: position, right: position, parts: [], glyphCount: 0 };
            phrases.push(phrase);
        }
        phrase.end = Math.max(phrase.end, cue.end);
        phrase.parts.push(cue.text.trim());
        const timings = getCaptionLetterTimings(cue, captions[index + 1]?.start);
        let timingIndex = 0;
        let time = cue.start;
        for (const word of cue.text.matchAll(/\S+/gu)) {
            let prefix = '';
            let prefixWidth = 0;
            for (const { segment, index: offset } of captionGraphemes(word[0])) {
                while (timingIndex < timings.length && timings[timingIndex][0] <= word.index + offset) {
                    time = timings[timingIndex++][1];
                }
                prefix += segment;
                const width = measure(prefix);
                const advance = Math.max(0, width - prefixWidth);
                glyphs.push({ text: segment, x: position, width: advance, time, phrase, wordId, order: phrase.glyphCount++ });
                position += advance;
                prefixWidth = width;
                events.push({ time, edge: position });
            }
            phrase.right = position;
            position += space;
            wordId++;
        }
    }
    events.sort((a, b) => a.time - b.time);
    let edge = 0;
    for (const event of events) {
        // Overlapping cues can reveal text out of transcript order.
        edge = Math.max(edge, event.edge);
        event.edge = edge;
    }
    phrases.forEach((entry, index) => {
        entry.text = entry.parts.join(' ');
        entry.highlightEnd = Math.min(entry.end, phrases[index + 1]?.start ?? Infinity);
    });
    return { glyphs, phrases, events, cycleWidth: position };
}

function getHighlightOpacity(glyph, time, reducedMotion) {
    const { phrase } = glyph;
    if (time < phrase.highlightEnd) return 1;
    if (reducedMotion || time >= phrase.highlightEnd + IMMERSIVE_CAPTION_FADE_SECONDS) return 0;
    const delay = PHRASE_STAGGER_SECONDS * glyph.order / Math.max(1, phrase.glyphCount - 1);
    const progress = Math.max(0, Math.min(1, (time - phrase.highlightEnd - delay) / GLYPH_FADE_SECONDS));
    return 1 - progress * progress * (3 - 2 * progress);
}

function appendGlyph(runs, glyph, x, opacity, space) {
    const run = runs.at(-1);
    if (space !== null && run?.opacity === opacity) {
        run.text += space + glyph.text;
        run.width = x + glyph.width - run.x;
    } else {
        runs.push({ x, width: glyph.width, text: glyph.text, opacity });
    }
}

export function createImmersiveCaptionLayout(captions, width, height, fontSize, measure, lineHeightRatio = DEFAULT_CAPTION_APPEARANCE.lineHeight) {
    const { glyphs, phrases, events, cycleWidth } = measureTranscript(captions, measure);
    if (!glyphs.length || !(width > 0 && height > 0 && fontSize > 0)) return () => null;
    const lineHeight = fontSize * lineHeightRatio;
    const inset = Math.min(fontSize * 0.6, width / 8);
    const rowWidth = width - 2 * inset;
    const rowsOnEachSide = Math.ceil(height / (2 * lineHeight));
    const checkpoints = [...new Set([
        ...events.map(event => event.time),
        ...phrases.flatMap(phrase => [phrase.start, phrase.highlightEnd, phrase.highlightEnd + IMMERSIVE_CAPTION_FADE_SECONDS]),
    ])]
        .sort((a, b) => a - b);
    let previousCheckpoint;
    let previousReducedMotion;
    let previousFrame;
    let previousLayoutKey;
    let backdrop;
    let revealedRows;

    function arrangeTranscript(cursor, time, reducedMotion) {
        backdrop = { rows: [], lineHeight };
        revealedRows = [];
        for (let row = -rowsOnEachSide; row <= rowsOnEachSide; row++) {
            const y = height / 2 + row * lineHeight;
            if (y + lineHeight / 2 <= 0 || y - lineHeight / 2 >= height) continue;
            // A fixed-width strip folds into rows around the centered reveal point.
            const start = cursor + (row - 0.5) * rowWidth;
            const end = start + rowWidth;
            let cycle = Math.floor(start / cycleWidth);
            let origin = cycle * cycleWidth;
            const startInCycle = start - origin;
            let index = findBoundary(glyphs, glyph => glyph.x >= startInCycle);
            // A large glyph can reach the reveal point even when its start is offscreen.
            const crossing = glyphs[index - 1];
            if (crossing && crossing.width > rowWidth / 2 && crossing.x + crossing.width > startInCycle) index--;
            const runs = [];
            const revealed = [];
            let slot = 0;
            let previousWord;
            let previousCycle;
            while (true) {
                if (index === glyphs.length) {
                    index = 0;
                    cycle++;
                    origin = cycle * cycleWidth;
                }
                const glyph = glyphs[index++];
                const position = origin + glyph.x;
                if (position >= end) break;
                const x = inset + position - start;
                const isRevealed = cycle === 0 && time >= (reducedMotion ? glyph.phrase.start : glyph.time);
                const space = glyph.wordId === previousWord && cycle === previousCycle ? '' : ' ';
                appendGlyph(runs, glyph, x, cycle < 0 || isRevealed ? PAST_OPACITY : FUTURE_OPACITY, space);
                if (isRevealed) revealed.push({ glyph, x, slot, space });
                slot++;
                previousWord = glyph.wordId;
                previousCycle = cycle;
            }
            backdrop.rows.push({ y, runs });
            if (revealed.length) revealedRows.push({ y, revealed });
        }
    }

    return (time, reducedMotion = false) => {
        if (!Number.isFinite(time)) return null;
        const checkpoint = findBoundary(checkpoints, value => value > time);
        const fadingPhrase = phrases[findBoundary(phrases, phrase => phrase.highlightEnd > time) - 1];
        const fading = !reducedMotion && fadingPhrase && time < fadingPhrase.highlightEnd + IMMERSIVE_CAPTION_FADE_SECONDS;
        if (!fading && checkpoint === previousCheckpoint && reducedMotion === previousReducedMotion) return previousFrame;
        const phraseIndex = findBoundary(phrases, phrase => phrase.start > time) - 1;
        const latestPhrase = phrases[phraseIndex];
        const activePhrase = latestPhrase && time < latestPhrase.highlightEnd ? latestPhrase : null;
        const eventIndex = findBoundary(events, event => event.time > time) - 1;
        const layoutKey = reducedMotion ? phraseIndex : eventIndex;
        if (layoutKey !== previousLayoutKey || reducedMotion !== previousReducedMotion) {
            const cursor = reducedMotion && latestPhrase ? (latestPhrase.left + latestPhrase.right) / 2 : events[eventIndex]?.edge ?? 0;
            arrangeTranscript(cursor, time, reducedMotion);
            previousLayoutKey = layoutKey;
        }
        const rows = revealedRows.map(({ y, revealed }) => {
            const runs = [];
            let previousSlot = -2;
            for (const { glyph, x, slot, space } of revealed) {
                const opacity = getHighlightOpacity(glyph, time, reducedMotion);
                if (opacity > 0) {
                    appendGlyph(runs, glyph, x, opacity, slot === previousSlot + 1 ? space : null);
                    previousSlot = slot;
                }
            }
            return { y, runs };
        });
        previousFrame = { backdrop, foreground: { rows, lineHeight }, activeText: activePhrase?.text ?? '' };
        previousCheckpoint = checkpoint;
        previousReducedMotion = reducedMotion;
        return previousFrame;
    };
}

function paintLayer(context, layer, font, appearance, letterSpacing, foreground) {
    if (!layer) return;
    context.save();
    context.font = font;
    const { paint } = createCaptionTextSpacing(context, letterSpacing);
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = layer.lineHeight * 0.06;
    context.strokeStyle = appearance.backgroundColor;
    for (const { y, runs } of layer.rows) {
        if (foreground && appearance.backgroundEnabled) {
            context.fillStyle = appearance.backgroundColor;
            for (const run of runs) {
                context.globalAlpha = run.opacity;
                context.fillRect(run.x, y - layer.lineHeight / 2, run.width, layer.lineHeight);
            }
        }
        context.fillStyle = appearance.textColor;
        for (const { text, x, opacity } of runs) {
            context.globalAlpha = opacity;
            if (!foreground && appearance.backgroundEnabled) paint(text, x, y, true);
            paint(text, x, y);
        }
    }
    context.restore();
}

export function paintImmersiveCaptions(context, frame, font, appearance, letterSpacing = 0, layer) {
    if (!layer || layer === 'backdrop') paintLayer(context, frame?.backdrop, font, appearance, letterSpacing, false);
    if (!layer || layer === 'foreground') paintLayer(context, frame?.foreground, font, appearance, letterSpacing, true);
}
