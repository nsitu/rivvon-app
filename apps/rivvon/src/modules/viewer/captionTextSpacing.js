import { captionGraphemes } from './audioCaptions.js';

export function createCaptionTextSpacing(context, spacing) {
    const nativeSpacing = 'letterSpacing' in context;
    if (nativeSpacing) context.letterSpacing = `${spacing}px`;
    if (nativeSpacing || !spacing) {
        return {
            measure: text => context.measureText(text).width,
            paint: (text, x, y, stroke = false) => {
                if (stroke) context.strokeText(text, x, y);
                else context.fillText(text, x, y);
            },
        };
    }

    // Older canvas implementations need explicit grapheme advances for custom tracking.
    const advance = text => Math.max(0, context.measureText(text).width + spacing);
    function measure(text) {
        let width = 0;
        for (const { segment } of captionGraphemes(text)) width += advance(segment);
        return width;
    }
    return {
        measure,
        paint(text, x, y, stroke = false) {
            const align = context.textAlign;
            let left = align === 'center' ? x - measure(text) / 2 : x;
            context.textAlign = 'left';
            for (const { segment } of captionGraphemes(text)) {
                if (stroke) context.strokeText(segment, left, y);
                else context.fillText(segment, left, y);
                left += advance(segment);
            }
            context.textAlign = align;
        },
    };
}
