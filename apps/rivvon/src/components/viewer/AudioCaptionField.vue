<script setup>
import { useId } from 'vue';
import Textarea from 'primevue/textarea';

defineProps({
    timeline: { type: String, required: true },
    disabled: Boolean,
    error: { type: String, default: '' },
});
const transcript = defineModel({ type: String, required: true });
const id = useId();
</script>

<template>
    <div class="caption-field">
        <label :for="id">Caption transcript</label>
        <small :id="`${id}-help`">Use times from {{ timeline }}. Paste SRT or enter each time range on its own line, followed by the caption. Leave a blank line between captions.</small>
        <Textarea :id="id" v-model="transcript" rows="5" :invalid="Boolean(error)" :disabled="disabled"
            :aria-describedby="error ? `${id}-help ${id}-error` : `${id}-help`"
            placeholder="00:01.000 --> 00:03.500&#10;Caption text" />
        <small v-if="error" :id="`${id}-error`" class="caption-error" role="alert">{{ error }}</small>
    </div>
</template>

<style scoped>
.caption-field { display: grid; gap: .4rem; text-align: start; }
.caption-field textarea { width: 100%; resize: vertical; }
.caption-field small { color: var(--p-text-muted-color); }
.caption-field .caption-error { color: var(--p-red-400); }
</style>
