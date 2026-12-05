<script setup>
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import ScrollPanel from 'primevue/scrollpanel';
import PanelActionBar from '../components/shared/PanelActionBar.vue';
import ChromeButton from '../components/shared/ChromeButton.vue';
import AudioCaptionField from '../components/viewer/AudioCaptionField.vue';
import AudioCaptionText from '../components/viewer/AudioCaptionText.vue';
import { fetchAudio, updateAudioPublication } from '../services/audioService.js';
import { formatAudioCaptions, parseAudioCaptions } from '../modules/viewer/audioCaptions.js';
import { getAudioPlaybackUrl } from '../modules/viewer/audioPlayback.js';
import { VIEWER_AUDIO_KEY } from '../modules/viewer/audioReactivity.js';

const route = useRoute();
const emit = defineEmits(['request-use-audio']);
const router = useRouter();
const audio = ref(null);
const isLoading = ref(true);
const error = ref('');
const copied = ref(false);
const audioElement = ref(null);
const viewerAudio = inject(VIEWER_AUDIO_KEY, null);
const captionsEnabled = ref(true);
const editingCaptions = ref(false);
const savingCaptions = ref(false);
const aligningCaptions = ref(false);
const transcript = ref('');
const captionError = ref('');
const playbackUrl = computed(() => getAudioPlaybackUrl(audio.value?.playback_url));

function formatDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function formatFileSize(bytes) {
    const value = Number(bytes) || 0;
    return value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(value / 1024))} KB`;
}

async function loadAudio(id, _previousId, onCleanup) {
    let active = true;
    onCleanup(() => { active = false; });
    isLoading.value = true;
    error.value = '';
    editingCaptions.value = false;
    try {
        const response = await fetchAudio(id);
        if (active) audio.value = response.audio;
    } catch (loadError) {
        if (active) error.value = loadError?.message || 'Unable to load this audio.';
    } finally {
        if (active) isLoading.value = false;
    }
}

function editCaptions() {
    audioElement.value?.pause();
    transcript.value = formatAudioCaptions(audio.value.captions, { includePhraseMarkers: true });
    captionError.value = '';
    editingCaptions.value = true;
}

function downloadSrt() {
    const srt = formatAudioCaptions(audio.value.captions, { numbered: true });
    const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${audio.value.name}.srt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function saveCaptions() {
    if (savingCaptions.value || aligningCaptions.value) return;
    const { id, duration } = audio.value;
    savingCaptions.value = true;
    try {
        const captions = parseAudioCaptions(transcript.value, duration);
        const result = await updateAudioPublication(id, { captions });
        viewerAudio?.setTrackCaptions(id, result.captions);
        if (route.params.audioId === id) {
            audio.value.captions = result.captions;
            editingCaptions.value = false;
        }
    } catch (failure) {
        if (route.params.audioId === id) captionError.value = failure.message;
    } finally {
        savingCaptions.value = false;
    }
}

async function copyLink() {
    try {
        await navigator.clipboard.writeText(window.location.href);
        copied.value = true;
        window.setTimeout(() => { copied.value = false; }, 1800);
    } catch {
        error.value = 'Unable to copy the audio link.';
    }
}

function useInViewer() {
    audioElement.value?.pause();
    emit('request-use-audio', audio.value);
}

watch(() => route.params.audioId, loadAudio, { immediate: true });
watch(transcript, () => { captionError.value = ''; });
onBeforeUnmount(() => audioElement.value?.pause());
</script>

<template>
    <main class="audio-player-panel viewer-panel">
        <div class="audio-player-container viewer-chrome-panel-container">
            <PanelActionBar
                placement="top"
                appearance="chrome"
                aria-label="Audio player navigation"
                class="audio-player-header-actions"
            >
                <ChromeButton @click="router.push({ name: 'audio-library' })">
                    <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
                    Back to Audio Library
                </ChromeButton>
            </PanelActionBar>
            <ScrollPanel class="rivvon-scroll-panel audio-player-scroll">
            <section v-if="isLoading" class="audio-player-message"><span class="material-symbols-outlined audio-spinner">progress_activity</span><h1>Loading audio…</h1></section>
            <section v-else-if="error || !audio" class="audio-player-message audio-player-error"><span class="material-symbols-outlined">warning</span><h1>Audio unavailable</h1><p>{{ error }}</p></section>
            <article v-else class="audio-player-content">
                <div class="audio-player-art"><span class="material-symbols-outlined">equalizer</span></div>
                <h1>{{ audio.name }}</h1>
                <p class="audio-player-meta">{{ formatDuration(audio.duration) }} · {{ formatFileSize(audio.file_size) }} · {{ audio.channel_count }} channel{{ audio.channel_count === 1 ? '' : 's' }}</p>
                <audio ref="audioElement" :src="playbackUrl" crossorigin="anonymous" controls autoplay preload="metadata"></audio>
                <AudioCaptionText v-if="captionsEnabled" :captions="audio.captions" :media="audioElement" />
            </article>
            </ScrollPanel>
            <PanelActionBar class="audio-player-footer" aria-label="Audio player actions">
                <template v-if="!isLoading && !error && audio">
                    <Button type="button" @click="useInViewer"><span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>Use in viewer</Button>
                    <Button type="button" severity="secondary" variant="outlined" @click="copyLink">
                        <span class="material-symbols-outlined" aria-hidden="true">link</span>{{ copied ? 'Copied' : 'Copy Link' }}
                    </Button>
                    <Button as="a" severity="secondary" variant="outlined" :href="playbackUrl" :download="`${audio.name}.mp4`">
                        <span class="material-symbols-outlined" aria-hidden="true">download</span>Download audio
                    </Button>
                    <Button v-if="audio.captions?.length" type="button" severity="secondary" variant="outlined" @click="downloadSrt">
                        <span class="material-symbols-outlined" aria-hidden="true">download</span>Download SRT
                    </Button>
                    <Button v-if="audio.captions?.length" type="button" severity="secondary" variant="outlined"
                        @click="captionsEnabled = !captionsEnabled">{{ captionsEnabled ? 'Hide captions' : 'Show captions' }}</Button>
                    <Button type="button" severity="secondary" variant="outlined" :disabled="savingCaptions" @click="editCaptions">
                        {{ audio.captions?.length ? 'Edit captions' : 'Add captions' }}
                    </Button>
                </template>
                <Button type="button" severity="secondary" @click="router.push({ name: 'audio-library' })">Done</Button>
            </PanelActionBar>
        </div>
        <Dialog v-model:visible="editingCaptions" modal header="Edit audio captions"
            :style="{ width: 'min(36rem, 92vw)', height: '80vh', maxHeight: '80dvh' }"
            :content-style="{ display: 'flex', flex: '1', minHeight: '0', overflow: 'hidden' }"
            :closable="!savingCaptions" :close-on-escape="!savingCaptions">
            <ScrollPanel class="rivvon-scroll-panel audio-captions-scroll">
                <form v-if="editingCaptions" id="audio-captions-form" class="audio-captions-form" @submit.prevent="saveCaptions">
                    <AudioCaptionField v-model="transcript" v-model:aligning="aligningCaptions" timeline="the saved track"
                        fill-height :audio-source="playbackUrl" :duration="audio?.duration" :disabled="savingCaptions" :error="captionError" />
                </form>
            </ScrollPanel>
            <template #footer>
                <Button type="button" severity="secondary" variant="text" :disabled="savingCaptions" @click="editingCaptions = false">Cancel</Button>
                <Button type="submit" form="audio-captions-form" :loading="savingCaptions" :disabled="aligningCaptions">Save captions</Button>
            </template>
        </Dialog>
    </main>
</template>

<style scoped>
.audio-player-panel { position: absolute; inset: 0; z-index: 6; display: flex; flex-direction: column; color: #f8fafc; }
.audio-player-container { display: flex; width: 100%; height: 100%; min-height: 0; flex-direction: column; box-sizing: border-box; }
.audio-player-header-actions { padding-inline: 1rem; }
.audio-player-scroll { flex: 1; min-height: 0; }
.audio-captions-scroll { flex: 1; min-height: 0; }
.audio-captions-form { display: flex; flex-direction: column; min-height: 100%; }
.audio-player-content { width: min(100%, 54rem); margin: 4rem auto; padding: 1.25rem; text-align: center; }
.audio-player-art { display: grid; width: min(24rem, 80vw); aspect-ratio: 1; margin: 0 auto 2rem; border: 1px solid #3b82f6; color: #60a5fa; background: radial-gradient(circle, #172554, #0f172a 70%); place-items: center; }
.audio-player-art .material-symbols-outlined { font-size: 8rem; }
.audio-player-content h1 { margin: 0; font-size: clamp(1.5rem, 4vw, 2.6rem); }
.audio-player-meta { color: #94a3b8; }
.audio-player-content audio { width: 100%; margin: 1.5rem 0; }
.audio-player-footer {
    --panel-action-bar-padding: 0.85rem 1rem 0;
    --panel-action-bar-mobile-basis: var(--panel-action-bar-button-min-width);
}
.audio-player-message { display: flex; min-height: 55vh; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.audio-player-message > .material-symbols-outlined { font-size: 3rem; color: #60a5fa; }
.audio-player-error > .material-symbols-outlined { color: #f87171; }
.audio-spinner { animation: audio-spin .9s linear infinite; }
@keyframes audio-spin { to { transform: rotate(360deg); } }
</style>
