import { createCaptionRenderCues, startsCaptionPhrase } from './audioCaptionTrack.js';
import { captionGraphemes, getCaptionLetterTimings } from './audioCaptions.js';
import { DEFAULT_CAPTION_APPEARANCE } from './captionAppearance.js';
import { createCaptionTextSpacing } from './captionTextSpacing.js';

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
        if (!cue.silenceBullet) phrase.parts.push(cue.text.trim());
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
                events.push({ time, pivot: glyphs.length });
            }
            phrase.right = position;
            position += space;
            wordId++;
        }
    }
    events.sort((a, b) => a.time - b.time);
    let pivot = 0;
    for (const event of events) {
        // Overlapping cues can reveal text out of transcript order.
        pivot = Math.max(pivot, event.pivot);
        event.pivot = pivot;
    }
    phrases.forEach((entry, index) => {
        entry.text = entry.parts.join(' ');
        entry.highlightEnd = Math.min(entry.end, phrases[index + 1]?.start ?? Infinity);
    });
    return { glyphs, phrases, events, cycleWidth: position, space };
}

function getHighlightOpacity(glyph, time, reducedMotion) {
    const { phrase } = glyph;
    if (time < phrase.highlightEnd) return 1;
    if (reducedMotion || time >= phrase.highlightEnd + IMMERSIVE_CAPTION_FADE_SECONDS) return 0;
    const delay = PHRASE_STAGGER_SECONDS * glyph.order / Math.max(1, phrase.glyphCount - 1);
    const progress = Math.max(0, Math.min(1, (time - phrase.highlightEnd - delay) / GLYPH_FADE_SECONDS));
    return 1 - progress * progress * (3 - 2 * progress);
}

function appendGlyph(runs, { glyph, x, width, scaleX }, opacity, join) {
    const run = runs.at(-1);
    if (join && run?.opacity === opacity && (run.scaleX ?? 1) === scaleX) {
        run.text += glyph.text;
        run.width = x + width - run.x;
    } else {
        const run = { x, width, text: glyph.text, opacity };
        if (scaleX !== 1) run.scaleX = scaleX;
        runs.push(run);
    }
}

function sameWord(first, second) {
    return first.cycle === second.cycle && first.glyph.wordId === second.glyph.wordId;
}

function justifyLine(entries, left, right, alignEnd, wordSpace) {
    if (!entries.length) return [];
    const first = entries[0];
    const last = entries.at(-1);
    const advance = last.position + last.glyph.width - first.position;
    const wordGaps = entries.slice(1).filter((entry, index) => !sameWord(entries[index], entry)).length;
    // A single word can still fill the row by expanding its letter spacing.
    const stretchLetters = !wordGaps && entries.length > 1;
    const available = right - left;
    const extra = available - advance;
    // Keep some word spacing as the line tightens, then scale any remaining overflow.
    const gap = wordSpace !== undefined && wordGaps && extra < 0
        ? Math.max(-wordSpace / 2, extra / wordGaps)
        : Math.max(0, extra) / (wordGaps || Math.max(1, entries.length - 1));
    const advanceWithGaps = advance + gap * wordGaps;
    const scaleX = wordSpace !== undefined && advanceWithGaps - available > 1e-6 ? available / advanceWithGaps : 1;
    const origin = entries.length === 1 && alignEnd ? right - advance * scaleX : left;
    let added = 0;
    return entries.map((entry, index) => {
        const continuesWord = index > 0 && sameWord(entries[index - 1], entry);
        if (index > 0 && (!continuesWord || stretchLetters)) added += gap;
        return {
            ...entry,
            x: origin + (entry.position - first.position + added) * scaleX,
            width: entry.glyph.width * scaleX,
            scaleX,
            join: continuesWord && !stretchLetters,
        };
    });
}

export function createImmersiveCaptionLayout(captions, width, height, fontSize, measure, {
    lineHeight: lineHeightRatio = DEFAULT_CAPTION_APPEARANCE.lineHeight,
    revealXPercent = DEFAULT_CAPTION_APPEARANCE.revealXPercent,
    revealYPercent = DEFAULT_CAPTION_APPEARANCE.revealYPercent,
    pastOpacityPercent = DEFAULT_CAPTION_APPEARANCE.pastOpacityPercent,
    futureOpacityPercent = DEFAULT_CAPTION_APPEARANCE.futureOpacityPercent,
    keepWordsTogether = DEFAULT_CAPTION_APPEARANCE.keepWordsTogether,
    horizontalPaddingPercent = DEFAULT_CAPTION_APPEARANCE.horizontalPaddingPercent,
    showSilenceBullets = DEFAULT_CAPTION_APPEARANCE.showSilenceBullets,
} = {}) {
    const { glyphs, phrases, events, cycleWidth, space } = measureTranscript(createCaptionRenderCues(captions, showSilenceBullets), measure);
    if (!glyphs.length || !(width > 0 && height > 0 && fontSize > 0)) return () => null;
    const lineHeight = fontSize * lineHeightRatio;
    const inset = width * horizontalPaddingPercent / 100;
    const rightEdge = width - inset;
    const revealX = Math.max(inset, Math.min(rightEdge, width * revealXPercent / 100));
    const revealY = height * revealYPercent / 100;
    const pastOpacity = pastOpacityPercent / 100;
    const futureOpacity = futureOpacityPercent / 100;
    // Use the transcript's average advance once so every full row shifts by the same count.
    const averageAdvance = Math.max(1, cycleWidth / glyphs.length);
    const rowCapacity = available => available > 0 ? Math.max(1, Math.floor(available / averageAdvance)) : 0;
    const fullCount = rowCapacity(rightEdge - inset);
    const leftCount = rowCapacity(revealX - inset);
    const rightCount = rowCapacity(rightEdge - revealX);
    const fitWordSpace = keepWordsTogether && inset === 0 ? undefined : space;
    const leftInset = keepWordsTogether ? 0 : Math.min(space, (revealX - inset) / 2);
    const rightInset = keepWordsTogether ? 0 : Math.min(space, (rightEdge - revealX) / 2);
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

    function glyphAt(index) {
        const cycle = Math.floor(index / glyphs.length);
        const glyph = glyphs[index - cycle * glyphs.length];
        return { glyph, cycle, position: glyph.x + cycle * cycleWidth };
    }

    function takeLine(firstIndex, direction, available, count) {
        if (!keepWordsTogether) {
            return Array.from({ length: count }, (_, offset) => glyphAt(firstIndex + direction * offset));
        }
        if (available <= 0) return [];
        const first = glyphAt(firstIndex);
        const entries = [first];
        let wordStart = 0;
        while (true) {
            const entry = glyphAt(firstIndex + direction * entries.length);
            const previous = entries.at(-1);
            const continuesWord = sameWord(previous, entry);
            const width = direction > 0 ? entry.position + entry.glyph.width - first.position
                : first.position + first.glyph.width - entry.position;
            if (width > available) {
                // Carry a partial word to the next row when this one already has a complete word.
                if (continuesWord && wordStart > 0) entries.length = wordStart;
                break;
            }
            if (!continuesWord) wordStart = entries.length;
            entries.push(entry);
        }
        return entries;
    }

    function arrangeTranscript(pivot, cursor, time, reducedMotion) {
        backdrop = { rows: [], lineHeight };
        revealedRows = [];
        let before = pivot - 1;
        let after = pivot;
        const previous = glyphAt(before);
        const next = glyphAt(after);
        const leftLimit = Math.max(inset + leftInset, Math.min(rightEdge, revealX - cursor + previous.position + previous.glyph.width));
        const rightLimit = Math.max(inset, Math.min(rightEdge - rightInset, revealX - cursor + next.position));

        // Justify each side independently to keep the reveal at its chosen position.
        const left = takeLine(before, -1, leftLimit - inset, leftCount).reverse();
        const right = takeLine(after, 1, rightEdge - rightLimit, rightCount);
        before -= left.length;
        after += right.length;
        const above = [];
        const below = [];
        for (let y = revealY - lineHeight; y + lineHeight / 2 > 0; y -= lineHeight) {
            const previousLine = takeLine(before, -1, rightEdge - inset, fullCount).reverse();
            before -= previousLine.length;
            above.push({ y, entries: justifyLine(previousLine, inset, rightEdge, true, fitWordSpace) });
        }
        for (let y = revealY + lineHeight; y - lineHeight / 2 < height; y += lineHeight) {
            const nextLine = takeLine(after, 1, rightEdge - inset, fullCount);
            after += nextLine.length;
            below.push({ y, entries: justifyLine(nextLine, inset, rightEdge, false, fitWordSpace) });
        }
        const leftEntries = justifyLine(left, inset, leftLimit, true, fitWordSpace);
        const rightEntries = justifyLine(right, rightLimit, rightEdge, false, fitWordSpace);
        const lastLeft = leftEntries.at(-1);
        const firstRight = rightEntries[0];
        if (lastLeft && firstRight && sameWord(lastLeft, firstRight)
            && Math.abs(lastLeft.x + lastLeft.width - firstRight.x) < 1e-6) {
            firstRight.join = true;
        }
        const middle = { y: revealY, entries: [...leftEntries, ...rightEntries] };
        for (const { y, entries } of [...above.reverse(), middle, ...below]) {
            const runs = [];
            const revealed = [];
            for (const [slot, entry] of entries.entries()) {
                const { glyph, cycle, join } = entry;
                const isRevealed = cycle === 0 && time >= (reducedMotion ? glyph.phrase.start : glyph.time);
                appendGlyph(runs, entry, cycle < 0 || isRevealed ? pastOpacity : futureOpacity, join);
                if (isRevealed) revealed.push({ ...entry, slot });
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
            const eventPivot = events[eventIndex]?.pivot ?? 0;
            const previous = eventPivot > 0 ? glyphs[eventPivot - 1] : null;
            const cursor = reducedMotion && latestPhrase ? (latestPhrase.left + latestPhrase.right) / 2
                : previous ? previous.x + previous.width : 0;
            const pivot = reducedMotion || keepWordsTogether ? findBoundary(glyphs, glyph => glyph.x >= cursor) : eventPivot;
            arrangeTranscript(pivot, cursor, time, reducedMotion);
            previousLayoutKey = layoutKey;
        }
        const rows = revealedRows.map(({ y, revealed }) => {
            const runs = [];
            let previousSlot = -2;
            for (const entry of revealed) {
                const { glyph, slot, join } = entry;
                const opacity = getHighlightOpacity(glyph, time, reducedMotion);
                if (opacity > 0) {
                    appendGlyph(runs, entry, opacity, join && slot === previousSlot + 1);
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
        for (const { text, x, opacity, scaleX } of runs) {
            if (opacity === 0) continue;
            context.globalAlpha = opacity;
            if (scaleX !== undefined) {
                context.save();
                context.translate(x, 0);
                context.scale(scaleX, 1);
            }
            const paintX = scaleX === undefined ? x : 0;
            if (!foreground && appearance.backgroundEnabled) paint(text, paintX, y, true);
            paint(text, paintX, y);
            if (scaleX !== undefined) context.restore();
        }
    }
    context.restore();
}

export function paintImmersiveCaptions(context, frame, font, appearance, letterSpacing = 0, layer) {
    if (!layer || layer === 'backdrop') paintLayer(context, frame?.backdrop, font, appearance, letterSpacing, false);
    if (!layer || layer === 'foreground') paintLayer(context, frame?.foreground, font, appearance, letterSpacing, true);
}
