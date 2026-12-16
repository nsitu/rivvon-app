import { CAPTION_LINE_HEIGHT, startsCaptionPhrase } from './audioCaptionTrack.js';
import { captionGraphemes, getCaptionLetterTimings } from './audioCaptions.js';

const PAST_OPACITY = 0.5;
const FUTURE_OPACITY = 0.25;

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
            phrase = { start: cue.start, end: cue.end, left: position, right: position, parts: [] };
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
                glyphs.push({ text: segment, x: position, width: advance, time, phrase, wordId });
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
    for (const entry of phrases) entry.text = entry.parts.join(' ');
    return { glyphs, phrases, events, cycleWidth: position };
}

export function createImmersiveCaptionLayout(captions, width, height, fontSize, measure) {
    const { glyphs, phrases, events, cycleWidth } = measureTranscript(captions, measure);
    if (!glyphs.length || !(width > 0 && height > 0 && fontSize > 0)) return () => null;
    const lineHeight = fontSize * CAPTION_LINE_HEIGHT;
    const inset = Math.min(fontSize * 0.6, width / 8);
    const rowWidth = width - 2 * inset;
    const rowsOnEachSide = Math.ceil(height / (2 * lineHeight));
    const checkpoints = [...new Set([...events.map(event => event.time), ...phrases.flatMap(phrase => [phrase.start, phrase.end])])]
        .sort((a, b) => a - b);
    let previousCheckpoint;
    let previousReducedMotion;
    let previousFrame;

    return (time, reducedMotion = false) => {
        if (!Number.isFinite(time)) return null;
        const checkpoint = findBoundary(checkpoints, value => value > time);
        if (checkpoint === previousCheckpoint && reducedMotion === previousReducedMotion) return previousFrame;
        const latestPhrase = phrases[findBoundary(phrases, phrase => phrase.start > time) - 1];
        const activePhrase = latestPhrase && time < latestPhrase.end ? latestPhrase : null;
        const event = events[findBoundary(events, event => event.time > time) - 1];
        const cursor = reducedMotion && latestPhrase ? (latestPhrase.left + latestPhrase.right) / 2 : event?.edge ?? 0;
        const rows = [];
        for (let row = -rowsOnEachSide; row <= rowsOnEachSide; row++) {
            const y = height / 2 + row * lineHeight;
            if (y + lineHeight / 2 <= 0 || y - lineHeight / 2 >= height) continue;
            // A fixed-width strip folds into rows around the centered reveal point.
            const start = cursor + (row - 0.5) * rowWidth;
            const end = start + rowWidth;
            let cycle = Math.floor(start / cycleWidth);
            let origin = cycle * cycleWidth;
            let index = findBoundary(glyphs, glyph => glyph.x >= start - origin);
            const runs = [];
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
                const revealed = reducedMotion ? glyph.phrase.start <= time : glyph.time <= time;
                let opacity = FUTURE_OPACITY;
                if (cycle < 0 || (cycle === 0 && revealed)) {
                    opacity = cycle === 0 && glyph.phrase === activePhrase ? 1 : PAST_OPACITY;
                }
                const run = runs.at(-1);
                if (run?.opacity === opacity) {
                    const space = glyph.wordId === previousWord && cycle === previousCycle ? '' : ' ';
                    run.text += space + glyph.text;
                    run.width = x + glyph.width - run.x;
                } else {
                    runs.push({ x, width: glyph.width, text: glyph.text, opacity });
                }
                previousWord = glyph.wordId;
                previousCycle = cycle;
            }
            rows.push({ y, runs });
        }
        previousFrame = { rows, lineHeight, activeText: activePhrase?.text ?? '' };
        previousCheckpoint = checkpoint;
        previousReducedMotion = reducedMotion;
        return previousFrame;
    };
}

export function paintImmersiveCaptions(context, frame, font, appearance) {
    if (!frame) return;
    context.save();
    context.font = font;
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    context.lineWidth = frame.lineHeight * 0.06;
    context.strokeStyle = appearance.backgroundColor;
    for (const { y, runs } of frame.rows) {
        if (appearance.backgroundEnabled) {
            context.globalAlpha = 1;
            context.fillStyle = appearance.backgroundColor;
            for (const run of runs) {
                if (run.opacity === 1) {
                    context.fillRect(run.x, y - frame.lineHeight / 2, run.width, frame.lineHeight);
                }
            }
        }
        context.fillStyle = appearance.textColor;
        for (const { text, x, opacity } of runs) {
            context.globalAlpha = opacity;
            if (appearance.backgroundEnabled && opacity < 1) context.strokeText(text, x, y);
            context.fillText(text, x, y);
        }
    }
    context.restore();
}
