import { createCaptionRenderCues, startsCaptionPhrase } from './audioCaptionTrack.js';
import { captionGraphemes, getCaptionLetterTimings } from './audioCaptions.js';
import { DEFAULT_CAPTION_APPEARANCE, MAX_SILENCE_BULLETS_PER_SECOND, MIN_SILENCE_BULLETS_PER_SECOND } from './captionAppearance.js';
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

function createAutomaticBulletSchedule(captions, measure, window) {
    const { glyphs, events, space } = measureTranscript(captions, measure);
    const bulletAdvance = Math.max(1, measure('•') + space);
    const positionAt = index => {
        const glyph = glyphs[(events[index]?.pivot ?? 0) - 1];
        return glyph ? glyph.x + glyph.width : 0;
    };
    function estimateRate(start, end) {
        const first = findBoundary(events, event => event.time >= start);
        const last = findBoundary(events, event => event.time > end);
        const advance = positionAt(last - 1) - positionAt(first - 1);
        if (!advance) return DEFAULT_CAPTION_APPEARANCE.silenceBulletsPerSecond;
        return Math.min(MAX_SILENCE_BULLETS_PER_SECOND, Math.max(MIN_SILENCE_BULLETS_PER_SECOND, advance / (window * bulletAdvance)));
    }

    return (from, to, minimumPause) => {
        const duration = to - from;
        const incoming = estimateRate(from - window, from);
        const outgoing = estimateRate(to, to + window);
        const edge = Math.min(window, duration / 2);
        const middle = MIN_SILENCE_BULLETS_PER_SECOND + ((incoming + outgoing) / 2 - MIN_SILENCE_BULLETS_PER_SECOND)
            * Math.min(1, (2 * window / duration) ** 2);
        const coastEnd = duration - edge;
        // Integrate a smooth speed ramp to get distance in units of one bullet advance.
        function ramp(time, startRate, endRate) {
            const progress = time / edge;
            return time * startRate + (endRate - startRate) * edge * progress ** 3 * (1 - progress / 2);
        }
        const entryDistance = ramp(edge, incoming, middle);
        const coastDistance = entryDistance + (coastEnd - edge) * middle;
        function distance(time) {
            if (time <= edge) return ramp(time, incoming, middle);
            if (time <= coastEnd) return entryDistance + (time - edge) * middle;
            return coastDistance + ramp(time - coastEnd, middle, outgoing);
        }

        const times = [];
        const total = distance(duration);
        let lower = minimumPause;
        for (let target = Math.max(1, distance(lower)); target < total - 1e-7; target++) {
            let upper = duration;
            let left = lower;
            for (let step = 0; step < 24; step++) {
                const midpoint = (left + upper) / 2;
                if (distance(midpoint) < target) left = midpoint;
                else upper = midpoint;
            }
            if (from + upper >= to) break;
            lower = upper;
            times.push(from + upper);
        }
        return times;
    };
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

function prepareRowMotion(beforeRows, afterRows, leftEdge, rightEdge) {
    return beforeRows.map(({ y, entries: before }, rowIndex) => {
        const after = afterRows[rowIndex].entries;
        const from = new Map(before.map(entry => [entry.index, entry]));
        const to = new Map(after.map(entry => [entry.index, entry]));
        const leaving = before.filter(entry => !to.has(entry.index));
        const lastLeaving = leaving.at(-1);
        const exitEdge = lastLeaving ? lastLeaving.x + lastLeaving.width : 0;
        const firstEntering = after.find(entry => !from.has(entry.index));
        // A glyph that changes rows travels through both edges at the same progress.
        const exits = leaving.map(entry => ({ entry, x: entry.x, targetX: leftEdge + entry.x - exitEdge, join: entry.join }));
        const arrivals = after.map((entry, index) => {
            const previous = from.get(entry.index);
            return {
                entry,
                x: previous?.x ?? rightEdge + entry.x - firstEntering.x,
                targetX: entry.x,
                scaleX: previous?.scaleX ?? entry.scaleX,
                join: entry.join && (previous ? previous.join : index > 0 && !from.has(after[index - 1].index)),
            };
        });
        return { y, exits, arrivals };
    });
}

function interpolateRows(rows, progress) {
    return rows.map(({ y, exits, arrivals }) => ({
        y,
        entries: [...exits, ...arrivals].map(({ entry, x, targetX, scaleX = entry.scaleX, join = false }) => {
            const nextScale = scaleX + (entry.scaleX - scaleX) * progress;
            return { ...entry, x: x + (targetX - x) * progress, scaleX: nextScale, width: entry.glyph.width * nextScale, join };
        }),
    }));
}

function easeReveal(progress, followsMotion, continuesMotion) {
    if (followsMotion && continuesMotion) return progress;
    if (followsMotion) {
        const remaining = 1 - progress;
        return 1 - remaining * remaining * (2 - remaining);
    }
    if (continuesMotion) return progress * progress * (2 - progress);
    return progress * progress * (3 - 2 * progress);
}

function createRevealTracking(events, getCursor, leadSeconds) {
    const segments = events.map(({ time, pivot }, index) => {
        const previous = events[index - 1];
        const startTime = Math.max(previous?.time ?? -Infinity, time - leadSeconds);
        const start = getCursor(previous?.pivot ?? 0);
        const end = getCursor(pivot);
        const duration = time - startTime;
        return { time, startTime, start, end, duration, speed: (end - start) / duration };
    });
    return time => {
        const index = findBoundary(segments, segment => segment.time > time);
        const segment = segments[index];
        const previous = segments[index - 1];
        if (!segment || time <= segment.startTime) return previous?.end ?? 0;
        const next = segments[index + 1];
        // Share a slope at adjacent reveals and ease to rest where there is a gap.
        const startSpeed = previous?.time === segment.startTime ? Math.min(previous.speed, segment.speed) : 0;
        const endSpeed = next?.startTime === segment.time ? Math.min(segment.speed, next.speed) : 0;
        const progress = (time - segment.startTime) / segment.duration;
        const remaining = 1 - progress;
        const distance = (segment.end - segment.start) * progress ** 2 * (3 - 2 * progress);
        const tangent = segment.duration * progress * remaining * (remaining * startSpeed - progress * endSpeed);
        return segment.start + distance + tangent;
    };
}

export function createImmersiveCaptionLayout(captions, width, height, fontSize, measure, {
    lineHeight: lineHeightRatio = DEFAULT_CAPTION_APPEARANCE.lineHeight,
    revealXPercent = DEFAULT_CAPTION_APPEARANCE.revealXPercent,
    revealYPercent = DEFAULT_CAPTION_APPEARANCE.revealYPercent,
    pastOpacityPercent = DEFAULT_CAPTION_APPEARANCE.pastOpacityPercent,
    futureOpacityPercent = DEFAULT_CAPTION_APPEARANCE.futureOpacityPercent,
    continuousFlow = DEFAULT_CAPTION_APPEARANCE.continuousFlow,
    fixedFlowSpeed = DEFAULT_CAPTION_APPEARANCE.fixedFlowSpeed,
    flowSmoothingMs = DEFAULT_CAPTION_APPEARANCE.flowSmoothingMs,
    flowRevealTrackingPercent = DEFAULT_CAPTION_APPEARANCE.flowRevealTrackingPercent,
    keepWordsTogether = DEFAULT_CAPTION_APPEARANCE.keepWordsTogether,
    characterTransitionMs = DEFAULT_CAPTION_APPEARANCE.characterTransitionMs,
    horizontalPaddingPercent = DEFAULT_CAPTION_APPEARANCE.horizontalPaddingPercent,
    showSilenceBullets,
    includePausesWithinPhrases,
    silenceBulletsPerSecond,
    minimumSilencePauseSeconds,
    automaticBulletPace = DEFAULT_CAPTION_APPEARANCE.automaticBulletPace,
} = {}) {
    const flowSmoothingSeconds = (fixedFlowSpeed ? DEFAULT_CAPTION_APPEARANCE.flowSmoothingMs : flowSmoothingMs) / 1000;
    // Estimate pace from the original speech timings before any generated bullets can affect it.
    const schedulePauseBullets = continuousFlow && automaticBulletPace && showSilenceBullets !== false
        ? createAutomaticBulletSchedule(captions, measure, flowSmoothingSeconds) : undefined;
    const renderCues = createCaptionRenderCues(captions, {
        showSilenceBullets, includePausesWithinPhrases, silenceBulletsPerSecond, minimumSilencePauseSeconds, schedulePauseBullets,
    });
    const { glyphs, phrases, events, cycleWidth, space } = measureTranscript(renderCues, measure);
    if (!glyphs.length || !(width > 0 && height > 0 && fontSize > 0)) return () => null;
    const lineHeight = fontSize * lineHeightRatio;
    const transitionSeconds = characterTransitionMs / 1000;
    const trackingWeight = flowRevealTrackingPercent / 100;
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
    const motionEvents = [];
    if (continuousFlow || !keepWordsTogether && transitionSeconds > 0) {
        for (const event of events) {
            const previous = motionEvents.at(-1);
            if (event.pivot === previous?.pivot) continue;
            if (event.time === previous?.time) motionEvents[motionEvents.length - 1] = event;
            else motionEvents.push(event);
        }
    }
    const firstReveal = motionEvents[0];
    const lastReveal = motionEvents.at(-1);
    let constantSpeed;
    if (continuousFlow && fixedFlowSpeed && firstReveal) {
        const elapsed = lastReveal.time - firstReveal.time;
        constantSpeed = elapsed > 0 ? (getCursor(lastReveal.pivot) - getCursor(firstReveal.pivot)) / elapsed
            : getCursor(firstReveal.pivot) / Math.max(0.001, phrases.at(-1).end - firstReveal.time);
    }
    const trackReveal = continuousFlow && !fixedFlowSpeed && trackingWeight > 0
        ? createRevealTracking(motionEvents, getCursor, flowSmoothingSeconds / 2) : null;
    let previousCheckpoint;
    let previousReducedMotion;
    let previousFrame;
    let previousLayoutKey;
    let preparedMotionIndex;
    let preparedMotion;
    let backdrop;
    let revealedRows;

    function glyphAt(index) {
        const cycle = Math.floor(index / glyphs.length);
        const glyph = glyphs[index - cycle * glyphs.length];
        return { index, glyph, cycle, position: glyph.x + cycle * cycleWidth };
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

    function arrangeTranscript(pivot, cursor) {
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
        return [...above.reverse(), middle, ...below];
    }

    function getCursor(pivot) {
        const previous = glyphs[pivot - 1];
        return previous ? previous.x + previous.width : 0;
    }

    function getFlowCursor(time) {
        if (constantSpeed !== undefined) return getCursor(firstReveal.pivot) + (time - firstReveal.time) * constantSpeed;
        if (trackingWeight === 1 && trackReveal) return trackReveal(time);
        const halfWindow = flowSmoothingSeconds / 2;
        const first = findBoundary(motionEvents, event => event.time + halfWindow > time);
        let previousTarget = getCursor(motionEvents[first - 1]?.pivot ?? 0);
        let cursor = previousTarget;
        // Spread each forward advance across an overlapping window with smooth speed and acceleration.
        for (let index = first; index < motionEvents.length; index++) {
            const event = motionEvents[index];
            const progress = Math.min(1, (time - (event.time - halfWindow)) / flowSmoothingSeconds);
            if (progress <= 0) break;
            const target = getCursor(event.pivot);
            const eased = progress ** 3 * (10 + progress * (-15 + 6 * progress));
            cursor += (target - previousTarget) * eased;
            previousTarget = target;
        }
        return trackReveal ? cursor + (trackReveal(time) - cursor) * trackingWeight : cursor;
    }

    function arrangeFlow(cursor) {
        const rowWidth = rightEdge - inset;
        const firstRow = Math.floor((-revealY - lineHeight / 2) / lineHeight) + 1;
        const lastRow = Math.ceil((height - revealY + lineHeight / 2) / lineHeight) - 1;
        const rows = [];
        for (let row = firstRow; row <= lastRow; row++) {
            const origin = cursor + row * rowWidth + inset - revealX;
            // Draw a margin beyond the clip so glyphs can enter and leave without popping in.
            const start = origin - fontSize;
            const end = origin + rowWidth + fontSize;
            const cycle = Math.floor(start / cycleWidth);
            const offset = start - cycle * cycleWidth;
            const first = findBoundary(glyphs, glyph => glyph.x + glyph.width > offset);
            const entries = [];
            for (let index = cycle * glyphs.length + first; ; index++) {
                const entry = glyphAt(index);
                if (entry.position >= end) break;
                entries.push({
                    ...entry, x: inset + entry.position - origin, width: entry.glyph.width, scaleX: 1,
                    join: entries.length > 0 && sameWord(entries.at(-1), entry),
                });
            }
            rows.push({ y: revealY + row * lineHeight, entries });
        }
        return rows;
    }

    function prepareLayers(rows, time, reducedMotion, clip) {
        backdrop = { rows: [], lineHeight, ...(clip && { clip }) };
        revealedRows = [];
        for (const { y, entries } of rows) {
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
        const flowing = continuousFlow && !reducedMotion;
        const flowCursor = flowing ? getFlowCursor(time) : undefined;
        const motionIndex = reducedMotion || flowing ? motionEvents.length : findBoundary(motionEvents, event => event.time > time);
        const motion = motionEvents[motionIndex];
        const previousMotion = motionEvents[motionIndex - 1];
        const motionStart = motion ? Math.max(previousMotion?.time ?? 0, motion.time - transitionSeconds) : 0;
        const moving = motion && time > motionStart;
        const stable = flowing ? flowCursor === previousLayoutKey : !moving && !previousFrame?.backdrop.clip;
        if (stable && !fading
            && checkpoint === previousCheckpoint && reducedMotion === previousReducedMotion) return previousFrame;
        const phraseIndex = findBoundary(phrases, phrase => phrase.start > time) - 1;
        const latestPhrase = phrases[phraseIndex];
        const activePhrase = latestPhrase && time < latestPhrase.highlightEnd ? latestPhrase : null;
        const eventIndex = findBoundary(events, event => event.time > time) - 1;
        const layoutKey = reducedMotion ? phraseIndex : eventIndex;
        if (flowing) {
            if (flowCursor !== previousLayoutKey || previousReducedMotion || checkpoint !== previousCheckpoint) {
                prepareLayers(arrangeFlow(flowCursor), time, false, { x: inset, width: rightEdge - inset, height });
                previousLayoutKey = flowCursor;
            }
        } else if (moving) {
            if (motionIndex !== preparedMotionIndex) {
                const beforePivot = previousMotion?.pivot ?? 0;
                preparedMotion = prepareRowMotion(arrangeTranscript(beforePivot, getCursor(beforePivot)),
                    arrangeTranscript(motion.pivot, getCursor(motion.pivot)), inset, rightEdge);
                preparedMotionIndex = motionIndex;
            }
            const progress = (time - motionStart) / (motion.time - motionStart);
            const nextMotion = motionEvents[motionIndex + 1];
            const eased = easeReveal(progress, motionStart === previousMotion?.time,
                nextMotion && nextMotion.time - transitionSeconds <= motion.time);
            prepareLayers(interpolateRows(preparedMotion, eased), time, false, { x: inset, width: rightEdge - inset, height });
            previousLayoutKey = undefined;
        } else if (layoutKey !== previousLayoutKey || reducedMotion !== previousReducedMotion) {
            const eventPivot = events[eventIndex]?.pivot ?? 0;
            const cursor = reducedMotion && latestPhrase ? (latestPhrase.left + latestPhrase.right) / 2
                : getCursor(eventPivot);
            const pivot = reducedMotion || keepWordsTogether ? findBoundary(glyphs, glyph => glyph.x >= cursor) : eventPivot;
            prepareLayers(arrangeTranscript(pivot, cursor), time, reducedMotion);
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
        previousFrame = {
            backdrop,
            foreground: { rows, lineHeight, ...(backdrop.clip && { clip: backdrop.clip }) },
            activeText: activePhrase?.text ?? '',
        };
        previousCheckpoint = checkpoint;
        previousReducedMotion = reducedMotion;
        return previousFrame;
    };
}

function paintLayer(context, layer, font, appearance, letterSpacing, foreground) {
    if (!layer) return;
    context.save();
    if (layer.clip) {
        const { x, width, height } = layer.clip;
        context.beginPath();
        context.rect(x, 0, width, height);
        context.clip();
    }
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
