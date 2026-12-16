<script setup>
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';
import Button from 'primevue/button';
import SelectButton from 'primevue/selectbutton';
import Textarea from 'primevue/textarea';
import { formatAudioCaptions, LETTER_REVEAL_MARKER, PHRASE_MARKER } from '../../modules/viewer/audioCaptions.js';
import { isTimedTranscript, MAX_ALIGNMENT_DURATION } from '../../modules/viewer/englishCaptionAlignment.js';

const props = defineProps({
    timeline: { type: String, required: true },
    audioSource: { type: [Blob, String], default: null },
    duration: { type: Number, default: 0 },
    fillHeight: Boolean,
    disabled: Boolean,
    error: { type: String, default: '' },
});
const transcript = defineModel({ type: String, required: true });
const aligning = defineModel('aligning', { type: Boolean, required: true });
const id = useId();
const status = ref('');
const alignmentError = ref('');
const timing = ref('phrase');
const timingOptions = [
    { label: 'Phrases', value: 'phrase' },
    { label: 'Words', value: 'word' },
    { label: 'Letters', value: 'letter' },
];
const isTimed = computed(() => isTimedTranscript(transcript.value));
const canAutoTime = computed(() => Boolean(props.audioSource && !isTimed.value));
const durationSupported = computed(() => props.duration > 0 && props.duration <= MAX_ALIGNMENT_DURATION);
let controller;

function cancelTiming() {
    controller?.abort();
    controller = null;
    aligning.value = false;
    status.value = '';
    alignmentError.value = '';
}

async function generateTimestamps() {
    if (controller) return;
    const request = new AbortController();
    controller = request;
    aligning.value = true;
    alignmentError.value = '';
    status.value = 'Preparing automatic timing…';
    try {
        const { autoTimeCaptions } = await import('../../modules/viewer/autoTimeCaptions.js');
        const { cues, review } = await autoTimeCaptions({
            source: props.audioSource, duration: props.duration, text: transcript.value, timing: timing.value, signal: request.signal,
            onStatus: message => { if (!request.signal.aborted) status.value = message; },
        });
        if (request.signal.aborted) return;
        transcript.value = formatAudioCaptions(cues, { numbered: true, includeEditorMarkers: true });
        const reviewList = review.slice(0, 8).join(', ');
        status.value = review.length
            ? `Timestamps added. Check captions ${reviewList}${review.length > 8 ? ', and later captions' : ''} against the audio.`
            : 'Timestamps added. Preview the audio to check the timing.';
    } catch (error) {
        if (request.signal.aborted) return;
        status.value = '';
        alignmentError.value = error.message || 'Automatic timing failed.';
    } finally {
        if (controller === request) {
            controller = null;
            aligning.value = false;
        }
    }
}

watch(() => props.audioSource, cancelTiming, { flush: 'sync' });
onBeforeUnmount(cancelTiming);
</script>

<template>
    <div class="caption-field" :class="{ 'caption-field--fill-height': fillHeight }">
        <label :for="id">Caption transcript</label>
        <small :id="`${id}-help`">
            <template v-if="isTimed">Leave a blank line between caption blocks. Put {{ PHRASE_MARKER }} or {{ LETTER_REVEAL_MARKER }} on its own line at the top of a block to start a phrase or reveal its letters in order.</template>
            <template v-else>Paste an English transcript with one phrase per line, or enter captions timed to {{ timeline }}. You can paste SRT directly.</template>
        </small>
        <Textarea :id="id" v-model="transcript" rows="5" :invalid="Boolean(alignmentError || error)" :disabled="disabled || aligning"
            :aria-describedby="alignmentError || error ? `${id}-help ${id}-error` : `${id}-help`"
            placeholder="Paste transcript or timed captions" @update:model-value="alignmentError = ''; status = ''" />
        <template v-if="canAutoTime">
            <span :id="`${id}-timing`">Caption timing</span>
            <SelectButton v-model="timing" :options="timingOptions" option-label="label" option-value="value"
                :allow-empty="false" :aria-labelledby="`${id}-timing`" :disabled="disabled || aligning || !durationSupported" />
        </template>
        <div v-if="canAutoTime" class="caption-actions">
            <Button type="button" severity="secondary" variant="outlined" :loading="aligning"
                :disabled="disabled || !transcript.trim() || !durationSupported" @click="generateTimestamps">Auto-time transcript</Button>
            <Button v-if="aligning" type="button" severity="secondary" variant="text" @click="cancelTiming">Cancel timing</Button>
        </div>
        <small v-if="canAutoTime && !aligning">{{ durationSupported
            ? 'Runs on this device. The first use downloads a 95 MB English speech model.'
            : 'Automatic timing is available for audio up to five minutes.' }}</small>
        <small v-if="status" role="status">{{ status }}</small>
        <small v-if="alignmentError || error" :id="`${id}-error`" class="caption-error" role="alert">{{ alignmentError || error }}</small>
    </div>
</template>

<style scoped>
.caption-field { display: grid; gap: .4rem; text-align: start; }
.caption-field textarea { width: 100%; resize: vertical; }
.caption-field--fill-height { display: flex; flex: 1; flex-direction: column; }
.caption-field--fill-height textarea { flex: 1; min-height: 7rem; resize: none; }
.caption-actions { display: flex; flex-wrap: wrap; gap: .4rem; }
.caption-field small { color: var(--p-text-muted-color); }
.caption-field .caption-error { color: var(--p-red-400); }
</style>
