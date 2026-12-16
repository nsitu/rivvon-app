<script setup>
import { computed, ref, shallowRef, triggerRef, watch } from 'vue';
import { usePreferredReducedMotion, useResizeObserver } from '@vueuse/core';
import { getActiveCaption } from '../../modules/viewer/audioCaptions.js';
import {
    CAPTION_FONT_WEIGHT, createMeasuredAudioCaptionTrack, getCaptionVerticalPadding, getCaptionWordPadding,
} from '../../modules/viewer/audioCaptionTrack.js';
import { getCaptionFontSize } from '../../modules/viewer/captionAppearance.js';
import { getCaptionFontFamily, loadCaptionFont } from '../../modules/viewer/captionFonts.js';
import { useViewerStore } from '../../stores/viewerStore.js';

const props = defineProps({
    captions: { type: Array, default: null },
    time: { type: Number, default: 0 },
    media: { type: Object, default: null },
});

const viewer = useViewerStore();
const fontFamily = computed(() => getCaptionFontFamily(viewer.captionAppearance.font));
const fontPixels = computed(() => getCaptionFontSize(viewer.captionAppearance.fontSizePercent));
const fontSize = computed(() => `${fontPixels.value}px`);
const lineHeight = computed(() => viewer.captionAppearance.lineHeight);
const letterSpacingPixels = computed(() => viewer.captionAppearance.letterSpacing * fontPixels.value);
const letterSpacing = computed(() => `${letterSpacingPixels.value}px`);
const captionColor = computed(() => viewer.captionAppearance.textColor);
const captionBackground = computed(() => viewer.captionAppearance.backgroundEnabled
    ? viewer.captionAppearance.backgroundColor : 'transparent');
const mediaTime = ref(0);
const time = computed(() => props.media ? mediaTime.value : props.time);
const reducedMotion = usePreferredReducedMotion();
const viewport = ref(null);
const viewportWidth = shallowRef(0);
const wordPadding = computed(() => `${getCaptionWordPadding(viewportWidth.value, fontPixels.value)}px`);
const verticalPadding = computed(() => `${getCaptionVerticalPadding(fontPixels.value)}px`);
const useTrack = computed(() => reducedMotion.value !== 'reduce' && props.captions?.length > 0);
const activeText = computed(() => useTrack.value ? '' : getActiveCaption(props.captions, time.value));
const canvasFont = computed(() => `${CAPTION_FONT_WEIGHT} ${fontSize.value} ${fontFamily.value}`);
const captionTrack = computed(() => {
    if (!useTrack.value || !viewportWidth.value) return null;
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return null;
    context.font = canvasFont.value;
    return createMeasuredAudioCaptionTrack(props.captions, viewportWidth.value, fontPixels.value, context,
        letterSpacingPixels.value, viewer.captionAppearance);
});
const phrase = computed(() => captionTrack.value?.(time.value));

useResizeObserver(viewport, ([entry]) => {
    viewportWidth.value = entry.contentRect.width;
});

watch([canvasFont, () => viewer.captionAppearance.font, () => props.captions], ([font, family, captions], _old, onCleanup) => {
    if (!captions?.length) return;
    let active = true;
    onCleanup(() => { active = false; });
    // Recalculate cue widths once the web font is ready.
    loadCaptionFont(family, font, captions).then(() => {
        if (active) triggerRef(viewportWidth);
    }).catch(() => {});
}, { immediate: true });

watch([() => props.media, () => Boolean(props.captions?.length)], ([media, hasCaptions], _old, onCleanup) => {
    if (!media || !hasCaptions) return;
    let frame = 0;
    function sync() {
        mediaTime.value = media.currentTime;
        cancelAnimationFrame(frame);
        frame = media.paused || media.ended ? 0 : requestAnimationFrame(sync);
    }
    const events = ['play', 'pause', 'seeking', 'seeked', 'ended', 'timeupdate', 'emptied'];
    for (const event of events) media.addEventListener(event, sync);
    sync();
    onCleanup(() => {
        cancelAnimationFrame(frame);
        for (const event of events) media.removeEventListener(event, sync);
    });
}, { immediate: true });
</script>

<template>
    <div v-if="useTrack" ref="viewport" class="caption-viewport" aria-live="off">
        <div v-if="phrase" class="caption-phrase" :style="{ opacity: phrase.opacity }">
            <span class="caption-background" aria-hidden="true"
                :style="{ width: `${phrase.background.width}px`, transform: `translateX(${phrase.background.x}px)` }"></span>
            <span v-for="cue in phrase.cues" :key="cue.index" class="caption-track-cue"
                :aria-hidden="cue.silenceBullet ? 'true' : undefined"
                :style="{ width: `${cue.width}px`, transform: `translateX(${cue.x}px)` }">{{ cue.text }}</span>
        </div>
    </div>
    <div v-else-if="activeText" class="caption-text" aria-live="off">{{ activeText }}</div>
</template>

<style scoped>
.caption-text,
.caption-background {
    background: v-bind(captionBackground);
}
.caption-text,
.caption-track-cue {
    color: v-bind(captionColor);
    text-align: center;
    white-space: pre-line;
    overflow-wrap: anywhere;
    letter-spacing: v-bind(letterSpacing);
}
.caption-text {
    width: fit-content;
    max-width: 100%;
    margin: .5rem auto;
    padding: .35rem .6rem;
    font-family: v-bind(fontFamily);
    font-size: v-bind(fontSize);
    line-height: v-bind(lineHeight);
}
.caption-viewport {
    width: 100%;
    min-width: 0;
    overflow: hidden;
    font: v-bind(CAPTION_FONT_WEIGHT) v-bind(fontSize) / v-bind(lineHeight) v-bind(fontFamily);
}
.caption-phrase {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: .5rem 0;
}
.caption-track-cue,
.caption-background {
    grid-area: 1 / 1;
    justify-self: start;
}
.caption-track-cue {
    box-sizing: border-box;
    align-self: end;
    padding: v-bind(verticalPadding) v-bind(wordPadding);
}
</style>
