<script setup>
import { computed, inject, onBeforeUnmount, ref, shallowRef, triggerRef, watch, watchEffect } from 'vue';
import { useDevicePixelRatio, usePreferredReducedMotion, useResizeObserver } from '@vueuse/core';
import { CAPTION_FONT_WEIGHT } from '../../modules/viewer/audioCaptionTrack.js';
import { getCaptionFontSize } from '../../modules/viewer/captionAppearance.js';
import { getCaptionFontFamily, loadCaptionFont } from '../../modules/viewer/captionFonts.js';
import { createCaptionTextSpacing } from '../../modules/viewer/captionTextSpacing.js';
import {
    CAPTION_BACKDROP_KEY, createImmersiveCaptionLayout, IMMERSIVE_CAPTION_FADE_SECONDS, paintImmersiveCaptions,
} from '../../modules/viewer/immersiveAudioCaptions.js';
import { useViewerStore } from '../../stores/viewerStore.js';

const props = defineProps({
    captions: { type: Array, required: true },
    time: { type: Number, default: 0 },
    duration: { type: Number, default: 0 },
});

const viewer = useViewerStore();
const canvas = ref(null);
const backdrop = inject(CAPTION_BACKDROP_KEY, null);
const backdropCanvas = backdrop ? document.createElement('canvas') : null;
if (backdrop) onBeforeUnmount(() => { backdrop.value = null; });
const dimensions = shallowRef(null);
const fontPixels = computed(() => getCaptionFontSize(viewer.captionAppearance.fontSizePercent));
const letterSpacingPixels = computed(() => viewer.captionAppearance.letterSpacing * fontPixels.value);
const font = computed(() => `${CAPTION_FONT_WEIGHT} ${fontPixels.value}px ${getCaptionFontFamily(viewer.captionAppearance.font)}`);
const { pixelRatio } = useDevicePixelRatio();
const reducedMotion = usePreferredReducedMotion();
const timeAfterEnd = ref(0);

watch([() => props.time, () => props.duration, () => props.captions, reducedMotion], ([time, duration], _old, onCleanup) => {
    timeAfterEnd.value = 0;
    if (reducedMotion.value === 'reduce' || !(duration > 0 && time >= duration)) return;
    // A non-looping soundtrack stops advancing its clock at the end.
    const started = performance.now();
    let request = requestAnimationFrame(advance);
    onCleanup(() => cancelAnimationFrame(request));

    function advance(now) {
        timeAfterEnd.value = Math.min(IMMERSIVE_CAPTION_FADE_SECONDS, (now - started) / 1000);
        if (timeAfterEnd.value < IMMERSIVE_CAPTION_FADE_SECONDS) request = requestAnimationFrame(advance);
    }
}, { immediate: true });

useResizeObserver(canvas, ([entry]) => {
    const { width, height } = entry.contentRect;
    dimensions.value = { width, height };
});

const sample = computed(() => {
    if (!dimensions.value || !canvas.value) return null;
    const context = canvas.value.getContext('2d');
    if (!context) return null;
    context.font = font.value;
    const { width, height } = dimensions.value;
    const { measure } = createCaptionTextSpacing(context, letterSpacingPixels.value);
    const appearance = viewer.captionAppearance;
    return createImmersiveCaptionLayout(props.captions, width, height, fontPixels.value, measure, {
        ...appearance, showSilenceBullets: appearance.showSilenceBullets && reducedMotion.value !== 'reduce',
    });
});
const frame = computed(() => sample.value?.(props.time + timeAfterEnd.value, reducedMotion.value === 'reduce'));
const backdropFrame = computed(() => frame.value?.backdrop);

watch([font, () => viewer.captionAppearance.font, () => props.captions], ([value, family, captions], _old, onCleanup) => {
    let active = true;
    onCleanup(() => { active = false; });
    loadCaptionFont(family, value, captions).then(() => {
        if (active) triggerRef(dimensions);
    }).catch(() => {});
}, { immediate: true });

function drawLayer(element, layout, size, layer) {
    const context = element.getContext('2d');
    if (!context) return;
    const ratio = Math.min(2, pixelRatio.value);
    const width = Math.ceil(size.width * ratio);
    const height = Math.ceil(size.height * ratio);
    if (element.width !== width) element.width = width;
    if (element.height !== height) element.height = height;
    context.setTransform(width / size.width, 0, 0, height / size.height, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    paintImmersiveCaptions(context, layout, font.value, viewer.captionAppearance, letterSpacingPixels.value, layer);
}

watchEffect(() => {
    const size = dimensions.value;
    const layout = frame.value;
    if (!canvas.value || !size?.width || !size.height) return;
    drawLayer(canvas.value, layout, size, backdrop ? 'foreground' : undefined);
}, { flush: 'post' });

if (backdrop) {
    watchEffect(() => {
        const size = dimensions.value;
        const layout = backdropFrame.value;
        if (!size?.width || !size.height || !layout) return;
        drawLayer(backdropCanvas, { backdrop: layout }, size, 'backdrop');
        backdrop.value = { canvas: backdropCanvas, blendMode: viewer.captionAppearance.sceneBlendMode };
    }, { flush: 'post' });
}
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
}
</style>
