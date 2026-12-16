const ARRIVAL_FRACTION = 0.56;
const MAX_NUDGE_SECONDS = 0.15;
const HOLD_SECONDS = 0.45;
const FADE_SECONDS = 0.45;
const REVEAL_FRACTION = 0.85;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export const CAPTION_FONT_WEIGHT = 500;
export const CAPTION_LINE_HEIGHT = 1.35;
export const CAPTION_WORD_PADDING_EM = 0.3;
export const CAPTION_VERTICAL_PADDING_EM = 0.35;

export function captionLines(text) {
    return text.split('\n').map(line => line.trim().replace(/\s+/g, ' '));
}

export function createMeasuredAudioCaptionTrack(captions, viewportWidth, fontSize, context) {
    const padding = fontSize * CAPTION_WORD_PADDING_EM;
    return createAudioCaptionTrack(captions, viewportWidth, text => {
        const textWidth = Math.max(...captionLines(text).map(line => context.measureText(line).width));
        return Math.ceil(textWidth + 2 * padding);
    }, padding);
}

export function createAudioCaptionTrack(captions, viewportWidth, measure, edgePadding = 0) {
    const inset = Math.min(edgePadding, viewportWidth / 4);
    const maxCueWidth = viewportWidth - 2 * inset;
    const entries = [];
    const arrivals = [];
    let phrase;
    for (const [index, cue] of captions.entries()) {
        const width = Math.min(maxCueWidth, measure(cue.text));
        const previous = arrivals.at(-1);
        const sameStart = previous?.start === cue.start;
        if (!phrase || (!sameStart && (cue.phraseStart || cue.start >= phrase.end + HOLD_SECONDS + FADE_SECONDS))) {
            phrase = { first: index, end: cue.end, width: 0 };
        }
        phrase.end = Math.max(phrase.end, cue.end);
        // Shift a wide cue's landing left so its full width remains readable.
        const left = Math.min(viewportWidth * ARRIVAL_FRACTION, viewportWidth - inset - width) - phrase.width;
        const text = cue.revealLetters ? captionLines(cue.text).join('\n') : cue.text;
        let reveal;
        if (cue.revealLetters) {
            const ends = Array.from(graphemes.segment(text))
                .filter(({ segment }) => /\S/.test(segment))
                .map(({ segment, index }) => index + segment.length);
            const nextStart = captions[index + 1]?.start ?? Infinity;
            // Finish early enough to leave the complete word readable.
            const end = nextStart > cue.start ? Math.min(cue.end, nextStart) : cue.end;
            reveal = { start: cue.start, duration: (end - cue.start) * REVEAL_FRACTION, ends };
        }
        entries.push({ text, offset: phrase.width, width, reveal });
        phrase.width += width;
        const arrival = { start: cue.start, last: index, phrase, left, right: phrase.width };
        if (sameStart) arrivals[arrivals.length - 1] = arrival;
        else arrivals.push(arrival);
    }

    return (time) => {
        if (!Number.isFinite(time)) return null;
        let low = 0;
        let high = arrivals.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (arrivals[middle].start <= time) low = middle + 1;
            else high = middle;
        }
        const arrival = arrivals[low - 1];
        if (!arrival) return null;
        const opacity = 1 - Math.max(0, time - arrival.phrase.end - HOLD_SECONDS) / FADE_SECONDS;
        if (opacity <= 0) return null;

        let { left, right } = arrival;
        const next = arrivals[low];
        if (next?.phrase === arrival.phrase) {
            // Keep the line still until the final part of the interval before the next cue.
            const duration = Math.min(MAX_NUDGE_SECONDS, (next.start - arrival.start) / 2);
            const fraction = Math.max(0, 1 - (next.start - time) / duration);
            const progress = fraction * fraction * (3 - 2 * fraction);
            left += (next.left - left) * progress;
            right += (next.right - right) * progress;
        }

        const cues = [];
        for (let index = arrival.last; index >= arrival.phrase.first; index--) {
            const { text, offset, width, reveal } = entries[index];
            const x = left + offset;
            if (x + width <= 0) break;
            const cue = { index, text, x, width };
            if (reveal && time < reveal.start + reveal.duration) {
                const fraction = (time - reveal.start) / reveal.duration;
                const visibleEnd = reveal.ends[Math.floor(fraction * (reveal.ends.length - 1))];
                if (visibleEnd < text.length) cue.visibleEnd = visibleEnd;
            }
            cues.push(cue);
        }
        const x = Math.max(0, left - inset);
        return {
            cues: cues.reverse(),
            opacity,
            background: { x, width: Math.min(viewportWidth, left + right + inset) - x },
        };
    };
}
