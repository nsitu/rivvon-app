import { captionGraphemes, MAX_CAPTIONS } from './audioCaptions.js';

export const ALIGNMENT_SAMPLE_RATE = 16000;
export const MAX_ALIGNMENT_DURATION = 5 * 60;
export const CTC_FRAME_SAMPLES = 320;

// Token IDs and convolution timing for the pinned Wav2Vec2 base 960h model.
const VOCABULARY = "<pad>|<s>|</s>|<unk>|SPACE|E|T|A|O|N|I|H|S|R|D|L|U|M|W|C|F|G|Y|P|B|V|K|'|X|J|Q|Z".split('|');
export const CTC_VOCABULARY_SIZE = VOCABULARY.length;
const TOKEN_IDS = new Map(VOCABULARY.map((token, id) => [token, id]));
const SPACE = TOKEN_IDS.get('SPACE');
const MAX_LATTICE_CELLS = 100_000_000;
const FRAME_SECONDS = CTC_FRAME_SAMPLES / ALIGNMENT_SAMPLE_RATE;
const FRAME_END_SECONDS = 400 / ALIGNMENT_SAMPLE_RATE;
const SMALL_NUMBERS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SCALES = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']];

function usesWordTiming(timing) {
    return timing === 'word' || timing === 'letter';
}

export function isTimedTranscript(text) {
    return /^\s*WEBVTT(?:\s|$)/.test(text) || /^\s*\d[\d:.,]*[ \t]*-->/m.test(text);
}

function readCardinal(value) {
    if (value < 20) return SMALL_NUMBERS[value];
    if (value < 100) {
        const remainder = value % 10;
        return remainder ? `${TENS[Math.floor(value / 10)]} ${SMALL_NUMBERS[remainder]}` : TENS[value / 10];
    }
    const [scale, name] = SCALES.find(([threshold]) => value >= threshold);
    const head = `${readCardinal(Math.floor(value / scale))} ${name}`;
    return value % scale ? `${head} ${readCardinal(value % scale)}` : head;
}

function readSpokenNumber(text) {
    const [whole, fraction] = text.replaceAll(',', '').split('.');
    const byDigit = digits => [...digits].map(digit => SMALL_NUMBERS[Number(digit)]).join(' ');
    const leadingZero = whole.startsWith('0') && whole.length > 1;
    const spoken = leadingZero || whole.length > 12 ? byDigit(whole) : readCardinal(Number(whole));
    return fraction ? `${spoken} point ${byDigit(fraction)}` : spoken;
}

function normalizeSpokenCharacters(text) {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toUpperCase();
}

function spokenParts(normalized) {
    return normalized.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?|[A-Z]+(?:'[A-Z]+)*/g);
}

function spokenPart(part) {
    return /^\d/.test(part) ? readSpokenNumber(part).toUpperCase().replaceAll(' ', '|') : part;
}

function normalizeSpokenText(text) {
    return Array.from(spokenParts(normalizeSpokenCharacters(text)), ([part]) => spokenPart(part)).join('|');
}

function getLetterTokenOffsets(word, displayOffset, tokenStart) {
    const offsets = [];
    let normalized = '';
    for (const { segment, index } of captionGraphemes(word)) {
        const characters = normalizeSpokenCharacters(segment);
        normalized += characters;
        for (let i = 0; i < characters.length; i++) offsets.push(displayOffset + index);
    }
    const boundaries = [];
    let token = tokenStart;
    for (const { 0: part, index } of spokenParts(normalized)) {
        // A displayed numeral represents several spoken letters, and sometimes several words.
        const number = /^\d/.test(part);
        const count = number ? 1 : part.length;
        for (let character = 0; character < count; character++) {
            const offset = offsets[index + character];
            if (boundaries.at(-1)?.[0] !== offset) boundaries.push([offset, token + character]);
        }
        token += spokenPart(part).length + 1;
    }
    return boundaries.slice(1);
}

export function prepareEnglishTranscript(text, timing = 'phrase') {
    if (isTimedTranscript(text)) throw new Error('Paste an untimed transcript to generate timestamps.');
    const tokens = [];
    const captions = [];
    const addCaption = (display, spoken, phraseStart) => {
        if (!spoken) throw new Error('Each transcript line needs spoken English words.');
        if (tokens.length) tokens.push(SPACE);
        const start = tokens.length;
        for (const character of spoken) tokens.push(character === '|' ? SPACE : TOKEN_IDS.get(character));
        captions.push({ text: display, start, end: tokens.length, ...(phraseStart && { phraseStart }) });
    };
    for (const line of text.split(/\r\n?|\n/)) {
        const lineWords = line.match(/\S+/g) ?? [];
        const firstCueIndex = captions.length;
        if (lineWords.some(word => word.length > 500)) throw new Error('Break up unusually long words before generating timestamps.');
        if (usesWordTiming(timing)) {
            let prefix = [];
            let lastCue;
            for (const word of lineWords) {
                const spoken = normalizeSpokenText(word);
                if (spoken) {
                    const display = [...prefix, word].join(' ');
                    addCaption(display, spoken, !lastCue);
                    lastCue = captions.at(-1);
                    if (timing === 'letter') {
                        lastCue.letterTokens = getLetterTokenOffsets(word, display.length - word.length, lastCue.start);
                    }
                    prefix = [];
                } else if (lastCue) {
                    lastCue.text += ` ${word}`;
                } else {
                    prefix.push(word);
                }
            }
            if (prefix.length) throw new Error('Each transcript line needs spoken English words.');
            continue;
        }
        let words = [];
        let length = 0;
        const addPhrase = () => {
            if (!words.length) return;
            const display = words.join(' ');
            addCaption(display, normalizeSpokenText(display), captions.length === firstCueIndex);
            words = [];
            length = 0;
        };
        for (const word of lineWords) {
            if (length && (words.length >= 12 || length + 1 + word.length > 78)) addPhrase();
            length += word.length + (words.length ? 1 : 0);
            words.push(word);
            if (words.length >= 4 && /[.!?]["'”’)]*$/.test(word)) addPhrase();
        }
        addPhrase();
    }
    if (!tokens.length) throw new Error('Paste an English transcript before generating timestamps.');
    if (captions.length > MAX_CAPTIONS) throw new Error(`Use at most ${MAX_CAPTIONS} captions.`);
    if (captions.some(caption => caption.text.length > 500)) throw new Error('Keep each caption within 500 characters.');
    return { tokens, captions, timing };
}

export function checkAlignmentSize(tokens, frames) {
    const minimumFrames = tokens.length + tokens.filter((token, index) => token === tokens[index - 1]).length;
    if (frames < minimumFrames) throw new Error('The transcript has too many words for this audio.');
    if (frames * (2 * tokens.length + 1) > MAX_LATTICE_CELLS) {
        throw new Error('This transcript and audio are too long to align together. Try a shorter clip.');
    }
}

// CTC Viterbi alignment. Keep only two score rows and pack each traceback
// choice into two bits so memory stays bounded for long clips.
export function alignEnglishTranscript({ tokens, captions, timing }, emissions, duration) {
    const frames = emissions.length / CTC_VOCABULARY_SIZE;
    checkAlignmentSize(tokens, frames);
    const states = tokens.length * 2 + 1;
    const labels = new Uint8Array(states);
    const skips = new Uint8Array(states);
    tokens.forEach((token, index) => {
        const state = index * 2 + 1;
        labels[state] = token;
        skips[state] = index > 0 && token !== tokens[index - 1];
    });
    const trace = new Uint8Array(Math.ceil(frames * states / 4));
    let previous = new Float32Array(states).fill(-Infinity);
    let current = new Float32Array(states).fill(-Infinity);
    previous[0] = 0;
    for (let frame = 0; frame < frames; frame++) {
        const offset = frame * CTC_VOCABULARY_SIZE;
        const lastReachable = Math.min(states - 1, frame * 2 + 1);
        for (let state = 0; state <= lastReachable; state++) {
            let best = previous[state];
            let step = 0;
            if (state > 0 && previous[state - 1] > best) {
                best = previous[state - 1];
                step = 1;
            }
            if (skips[state] && previous[state - 2] > best) {
                best = previous[state - 2];
                step = 2;
            }
            current[state] = best + emissions[offset + labels[state]];
            const cell = frame * states + state;
            trace[cell >> 2] |= step << ((cell & 3) * 2);
        }
        [previous, current] = [current, previous];
    }

    let state = previous[states - 2] > previous[states - 1] ? states - 2 : states - 1;
    if (!Number.isFinite(previous[state])) throw new Error('Could not align the transcript to this audio.');
    const starts = new Int32Array(tokens.length);
    const ends = new Int32Array(tokens.length).fill(-1);
    const peaks = new Float32Array(tokens.length).fill(-Infinity);
    for (let frame = frames - 1; frame >= 0; frame--) {
        if (state % 2) {
            const tokenIndex = (state - 1) / 2;
            starts[tokenIndex] = frame;
            if (ends[tokenIndex] < 0) ends[tokenIndex] = frame;
            peaks[tokenIndex] = Math.max(peaks[tokenIndex], emissions[frame * CTC_VOCABULARY_SIZE + labels[state]]);
        }
        const cell = frame * states + state;
        state -= (trace[cell >> 2] >> ((cell & 3) * 2)) & 3;
    }

    let weakTokens = 0;
    let spokenTokens = 0;
    const review = [];
    const cues = captions.map((caption, index) => {
        let weak = 0;
        let count = 0;
        for (let token = caption.start; token < caption.end; token++) {
            if (tokens[token] === SPACE || tokens[token] === TOKEN_IDS.get("'")) continue;
            count++;
            if (peaks[token] < Math.log(0.2)) weak++;
        }
        spokenTokens += count;
        weakTokens += weak;
        if (weak > count * 0.3) review.push(index + 1);
        const start = starts[caption.start] * FRAME_SECONDS;
        const audioEnd = ends[caption.end - 1] * FRAME_SECONDS + FRAME_END_SECONDS;
        const next = captions[index + 1];
        const nextStart = next && !usesWordTiming(timing) ? starts[next.start] * FRAME_SECONDS : Infinity;
        const end = Math.min(duration, audioEnd, nextStart);
        const letterTimings = caption.letterTokens?.map(([offset, token]) => [offset, starts[token] * FRAME_SECONDS])
            .filter(([, time]) => time > start && time < end);
        return {
            start, end, text: caption.text,
            ...(caption.phraseStart && { phraseStart: true }),
            ...(letterTimings?.length && { letterTimings }),
        };
    });
    if (weakTokens > spokenTokens * 0.6) {
        throw new Error('Most of the transcript could not be matched to the audio. Check that the words match the recording.');
    }
    return { cues, review };
}
