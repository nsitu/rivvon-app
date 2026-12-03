<script setup>
    import Accordion from 'primevue/accordion';
    import AccordionContent from 'primevue/accordioncontent';
    import AccordionHeader from 'primevue/accordionheader';
    import AccordionPanel from 'primevue/accordionpanel';

    const sections = [
        {
            title: 'Formats and encoders',
            terms: [
                ['Codec', 'The method used to compress and decode video. H.264, H.265, AV1 and VP9 are codecs.'],
                ['Container', 'The file format that bundles encoded video, audio and metadata. Rivvon exports MP4 or WebM.'],
                ['H.264 (AVC)', 'An MP4 option with broad playback support. Rivvon can use WebCodecs or FFmpeg WASM. The FFmpeg path also offers RGB 4:4:4.'],
                ['H.265 (HEVC)', 'An MP4 option designed to compress more efficiently than H.264. Rivvon supports 8-bit Main Profile 4:2:0 through WebCodecs, where the browser and device support it.'],
                ['AV1', 'Rivvon’s default MP4 codec. Main Profile uses 4:2:0. High Profile lets Rivvon request RGB 4:4:4 from WebCodecs.'],
                ['Main Profile', 'A codec-specific set of features that an encoder and player must support. Rivvon uses Main Profile for its 4:2:0 AV1 and HEVC exports.'],
                ['High Profile', 'A codec-specific profile whose features depend on the codec. In AV1, it supports 4:4:4 and enables Rivvon’s RGB 4:4:4 export. H.264 High Profile has a different feature set.'],
                ['VP9', 'The video codec Rivvon uses for WebM exports through WebCodecs.'],
                ['WebCodecs', 'The browser API Rivvon uses to send frames to an encoder. Supported formats depend on the browser and device. Hardware and software preferences are hints, and the API leaves the active backend unreported.'],
                ['FFmpeg WASM', 'FFmpeg is a media toolkit. WASM (WebAssembly) lets Rivvon run its x264 H.264 encoder in the browser on the CPU.'],
            ],
        },
        {
            title: 'Colour and fidelity',
            terms: [
                ['RGB', 'Represents colour with red, green and blue channels. Rivvon’s RGB identity option keeps these channels for encoding.'],
                ['Y′CbCr', 'The digital video representation commonly called YUV. Y′ is luma (the brightness signal), and Cb and Cr are the two colour-difference channels (chroma).'],
                ['Colour matrix', 'Defines how colour channels are mapped. Rivvon’s BT.709 matrix converts RGB to Y′CbCr. The RGB identity matrix preserves the RGB values at this step.'],
                ['Chroma sampling', 'How often a video stores colour samples relative to luma samples. Sharing chroma samples saves data and can soften fine coloured edges.'],
                ['4:2:0', 'Each pixel has its own luma sample. Each 2 × 2 block shares one sample from each of the two chroma channels. Rivvon uses this for its default BT.709 matrix export.'],
                ['4:4:4', 'All three channels are sampled at every pixel. Rivvon’s RGB 4:4:4 option keeps each pixel’s red, green and blue values separately. This can preserve fine coloured edges and use more data at comparable quality.'],
                ['Transfer curve', 'The relationship between light levels and encoded values. Rivvon can preserve the viewer’s sRGB curve or encode with the BT.709 curve. How a player handles that curve affects the appearance of shadows.'],
                ['sRGB', 'The colour space of Rivvon’s viewer canvas. It shares BT.709’s primaries and white point and uses a different transfer curve.'],
                ['BT.709 (Rec. 709)', 'An HDTV standard that defines colour primaries, an encoding transfer curve and a matrix. In Rivvon, you can pair the BT.709 matrix with the sRGB transfer curve.'],
                ['Colour range', 'The code values assigned to black and white. Range is independent of the transfer curve and matrix.'],
                ['Limited range', 'In 8-bit video, nominal luma runs from 16 (black) to 235 (white), and chroma runs from 16 to 240.'],
                ['Full range', 'In 8-bit video, the code scale runs from 0 to 255. Playing full-range video as limited range can crush shadow detail. Rivvon uses full range for RGB 4:4:4.'],
            ],
        },
        {
            title: 'Quality and file size',
            terms: [
                ['Bitrate', 'The amount of encoded data per second, typically shown in Mb/s. The encoder’s video target and the measured average for the complete file can differ.'],
                ['VBR (variable bitrate)', 'Lets the encoder spend more data on complex frames and less on simpler ones while aiming for a target over time.'],
                ['CBR (constant bitrate)', 'Requests a steadier data rate through WebCodecs. The measured output can still vary with the encoder and footage.'],
                ['QP (quantization parameter)', 'Controls how coarsely the encoder rounds detail. Lower QP generally preserves more detail and produces larger files. QP values are specific to the codec.'],
                ['CRF (constant rate factor)', 'The FFmpeg WASM quality setting. x264 varies quantization with the content to target a quality level. Lower CRF generally produces larger files with more detail.'],
                ['Preflight', 'Encodes a short sample with your settings to check support and estimate bitrate, file size and encoding time. The sample is discarded.'],
            ],
        },
        {
            title: 'Metadata and the colour report',
            terms: [
                ['Sequence Parameter Set (SPS)', 'A structure in H.264 and H.265 video streams that describes how to decode a sequence. It can carry Video Usability Information.'],
                ['Video Usability Information (VUI) parameters', 'Optional fields in the SPS that can describe how to display video, including colour primaries, transfer curve, matrix and range.'],
                ['AV1 sequence header', 'The AV1 bitstream structure Rivvon checks for colour declarations, bit depth and chroma sampling.'],
                ['MP4 colour tags (nclx)', 'The container’s declaration of primaries, transfer curve, matrix and range. These tags are separate from colour declarations in the encoded video stream.'],
                ['Colour report', 'Shows the export settings and the declarations Rivvon could inspect. Matching declarations identify how a file is tagged. Playback and pixel fidelity also depend on conversion, compression and the player.'],
            ],
        },
    ];
</script>

<template>
    <Accordion class="encoding-glossary">
        <AccordionPanel value="encoding-glossary">
            <AccordionHeader>
                <span class="glossary-header">
                    <span class="material-symbols-outlined" aria-hidden="true">dictionary</span>
                    <span>Encoding Glossary</span>
                </span>
            </AccordionHeader>
            <AccordionContent>
                <section v-for="section in sections" :key="section.title" class="glossary-section">
                    <h3>{{ section.title }}</h3>
                    <dl>
                        <div v-for="[term, definition] in section.terms" :key="term">
                            <dt>{{ term }}</dt>
                            <dd>{{ definition }}</dd>
                        </div>
                    </dl>
                </section>
            </AccordionContent>
        </AccordionPanel>
    </Accordion>
</template>

<style scoped>
    .encoding-glossary {
        grid-column: 1 / -1;
        min-width: 0;
    }

    .glossary-header {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.9rem;
        font-weight: 600;
    }

    .glossary-header .material-symbols-outlined {
        font-size: 1.25rem;
    }

    .glossary-section + .glossary-section {
        border-block-start: 1px solid var(--rivvon-panel-divider-color);
        margin-block-start: 1rem;
        padding-block-start: 1rem;
    }

    .glossary-section h3 {
        font-size: 0.95rem;
        margin: 0 0 0.65rem;
    }

    .glossary-section dl {
        display: grid;
        gap: 0.65rem;
        margin: 0;
    }

    .glossary-section dt {
        font-size: 0.85rem;
        font-weight: 600;
    }

    .glossary-section dd {
        margin: 0.15rem 0 0;
        color: var(--p-text-muted-color);
        font-size: 0.8rem;
        line-height: 1.5;
    }
</style>
