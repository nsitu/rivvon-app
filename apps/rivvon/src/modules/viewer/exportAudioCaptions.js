import { getCaptionFontFamily, normalizeCaptionAppearance } from './captionAppearance.js';
import { captionGraphemes, captionLines } from './audioCaptions.js';
import { createImmersiveCaptionLayout, paintImmersiveCaptions } from './immersiveAudioCaptions.js';
import {
    CAPTION_FONT_WEIGHT, CAPTION_LINE_HEIGHT, CAPTION_VERTICAL_PADDING_EM, CAPTION_WORD_PADDING_EM,
    createMeasuredAudioCaptionTrack,
} from './audioCaptionTrack.js';

function wrapCaption(context, text, maxWidth) {
    const lines = [];
    for (const paragraph of captionLines(text)) {
        let line = '';
        for (const word of paragraph.split(' ')) {
            const candidate = line ? `${line} ${word}` : word;
            if (context.measureText(candidate).width <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line) lines.push(line);
            line = '';
            for (const { segment } of captionGraphemes(word)) {
                if (line && context.measureText(line + segment).width > maxWidth) {
                    lines.push(line);
                    line = '';
                }
                line += segment;
            }
        }
        lines.push(line);
    }
    return lines;
}

export async function createExportCaptionPainter({ cues, duration, loop }, width, height, captionAppearance, lastFrameTime) {
    const appearance = normalizeCaptionAppearance(captionAppearance);
    const baseFontSize = Math.max(1, Math.min(width, height) * 0.032);
    const fontSize = baseFontSize * appearance.fontSizePercent / 100;
    const viewportWidth = Math.max(1, Math.floor(Math.min(width - 2 * baseFontSize, 52 * baseFontSize)));
    const font = `${CAPTION_FONT_WEIGHT} ${fontSize}px ${getCaptionFontFamily(appearance.font)}`;
    const lineHeight = fontSize * CAPTION_LINE_HEIGHT;
    const horizontalPadding = fontSize * CAPTION_WORD_PADDING_EM;
    const verticalPadding = fontSize * CAPTION_VERTICAL_PADDING_EM;
    await document.fonts?.load(font).catch(() => {});

    // Composite the whole phrase once so its text and background fade together.
    const strip = document.createElement('canvas');
    strip.width = viewportWidth;
    const stripContext = strip.getContext('2d', { colorSpace: 'srgb' });
    if (!stripContext) throw new Error('Could not create the caption canvas.');
    stripContext.font = font;
    const metrics = stripContext.measureText('Mg');
    const baseline = (metrics.fontBoundingBoxAscent ?? fontSize * 0.8)
        - (metrics.fontBoundingBoxDescent ?? fontSize * 0.2);
    if (appearance.immersive) {
        const sample = createImmersiveCaptionLayout(cues, width, height, fontSize, text => stripContext.measureText(text).width);
        return (context, time) => {
            const captionTime = loop && duration > 0 ? time % duration : time;
            paintImmersiveCaptions(context, sample(captionTime), font, appearance);
        };
    }
    const sample = createMeasuredAudioCaptionTrack(cues, viewportWidth, fontSize, stripContext);
    const wrapped = new Map();

    return (context, time) => {
        const fadeDuration = Math.min(0.15, lastFrameTime / 2);
        const edge = fadeDuration > 0 ? Math.max(0, Math.min(1, time / fadeDuration, (lastFrameTime - time) / fadeDuration)) : 1;
        if (edge === 0) return;
        if (duration > 0 && time >= duration) {
            if (!loop) return;
            time %= duration;
        }
        const phrase = sample(time);
        if (!phrase) return;
        stripContext.font = font;
        let maxLines = 1;
        for (const cue of phrase.cues) {
            if (wrapped.get(cue.index)?.text !== cue.text) {
                const lines = wrapCaption(stripContext, cue.text, cue.width - horizontalPadding * 2);
                wrapped.set(cue.index, { text: cue.text, lines });
            }
            maxLines = Math.max(maxLines, wrapped.get(cue.index).lines.length);
        }
        const stripHeight = Math.ceil(maxLines * lineHeight + verticalPadding * 2);
        if (strip.height !== stripHeight) strip.height = stripHeight;
        else stripContext.clearRect(0, 0, viewportWidth, stripHeight);

        if (appearance.backgroundEnabled) {
            stripContext.fillStyle = appearance.backgroundColor;
            stripContext.fillRect(phrase.background.x, 0, phrase.background.width, stripHeight);
        }
        stripContext.font = font;
        stripContext.textAlign = 'center';
        stripContext.textBaseline = 'alphabetic';
        stripContext.fillStyle = appearance.textColor;
        for (const cue of phrase.cues) {
            const { lines } = wrapped.get(cue.index);
            const center = cue.x + cue.width / 2;
            const top = stripHeight - verticalPadding - lines.length * lineHeight;
            lines.forEach((line, index) => {
                if (line) stripContext.fillText(line, center, top + (index + 0.5) * lineHeight + baseline / 2);
            });
        }

        const scale = Math.min(1, height * 0.65 / stripHeight);
        const drawWidth = viewportWidth * scale;
        const drawHeight = stripHeight * scale;
        context.save();
        context.globalAlpha = phrase.opacity * edge * edge * (3 - 2 * edge);
        context.drawImage(strip, (width - drawWidth) / 2, height * 0.92 - drawHeight, drawWidth, drawHeight);
        context.restore();
    };
}
