<script setup>
    import { computed, onMounted, ref, watch } from 'vue';
    import { DEMO_FRAMES, FRAME_COUNT, FRAME_SIZE, PIXEL_COLORS } from '../../modules/viewer/samplingDemo.js';

    const props = defineProps({ rows: { type: Array, required: true } });
    const volume = ref(null);
    const selection = ref(null);
    const tile = ref(null);
    const nearestRows = computed(() => props.rows.map(row => Math.round(row) + 1).join(', '));

    const WIDTH = 520;
    const HEIGHT = 340;
    const CUBE_SIZE = 0.8;
    const ATLAS_COLUMNS = 4;
    const RGB_COLORS = PIXEL_COLORS.map(color => color.slice(1).match(/../g).map(channel => parseInt(channel, 16)));

    function project(x, y, frame) {
        return [42 + 21 * x + 20 * frame, 143 + 4.4 * x + 16.5 * y - 9.4 * frame];
    }

    function polygon(points) {
        const path = new Path2D();
        path.moveTo(...points[0]);
        for (const point of points.slice(1)) path.lineTo(...point);
        path.closePath();
        return path;
    }

    function makeCube(x, y, frame) {
        const size = CUBE_SIZE;
        const a = project(x, y, frame);
        const b = project(x + size, y, frame);
        const c = project(x + size, y + size, frame);
        const d = project(x, y + size, frame);
        const e = project(x, y, frame + size);
        const f = project(x + size, y, frame + size);
        const g = project(x + size, y + size, frame + size);
        return { top: polygon([a, b, f, e]), front: polygon([a, b, c, d]), side: polygon([b, f, g, c]) };
    }

    function drawCube(context, cube, color, dimmed) {
        context.globalAlpha = dimmed ? 0.26 : 1;
        context.fillStyle = color;
        context.fill(cube.top);
        context.fill(cube.front);
        context.fill(cube.side);
        context.globalAlpha = dimmed ? 0.35 : 0.42;
        context.fillStyle = '#06111b';
        context.fill(cube.front);
        context.globalAlpha = dimmed ? 0.4 : 0.65;
        context.fill(cube.side);
        context.globalAlpha = 1;
    }

    function drawAxes(context) {
        const axes = [
            { from: project(-0.55, 0, 0), to: project(-0.55, 7.8, 0), label: 'Height', labelAt: [12, 213], rotation: -Math.PI / 2 },
            { from: project(0, 8.18, 0), to: project(7.8, 8.18, 0), label: 'Width', labelAt: [117, 317], rotation: 0.11 },
            { from: project(8.45, 8.18, 0), to: project(8.45, 8.18, 11.8), label: 'Source time', labelAt: [355, 290], rotation: -0.44 },
        ];
        context.strokeStyle = '#64838c';
        context.fillStyle = '#d2e3e7';
        context.font = '19px system-ui';
        context.textAlign = 'center';
        for (const { from, to, label, labelAt, rotation } of axes) {
            const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
            context.beginPath();
            context.moveTo(...from);
            context.lineTo(...to);
            for (const offset of [-0.55, 0.55]) {
                context.moveTo(...to);
                context.lineTo(to[0] - 8 * Math.cos(angle + offset), to[1] - 8 * Math.sin(angle + offset));
            }
            context.stroke();
            context.save();
            context.translate(...labelAt);
            context.rotate(rotation);
            context.fillText(label, 0, 0);
            context.restore();
        }
    }

    function buildRowAtlas(scale) {
        // All rows have the same shape in this projection. Rasterize each colored row
        // once with a pixel of padding, then blend it as a unit during playback.
        const [left, baseY] = project(0, 0, 0);
        const top = project(0, 0, CUBE_SIZE)[1];
        const right = project(FRAME_SIZE - 1 + CUBE_SIZE, 0, CUBE_SIZE)[0];
        const bottom = project(FRAME_SIZE - 1 + CUBE_SIZE, CUBE_SIZE, 0)[1];
        const width = Math.ceil(right - left) + 2;
        const height = Math.ceil(bottom - top) + 2;
        const atlas = document.createElement('canvas');
        atlas.width = ATLAS_COLUMNS * width * scale;
        atlas.height = Math.ceil(FRAME_COUNT * FRAME_SIZE / ATLAS_COLUMNS) * height * scale;
        const context = atlas.getContext('2d');
        if (!context) return;
        const cubes = Array.from({ length: FRAME_SIZE }, (_, x) => makeCube(x, 0, 0));
        context.scale(scale, scale);

        return DEMO_FRAMES.map((pixels, frame) => Array.from({ length: FRAME_SIZE }, (_, row) => {
            const index = frame * FRAME_SIZE + row;
            const atlasX = (index % ATLAS_COLUMNS) * width;
            const atlasY = Math.floor(index / ATLAS_COLUMNS) * height;
            context.save();
            context.translate(atlasX - left + 1, atlasY - top + 1);
            for (let x = 0; x < FRAME_SIZE; x++) {
                drawCube(context, cubes[x], PIXEL_COLORS[pixels[row * FRAME_SIZE + x]], false);
            }
            context.restore();

            const [x, y] = project(0, row, frame);
            return [atlas, atlasX * scale, atlasY * scale, width * scale, height * scale,
                x - 1, y + top - baseY - 1, width, height];
        }));
    }

    let highlightContext;
    let tileContext;
    let rowAtlas;
    let tilePixels;

    function drawSamples() {
        if (rowAtlas) highlightContext.clearRect(0, 0, WIDTH, HEIGHT);
        for (let frame = FRAME_COUNT - 1; frame >= 0; frame--) {
            const position = props.rows[frame];
            const upper = Math.floor(position);
            const lower = Math.min(upper + 1, FRAME_SIZE - 1);
            const mix = position - upper;

            if (rowAtlas) {
                if (mix > 0) {
                    highlightContext.globalAlpha = mix;
                    highlightContext.drawImage(...rowAtlas[frame][lower]);
                }
                highlightContext.globalAlpha = 1 - mix;
                highlightContext.drawImage(...rowAtlas[frame][upper]);
            }

            if (tilePixels) {
                const pixels = DEMO_FRAMES[frame];
                for (let x = 0; x < FRAME_SIZE; x++) {
                    const from = RGB_COLORS[pixels[upper * FRAME_SIZE + x]];
                    const to = RGB_COLORS[pixels[lower * FRAME_SIZE + x]];
                    const index = (frame * FRAME_SIZE + x) * 4;
                    for (let channel = 0; channel < 3; channel++) {
                        tilePixels.data[index + channel] = from[channel] + mix * (to[channel] - from[channel]);
                    }
                    tilePixels.data[index + 3] = 255;
                }
            }
        }
        if (tilePixels) tileContext.putImageData(tilePixels, 0, 0);
    }

    onMounted(() => {
        const context = volume.value.getContext('2d');
        highlightContext = selection.value.getContext('2d');
        tileContext = tile.value.getContext('2d');
        tilePixels = tileContext?.createImageData(FRAME_SIZE, FRAME_COUNT);
        if (context && highlightContext) {
            const scale = Math.min(Math.ceil(window.devicePixelRatio || 1), 2);
            for (const layer of [context, highlightContext]) {
                layer.canvas.width = WIDTH * scale;
                layer.canvas.height = HEIGHT * scale;
                layer.scale(scale, scale);
            }
            for (let frame = FRAME_COUNT - 1; frame >= 0; frame--) {
                for (let x = 0; x < FRAME_SIZE; x++) {
                    for (let y = FRAME_SIZE - 1; y >= 0; y--) {
                        const color = PIXEL_COLORS[DEMO_FRAMES[frame][y * FRAME_SIZE + x]];
                        drawCube(context, makeCube(x, y, frame), color, true);
                    }
                }
            }
            drawAxes(context);
            rowAtlas = buildRowAtlas(scale);
        }
        drawSamples();
    });
    watch(() => props.rows, drawSamples);
</script>

<template>
    <div class="sampling-figures">
        <figure class="source-figure">
            <figcaption>
                <strong>Source video</strong>
                <span>{{ FRAME_COUNT }} frames · {{ FRAME_SIZE }} × {{ FRAME_SIZE }} pixels each</span>
            </figcaption>
            <div class="volume" aria-hidden="true">
                <canvas ref="volume" />
                <canvas ref="selection" />
            </div>
            <p>Brighter cubes contribute more to the texture.</p>
        </figure>
        <figure class="tile-figure">
            <figcaption>
                <strong>Texture layer</strong>
                <span>One sampled row per frame</span>
            </figcaption>
            <div class="tile" aria-hidden="true">
                <span>Frame 1</span>
                <canvas ref="tile" :width="FRAME_SIZE" :height="FRAME_COUNT" />
                <span>Frame {{ FRAME_COUNT }}</span>
            </div>
            <p class="sr-only">Nearest sampled row for each frame, in order: {{ nearestRows }}.</p>
        </figure>
    </div>
</template>

<style scoped>
    .sampling-figures {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(10rem, 0.36fr);
        border: 1px solid var(--border-primary);
        border-radius: 0.85rem;
        background: radial-gradient(ellipse at 25% 45%, #172831, #0d1419 75%);
        color: #e6f0f3;
    }

    figure {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 0.6rem;
        min-width: 0;
        margin: 0;
        padding: clamp(0.8rem, 2.5vw, 1.45rem);
    }

    figcaption {
        display: grid;
        gap: 0.2rem;
    }

    figcaption span, figure p, .tile span {
        font-size: 0.82rem;
        color: #b9cdd3;
    }

    .volume {
        position: relative;
        width: min(100%, 34rem);
        aspect-ratio: 520 / 340;
        align-self: center;
    }

    .volume canvas {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
    }

    .tile-figure {
        justify-content: flex-start;
        border-inline-start: 1px solid var(--border-primary);
    }

    .tile {
        flex: 1;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        justify-items: center;
        align-content: center;
        gap: 0.4rem;
        padding-block: 0.5rem;
    }

    .tile canvas {
        width: min(100%, 9rem);
        height: auto;
        image-rendering: pixelated;
        border: 1px solid #64838c;
    }

    @media (max-width: 640px) {
        .sampling-figures {
            grid-template-columns: minmax(0, 1fr) minmax(6.5rem, 0.42fr);
        }

        .tile canvas {
            width: min(100%, 6rem);
        }
    }

    @media (max-width: 360px) {
        .sampling-figures {
            grid-template-columns: minmax(0, 1fr);
        }

        .tile-figure {
            border-inline-start: 0;
            border-block-start: 1px solid var(--border-primary);
        }
    }
</style>
