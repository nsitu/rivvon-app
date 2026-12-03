<script setup>
import { computed } from 'vue';
import Button from 'primevue/button';
import Message from 'primevue/message';
import { getVideoCodecLabel } from '../../modules/viewer/videoRateControl.js';
import { describeColour, describeColourEntries, describeExportEncoder, exportEnvironmentLabel } from '../../modules/viewer/exportColourReport.js';

const props = defineProps({ report: { type: Object, required: true }, filename: { type: String, default: 'rivvon-export.mp4' } });
const matching = computed(() => props.report.verification?.matchesRequestedColour ?? props.report.verification?.matchesSdrTarget);
const pixelFormat = computed(() => props.report.requestedColour?.chromaFormat === 3 ? '8-bit RGB 4:4:4' : '8-bit YUV 4:2:0');
const conversion = computed(() => props.report.yuvConversion);
const encoder = computed(() => describeExportEncoder(props.report));
const rows = computed(() => [
    ['Encoding method', encoder.value.label],
    ['Video codec', getVideoCodecLabel(props.report.videoCodec ?? (props.report.format === 'webm' ? 'vp9' : 'avc'))],
    ...(props.report.requestedRateControl === 'basic' ? [['Requested quality', `Quality presets · ${props.report.qualityLevel}`]] : []),
    ...(props.report.bitrateMode ? [['Rate control', ({ variable: props.report.encodingMethod === 'ffmpeg' ? 'Average bitrate (ABR)' : 'Variable bitrate (VBR)', constant: 'Constant bitrate (CBR)', quantizer: 'Constant quantizer (QP)', crf: 'Constant quality (CRF)' })[props.report.bitrateMode]]] : []),
    ...(props.report.crf != null ? [['Constant rate factor (CRF)', String(props.report.crf)]] : []),
    ...(props.report.encoderPreset ? [['Encoding effort (x264 preset)', props.report.encoderPreset]] : []),
    ...(props.report.targetBitrate ? [['Target video bitrate', `${(props.report.targetBitrate / 1_000_000).toFixed(2)} Mb/s`]] : []),
    ...(props.report.output ? [
        ['Average file bitrate', `${(props.report.output.averageBitrate / 1_000_000).toFixed(2)} Mb/s (including container overhead)`],
        ['File size', `${(props.report.output.bytes / 1024 / 1024).toFixed(2)} MiB`],
    ] : []),
    ...(props.report.quantizer != null ? [['Quantizer (QP)', String(props.report.quantizer)]] : []),
    ...(conversion.value ? [
        ['Colour conversion', conversion.value.method === 'gpu' ? 'GPU shader → I420 readback' : 'RGBA readback → CPU conversion'],
        ['Readback per frame', `${(conversion.value.readbackBytesPerFrame / 1024 / 1024).toFixed(2)} MiB`],
        ...(conversion.value.fallbackReason ? [['CPU fallback', conversion.value.fallbackReason]] : []),
    ] : []),
    ...(props.report.requestedColour ? [['Requested colour', describeColour(props.report.requestedColour)], ['Pixel format', pixelFormat.value]] : []),
    ...(encoder.value.detail ? [['Encoder details', encoder.value.detail]] : []),
    ...(props.report.format === 'mp4' ? [
        ['MP4 container', describeColourEntries(props.report.container)],
        ...(props.report.videoCodec === 'hevc'
            ? [['HEVC configuration', props.report.hevcConfigs?.map(config =>
                `Profile ${config.profile} · ${config.bitDepthLuma}-bit · ${config.chromaFormat === 1 ? '4:2:0' : config.chromaFormat === 3 ? '4:4:4' : 'Other sampling'}`).join(', ') || 'Unavailable']]
            : [[props.report.videoCodec === 'av1' ? 'AV1 sequence header' : 'H.264 bitstream',
                describeColourEntries(props.report.videoCodec === 'av1' ? props.report.sequenceHeaders : props.report.sps)],
                ['Container / bitstream', props.report.verification?.containerAndBitstream ?? 'incomplete']]),
        ...(props.report.spsRepair ? [['SPS repair', props.report.spsRepair.status === 'added'
            ? 'Missing declarations added; encoded pixels unchanged'
            : props.report.spsRepair.status === 'not-needed' ? 'Already declared; no repair needed'
                : props.report.spsRepair.status === 'not-requested' ? 'Not applied; original encoder output retained'
                    : `Skipped: ${props.report.spsRepair.reason}`]] : []),
    ] : [['Encoder output', describeColour(props.report.decoderConfig?.colorSpace)]]),
    ['Environment', exportEnvironmentLabel(props.report.environment)],
]);
function downloadReport() {
    const blob = new Blob([JSON.stringify(props.report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url;
    link.download = props.filename.replace(/\.[^.]+$/, '') + '-colour-report.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}
</script>

<template>
    <section class="colour-report" aria-label="Export colour report">
        <h3>Colour report</h3>
        <Message v-for="warning in report.rateControlWarnings" :key="warning" severity="warn" :closable="false">
            {{ warning }}
        </Message>
        <Message :severity="matching ? 'success' : 'warn'" :closable="false">
            {{ matching ? 'Requested colour declarations verified.' : 'Colour declarations differ from the requested target or are incomplete.' }}
        </Message>
        <dl>
            <template v-for="[label, value] in rows" :key="label">
                <dt>{{ label }}</dt><dd>{{ value }}</dd>
            </template>
        </dl>
        <p class="field-description">
            {{ report.encodingMethod === 'ffmpeg' || report.explicitYuv || report.requestedColour
                ? `The export supplied ${pixelFormat} pixels to the encoder.`
                : 'Pixel conversion is managed by the browser. Matching colour tags alone cannot verify the conversion.' }}
        </p>
        <ul v-if="report.verification?.warnings?.length" class="field-description">
            <li v-for="warning in report.verification.warnings" :key="warning">{{ warning }}</li>
        </ul>
        <Button label="Download colour report" variant="outlined" @click="downloadReport" />
    </section>
</template>

<style scoped>
.colour-report { display: grid; gap: 0.75rem; color: var(--p-text-color); }
.colour-report h3, .colour-report p, .colour-report dl { margin: 0; }
.colour-report dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 0.5rem 1rem; }
.colour-report dt { font-weight: 600; }
.colour-report dd { margin: 0; overflow-wrap: anywhere; }
.field-description { font-size: 0.85rem; color: var(--p-text-muted-color); }
@media (max-width: 480px) { .colour-report dl { grid-template-columns: minmax(0, 1fr); } }
</style>
