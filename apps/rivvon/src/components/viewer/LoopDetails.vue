<script setup>
    import Accordion from 'primevue/accordion';
    import AccordionPanel from 'primevue/accordionpanel';
    import AccordionHeader from 'primevue/accordionheader';
    import AccordionContent from 'primevue/accordioncontent';
    import LoopDetailsContent from './LoopDetailsContent.vue';

    defineProps({
        info: { type: Object, default: null },
        summary: { type: String, required: true },
    });
</script>

<template>
    <Accordion class="loop-details-accordion">
        <AccordionPanel value="0">
            <AccordionHeader>
                <span class="accordion-header-text">
                    <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                    <span>Loop Details</span>
                </span>
            </AccordionHeader>
            <AccordionContent>
                <LoopDetailsContent :info="info" :summary="summary" />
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

</style>
