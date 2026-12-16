const TIMESTAMP = '(?:(\\d{2,}):)?(\\d{1,2}):([0-5]\\d)(?:[.,](\\d{1,3}))?';
const TIMING_LINE = new RegExp(`^${TIMESTAMP}\\s*-->\\s*${TIMESTAMP}$`);
export const MAX_CAPTIONS = 2000;
export const PHRASE_MARKER = '[New phrase]';
export const LETTER_REVEAL_MARKER = '[Reveal letters]';
const MAX_CAPTION_LENGTH = 500;

function readTime([hours, minutes, seconds, fraction]) {
    return Number(hours || 0) * 3600 + Number(minutes) * 60
        + Number(seconds) + Number(`0.${fraction || 0}`);
}

export function parseAudioCaptions(input, duration) {
    if (!input.trim()) return [];
    const blocks = input.trim().replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/);
    if (blocks.length > MAX_CAPTIONS) throw new Error(`Use at most ${MAX_CAPTIONS} captions.`);
    return blocks.map((block, index) => {
        const lines = block.trim().split('\n');
        const markers = new Set();
        while ([PHRASE_MARKER, LETTER_REVEAL_MARKER].includes(lines[0]?.trim())) {
            markers.add(lines.shift().trim());
        }
        if (/^\d+$/.test(lines[0]?.trim())) lines.shift();
        const timing = TIMING_LINE.exec(lines.shift()?.trim());
        if (!timing) throw new Error(`Caption ${index + 1} needs a start and end time, for example 00:01.000 --> 00:03.500.`);
        const start = readTime(timing.slice(1, 5));
        const end = readTime(timing.slice(5, 9));
        if (!(start < Math.min(end, duration) && end <= duration + 0.001)) {
            throw new Error(`Caption ${index + 1} must end after it starts and fit within the audio duration.`);
        }
        const text = lines.join('\n').trim();
        if (!text || text.length > MAX_CAPTION_LENGTH) {
            throw new Error(`Caption ${index + 1} needs 1 to ${MAX_CAPTION_LENGTH} characters of text.`);
        }
        return {
            start, end: Math.min(end, duration), text,
            ...(markers.has(PHRASE_MARKER) && { phraseStart: true }),
            ...(markers.has(LETTER_REVEAL_MARKER) && { revealLetters: true }),
        };
    }).sort((a, b) => a.start - b.start);
}

export function trimAudioCaptions(captions, start, end, playbackRate) {
    const trimmed = [];
    let phraseStart = false;
    for (const cue of captions) {
        // A trim can remove the first word of a phrase while keeping later words.
        phraseStart ||= cue.phraseStart === true;
        if (!(cue.start < end && cue.end > start)) continue;
        trimmed.push({
            start: (Math.max(cue.start, start) - start) / playbackRate,
            end: (Math.min(cue.end, end) - start) / playbackRate,
            text: cue.text,
            ...(phraseStart && { phraseStart }),
            ...(cue.revealLetters && { revealLetters: true }),
        });
        phraseStart = false;
    }
    return trimmed;
}

function formatTime(ms, separator) {
    const pad = (value, size = 2) => String(value).padStart(size, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
}

export function formatAudioCaptions(captions, { numbered = false, includeEditorMarkers = false } = {}) {
    const separator = numbered ? ',' : '.';
    return (captions ?? []).map((cue, index) => {
        // Avoid shifting existing millisecond timestamps due to floating-point error.
        const start = Math.floor(cue.start * 1000 + 1e-7);
        const end = Math.ceil(cue.end * 1000 - 1e-7);
        const number = numbered ? `${index + 1}\n` : '';
        const phraseMarker = includeEditorMarkers && cue.phraseStart ? `${PHRASE_MARKER}\n` : '';
        const revealMarker = includeEditorMarkers && cue.revealLetters ? `${LETTER_REVEAL_MARKER}\n` : '';
        return `${phraseMarker}${revealMarker}${number}${formatTime(start, separator)} --> ${formatTime(end, separator)}\n${cue.text}`;
    }).join('\n\n');
}

export function getActiveCaption(captions, time) {
    if (!captions?.length || !Number.isFinite(time)) return '';
    const active = [];
    for (const cue of captions) {
        if (cue.start > time) break;
        if (time < cue.end) active.push(cue.text);
    }
    return active.join('\n');
}
