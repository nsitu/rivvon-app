export const FRAME_SIZE = 8;
export const FRAME_COUNT = 12;

// A tiny generated clip of a warm square moving diagonally over cool stripes.
// Store frames in source order, with one color index per pixel.
export const PIXEL_COLORS = ['#173343', '#245365', '#367986', '#66aaa7', '#ed785c', '#ffbd79', '#ffefd2'];
export const DEMO_FRAMES = Array.from({ length: FRAME_COUNT }, (_, frame) => {
    const left = Math.floor(frame / 2);
    const top = Math.floor(frame / 3) + 1;
    return Array.from({ length: FRAME_SIZE ** 2 }, (_, pixel) => {
        const x = pixel % FRAME_SIZE;
        const y = Math.floor(pixel / FRAME_SIZE);
        if (x >= left && x < left + 3 && y >= top && y < top + 3) {
            return x === left + 1 && y === top + 1 ? 6 : y === top || x === left ? 5 : 4;
        }
        return [0, 0, 1, 2, 3, 2, 1, 0][(x + y + Math.floor(frame / 3)) % FRAME_SIZE];
    });
});

export function demoSampleRows(dynamic, degrees) {
    const phase = (degrees % 360) * Math.PI / 180;
    return DEMO_FRAMES.map((_, frame) => {
        // Match the texture builder's wave and bounds. Show one whole pixel per sample
        // in this diagram, where the source frames are only eight pixels tall.
        const location = dynamic
            ? FRAME_SIZE / 2 * (1 + Math.sin(2 * Math.PI * frame / FRAME_COUNT + phase))
            : (FRAME_SIZE - 1) * degrees / 360;
        return Math.max(0, Math.min(FRAME_SIZE - 1, Math.round(location)));
    });
}
