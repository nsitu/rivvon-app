type Caption = { start: number; end: number; text: string; phraseStart?: boolean; revealLetters?: boolean };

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
        captions.push({
            start: cue.start, end: cue.end, text: cue.text.trim(),
            ...(cue.phraseStart && { phraseStart: true }),
            ...(cue.revealLetters && { revealLetters: true }),
        });
    }
    const json = JSON.stringify(captions.sort((a, b) => a.start - b.start));
    return new TextEncoder().encode(json).length <= 262144 ? json : null;
}
