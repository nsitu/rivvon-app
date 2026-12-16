const TIMESTAMP = '(?:(\\d{2,}):)?(\\d{1,2}):([0-5]\\d)(?:[.,](\\d{1,3}))?';
const TIMING_LINE = new RegExp(`^${TIMESTAMP}\\s*-->\\s*${TIMESTAMP}$`);
const VTT_TIME = '(?:(\\d{2,}):)?([0-5]\\d):([0-5]\\d)\\.(\\d{3})';
const VTT_TIMING_LINE = new RegExp(`^${VTT_TIME}[ \\t]+-->[ \\t]+${VTT_TIME}(?:[ \\t]+.*)?$`);
const VTT_INLINE_TIME = new RegExp(`^<${VTT_TIME}>$`);
const VTT_HEADER = /^WEBVTT(?:[ \t].*)?(?:\n|$)/;
const VTT_ENTITIES = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f', quot: '"', apos: "'" };
export const MAX_CAPTIONS = 2000;
export const PHRASE_MARKER = '[New phrase]';
export const LETTER_REVEAL_MARKER = '[Reveal letters]';
const MAX_CAPTION_LENGTH = 500;
const REVEAL_FRACTION = 0.85;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function captionGraphemes(text) {
    return graphemes.segment(text);
}

export function captionLines(text) {
    return text.split('\n').map(line => line.trim().replace(/\s+/g, ' '));
}

export function getCaptionLetterTimings(cue, nextStart = Infinity) {
    // Each entry pairs a UTF-16 offset into cue.text with an absolute time in seconds.
    if (cue.letterTimings) return cue.letterTimings;
    if (!cue.revealLetters) return [];
    const offsets = Array.from(captionGraphemes(cue.text))
        .filter(({ segment }) => /\S/.test(segment))
        .map(({ index }) => index).slice(1);
    // Previously saved letter cues used estimates within each word.
    const end = nextStart > cue.start ? Math.min(cue.end, nextStart) : cue.end;
    const step = (end - cue.start) * REVEAL_FRACTION / offsets.length;
    return offsets.map((offset, index) => [offset, cue.start + (index + 1) * step]);
}

function readCaptionTime([hours, minutes, seconds, fraction]) {
    return Number(hours || 0) * 3600 + Number(minutes) * 60
        + Number(seconds) + Number(`0.${fraction || 0}`);
}

function parseLegacyCaptions(input, duration) {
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
        const start = readCaptionTime(timing.slice(1, 5));
        const end = readCaptionTime(timing.slice(5, 9));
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

function decodeVttText(text) {
    return text.replace(/&(amp|lt|gt|nbsp|lrm|rlm|quot|apos|#\d+|#[xX][\da-fA-F]+);/g, (_entity, name) => {
        if (name[0] !== '#') return VTT_ENTITIES[name];
        const value = Number(name.slice(1).replace(/^[xX]/, '0x'));
        return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '\ufffd';
    });
}

function readVttPayload(payload, start, end, label) {
    let text = '';
    let previous = start;
    const timings = new Map();
    const parts = payload.replace(/<rt>[^]*?<\/rt>/g, '').split(/(<[^<>\n]*>)/);
    for (const part of parts) {
        const stamp = VTT_INLINE_TIME.exec(part);
        if (stamp) {
            const time = readCaptionTime(stamp.slice(1));
            if (!(time > previous && time < end)) throw new Error(`${label} needs increasing inline times within the cue.`);
            timings.set(text.length, time);
            previous = time;
        } else if (!/^<[^<>\n]*>$/.test(part)) {
            text += decodeVttText(part);
        }
    }
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_CAPTION_LENGTH) {
        throw new Error(`${label} needs 1 to ${MAX_CAPTION_LENGTH} characters of text.`);
    }
    const leading = text.length - text.trimStart().length;
    const letterTimings = new Map();
    for (const [offset, time] of timings) {
        const adjusted = Math.max(0, offset - leading);
        if (adjusted < trimmed.length) letterTimings.set(adjusted, time);
    }
    return { text: trimmed, ...(letterTimings.size && { letterTimings: [...letterTimings] }) };
}

export function parseAudioCaptions(input, duration) {
    const source = input.trim().replace(/\r\n?/g, '\n');
    if (!VTT_HEADER.test(source)) return parseLegacyCaptions(source, duration);
    const [header, ...blocks] = source.split(/\n[ \t]*\n+/);
    if (header.includes('-->')) throw new Error('Leave a blank line after the WebVTT header.');
    const cues = blocks.filter(block => !/^(?:NOTE(?:[ \t]|\n|$)|(?:STYLE|REGION)(?:\n|$))/.test(block));
    if (cues.length > MAX_CAPTIONS) throw new Error(`Use at most ${MAX_CAPTIONS} captions.`);
    return cues.map((block, index) => {
        const lines = block.split('\n');
        const label = `Caption ${index + 1}`;
        const id = lines[0].includes('-->') ? '' : lines.shift();
        const timing = VTT_TIMING_LINE.exec(lines.shift()?.trim());
        if (!timing) throw new Error(`${label} needs a WebVTT start and end time.`);
        const start = readCaptionTime(timing.slice(1, 5));
        const end = readCaptionTime(timing.slice(5, 9));
        if (!(start < Math.min(end, duration) && end <= duration + 0.001)) {
            throw new Error(`${label} must end after it starts and fit within the audio duration.`);
        }
        const payload = readVttPayload(lines.join('\n'), start, Math.min(end, duration), label);
        return { start, end: Math.min(end, duration), ...payload, ...(/^rivvon-phrase-\d+$/.test(id) && { phraseStart: true }) };
    }).sort((a, b) => a.start - b.start);
}

function formatVttTime(ms) {
    const pad = (value, size = 2) => String(value).padStart(size, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
}

function escapeVttText(text) {
    return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function formatAudioCaptions(captions) {
    if (!captions?.length) return '';
    const blocks = ['WEBVTT'];
    const cues = [...captions].sort((a, b) => a.start - b.start);
    let hasInlineTimes = false;
    cues.forEach((cue, index) => {
        const start = Math.floor(cue.start * 1000 + 1e-7);
        const end = Math.max(start + 1, Math.ceil(cue.end * 1000 - 1e-7));
        const times = new Map();
        for (const [offset, time] of getCaptionLetterTimings(cue, cues[index + 1]?.start)) {
            const ms = Math.min(end - 1, Math.round(time * 1000));
            if (ms > start && !times.has(ms)) times.set(ms, offset);
        }
        let text = escapeVttText(cue.text);
        if (times.size) {
            hasInlineTimes = true;
            let from = 0;
            text = '';
            for (const [ms, offset] of times) {
                if (offset > from) text += `<c>${escapeVttText(cue.text.slice(from, offset))}</c>`;
                text += `<${formatVttTime(ms)}>`;
                from = offset;
            }
            text += `<c>${escapeVttText(cue.text.slice(from))}</c>`;
        }
        // Cue identifiers preserve Rivvon's phrase breaks across WebVTT edits and imports.
        const id = cue.phraseStart ? `rivvon-phrase-${index + 1}\n` : '';
        blocks.push(`${id}${formatVttTime(start)} --> ${formatVttTime(end)}\n${text}`);
    });
    if (hasInlineTimes) blocks.splice(1, 0, 'STYLE\n::cue(c:future) { visibility: hidden; }');
    return `${blocks.join('\n\n')}\n`;
}

export function trimAudioCaptions(captions, start, end, playbackRate) {
    const trimmed = [];
    let phraseStart = false;
    for (const cue of captions) {
        // A trim can remove the first word of a phrase while keeping later words.
        phraseStart ||= cue.phraseStart === true;
        if (!(cue.start < end && cue.end > start)) continue;
        const from = Math.max(cue.start, start);
        const to = Math.min(cue.end, end);
        const text = cue.text.slice(0, cue.letterTimings?.find(([, time]) => time >= to)?.[0]).trimEnd();
        if (!text) continue;
        const letterTimings = cue.letterTimings?.filter(([offset, time]) => offset < text.length && time > from)
            .map(([offset, time]) => [offset, (time - start) / playbackRate]);
        trimmed.push({
            start: (from - start) / playbackRate,
            end: (to - start) / playbackRate,
            text,
            ...(phraseStart && { phraseStart }),
            ...(cue.revealLetters && { revealLetters: true }),
            ...(letterTimings?.length && { letterTimings }),
        });
        phraseStart = false;
    }
    return trimmed;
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
