const FONT_FAMILIES = Object.freeze({
    System: 'system-ui, sans-serif',
    Roboto: '"Roboto", sans-serif',
    Poppins: '"Poppins", sans-serif',
});

export const CAPTION_FONTS = Object.keys(FONT_FAMILIES);
export const CAPTION_FONT_SIZES = [75, 100, 125, 150, 175, 200];
export const DEFAULT_CAPTION_APPEARANCE = Object.freeze({
    font: 'System',
    fontSizePercent: 100,
    immersive: false,
    backgroundEnabled: true,
    backgroundColor: '#111111',
    textColor: '#ffffff',
});

export function getCaptionFontFamily(font) {
    return Object.hasOwn(FONT_FAMILIES, font) ? FONT_FAMILIES[font] : FONT_FAMILIES.System;
}

function normalizeColor(value, fallback) {
    const color = typeof value === 'string' ? value : value?.hexa ?? value?.hex;
    if (typeof color !== 'string') return fallback;
    const hex = color.trim().replace(/^#/, '').toLowerCase();
    return /^(?:[\da-f]{6}|[\da-f]{8})$/.test(hex) ? `#${hex}` : fallback;
}

export function normalizeCaptionAppearance(appearance, fallback = DEFAULT_CAPTION_APPEARANCE) {
    return {
        font: CAPTION_FONTS.includes(appearance?.font) ? appearance.font : fallback.font,
        fontSizePercent: CAPTION_FONT_SIZES.includes(appearance?.fontSizePercent) ? appearance.fontSizePercent : fallback.fontSizePercent,
        immersive: typeof appearance?.immersive === 'boolean' ? appearance.immersive : fallback.immersive,
        backgroundEnabled: typeof appearance?.backgroundEnabled === 'boolean'
            ? appearance.backgroundEnabled : fallback.backgroundEnabled,
        backgroundColor: normalizeColor(appearance?.backgroundColor, fallback.backgroundColor),
        textColor: normalizeColor(appearance?.textColor, fallback.textColor),
    };
}
