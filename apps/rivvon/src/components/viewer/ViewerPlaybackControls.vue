<script setup>
import Button from 'primevue/button';

defineProps({ paused: Boolean, disabled: Boolean });
const emit = defineEmits(['toggle', 'step']);

const backward = [
    { frames: -5, label: 'Back 5 frames', shortcut: 'Shift+ArrowLeft', icon: 'fast_rewind' },
    { frames: -1, label: 'Back 1 frame', shortcut: 'ArrowLeft', icon: 'arrow_back' },
];
const forward = [
    { frames: 1, label: 'Forward 1 frame', shortcut: 'ArrowRight', icon: 'arrow_forward' },
    { frames: 5, label: 'Forward 5 frames', shortcut: 'Shift+ArrowRight', icon: 'fast_forward' },
];
</script>

<template>
    <div class="viewer-playback-controls" role="group" aria-label="Animation playback">
        <Button v-for="step in backward" :key="step.frames" type="button" severity="secondary" variant="text"
            class="rivvon-icon-action" :disabled="disabled" :aria-label="step.label" :title="step.label"
            :aria-keyshortcuts="step.shortcut" @click="emit('step', step.frames)">
            <span class="material-symbols-outlined" aria-hidden="true">{{ step.icon }}</span>
        </Button>
        <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
            :disabled="disabled" :aria-label="paused ? 'Play animation' : 'Pause animation'"
            :title="paused ? 'Play animation (Space)' : 'Pause animation (Space)'"
            aria-keyshortcuts="Space" @click="emit('toggle')">
            <span class="material-symbols-outlined" aria-hidden="true">{{ paused ? 'play_arrow' : 'pause' }}</span>
        </Button>
        <Button v-for="step in forward" :key="step.frames" type="button" severity="secondary" variant="text"
            class="rivvon-icon-action" :disabled="disabled" :aria-label="step.label" :title="step.label"
            :aria-keyshortcuts="step.shortcut" @click="emit('step', step.frames)">
            <span class="material-symbols-outlined" aria-hidden="true">{{ step.icon }}</span>
        </Button>
    </div>
</template>

<style scoped>
.viewer-playback-controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    inline-size: fit-content;
    max-inline-size: 100%;
    padding: 0.25rem;
    background: var(--viewer-toolbar-panel-background);
    border: 1px solid var(--p-content-border-color);
    border-radius: var(--p-border-radius-md);
    pointer-events: auto;
}

.rivvon-icon-action {
    min-inline-size: var(--rivvon-button-min-target-size);
    min-block-size: var(--rivvon-button-min-target-size);
}
</style>
