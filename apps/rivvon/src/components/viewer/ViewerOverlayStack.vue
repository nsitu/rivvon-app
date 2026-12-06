<script setup>
    import { nextTick, ref } from 'vue';
    import { useResizeObserver } from '@vueuse/core';
    import ScrollPanel from 'primevue/scrollpanel';

    const scrollPanel = ref(null);
    const content = ref(null);
    const contentHeight = ref(0);

    useResizeObserver([content, scrollPanel], () => {
        contentHeight.value = content.value?.offsetHeight ?? 0;
        scrollPanel.value?.refresh();
    });

    async function scrollToStart() {
        contentHeight.value = content.value?.offsetHeight ?? 0;
        await nextTick();
        scrollPanel.value?.refresh();
        scrollPanel.value?.scrollTop(0);
    }

    defineExpose({ scrollToStart });
</script>

<template>
    <aside class="viewer-overlay-stack" aria-label="Viewer overlays" :inert="!contentHeight">
        <ScrollPanel
            ref="scrollPanel"
            class="rivvon-scroll-panel viewer-overlay-scroll"
            :style="{ height: contentHeight + 'px' }"
            :pt="{ bary: { 'aria-label': 'Scroll viewer overlays' } }"
        >
            <div ref="content" class="viewer-overlay-content">
                <slot />
            </div>
        </ScrollPanel>
    </aside>
</template>

<style scoped>
    .viewer-overlay-stack {
        --viewer-overlay-top: calc(var(--viewer-header-chrome-height) + var(--viewer-overlay-top-gap, 0.75rem));
        --viewer-overlay-margin: 1rem;
        position: absolute;
        inset-block: var(--viewer-overlay-top) calc(var(--viewer-bottom-inset, 0px) + 0.5rem);
        inset-inline-start: var(--viewer-overlay-margin);
        z-index: var(--viewer-overlay-stack-layer, 5);
        inline-size: min(32rem, var(--viewer-overlay-stack-width, calc(100% - 2 * var(--viewer-overlay-margin))));
        max-block-size: var(--viewer-overlay-stack-limit, none);
        min-height: 0;
        display: flex;
        flex-direction: column;
        pointer-events: none;
    }

    .viewer-overlay-scroll {
        flex: 0 1 auto;
        min-block-size: 0;
    }

    .viewer-overlay-content {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
        padding-inline-end: var(--p-scrollpanel-bar-size);
    }

    .viewer-overlay-scroll :deep(.p-scrollpanel-content) {
        overscroll-behavior-y: contain;
    }

    .viewer-overlay-scroll :deep(.p-scrollpanel-bar-x) {
        display: none;
    }

    .viewer-overlay-scroll :deep(.p-scrollpanel-bar-y) {
        pointer-events: auto;
    }

    @media (max-width: 720px) {
        .viewer-overlay-stack {
            --viewer-overlay-top: var(--viewer-header-chrome-height);
            --viewer-overlay-margin: 0.75rem;
        }
    }
</style>
