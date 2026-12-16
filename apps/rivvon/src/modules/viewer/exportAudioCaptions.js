import { CAPTION_BASE_FONT_SIZE, getCaptionFontSize, normalizeCaptionAppearance } from './captionAppearance.js';
import { getCaptionFontFamily, loadCaptionFont } from './captionFonts.js';
import { captionGraphemes, captionLines } from './audioCaptions.js';
import { createCaptionTextSpacing } from './captionTextSpacing.js';
import { createImmersiveCaptionLayout, paintImmersiveCaptions } from './immersiveAudioCaptions.js';
import {
    CAPTION_FONT_WEIGHT, createMeasuredAudioCaptionTrack, getCaptionVerticalPadding, getCaptionWordPadding,
} from './audioCaptionTrack.js';

function captionFont(appearance, fontSize) {
    return `${CAPTION_FONT_WEIGHT} ${fontSize}px ${getCaptionFontFamily(appearance.font)}`;
}

export async function createExportImmersiveCaptionLayers({ cues, duration, loop }, width, height, captionAppearance, pixelScale = 1) {
    const appearance = normalizeCaptionAppearance(captionAppearance);
    const fontSize = getCaptionFontSize(appearance.fontSizePercent) * pixelScale;
    const font = captionFont(appearance, fontSize);
    const letterSpacing = fontSize * appearance.letterSpacing;
    await loadCaptionFont(appearance.font, font, cues).catch(() => {});
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { colorSpace: 'srgb' });
    if (!context) throw new Error('Could not create the caption canvas.');
    context.font = font;
    const { measure } = createCaptionTextSpacing(context, letterSpacing);
    const sample = createImmersiveCaptionLayout(cues, width, height, fontSize, measure, appearance);
    const frameAt = time => sample(loop && duration > 0 ? time % duration : time);
    let previousBackdrop;
    let surface;

    return {
        paint(context, time, layer) {
            paintImmersiveCaptions(context, frameAt(time), font, appearance, letterSpacing, layer);
        },
        backdropAt(time) {
            const backdrop = frameAt(time)?.backdrop;
            if (!backdrop) return null;
            if (backdrop !== previousBackdrop) {
                if (canvas.width !== width) canvas.width = width;
                if (canvas.height !== height) canvas.height = height;
                context.clearRect(0, 0, width, height);
                paintImmersiveCaptions(context, { backdrop }, font, appearance, letterSpacing, 'backdrop');
                surface = { canvas, blendMode: appearance.sceneBlendMode };
                previousBackdrop = backdrop;
            }
            return surface;
        },
    };
}

function wrapCaption(measure, text, maxWidth) {
    const lines = [];
    for (const paragraph of captionLines(text)) {
        let line = '';
        for (const word of paragraph.split(' ')) {
            const candidate = line ? `${line} ${word}` : word;
            if (measure(candidate) <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line) lines.push(line);
            line = '';
            for (const { segment } of captionGraphemes(word)) {
                if (line && measure(line + segment) > maxWidth) {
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

export async function createExportCaptionPainter({ cues, duration, loop }, width, height, captionAppearance, lastFrameTime, pixelScale = 1) {
    const appearance = normalizeCaptionAppearance(captionAppearance);
    if (appearance.immersive) {
        const layers = await createExportImmersiveCaptionLayers({ cues, duration, loop }, width, height, appearance, pixelScale);
        return layers.paint;
    }
    const baseFontSize = CAPTION_BASE_FONT_SIZE * pixelScale;
    const fontSize = getCaptionFontSize(appearance.fontSizePercent) * pixelScale;
    const viewportWidth = Math.max(1, Math.floor(Math.min(width - 2 * baseFontSize, 52 * baseFontSize)));
    const font = captionFont(appearance, fontSize);
    const lineHeight = fontSize * appearance.lineHeight;
    const letterSpacing = fontSize * appearance.letterSpacing;
    const horizontalPadding = getCaptionWordPadding(viewportWidth, fontSize);
    const verticalPadding = getCaptionVerticalPadding(fontSize, pixelScale);
    await loadCaptionFont(appearance.font, font, cues).catch(() => {});

    // Composite the whole phrase once so its text and background fade together.
    const strip = document.createElement('canvas');
    strip.width = viewportWidth;
    const stripContext = strip.getContext('2d', { colorSpace: 'srgb' });
    if (!stripContext) throw new Error('Could not create the caption canvas.');
    stripContext.font = font;
    const metrics = stripContext.measureText('Mg');
    const baseline = (metrics.fontBoundingBoxAscent ?? fontSize * 0.8)
        - (metrics.fontBoundingBoxDescent ?? fontSize * 0.2);
    const sample = createMeasuredAudioCaptionTrack(cues, viewportWidth, fontSize, stripContext, letterSpacing, appearance);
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
        const { measure } = createCaptionTextSpacing(stripContext, letterSpacing);
        let maxLines = 1;
        for (const cue of phrase.cues) {
            if (wrapped.get(cue.index)?.text !== cue.text) {
                const lines = wrapCaption(measure, cue.text, cue.width - horizontalPadding * 2);
                wrapped.set(cue.index, { text: cue.text, lines });
            }
            maxLines = Math.max(maxLines, wrapped.get(cue.index).lines.length);
        }
        // Keep the newest lines visible at the chosen size when tall captions overflow.
        const stripHeight = Math.min(Math.ceil(maxLines * lineHeight + verticalPadding * 2), Math.max(1, Math.floor(height * 0.65)));
        if (strip.height !== stripHeight) strip.height = stripHeight;
        else stripContext.clearRect(0, 0, viewportWidth, stripHeight);

        if (appearance.backgroundEnabled) {
            stripContext.fillStyle = appearance.backgroundColor;
            stripContext.fillRect(phrase.background.x, 0, phrase.background.width, stripHeight);
        }
        stripContext.font = font;
        const { paint } = createCaptionTextSpacing(stripContext, letterSpacing);
        stripContext.textAlign = 'center';
        stripContext.textBaseline = 'alphabetic';
        stripContext.fillStyle = appearance.textColor;
        for (const cue of phrase.cues) {
            const { lines } = wrapped.get(cue.index);
            const center = cue.x + cue.width / 2;
            const top = stripHeight - verticalPadding - lines.length * lineHeight;
            lines.forEach((line, index) => {
                if (line) paint(line, center, top + (index + 0.5) * lineHeight + baseline / 2);
            });
        }

        context.save();
        context.globalAlpha = phrase.opacity * edge * edge * (3 - 2 * edge);
        context.drawImage(strip, (width - viewportWidth) / 2, height * 0.92 - stripHeight, viewportWidth, stripHeight);
        context.restore();
    };
}
