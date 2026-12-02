import { getActiveCaption } from './audioCaptions.js';

export function createExportCaptionLookup(captions, duration, loop) {
    return (time) => {
        if (duration > 0 && time >= duration) {
            if (!loop) return '';
            time %= duration;
        }
        return getActiveCaption(captions, time);
    };
}

function wrapCaption(context, text, maxWidth) {
    const lines = [];
    for (const paragraph of text.split('\n')) {
        let line = '';
        for (const word of paragraph.trim().split(/\s+/)) {
            const candidate = line ? `${line} ${word}` : word;
            if (context.measureText(candidate).width <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line) lines.push(line);
            line = '';
            for (const character of word) {
                if (line && context.measureText(line + character).width > maxWidth) {
                    lines.push(line);
                    line = '';
                }
                line += character;
            }
        }
        lines.push(line);
    }
    return lines;
}

export async function createExportCaptionPainter(captionAt, width, height) {
    const maxWidth = width * 0.84;
    const fontSize = Math.max(1, Math.min(width, height) * 0.032);
    const font = `300 ${fontSize}px "Roboto", sans-serif`;
    // Canvas needs the web font before measuring the first cue.
    await document.fonts?.load(font).catch(() => {});
    const horizontalPadding = fontSize * 0.5;
    const topPadding = fontSize * 0.25;
    const bottomPadding = fontSize * 0.12;
    const lineHeight = fontSize * 1.25;
    let previous = '';
    let lines = [];
    let lineWidths = [];

    return (context, time) => {
        const text = captionAt(time);
        if (!text) return;
        context.save();
        context.font = font;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        if (text !== previous) {
            previous = text;
            lines = wrapCaption(context, text, maxWidth);
            lineWidths = lines.map(line => context.measureText(line).width + horizontalPadding * 2);
        }
        const blockHeight = topPadding + lines.length * lineHeight + bottomPadding;
        const scale = Math.min(1, height * 0.65 / blockHeight);
        context.translate(width / 2, height * 0.92 - blockHeight * scale);
        context.scale(scale, scale);
        lines.forEach((line, index) => {
            const y = topPadding + index * lineHeight;
            const boxWidth = lineWidths[index];
            const boxTop = index === 0 ? 0 : y;
            const boxBottom = index === lines.length - 1 ? blockHeight : y + lineHeight;
            context.fillStyle = 'rgba(0, 0, 0, 0.55)';
            context.fillRect(-boxWidth / 2, boxTop, boxWidth, boxBottom - boxTop);
            context.fillStyle = '#fff';
            context.fillText(line, 0, y + lineHeight / 2);
        });
        context.restore();
    };
}
