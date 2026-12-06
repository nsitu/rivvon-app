<script setup>
    import { computed, ref, watch } from 'vue';
    import { useResizeObserver } from '@vueuse/core';
    import Button from 'primevue/button';
    import ScrollPanel from 'primevue/scrollpanel';
    import ChromeButton from '../shared/ChromeButton.vue';
    import PanelActionBar from '../shared/PanelActionBar.vue';

    const props = defineProps({
        path: { type: Array, default: null },
        items: { type: Array, required: true },
        breadcrumbs: { type: Array, required: true },
        showSectionHeadings: Boolean,
        contentId: { type: String, required: true },
    });
    const emit = defineEmits(['navigate']);
    const panel = ref(null);
    const scrollPanel = ref(null);
    const content = ref(null);
    const contentHeight = ref(0);
    const currentTitle = computed(() => props.path?.at(-1) ?? 'Menu');

    useResizeObserver(content, ([entry]) => {
        contentHeight.value = entry.target.offsetHeight;
    });

    watch(() => props.path, (path) => {
        if (!path) return;
        panel.value?.focus();
        scrollPanel.value?.scrollTop(0);
        scrollPanel.value?.refresh();
    }, { flush: 'post' });

    watch(contentHeight, () => scrollPanel.value?.refresh(), { flush: 'post' });
</script>

<template>
    <aside
        v-show="path"
        ref="panel"
        class="compact-viewer-menu"
        :aria-label="currentTitle"
        tabindex="-1"
    >
        <PanelActionBar
            class="compact-viewer-menu-trail"
            appearance="chrome"
            placement="top"
            aria-label="Menu navigation"
        >
            <template v-for="({ label, icon }, index) in breadcrumbs" :key="label">
                <ChromeButton
                    v-if="index < breadcrumbs.length - 1"
                    type="button"
                    class="compact-viewer-menu-crumb compact-viewer-menu-ancestor"
                    :aria-label="`Back to ${label}`"
                    @click="emit('navigate', path.slice(0, index))"
                >
                    <span v-if="icon" class="material-symbols-outlined compact-viewer-menu-icon" aria-hidden="true">{{ icon }}</span>
                    <span>{{ label }}</span>
                </ChromeButton>
                <span v-else class="compact-viewer-menu-crumb compact-viewer-menu-current" aria-current="page">
                    <span v-if="icon" class="material-symbols-outlined compact-viewer-menu-icon" aria-hidden="true">{{ icon }}</span>
                    <span>{{ label }}</span>
                </span>
            </template>
        </PanelActionBar>

        <ScrollPanel
            ref="scrollPanel"
            class="rivvon-scroll-panel compact-viewer-menu-scroll"
            :style="{ height: contentHeight + 'px' }"
        >
            <div
                :id="contentId"
                ref="content"
                class="compact-viewer-menu-content"
                :class="{ 'compact-viewer-menu-hide-headings': !showSectionHeadings }"
            >
                <Button
                    v-for="item in items"
                    :key="item.label"
                    type="button"
                    variant="text"
                    class="rivvon-tool-option"
                    :disabled="item.disabled"
                    @click="item.command($event)"
                >
                    <span
                        class="material-symbols-outlined compact-viewer-menu-icon"
                        aria-hidden="true"
                    >{{ item.icon }}</span>
                    <span class="compact-viewer-menu-copy">
                        <span>{{ item.label }}</span>
                        <small v-if="item.description">{{ item.description }}</small>
                    </span>
                </Button>
                <slot />
            </div>
        </ScrollPanel>
    </aside>
</template>

<style scoped>
    /* The panel hugs the right on desktop and fills the available width on phones. */
    .compact-viewer-menu {
        --rivvon-chrome-action-font-size: 1rem;
        position: absolute;
        inset-block-start: calc(var(--viewer-header-chrome-height) + var(--viewer-compact-menu-offset, 0px));
        inset-inline-end: 0;
        z-index: 9;
        inline-size: min(25rem, calc(100% - 1rem));
        max-block-size: calc(100% - var(--viewer-header-chrome-height) - var(--viewer-compact-menu-offset, 0px) - env(safe-area-inset-bottom, 0px) - 1rem);
        min-block-size: 0;
        display: flex;
        flex-direction: column;
        pointer-events: auto;
        background: var(--rivvon-chrome-bar-background);
    }

    .compact-viewer-menu-trail {
        --rivvon-chrome-bar-background: transparent;
        --rivvon-chrome-action-min-width: var(--rivvon-button-min-target-size);
    }

    .compact-viewer-menu-trail :deep(.panel-action-bar-actions) {
        justify-content: flex-start;
        padding-inline: 0.5rem;
    }

    .compact-viewer-menu-trail :deep(.panel-action-bar-actions) > .compact-viewer-menu-ancestor {
        flex: 0 0 auto;
    }

    .compact-viewer-menu-crumb,
    .compact-viewer-menu-content :deep(.rivvon-tool-option) {
        justify-content: flex-start;
        padding-inline: 1rem;
        text-align: start;
    }

    .compact-viewer-menu-crumb {
        position: relative;
    }

    .compact-viewer-menu-crumb + .compact-viewer-menu-crumb::before {
        content: '';
        position: absolute;
        inset-block: 0;
        inset-inline-start: 0;
        inline-size: 1px;
        background: var(--rivvon-panel-divider-color);
    }

    .compact-viewer-menu-current {
        display: flex;
        align-items: center;
        gap: var(--rivvon-chrome-action-gap);
        min-height: var(--rivvon-chrome-action-height);
        padding: var(--rivvon-chrome-action-padding);
        color: var(--p-text-color);
        font-size: var(--rivvon-chrome-action-font-size);
        line-height: 1.25;
        text-align: start;
        overflow-wrap: anywhere;
    }

    .compact-viewer-menu-current .material-symbols-outlined {
        font-size: var(--rivvon-button-icon-size);
        line-height: 1;
    }

    .compact-viewer-menu-scroll {
        flex: 0 1 auto;
    }

    .compact-viewer-menu-content {
        --viewer-tools-section-background: transparent;
        padding: 0.5rem;
    }

    .compact-viewer-menu-hide-headings :deep(.tools-section-label) {
        display: none;
    }

    .compact-viewer-menu-icon {
        flex: none;
        inline-size: 1.35rem;
        text-align: start;
    }

    .compact-viewer-menu-copy {
        display: flex;
        flex-direction: column;
        min-width: 0;
        font-size: var(--rivvon-chrome-action-font-size);
        overflow-wrap: anywhere;
    }

    .compact-viewer-menu-copy small {
        color: var(--p-text-muted-color);
    }
</style>
