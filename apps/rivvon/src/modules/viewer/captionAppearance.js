import { normalizeBlendMode } from '../../../../../packages/shared-types/src/blendModes.js';
import { isCaptionFont } from './captionFonts.js';

export { CAPTION_FONTS, getCaptionFontFamily } from './captionFonts.js';

export const CAPTION_BASE_FONT_SIZE = 16;
export const MIN_CAPTION_FONT_SIZE = 12;
export const MAX_CAPTION_FONT_SIZE = 512;
export const MIN_CAPTION_LINE_HEIGHT = 0.8;
export const MAX_CAPTION_LINE_HEIGHT = 3;
export const MIN_CAPTION_LETTER_SPACING = -0.1;
export const MAX_CAPTION_LETTER_SPACING = 0.5;
export const MAX_CAPTION_HORIZONTAL_PADDING_PERCENT = 49;
export const MAX_CAPTION_CHARACTER_TRANSITION_MS = 500;
export const MIN_CAPTION_FLOW_SMOOTHING_MS = 100;
export const MAX_CAPTION_FLOW_SMOOTHING_MS = 3000;
export const MIN_SILENCE_BULLETS_PER_SECOND = 1;
export const MAX_SILENCE_BULLETS_PER_SECOND = 30;
export const DEFAULT_CAPTION_APPEARANCE = Object.freeze({
    font: 'System',
    fontSizePercent: 100,
    lineHeight: 1.35,
    letterSpacing: 0,
    immersive: false,
    continuousFlow: false,
    fixedFlowSpeed: false,
    flowSmoothingMs: 900,
    flowRevealTrackingPercent: 0,
    showSilenceBullets: true,
    includePausesWithinPhrases: false,
    silenceBulletsPerSecond: 4,
    automaticBulletPace: false,
    minimumSilencePauseSeconds: 0,
    keepWordsTogether: false,
    characterTransitionMs: 90,
    horizontalPaddingPercent: 0,
    revealXPercent: 50,
    revealYPercent: 50,
    pastOpacityPercent: 50,
    futureOpacityPercent: 25,
    sceneBlendMode: 'normal',
    backgroundEnabled: false,
    backgroundColor: '#111111',
    textColor: '#ffffff',
});

export function getCaptionFontSize(fontSizePercent) {
    return CAPTION_BASE_FONT_SIZE * fontSizePercent / 100;
}

export function getCaptionFontSizePercent(fontSize) {
    return fontSize * 100 / CAPTION_BASE_FONT_SIZE;
}

function normalizeColor(value, fallback) {
    const color = typeof value === 'string' ? value : value?.hexa ?? value?.hex;
    if (typeof color !== 'string') return fallback;
    const hex = color.trim().replace(/^#/, '').toLowerCase();
    return /^(?:[\da-f]{6}|[\da-f]{8})$/.test(hex) ? `#${hex}` : fallback;
}

function normalizeRange(value, min, max, fallback) {
    return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export function normalizeSilenceBulletsPerSecond(value, fallback = DEFAULT_CAPTION_APPEARANCE.silenceBulletsPerSecond) {
    return Number.isInteger(value) && value >= MIN_SILENCE_BULLETS_PER_SECOND && value <= MAX_SILENCE_BULLETS_PER_SECOND
        ? value : fallback;
}

export function normalizeCaptionAppearance(appearance, fallback = DEFAULT_CAPTION_APPEARANCE) {
    const fontSizePercent = appearance?.fontSizePercent;
    const fontSize = Number.isFinite(fontSizePercent) ? getCaptionFontSize(fontSizePercent) : NaN;
    return {
        font: isCaptionFont(appearance?.font) ? appearance.font : fallback.font,
        fontSizePercent: fontSize >= MIN_CAPTION_FONT_SIZE && fontSize <= MAX_CAPTION_FONT_SIZE
            ? fontSizePercent : fallback.fontSizePercent,
        lineHeight: normalizeRange(appearance?.lineHeight, MIN_CAPTION_LINE_HEIGHT, MAX_CAPTION_LINE_HEIGHT, fallback.lineHeight),
        letterSpacing: normalizeRange(appearance?.letterSpacing, MIN_CAPTION_LETTER_SPACING, MAX_CAPTION_LETTER_SPACING, fallback.letterSpacing),
        immersive: typeof appearance?.immersive === 'boolean' ? appearance.immersive : fallback.immersive,
        continuousFlow: typeof appearance?.continuousFlow === 'boolean' ? appearance.continuousFlow : fallback.continuousFlow,
        fixedFlowSpeed: typeof appearance?.fixedFlowSpeed === 'boolean' ? appearance.fixedFlowSpeed : fallback.fixedFlowSpeed,
        flowSmoothingMs: normalizeRange(appearance?.flowSmoothingMs, MIN_CAPTION_FLOW_SMOOTHING_MS,
            MAX_CAPTION_FLOW_SMOOTHING_MS, fallback.flowSmoothingMs),
        flowRevealTrackingPercent: normalizeRange(appearance?.flowRevealTrackingPercent, 0, 100, fallback.flowRevealTrackingPercent),
        showSilenceBullets: typeof appearance?.showSilenceBullets === 'boolean' ? appearance.showSilenceBullets : fallback.showSilenceBullets,
        includePausesWithinPhrases: typeof appearance?.includePausesWithinPhrases === 'boolean'
            ? appearance.includePausesWithinPhrases : fallback.includePausesWithinPhrases,
        silenceBulletsPerSecond: normalizeSilenceBulletsPerSecond(appearance?.silenceBulletsPerSecond, fallback.silenceBulletsPerSecond),
        automaticBulletPace: typeof appearance?.automaticBulletPace === 'boolean'
            ? appearance.automaticBulletPace : fallback.automaticBulletPace,
        minimumSilencePauseSeconds: normalizeRange(appearance?.minimumSilencePauseSeconds, 0, Infinity, fallback.minimumSilencePauseSeconds),
        keepWordsTogether: typeof appearance?.keepWordsTogether === 'boolean' ? appearance.keepWordsTogether : fallback.keepWordsTogether,
        characterTransitionMs: normalizeRange(appearance?.characterTransitionMs, 0,
            MAX_CAPTION_CHARACTER_TRANSITION_MS, fallback.characterTransitionMs),
        horizontalPaddingPercent: normalizeRange(appearance?.horizontalPaddingPercent, 0,
            MAX_CAPTION_HORIZONTAL_PADDING_PERCENT, fallback.horizontalPaddingPercent),
        revealXPercent: normalizeRange(appearance?.revealXPercent, 0, 100, fallback.revealXPercent),
        revealYPercent: normalizeRange(appearance?.revealYPercent, 0, 100, fallback.revealYPercent),
        pastOpacityPercent: normalizeRange(appearance?.pastOpacityPercent, 0, 100, fallback.pastOpacityPercent),
        futureOpacityPercent: normalizeRange(appearance?.futureOpacityPercent, 0, 100, fallback.futureOpacityPercent),
        sceneBlendMode: normalizeBlendMode(appearance?.sceneBlendMode, fallback.sceneBlendMode),
        backgroundEnabled: typeof appearance?.backgroundEnabled === 'boolean'
            ? appearance.backgroundEnabled : fallback.backgroundEnabled,
        backgroundColor: normalizeColor(appearance?.backgroundColor, fallback.backgroundColor),
        textColor: normalizeColor(appearance?.textColor, fallback.textColor),
    };
}
