<script setup>
import { computed, ref, shallowRef, watch } from 'vue';
import { usePreferredReducedMotion, useResizeObserver } from '@vueuse/core';
import { getActiveCaption } from '../../modules/viewer/audioCaptions.js';
import { createAudioCaptionTrack } from '../../modules/viewer/audioCaptionTrack.js';

const props = defineProps({
    captions: { type: Array, default: null },
    time: { type: Number, default: 0 },
    media: { type: Object, default: null },
});

const mediaTime = ref(0);
const time = computed(() => props.media ? mediaTime.value : props.time);
const reducedMotion = usePreferredReducedMotion();
const viewport = ref(null);
const metrics = shallowRef(null);
const useTrack = computed(() => reducedMotion.value !== 'reduce' && props.captions?.length > 0);
const activeText = computed(() => useTrack.value ? '' : getActiveCaption(props.captions, time.value));
const captionTrack = computed(() => {
    if (!useTrack.value || !metrics.value) return null;
    const { width, font, em } = metrics.value;
    const context = document.createElement('canvas').getContext('2d');
    context.font = font;
    return createAudioCaptionTrack(props.captions, width, text => {
        const textWidth = context.measureText(text.replace(/\s+/g, ' ')).width;
        return Math.ceil(textWidth + em * 1.2 + 1);
    }, em * 0.35);
});
const visible = computed(() => captionTrack.value?.(time.value) ?? []);

useResizeObserver(viewport, ([entry]) => {
    const width = entry.contentRect.width;
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(entry.target);
    const font = `${fontWeight} ${fontSize} ${fontFamily}`;
    if (width > 0 && (width !== metrics.value?.width || font !== metrics.value?.font)) {
        metrics.value = { width, font, em: parseFloat(fontSize) };
    }
});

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
        <span v-for="cue in visible" :key="cue.index" class="caption-text caption-track-cue"
            :style="{ width: `${cue.width}px`, transform: `translateX(${cue.x}px)`, opacity: cue.opacity }">{{ cue.text }}</span>
    </div>
    <div v-else-if="activeText" class="caption-text" aria-live="off">{{ activeText }}</div>
</template>

<style scoped>
.caption-text {
    width: fit-content;
    max-width: 100%;
    margin: .5rem auto;
    padding: .35rem .6rem;
    background: #111;
    color: #fff;
    text-align: center;
    white-space: pre-line;
    overflow-wrap: anywhere;
}
.caption-viewport {
    display: grid;
    align-items: end;
    width: 100%;
    min-width: 0;
    overflow: hidden;
    font: 500 1rem / 1.35 system-ui, sans-serif;
}
.caption-track-cue {
    grid-area: 1 / 1;
    justify-self: start;
    box-sizing: border-box;
    margin: .5rem 0;
    padding-inline: .6em;
    white-space: normal;
}
</style>
