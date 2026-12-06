<script setup>
    import Accordion from 'primevue/accordion';
    import AccordionPanel from 'primevue/accordionpanel';
    import AccordionHeader from 'primevue/accordionheader';
    import AccordionContent from 'primevue/accordioncontent';
    import { formatLoopDuration } from '../../modules/viewer/loopReport.js';

    defineProps({
        info: { type: Object, default: null },
        summary: { type: String, required: true },
        expectedDuration: { type: Number, default: null },
    });
</script>

<template>
    <Accordion class="loop-details-accordion">
        <AccordionPanel value="0">
            <AccordionHeader>
                <span class="accordion-header-text">
                    <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                    <span>{{ expectedDuration === null ? 'Loop Details' : 'Expected Loop Duration' }}</span>
                    <span v-if="expectedDuration !== null" class="expected-loop-duration">{{ expectedDuration.toFixed(2) }}s</span>
                </span>
            </AccordionHeader>
            <AccordionContent>
                <div class="loop-summary-card">
                    <div class="loop-summary-label">{{ info?.loopLabel || 'Seamless Material Loop' }}</div>
                    <div class="loop-summary-value">{{ formatLoopDuration(info?.sceneLoopDuration ?? info?.seamlessLoopDuration ?? 3) }}</div>
                    <div class="loop-summary-copy">{{ summary }}</div>
                </div>

                <div class="loop-cycle-list">
                    <div
                        v-for="cycle in info?.cycleDetails"
                        :key="cycle.key"
                        class="loop-cycle-row"
                    >
                        <div class="loop-cycle-top">
                            <span class="loop-cycle-label">{{ cycle.label }}</span>
                            <span class="loop-cycle-duration">{{ cycle.active ?
                                formatLoopDuration(cycle.duration) : cycle.statusLabel }}</span>
                        </div>
                        <div class="loop-cycle-detail">{{ cycle.detail }}</div>
                        <div class="loop-cycle-implication">{{ cycle.implication }}</div>
                    </div>
                </div>
            </AccordionContent>
        </AccordionPanel>
    </Accordion>
</template>

<style scoped>
    .loop-details-accordion {
        width: 100%;
        grid-column: 1 / -1;
    }

    .accordion-header-text {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.25rem 0.5rem;
        font-weight: 600;
        font-size: 0.9rem;
    }

    .accordion-header-text .material-symbols-outlined {
        font-size: 1.25rem;
    }

    .expected-loop-duration {
        color: var(--p-primary-color);
        white-space: nowrap;
    }

    .loop-summary-card {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        padding: 0.85rem 1rem;
        border-radius: 0.85rem;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
    }

    .loop-summary-label {
        font-size: 0.7rem;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--p-text-muted-color, rgba(255, 255, 255, 0.55));
    }

    .loop-summary-value {
        font-size: 1.1rem;
        font-weight: 600;
    }

    .loop-summary-copy {
        font-size: 0.8rem;
        line-height: 1.5;
        color: var(--p-text-muted-color, rgba(255, 255, 255, 0.68));
    }

    .loop-cycle-list {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        margin-top: 0.85rem;
    }

    .loop-cycle-row {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        padding: 0.75rem 0 0;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
    }

    .loop-cycle-row:first-child {
        border-top: none;
        padding-top: 0;
    }

    .loop-cycle-top {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 1rem;
    }

    .loop-cycle-label {
        font-size: 0.86rem;
        font-weight: 600;
    }

    .loop-cycle-duration {
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--p-primary-color, #6366f1);
    }

    .loop-cycle-detail,
    .loop-cycle-implication {
        font-size: 0.78rem;
        line-height: 1.45;
    }

    .loop-cycle-detail {
        color: var(--p-text-muted-color, rgba(255, 255, 255, 0.58));
    }

    .loop-cycle-implication {
        color: var(--p-text-color, rgba(255, 255, 255, 0.86));
    }
</style>
