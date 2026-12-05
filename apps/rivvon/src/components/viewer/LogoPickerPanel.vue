<script setup>
    import { computed, onBeforeUnmount, ref, watch } from 'vue';
    import Button from 'primevue/button';
    import InputText from 'primevue/inputtext';
    import Paginator from 'primevue/paginator';
    import ScrollPanel from 'primevue/scrollpanel';
    import logos from 'simple-icons/icons.json';
    import ChromeButton from '../shared/ChromeButton.vue';
    import LoadingIndicator from '../shared/LoadingIndicator.vue';
    import PanelActionBar from '../shared/PanelActionBar.vue';
    import { loadLogoDrawingPaths, logoSvgUrl } from '../../modules/viewer/logoDrawing.js';

    const props = defineProps({
        initialSearch: { type: String, default: '' },
    });
    const emit = defineEmits(['request-close', 'request-generate']);

    const pageSize = 48;
    const search = ref(props.initialSearch);
    const first = ref(0);
    const scrollPanel = ref(null);
    const pendingSlug = ref('');
    const error = ref('');
    const controller = new AbortController();

    const matches = computed(() => {
        const query = search.value.trim().toLowerCase();
        if (!query) return logos;
        return logos.filter(logo => logo.title.toLowerCase().includes(query) || logo.slug.includes(query));
    });
    const visibleLogos = computed(() => matches.value.slice(first.value, first.value + pageSize));

    watch(search, () => {
        first.value = 0;
        scrollPanel.value?.scrollTop(0);
    });
    watch(first, () => scrollPanel.value?.scrollTop(0));
    onBeforeUnmount(() => controller.abort());

    async function chooseLogo(logo) {
        if (pendingSlug.value) return;

        pendingSlug.value = logo.slug;
        error.value = '';
        try {
            const points = await loadLogoDrawingPaths(logo.slug, controller.signal);
            if (controller.signal.aborted) return;

            emit('request-generate', {
                points,
                source: { slug: logo.slug, label: logo.title },
            });
            emit('request-close');
        } catch (cause) {
            if (controller.signal.aborted) return;

            console.error('[LogoPickerPanel] Failed to load logo:', cause);
            error.value = `Could not draw ${logo.title}. Try again or choose another logo.`;
        } finally {
            pendingSlug.value = '';
        }
    }
</script>

<template>
    <div class="logo-picker viewer-panel viewer-chrome-panel-container">
        <div class="logo-search">
            <label for="logo-picker-search">Search logos</label>
            <InputText id="logo-picker-search" v-model="search" type="search" placeholder="Search by brand name" />
            <p v-if="error" class="logo-error" role="alert">{{ error }}</p>
            <LoadingIndicator v-else-if="pendingSlug" message="Drawing logo…" />
        </div>

        <ScrollPanel ref="scrollPanel" class="rivvon-scroll-panel">
            <div class="logo-results" :aria-busy="Boolean(pendingSlug)">
                <p v-if="!visibleLogos.length" role="status">No logos found. Try another name.</p>
                <div v-else class="logo-grid">
                    <Button
                        v-for="logo in visibleLogos"
                        :key="logo.slug"
                        class="rivvon-tool-option logo-option"
                        variant="text"
                        severity="secondary"
                        :disabled="Boolean(pendingSlug)"
                        @click="chooseLogo(logo)"
                    >
                        <span
                            class="logo-preview"
                            :style="{ maskImage: `url('${logoSvgUrl(logo.slug)}')` }"
                            aria-hidden="true"
                        />
                        <span>{{ logo.title }}</span>
                    </Button>
                </div>
                <p class="logo-credit">
                    Logos from <a href="https://simpleicons.org/" target="_blank" rel="noopener">Simple Icons</a>.
                    See the <a href="https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md" target="_blank" rel="noopener">logo usage guidelines</a>.
                </p>
            </div>
        </ScrollPanel>

        <Paginator
            v-if="matches.length > pageSize"
            v-model:first="first"
            :rows="pageSize"
            :total-records="matches.length"
            template="PrevPageLink CurrentPageReport NextPageLink"
            current-page-report-template="{first}–{last} of {totalRecords} logos"
        />
        <PanelActionBar appearance="chrome">
            <ChromeButton @click="emit('request-close')">Close</ChromeButton>
        </PanelActionBar>
    </div>
</template>

<style scoped>
    .logo-picker {
        position: absolute;
        inset: 0;
        z-index: 5;
        pointer-events: auto;
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
    }

    .logo-search {
        display: grid;
        gap: 0.5rem;
        padding: 1rem 1rem 0;
    }

    .logo-error {
        margin: 0;
        color: var(--p-form-field-invalid-placeholder-color);
    }

    .logo-results {
        padding: 1rem;
    }

    .logo-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 8rem), 1fr));
        gap: 0.5rem;
    }

    .logo-option.rivvon-tool-option {
        flex-direction: column;
        justify-content: center;
        text-align: center;
        overflow-wrap: anywhere;
    }

    .logo-preview {
        display: block;
        width: 1.75rem;
        height: 1.75rem;
        flex-shrink: 0;
        background: currentColor;
        mask: center / contain no-repeat;
    }

    .logo-credit {
        color: var(--p-text-muted-color);
        font-size: 0.875rem;
    }

    .logo-credit a {
        color: inherit;
        text-decoration: underline;
    }
</style>
