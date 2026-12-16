<script setup>
import { computed, ref, shallowRef, triggerRef, watch, watchEffect } from 'vue';
import { useDevicePixelRatio, usePreferredReducedMotion, useResizeObserver } from '@vueuse/core';
import { CAPTION_FONT_WEIGHT } from '../../modules/viewer/audioCaptionTrack.js';
import { getCaptionFontFamily } from '../../modules/viewer/captionAppearance.js';
import { createImmersiveCaptionLayout, paintImmersiveCaptions } from '../../modules/viewer/immersiveAudioCaptions.js';
import { useViewerStore } from '../../stores/viewerStore.js';

const props = defineProps({
    captions: { type: Array, required: true },
    time: { type: Number, default: 0 },
});

const viewer = useViewerStore();
const canvas = ref(null);
const dimensions = shallowRef(null);
const fontPixels = ref(0);
const fontSize = computed(() => `${viewer.captionAppearance.fontSizePercent / 100}rem`);
const font = computed(() => fontPixels.value
    ? `${CAPTION_FONT_WEIGHT} ${fontPixels.value}px ${getCaptionFontFamily(viewer.captionAppearance.font)}` : '');
const { pixelRatio } = useDevicePixelRatio();
const reducedMotion = usePreferredReducedMotion();

useResizeObserver(canvas, ([entry]) => {
    const { width, height } = entry.contentRect;
    dimensions.value = { width, height };
    fontPixels.value = parseFloat(getComputedStyle(entry.target).fontSize);
});

watch(fontSize, () => {
    if (canvas.value) fontPixels.value = parseFloat(getComputedStyle(canvas.value).fontSize);
}, { flush: 'post' });

const sample = computed(() => {
    if (!font.value || !dimensions.value || !canvas.value) return null;
    const context = canvas.value.getContext('2d');
    if (!context) return null;
    context.font = font.value;
    const { width, height } = dimensions.value;
    return createImmersiveCaptionLayout(props.captions, width, height, fontPixels.value, text => context.measureText(text).width);
});
const frame = computed(() => sample.value?.(props.time, reducedMotion.value === 'reduce'));

watch(font, (value, _old, onCleanup) => {
    if (!value) return;
    let active = true;
    onCleanup(() => { active = false; });
    document.fonts?.load(value).then(() => {
        if (active) triggerRef(dimensions);
    }).catch(() => {});
});

watchEffect(() => {
    const element = canvas.value;
    const layout = frame.value;
    const size = dimensions.value;
    if (!element || !size?.width || !size.height) return;
    const context = element.getContext('2d');
    if (!context) return;
    const ratio = Math.min(2, pixelRatio.value);
    const width = Math.ceil(size.width * ratio);
    const height = Math.ceil(size.height * ratio);
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    context.setTransform(width / size.width, 0, 0, height / size.height, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    paintImmersiveCaptions(context, layout, font.value, viewer.captionAppearance);
}, { flush: 'post' });
</script>

<template>
    <div class="immersive-captions">
        <canvas ref="canvas" aria-hidden="true"></canvas>
        <p class="sr-only" aria-live="off">{{ frame?.activeText }}</p>
    </div>
</template>

<style scoped>
.immersive-captions,
canvas {
    width: 100%;
    height: 100%;
}
canvas {
    display: block;
    font-size: v-bind(fontSize);
}
</style>
