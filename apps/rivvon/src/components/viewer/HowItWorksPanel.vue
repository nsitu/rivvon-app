<script setup>
    import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue';
    import Button from 'primevue/button';
    import ScrollPanel from 'primevue/scrollpanel';
    import SelectButton from 'primevue/selectbutton';
    import Slider from 'primevue/slider';
    import SamplingVolume from './SamplingVolume.vue';
    import { demoSampleRows } from '../../modules/viewer/samplingDemo.js';

    const id = useId();
    const modes = ['Dynamic wave', 'Fixed slit'];
    const mode = ref(modes[0]);
    const phase = ref(0);
    const playing = ref(false);
    const heading = ref(null);
    const dynamic = computed(() => mode.value === modes[0]);
    const rows = computed(() => demoSampleRows(dynamic.value, phase.value));
    const sliderPhase = computed(() => Math.floor(phase.value));
    const phaseLabel = computed(() => dynamic.value ? `${sliderPhase.value}°` : `${Math.round(sliderPhase.value / 3.6)}%`);

    const CYCLE_MS = 8000;
    let animationFrame;

    function pause() {
        playing.value = false;
        cancelAnimationFrame(animationFrame);
    }

    function seek(value) {
        pause();
        phase.value = value;
    }

    function togglePlayback() {
        if (playing.value) {
            pause();
            return;
        }
        const startedAt = performance.now() - (phase.value / 360) * CYCLE_MS;
        function tick(now) {
            const elapsed = (now - startedAt) % CYCLE_MS;
            phase.value = 360 * elapsed / CYCLE_MS;
            animationFrame = requestAnimationFrame(tick);
        }
        playing.value = true;
        animationFrame = requestAnimationFrame(tick);
    }

    onMounted(() => heading.value.focus({ preventScroll: true }));
    onBeforeUnmount(pause);
</script>

<template>
    <div class="how-it-works-panel viewer-chrome-panel-container">
        <ScrollPanel class="rivvon-scroll-panel">
            <article class="explainer">
                <header class="intro">
                    <h2 ref="heading" tabindex="-1">How a video becomes a looping texture</h2>
                    <p>
                        Stack the frames of a video and every pixel becomes a cube. The distance into the stack is
                        source time. Rivvon takes one row from each frame and stitches those rows into a texture layer.
                    </p>
                </header>

                <div class="demo-controls">
                    <SelectButton v-model="mode" :options="modes" :allow-empty="false" aria-label="Sampling method" />
                    <div class="playback-controls">
                        <Button :label="playing ? 'Pause' : 'Play'" size="small" @click="togglePlayback" />
                        <Button label="Reset" size="small" severity="secondary" variant="outlined" @click="seek(0)" />
                    </div>
                    <div class="phase-control">
                        <div class="phase-label">
                            <label :id="`${id}-phase`">{{ dynamic ? 'Wave phase' : 'Slit position' }}</label>
                            <span aria-hidden="true">{{ phaseLabel }}</span>
                        </div>
                        <Slider
                            :model-value="sliderPhase"
                            :min="0"
                            :max="360"
                            :aria-labelledby="`${id}-phase`"
                            :pt="{ handle: { 'aria-valuetext': phaseLabel } }"
                            @update:model-value="seek"
                        />
                    </div>
                </div>

                <SamplingVolume :rows="rows" />

                <div class="explanation">
                    <section>
                        <h3>Fixed slit</h3>
                        <p>
                            A classic digital slit scan keeps the slit at the same height in every source frame.
                            Those slices become successive rows of the texture, so source time runs down the image.
                            Move the slit from top to bottom and you get a stack of flat cuts through the video volume.
                        </p>
                    </section>
                    <section>
                        <h3>Dynamic wave</h3>
                        <p>
                            With <strong>Use dynamic sampling</strong> enabled, the slit follows a sine wave through
                            source time. Each texture layer shifts that wave a little. At 360°, every frame samples
                            the same row it did at 0°, so the texture returns to its starting pattern even when the
                            source clip ends on a different image. When the slit falls between two rows, the demo
                            blends their colors in proportion to how much each row contributes.
                        </p>
                    </section>
                </div>
                <p class="takeaway">
                    A wave can stretch or bend shapes because adjacent frames can contribute rows from different
                    heights. That warp is the trade-off for a repeating texture. Try comparing 0° and 360° with
                    Dynamic wave selected, then compare the two ends of the slider with Fixed slit selected.
                </p>
                <section class="related-work">
                    <h3>Related work</h3>
                    <ul>
                        <li>
                            Fels, Lee, and Mase (2000) explore planar and curved cuts through a video cube.
                            <a href="https://people.ece.ubc.ca/ssfels/publications/ACMMM00-1.pdf">Techniques for Interactive Video Cubism</a>
                        </li>
                        <li>
                            Cai and Zheng (2011) sweep a sampling line through video frames to create a curved slice for video summaries.
                            <a href="https://web.ics.purdue.edu/~jyzheng/IUPUI/msp007-cai.pdf">Video Anatomy: Cutting Video Volume for Profile</a>
                        </li>
                        <li>
                            Krieger (2026) uses a sinusoidally moving slit to make a still image in SlitScanGenerator.
                            <a href="https://github.com/jkriege2/SlitScanGenerator#wave-through-stack">Wave Through Stack</a>
                        </li>
                    </ul>
                </section>
            </article>
        </ScrollPanel>
    </div>
</template>

<style scoped>
    .how-it-works-panel {
        position: absolute;
        inset: 0;
        z-index: 8;
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        background: var(--viewer-panel-background);
    }

    .explainer {
        display: grid;
        gap: 1.4rem;
        max-width: 64rem;
        margin-inline: auto;
        padding: clamp(1rem, 3vw, 2.25rem);
        color: var(--text-secondary);
        line-height: 1.6;
    }

    .intro {
        max-width: 42rem;
    }

    h2, h3 {
        color: var(--text-primary);
        font-weight: 650;
        line-height: 1.2;
    }

    h2 {
        margin-block-end: 0.65rem;
        font-size: clamp(1.45rem, 4vw, 2.25rem);
    }

    h2:focus {
        outline: none;
    }

    h3 {
        margin-block-end: 0.35rem;
        font-size: 1rem;
    }

    .demo-controls {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.8rem 1rem;
    }

    .playback-controls {
        display: flex;
        gap: 0.45rem;
    }

    .playback-controls :first-child {
        min-width: 4.4rem;
    }

    .phase-control {
        flex: 1 1 15rem;
        padding: 0 0.45rem 0.55rem;
    }

    .phase-label {
        display: flex;
        justify-content: space-between;
        margin-block-end: 0.5rem;
        color: var(--text-primary);
        font-size: 0.85rem;
        font-variant-numeric: tabular-nums;
    }

    .explanation {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
        gap: 1rem 2rem;
        font-size: 0.92rem;
    }

    .takeaway, .related-work {
        border-block-start: 1px solid var(--border-primary);
        padding-block-start: 1rem;
        font-size: 0.92rem;
    }

    .related-work ul {
        display: grid;
        gap: 0.45rem;
        list-style: disc;
        padding-inline-start: 1.25rem;
    }

    .related-work a {
        color: var(--text-primary);
        text-decoration: underline;
    }
</style>
