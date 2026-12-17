<script setup>
import { computed, inject, useId } from 'vue';
import { BLEND_MODE_OPTIONS } from '../../../../../packages/shared-types/src/blendModes.js';
import Button from 'primevue/button';
import InputNumber from 'primevue/inputnumber';
import Select from 'primevue/select';
import Slider from 'primevue/slider';
import ToggleSwitch from 'primevue/toggleswitch';
import AudioReactiveSettings from './AudioReactiveSettings.vue';
import ColorPickerPopover from '../color-picker/ColorPickerPopover.vue';
import { VIEWER_AUDIO_KEY } from '../../modules/viewer/audioReactivity.js';
import {
    CAPTION_BASE_FONT_SIZE, DEFAULT_CAPTION_APPEARANCE, getCaptionFontSize, getCaptionFontSizePercent,
    MAX_CAPTION_CHARACTER_TRANSITION_MS, MAX_CAPTION_FONT_SIZE, MAX_CAPTION_HORIZONTAL_PADDING_PERCENT,
    MAX_CAPTION_LETTER_SPACING, MAX_CAPTION_LINE_HEIGHT,
    MAX_CAPTION_FLOW_SMOOTHING_MS, MIN_CAPTION_FLOW_SMOOTHING_MS,
    MIN_CAPTION_FONT_SIZE, MIN_CAPTION_LETTER_SPACING, MIN_CAPTION_LINE_HEIGHT,
    MAX_SILENCE_BULLETS_PER_SECOND, MIN_SILENCE_BULLETS_PER_SECOND,
} from '../../modules/viewer/captionAppearance.js';
import { CAPTION_FONTS } from '../../modules/viewer/captionFonts.js';
import { useViewerStore } from '../../stores/viewerStore.js';

const viewer = useViewerStore();
const prefix = useId();
const audio = inject(VIEWER_AUDIO_KEY, null);
const state = computed(() => audio?.state);
const microphoneSelected = computed(() => state.value?.microphoneActive || state.value?.microphonePending);
const canUseAutomaticBulletPace = computed(() => viewer.captionAppearance.immersive && viewer.captionAppearance.continuousFlow);
const fontOptionHeight = 36;
const immersiveCaptionSliders = [
    { key: 'revealXPercent', label: 'Horizontal reveal point', description: ' from the left' },
    { key: 'revealYPercent', label: 'Vertical reveal point', description: ' from the top' },
    { key: 'pastOpacityPercent', label: 'Opacity before reveal', description: '' },
    { key: 'futureOpacityPercent', label: 'Opacity after reveal', description: '' },
];

function setFontSize(size) {
    viewer.setCaptionAppearance({ fontSizePercent: getCaptionFontSizePercent(size ?? CAPTION_BASE_FONT_SIZE) });
}
</script>

<template>
    <section v-if="audio" class="tools-section" aria-label="Audio">
        <div class="tools-section-label">Audio</div>
        <div class="tools-section-items audio-tools-settings">
            <p class="audio-description">Use your microphone to make the camera react to sounds around you. Input is analysed locally without recording or speaker playback.</p>
            <Button type="button" severity="secondary" :disabled="state.blocked"
                :label="state.microphonePending ? 'Cancel microphone request' : state.microphoneActive ? 'Stop microphone' : 'Start microphone'"
                @click="microphoneSelected ? audio.stopMicrophone() : audio.startMicrophone()">
                <template #icon><span class="material-symbols-outlined" aria-hidden="true">mic</span></template>
            </Button>
            <p class="audio-description" role="status" aria-live="polite">
                {{ state.microphonePending ? 'Waiting for microphone permission…' : state.microphoneActive ? `Listening: ${state.microphoneName}` : 'Microphone off' }}
            </p>
            <p v-if="state.microphoneError" class="audio-description audio-error" role="alert">{{ state.microphoneError }}</p>
            <p v-if="state.microphoneNotice" class="audio-description" role="status">{{ state.microphoneNotice }}</p>
            <p v-if="state.blocked" class="audio-description">Audio is unavailable while the viewer is busy.</p>
            <div v-if="state.track" class="audio-library-source">
                <span class="audio-description">Library track: {{ state.track.name }}</span>
                <Button type="button" severity="secondary" variant="outlined" :disabled="state.blocked"
                    :label="state.playing || state.pending ? 'Pause library audio' : 'Play library audio'"
                    @click="state.playing || state.pending ? audio.pause() : audio.play()" />
            </div>
            <p v-if="microphoneSelected && state.track" class="audio-description">Library playback is paused while the microphone is active.</p>
            <AudioReactiveSettings :audio="audio" />
            <fieldset class="caption-appearance">
                <legend>Caption appearance</legend>
                <div class="caption-setting">
                    <label :for="`${prefix}-font`">Font</label>
                    <Select :input-id="`${prefix}-font`" :model-value="viewer.captionAppearance.font"
                        :options="CAPTION_FONTS" filter filter-placeholder="Search Google Fonts" size="small"
                        :virtual-scroller-options="{ itemSize: fontOptionHeight }"
                        :pt="{ pcFilter: { root: { 'aria-label': 'Search Google Fonts' } }, option: { style: { height: `${fontOptionHeight}px` } } }"
                        @update:model-value="font => viewer.setCaptionAppearance({ font })" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-font-size`">Font size</label>
                    <InputNumber :input-id="`${prefix}-font-size`" :model-value="getCaptionFontSize(viewer.captionAppearance.fontSizePercent)"
                        :min="MIN_CAPTION_FONT_SIZE" :max="MAX_CAPTION_FONT_SIZE" :max-fraction-digits="0" suffix=" px" size="small"
                        input-class="caption-number-input" @update:model-value="setFontSize" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-line-height`">Line height</label>
                    <InputNumber :input-id="`${prefix}-line-height`" :model-value="viewer.captionAppearance.lineHeight"
                        :min="MIN_CAPTION_LINE_HEIGHT" :max="MAX_CAPTION_LINE_HEIGHT" :step="0.05" :max-fraction-digits="2"
                        suffix="×" size="small" input-class="caption-number-input"
                        @update:model-value="lineHeight => viewer.setCaptionAppearance({ lineHeight: lineHeight ?? DEFAULT_CAPTION_APPEARANCE.lineHeight })" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-letter-spacing`">Letter spacing</label>
                    <InputNumber :input-id="`${prefix}-letter-spacing`" :model-value="viewer.captionAppearance.letterSpacing"
                        :min="MIN_CAPTION_LETTER_SPACING" :max="MAX_CAPTION_LETTER_SPACING" :step="0.01" :max-fraction-digits="2"
                        suffix=" em" size="small" input-class="caption-number-input"
                        @update:model-value="letterSpacing => viewer.setCaptionAppearance({ letterSpacing: letterSpacing ?? DEFAULT_CAPTION_APPEARANCE.letterSpacing })" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-silence-bullets`">Show bullets during silence</label>
                    <ToggleSwitch :input-id="`${prefix}-silence-bullets`" :model-value="viewer.captionAppearance.showSilenceBullets"
                        @update:model-value="showSilenceBullets => viewer.setCaptionAppearance({ showSilenceBullets })" />
                </div>
                <div v-if="viewer.captionAppearance.showSilenceBullets" class="caption-setting">
                    <label :for="`${prefix}-pauses-within-phrases`">Include pauses within phrases</label>
                    <ToggleSwitch :input-id="`${prefix}-pauses-within-phrases`" :model-value="viewer.captionAppearance.includePausesWithinPhrases"
                        @update:model-value="includePausesWithinPhrases => viewer.setCaptionAppearance({ includePausesWithinPhrases })" />
                </div>
                <div v-if="viewer.captionAppearance.showSilenceBullets" class="caption-setting">
                    <label :for="`${prefix}-minimum-pause-duration`">Minimum pause duration</label>
                    <InputNumber :input-id="`${prefix}-minimum-pause-duration`"
                        :model-value="viewer.captionAppearance.minimumSilencePauseSeconds" :min="0" :step="0.05"
                        :max-fraction-digits="3" suffix=" s" size="small" input-class="caption-number-input"
                        @update:model-value="value => viewer.setCaptionAppearance({ minimumSilencePauseSeconds: value ?? DEFAULT_CAPTION_APPEARANCE.minimumSilencePauseSeconds })" />
                </div>
                <div v-if="viewer.captionAppearance.showSilenceBullets && canUseAutomaticBulletPace" class="caption-setting">
                    <label :for="`${prefix}-automatic-bullet-pace`">Automatic bullet pace</label>
                    <ToggleSwitch :input-id="`${prefix}-automatic-bullet-pace`" :model-value="viewer.captionAppearance.automaticBulletPace"
                        @update:model-value="automaticBulletPace => viewer.setCaptionAppearance({ automaticBulletPace })" />
                </div>
                <div v-if="viewer.captionAppearance.showSilenceBullets && !(canUseAutomaticBulletPace && viewer.captionAppearance.automaticBulletPace)"
                    class="caption-setting">
                    <label :for="`${prefix}-bullets-per-second`">Bullets per second</label>
                    <InputNumber :input-id="`${prefix}-bullets-per-second`" :model-value="viewer.captionAppearance.silenceBulletsPerSecond"
                        :min="MIN_SILENCE_BULLETS_PER_SECOND" :max="MAX_SILENCE_BULLETS_PER_SECOND" :max-fraction-digits="0"
                        size="small" input-class="caption-number-input"
                        @update:model-value="value => viewer.setCaptionAppearance({ silenceBulletsPerSecond: value ?? DEFAULT_CAPTION_APPEARANCE.silenceBulletsPerSecond })" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-immersive`">Immersive captions</label>
                    <ToggleSwitch :input-id="`${prefix}-immersive`" :model-value="viewer.captionAppearance.immersive"
                        @update:model-value="immersive => viewer.setCaptionAppearance({ immersive })" />
                </div>
                <div v-if="viewer.captionAppearance.immersive" class="caption-setting">
                    <label :for="`${prefix}-continuous-flow`">Continuous flow</label>
                    <ToggleSwitch :input-id="`${prefix}-continuous-flow`" :model-value="viewer.captionAppearance.continuousFlow"
                        @update:model-value="continuousFlow => viewer.setCaptionAppearance({ continuousFlow })" />
                </div>
                <div v-if="viewer.captionAppearance.immersive && !viewer.captionAppearance.continuousFlow" class="caption-setting">
                    <label :for="`${prefix}-keep-words-together`">Keep words together</label>
                    <ToggleSwitch :input-id="`${prefix}-keep-words-together`"
                        :model-value="viewer.captionAppearance.keepWordsTogether"
                        @update:model-value="keepWordsTogether => viewer.setCaptionAppearance({ keepWordsTogether })" />
                </div>
                <div v-if="viewer.captionAppearance.immersive" class="caption-setting">
                    <label :for="`${prefix}-horizontal-padding`">Horizontal padding per side</label>
                    <InputNumber :input-id="`${prefix}-horizontal-padding`"
                        :model-value="viewer.captionAppearance.horizontalPaddingPercent"
                        :min="0" :max="MAX_CAPTION_HORIZONTAL_PADDING_PERCENT" :step="0.5" :max-fraction-digits="1"
                        suffix="%" size="small" input-class="caption-number-input"
                        @update:model-value="value => viewer.setCaptionAppearance({ horizontalPaddingPercent: value ?? DEFAULT_CAPTION_APPEARANCE.horizontalPaddingPercent })" />
                </div>
                <div v-if="viewer.captionAppearance.immersive" class="caption-setting">
                    <label :for="`${prefix}-scene-blend-mode`">Scene blend mode</label>
                    <Select :input-id="`${prefix}-scene-blend-mode`" :model-value="viewer.captionAppearance.sceneBlendMode"
                        :options="BLEND_MODE_OPTIONS" option-label="label" option-value="value" size="small"
                        @update:model-value="sceneBlendMode => viewer.setCaptionAppearance({ sceneBlendMode })" />
                </div>
                <template v-if="viewer.captionAppearance.immersive">
                    <div v-if="viewer.captionAppearance.continuousFlow" class="caption-setting">
                        <label :for="`${prefix}-fixed-flow-speed`">Fixed flow speed</label>
                        <ToggleSwitch :input-id="`${prefix}-fixed-flow-speed`" :model-value="viewer.captionAppearance.fixedFlowSpeed"
                            @update:model-value="fixedFlowSpeed => viewer.setCaptionAppearance({ fixedFlowSpeed })" />
                    </div>
                    <div v-if="viewer.captionAppearance.continuousFlow && !viewer.captionAppearance.fixedFlowSpeed" class="tools-slider caption-slider">
                        <label :id="`${prefix}-flow-smoothing`">
                            Flow smoothing window
                            <span class="tools-slider-value" aria-hidden="true">{{ viewer.captionAppearance.flowSmoothingMs }} ms</span>
                        </label>
                        <Slider :model-value="viewer.captionAppearance.flowSmoothingMs"
                            :min="MIN_CAPTION_FLOW_SMOOTHING_MS" :max="MAX_CAPTION_FLOW_SMOOTHING_MS" :step="50"
                            :aria-labelledby="`${prefix}-flow-smoothing`"
                            :pt="{ handle: { 'aria-valuetext': `${viewer.captionAppearance.flowSmoothingMs} milliseconds` } }"
                            @update:model-value="flowSmoothingMs => viewer.setCaptionAppearance({ flowSmoothingMs })" />
                    </div>
                    <div v-if="viewer.captionAppearance.continuousFlow && !viewer.captionAppearance.fixedFlowSpeed" class="tools-slider caption-slider">
                        <label :id="`${prefix}-flow-reveal-tracking`">
                            Reveal tracking
                            <span class="tools-slider-value" aria-hidden="true">{{ viewer.captionAppearance.flowRevealTrackingPercent }}%</span>
                        </label>
                        <Slider :model-value="viewer.captionAppearance.flowRevealTrackingPercent" :min="0" :max="100"
                            :aria-labelledby="`${prefix}-flow-reveal-tracking`"
                            :pt="{ handle: { 'aria-valuetext': `${viewer.captionAppearance.flowRevealTrackingPercent}%` } }"
                            @update:model-value="flowRevealTrackingPercent => viewer.setCaptionAppearance({ flowRevealTrackingPercent })" />
                    </div>
                    <div v-if="!viewer.captionAppearance.continuousFlow && !viewer.captionAppearance.keepWordsTogether" class="tools-slider caption-slider">
                        <label :id="`${prefix}-character-transition`">
                            Character transition duration
                            <span class="tools-slider-value" aria-hidden="true">{{ viewer.captionAppearance.characterTransitionMs }} ms</span>
                        </label>
                        <Slider :model-value="viewer.captionAppearance.characterTransitionMs"
                            :min="0" :max="MAX_CAPTION_CHARACTER_TRANSITION_MS" :step="10"
                            :aria-labelledby="`${prefix}-character-transition`"
                            :pt="{ handle: { 'aria-valuetext': `${viewer.captionAppearance.characterTransitionMs} milliseconds` } }"
                            @update:model-value="characterTransitionMs => viewer.setCaptionAppearance({ characterTransitionMs })" />
                    </div>
                    <div v-for="slider in immersiveCaptionSliders" :key="slider.key" class="tools-slider caption-slider">
                        <label :id="`${prefix}-${slider.key}`">
                            {{ slider.label }}
                            <span class="tools-slider-value" aria-hidden="true">{{ viewer.captionAppearance[slider.key] }}%</span>
                        </label>
                        <Slider :model-value="viewer.captionAppearance[slider.key]" :min="0" :max="100"
                            :aria-labelledby="`${prefix}-${slider.key}`"
                            :pt="{ handle: { 'aria-valuetext': `${viewer.captionAppearance[slider.key]}%${slider.description}` } }"
                            @update:model-value="value => viewer.setCaptionAppearance({ [slider.key]: value })" />
                    </div>
                </template>
                <div class="caption-setting">
                    <label :for="`${prefix}-text-color`">Text colour</label>
                    <ColorPickerPopover :input-id="`${prefix}-text-color`" aria-label="Choose caption text colour"
                        :model-value="viewer.captionAppearance.textColor" format="hexa"
                        @update:model-value="textColor => viewer.setCaptionAppearance({ textColor })" />
                </div>
                <div class="caption-setting">
                    <label :for="`${prefix}-background`">Show background</label>
                    <ToggleSwitch :input-id="`${prefix}-background`" :model-value="viewer.captionAppearance.backgroundEnabled"
                        @update:model-value="backgroundEnabled => viewer.setCaptionAppearance({ backgroundEnabled })" />
                </div>
                <div v-if="viewer.captionAppearance.backgroundEnabled" class="caption-setting">
                    <label :for="`${prefix}-background-color`">Background colour</label>
                    <ColorPickerPopover :input-id="`${prefix}-background-color`" aria-label="Choose caption background colour"
                        :model-value="viewer.captionAppearance.backgroundColor" format="hexa"
                        @update:model-value="backgroundColor => viewer.setCaptionAppearance({ backgroundColor })" />
                </div>
            </fieldset>
        </div>
    </section>
</template>

<style scoped>
.audio-tools-settings { gap: 1rem; padding: 0.75rem; min-width: 0; }
:deep(.p-button) { min-height: var(--rivvon-button-min-target-size); }
.audio-description { margin: 0; color: var(--p-text-muted-color); font-size: 0.8rem; line-height: 1.4; overflow-wrap: anywhere; }
.audio-error { color: var(--p-red-400); }
.audio-library-source { display: flex; flex-direction: column; gap: 0.5rem; }
.caption-appearance { display: grid; gap: .65rem; min-inline-size: 0; margin: 0; padding: 0; border: 0; }
.caption-appearance legend { margin-block-end: .65rem; padding: 0; font-weight: 600; }
.caption-setting { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; font-size: .8rem; }
.caption-slider { padding-inline: 0; }
:deep(.caption-number-input) { inline-size: 6rem; max-inline-size: 100%; }
</style>
