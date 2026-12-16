type LetterTiming = [offset: number, time: number];
type Caption = { start: number; end: number; text: string; phraseStart?: boolean; revealLetters?: boolean; letterTimings?: LetterTiming[] };

export function normalizeAudioCaptions(input: unknown, duration: number): string | null {
    if (!Array.isArray(input) || input.length > 2000) return null;
    const captions: Caption[] = [];
    for (const cue of input) {
        if (typeof cue?.start !== 'number' || typeof cue?.end !== 'number'
            || !Number.isFinite(cue.start) || !Number.isFinite(cue.end)
            || cue.start < 0 || cue.start >= cue.end || cue.end > duration
            || typeof cue.text !== 'string' || !cue.text.trim() || cue.text.length > 500
            || (cue.phraseStart !== undefined && typeof cue.phraseStart !== 'boolean')
            || (cue.revealLetters !== undefined && typeof cue.revealLetters !== 'boolean')) return null;
        const text = cue.text.trim();
        let letterTimings: LetterTiming[] | undefined;
        if (cue.letterTimings !== undefined) {
            const leading = cue.text.length - cue.text.trimStart().length;
            if (!Array.isArray(cue.letterTimings) || cue.letterTimings.length > text.length) return null;
            let previousOffset = leading - 1;
            let previousTime = cue.start;
            letterTimings = [];
            for (const timing of cue.letterTimings) {
                if (!Array.isArray(timing) || timing.length !== 2) return null;
                const [offset, time] = timing;
                if (!Number.isInteger(offset) || offset <= previousOffset || offset >= leading + text.length
                    || !Number.isFinite(time) || time <= previousTime || time >= cue.end) return null;
                letterTimings.push([offset - leading, time]);
                previousOffset = offset;
                previousTime = time;
            }
        }
        captions.push({
            start: cue.start, end: cue.end, text,
            ...(cue.phraseStart && { phraseStart: true }),
            ...(letterTimings?.length ? { letterTimings } : cue.revealLetters && { revealLetters: true }),
        });
    }
    const json = JSON.stringify(captions.sort((a, b) => a.start - b.start));
    return new TextEncoder().encode(json).length <= 262144 ? json : null;
}
