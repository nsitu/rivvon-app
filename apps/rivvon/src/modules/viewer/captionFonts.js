import googleFonts from './googleCaptionFonts.json';

const builtInFamilies = Object.freeze({
    System: 'system-ui, sans-serif',
    Roboto: '"Roboto", sans-serif',
    Poppins: '"Poppins", sans-serif',
    Inconsolata: '"Inconsolata", monospace',
});

export const CAPTION_FONTS = Object.freeze([
    ...Object.keys(builtInFamilies),
    ...Object.keys(googleFonts).filter(family => !Object.hasOwn(builtInFamilies, family)),
]);

export function isCaptionFont(family) {
    return typeof family === 'string' && (Object.hasOwn(builtInFamilies, family) || Object.hasOwn(googleFonts, family));
}

export function getCaptionFontFamily(family) {
    if (Object.hasOwn(builtInFamilies, family)) return builtInFamilies[family];
    if (Object.hasOwn(googleFonts, family)) return `${JSON.stringify(family)}, ${googleFonts[family][1]}`;
    return builtInFamilies.System;
}

const fontStylesheets = new Map();

function loadFontStylesheet(family) {
    if (Object.hasOwn(builtInFamilies, family) || !Object.hasOwn(googleFonts, family)) return;
    if (fontStylesheets.has(family)) return fontStylesheets.get(family);

    const [style] = googleFonts[family];
    const query = new URLSearchParams({ family: `${family}:${style}`, display: 'swap' });
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?${query}`;
    const pending = new Promise((resolve, reject) => {
        link.addEventListener('load', resolve, { once: true });
        link.addEventListener('error', reject, { once: true });
        document.head.append(link);
    }).catch(error => {
        link.remove();
        fontStylesheets.delete(family);
        throw error;
    });
    fontStylesheets.set(family, pending);
    return pending;
}

export async function loadCaptionFont(family, font, captions) {
    await loadFontStylesheet(family);
    if (!document.fonts || family === 'System') return;
    // Canvas measurement needs every font subset used by the transcript, including generated bullets.
    const glyphs = new Set(' •');
    for (const cue of captions ?? []) {
        for (const glyph of cue.text) glyphs.add(glyph);
    }
    await document.fonts.load(font, [...glyphs].join(''));
}
