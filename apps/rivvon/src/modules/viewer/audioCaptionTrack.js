import { captionLines, getCaptionLetterTimings } from './audioCaptions.js';
import { DEFAULT_CAPTION_APPEARANCE, normalizeSilenceBulletsPerSecond } from './captionAppearance.js';
import { createCaptionTextSpacing } from './captionTextSpacing.js';

const ARRIVAL_FRACTION = 0.56;
const MAX_NUDGE_SECONDS = 0.15;
const HOLD_SECONDS = 0.45;
const FADE_SECONDS = 0.45;
const TIME_EPSILON = 1e-7;

export const CAPTION_FONT_WEIGHT = 500;
const CAPTION_WORD_PADDING_EM = 0.3;
const CAPTION_VERTICAL_PADDING_EM = 0.35;

export function getCaptionWordPadding(viewportWidth, fontSize) {
    return Math.min(fontSize * CAPTION_WORD_PADDING_EM, viewportWidth * 0.1);
}

export function getCaptionVerticalPadding(fontSize, pixelScale = 1) {
    return Math.min(fontSize, 32 * pixelScale) * CAPTION_VERTICAL_PADDING_EM;
}

export function startsCaptionPhrase(cue, previousStart, phraseEnd) {
    return phraseEnd === undefined
        || (cue.start !== previousStart && (cue.phraseStart || cue.start >= phraseEnd + HOLD_SECONDS + FADE_SECONDS));
}

export function createCaptionRenderCues(captions, {
    showSilenceBullets = DEFAULT_CAPTION_APPEARANCE.showSilenceBullets,
    includePausesWithinPhrases = DEFAULT_CAPTION_APPEARANCE.includePausesWithinPhrases,
    silenceBulletsPerSecond,
    minimumSilencePauseSeconds = DEFAULT_CAPTION_APPEARANCE.minimumSilencePauseSeconds,
    schedulePauseBullets,
} = {}) {
    if (!showSilenceBullets) return captions;

    const bulletInterval = 1 / normalizeSilenceBulletsPerSecond(silenceBulletsPerSecond);
    const firstBulletDelay = Math.max(bulletInterval, minimumSilencePauseSeconds);
    const renderCues = [];
    let phraseEnd;
    let coveredUntil = -Infinity;
    let previousWordEnd;

    function getPauseBullets(from, to) {
        if (!Number.isFinite(from) || !Number.isFinite(to) || from + minimumSilencePauseSeconds >= to - TIME_EPSILON) return [];
        if (schedulePauseBullets) return schedulePauseBullets(from, to, minimumSilencePauseSeconds);
        const first = from + firstBulletDelay;
        const times = [];
        for (let step = 0; first + step * bulletInterval < to - TIME_EPSILON; step++) {
            times.push(first + step * bulletInterval);
        }
        return times;
    }

    function appendBullets(times, to, phraseStart = false) {
        for (const [index, start] of times.entries()) {
            const end = schedulePauseBullets ? times[index + 1] ?? to : Math.min(to, start + bulletInterval);
            renderCues.push({
                start, end, text: '•', silenceBullet: true,
                ...(index === 0 && phraseStart && { phraseStart: true }),
            });
        }
    }

    for (const [index, cue] of captions.entries()) {
        const nextStart = captions[index + 1]?.start;
        const phraseStart = startsCaptionPhrase(cue, captions[index - 1]?.start, phraseEnd);
        phraseEnd = phraseStart ? cue.end : Math.max(phraseEnd, cue.end);
        const timings = getCaptionLetterTimings(cue, nextStart);
        let timingIndex = 0;
        let time = cue.start;
        let lastWordTime;
        let chunkOffset = 0;
        let chunkStart = cue.start;
        let chunkTimingIndex = 0;
        let afterInsertedPause = false;

        function appendChunk(endOffset, endTimingIndex) {
            const letterTimings = timings.slice(chunkTimingIndex, endTimingIndex)
                .map(([offset, timestamp]) => [offset - chunkOffset, timestamp]);
            renderCues.push({
                start: chunkStart, end: cue.end, text: cue.text.slice(chunkOffset, endOffset).trimEnd(), letterTimings,
                phraseStart: chunkOffset === 0 && (cue.phraseStart || afterInsertedPause && phraseStart),
            });
        }

        for (const word of cue.text.matchAll(/\S+/gu)) {
            const wordTimingIndex = timingIndex;
            while (timingIndex < timings.length && timings[timingIndex][0] <= word.index) {
                time = timings[timingIndex++][1];
            }
            if (lastWordTime === undefined && (phraseStart || includePausesWithinPhrases)
                && cue.start >= coveredUntil && time <= (nextStart ?? Infinity)) {
                const bullets = getPauseBullets(previousWordEnd, time);
                afterInsertedPause = bullets.length > 0;
                if (afterInsertedPause) {
                    appendBullets(bullets, time, phraseStart);
                    chunkStart = time;
                    chunkTimingIndex = timingIndex;
                }
            } else if (includePausesWithinPhrases && lastWordTime !== undefined && time <= (nextStart ?? Infinity)) {
                const silenceStart = Math.max(lastWordTime, coveredUntil);
                const bullets = getPauseBullets(silenceStart, time);
                if (bullets.length) {
                    appendChunk(word.index, wordTimingIndex);
                    appendBullets(bullets, time);
                    chunkOffset = word.index;
                    chunkStart = time;
                    chunkTimingIndex = timingIndex;
                }
            }
            const wordEnd = word.index + word[0].length;
            while (timingIndex < timings.length && timings[timingIndex][0] < wordEnd) {
                time = timings[timingIndex++][1];
            }
            lastWordTime = time;
        }

        if (chunkOffset || afterInsertedPause) appendChunk(cue.text.length, timings.length);
        else renderCues.push(cue.revealLetters ? { ...cue, letterTimings: timings } : cue);
        if (lastWordTime !== undefined) previousWordEnd = Math.max(coveredUntil, timings.length ? lastWordTime : cue.end);
        coveredUntil = Math.max(coveredUntil, cue.end);
    }
    return renderCues;
}

export function createMeasuredAudioCaptionTrack(captions, viewportWidth, fontSize, context, letterSpacing = 0, appearance) {
    const padding = getCaptionWordPadding(viewportWidth, fontSize);
    const { measure } = createCaptionTextSpacing(context, letterSpacing);
    return createAudioCaptionTrack(captions, viewportWidth, text => {
        const textWidth = Math.max(...captionLines(text).map(measure));
        return Math.ceil(textWidth + 2 * padding);
    }, padding, appearance);
}

export function createAudioCaptionTrack(captions, viewportWidth, measure, edgePadding = 0, appearance) {
    const renderCues = createCaptionRenderCues(captions, appearance);
    const inset = Math.min(edgePadding, viewportWidth / 4);
    const maxCueWidth = viewportWidth - 2 * inset;
    const anchor = viewportWidth * ARRIVAL_FRACTION;
    const measureCue = text => text ? Math.min(maxCueWidth, measure(text)) : 0;
    const entries = [];
    const arrivals = [];
    let phrase;
    for (const [index, cue] of renderCues.entries()) {
        const width = measureCue(cue.text);
        const previous = arrivals.at(-1);
        const sameStart = previous?.start === cue.start;
        if (startsCaptionPhrase(cue, previous?.start, phrase?.end)) {
            phrase = { first: index, end: cue.end, width: 0 };
        }
        phrase.end = Math.max(phrase.end, cue.end);
        // Shift a wide cue's landing left so its full width remains readable.
        const left = Math.min(anchor, viewportWidth - inset - width) - phrase.width;
        const letterTimings = getCaptionLetterTimings(cue, renderCues[index + 1]?.start);
        const reveals = letterTimings.map(([offset, time]) => {
            const text = cue.text.slice(0, offset).trimEnd();
            return { time, text, width: measureCue(text) };
        });
        if (reveals.length || cue.silenceBullet) phrase.hasLetterTiming = true;
        entries.push({ text: cue.text, offset: phrase.width, width, reveals, silenceBullet: cue.silenceBullet });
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

        if (arrival.phrase.hasLetterTiming) {
            // Anchor the growing edge so each reveal moves the line by just the added width.
            // Wrap a wide cue within the space between the inset and that edge.
            const cues = [];
            let right = anchor;
            for (let index = arrival.last; index >= arrival.phrase.first && right > 0; index--) {
                const entry = entries[index];
                const pending = entry.reveals.at(-1)?.time > time && entry.reveals.find(reveal => reveal.time > time);
                const { text, width: measuredWidth } = pending || entry;
                const width = Math.min(measuredWidth, anchor - inset);
                if (!width) continue;
                right -= width;
                cues.push({ index, text, x: right, width, ...(entry.silenceBullet && { silenceBullet: true }) });
            }
            if (!cues.length) return null;
            const x = Math.max(0, right - inset);
            return { cues: cues.reverse(), opacity, background: { x, width: anchor + inset - x } };
        }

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
            const { text, offset, width } = entries[index];
            const x = left + offset;
            if (x + width <= 0) break;
            cues.push({ index, text, x, width });
        }
        const x = Math.max(0, left - inset);
        return {
            cues: cues.reverse(),
            opacity,
            background: { x, width: Math.min(viewportWidth, left + right + inset) - x },
        };
    };
}
