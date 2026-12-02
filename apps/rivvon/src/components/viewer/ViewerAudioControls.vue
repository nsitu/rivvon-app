<script setup>
import { computed, ref } from 'vue';
import Button from 'primevue/button';
import Slider from 'primevue/slider';
import ToggleSwitch from 'primevue/toggleswitch';
import AudioReactiveSettings from './AudioReactiveSettings.vue';
import AudioCaptionText from './AudioCaptionText.vue';
import { getActiveCaption } from '../../modules/viewer/audioCaptions.js';

const props = defineProps({ audio: { type: Object, required: true } });
const expanded = ref(false);
const captionsEnabled = ref(true);
const state = computed(() => props.audio.state);
const microphoneSelected = computed(() => state.value.microphoneActive || state.value.microphonePending);
const activeCaption = computed(() => !microphoneSelected.value && !state.value.blocked && captionsEnabled.value
    ? getActiveCaption(state.value.track?.captions, state.value.currentTime) : '');
const seekPosition = computed({ get: () => state.value.currentTime, set: (value) => props.audio.seek(value) });
const volume = computed({ get: () => Math.round(state.value.volume * 100), set: (value) => props.audio.setVolume(value / 100) });
const looping = computed({ get: () => state.value.loop, set: (value) => props.audio.setLoop(value) });
function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
</script>

<template>
    <section v-if="state.track || microphoneSelected" class="viewer-audio-controls" aria-label="Viewer audio">
        <div class="audio-transport-row">
            <span v-if="microphoneSelected" class="material-symbols-outlined audio-microphone-icon" aria-hidden="true">mic</span>
            <Button v-else type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                :disabled="state.blocked" :aria-label="state.playing || state.pending ? 'Pause viewer audio' : 'Play viewer audio'"
                @click="state.playing || state.pending ? audio.pause() : audio.play()">
                <span class="material-symbols-outlined" aria-hidden="true">{{ state.playing || state.pending ? 'pause' : 'play_arrow' }}</span>
            </Button>
            <div class="audio-track-copy">
                <template v-if="microphoneSelected">
                    <span class="audio-track-name" :title="state.microphoneName">{{ state.microphoneName || 'Microphone' }}</span>
                    <span class="audio-track-time" role="status">{{ state.microphonePending ? 'Waiting for permission…' : 'Live microphone input' }}</span>
                </template>
                <template v-else>
                    <span class="audio-track-name" :title="state.track.name">{{ state.track.name }}</span>
                    <span class="audio-track-time">{{ formatTime(state.currentTime) }} / {{ formatTime(state.duration) }}{{ state.buffering || state.pending ? ' · Loading…' : '' }}</span>
                </template>
            </div>
            <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                aria-label="Audio settings" aria-controls="viewer-audio-settings" :aria-expanded="expanded" @click="expanded = !expanded">
                <span class="material-symbols-outlined" aria-hidden="true">settings</span>
            </Button>
            <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                :aria-label="microphoneSelected ? (state.microphonePending ? 'Cancel microphone request' : 'Stop microphone') : 'Remove viewer audio'"
                @click="microphoneSelected ? audio.stopMicrophone() : audio.remove()">
                <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </Button>
        </div>
        <Slider v-if="!microphoneSelected" v-model="seekPosition" :min="0" :max="Math.max(1, state.duration)" :step="0.1"
            :disabled="!state.duration || state.blocked" aria-label="Audio position" class="audio-seek" />
        <AudioCaptionText :text="activeCaption" />
        <p v-if="!microphoneSelected && state.error" class="audio-message audio-error" role="alert">{{ state.error }}</p>
        <p v-if="state.blocked" class="audio-message" role="status">Audio paused while the viewer is busy.</p>
        <div v-if="expanded" id="viewer-audio-settings" class="audio-settings">
            <div v-if="!microphoneSelected" class="audio-volume-row">
                <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                    :aria-label="state.muted ? 'Unmute audio' : 'Mute audio'" :aria-pressed="state.muted" @click="audio.setMuted(!state.muted)">
                    <span class="material-symbols-outlined" aria-hidden="true">{{ state.muted ? 'volume_off' : 'volume_up' }}</span>
                </Button>
                <div class="audio-setting-field">
                    <label id="viewer-audio-volume-label">Volume {{ volume }}%</label>
                    <Slider v-model="volume" :min="0" :max="100" aria-labelledby="viewer-audio-volume-label" aria-label="Audio volume" />
                </div>
            </div>
            <div v-if="!microphoneSelected" class="audio-toggle-row">
                <label for="viewer-audio-loop">Loop track</label>
                <ToggleSwitch v-model="looping" input-id="viewer-audio-loop" />
            </div>
            <div v-if="!microphoneSelected && state.track?.captions?.length" class="audio-toggle-row">
                <label for="viewer-audio-captions">Captions</label>
                <ToggleSwitch v-model="captionsEnabled" input-id="viewer-audio-captions" />
            </div>
            <AudioReactiveSettings :audio="audio" />
        </div>
    </section>
</template>

<style scoped>
.viewer-audio-controls {
    display: flex; flex-direction: column;
    color: var(--p-text-color); background: var(--viewer-toolbar-panel-background);
    border: 1px solid var(--p-content-border-color); border-radius: var(--p-border-radius-md);
    padding: 0.5rem; pointer-events: auto;
}
.audio-transport-row, .audio-volume-row, .audio-toggle-row { display: flex; align-items: center; gap: 0.5rem; }
.audio-transport-row { flex-shrink: 0; }
.audio-microphone-icon { padding: 0.5rem; }
.audio-toggle-row { justify-content: space-between; }
.audio-toggle-row label { display: flex; align-items: center; min-height: var(--rivvon-button-min-target-size); }
:deep(.rivvon-icon-action) { min-width: var(--rivvon-button-min-target-size); min-height: var(--rivvon-button-min-target-size); }
.audio-track-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.audio-track-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.85rem; }
.audio-track-time, .audio-message { font-size: 0.75rem; color: var(--p-text-muted-color); }
.audio-seek { margin: 0.65rem 0.5rem; flex-shrink: 0; }
.audio-settings { display: flex; flex-direction: column; gap: 1rem; padding: 0.75rem 0.5rem; }
.audio-setting-field { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.65rem; font-size: 0.8rem; }
.audio-toggle-row label { font-size: 0.8rem; }
.audio-message { margin: 0.25rem 0.5rem; }
.audio-error { color: var(--p-red-400); }
</style>
