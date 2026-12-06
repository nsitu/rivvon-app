<script setup>
    import { ref } from 'vue';
    import Button from 'primevue/button';
    import LoopDetailsContent from './LoopDetailsContent.vue';

    defineProps({
        info: { type: Object, default: null },
        summary: { type: String, required: true },
    });
    const emit = defineEmits(['dismiss', 'open-setting']);
    const title = ref(null);
    defineExpose({ focus: () => title.value?.focus({ preventScroll: true }) });
</script>

<template>
    <section id="viewer-loop-details" class="viewer-loop-overlay" aria-labelledby="viewer-loop-details-title"
        @keydown.esc.stop.prevent="emit('dismiss')">
        <div class="viewer-loop-header">
            <h2 id="viewer-loop-details-title" ref="title" tabindex="-1">Loop Details</h2>
            <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                aria-label="Close Loop Details" @click="emit('dismiss')">
                <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </Button>
        </div>
        <LoopDetailsContent v-if="info" :info="info" :summary="summary" show-setting-links
            @open-setting="emit('open-setting', $event)" />
        <p v-else class="viewer-loop-status" role="status">Loop details will be available when the scene is ready.</p>
    </section>
</template>

<style scoped>
    .viewer-loop-overlay {
        color: var(--p-text-color);
        background: var(--viewer-toolbar-panel-background);
        border: 1px solid var(--p-content-border-color);
        border-radius: var(--p-border-radius-md);
        padding: 0.5rem 0.75rem 0.75rem;
        pointer-events: auto;
    }

    .viewer-loop-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        margin-block-end: 0.5rem;
    }

    .viewer-loop-header h2 {
        margin: 0;
        font-size: 0.95rem;
        font-weight: 600;
    }

    .viewer-loop-status {
        margin: 0;
        color: var(--p-text-muted-color);
        font-size: 0.8rem;
    }
</style>
