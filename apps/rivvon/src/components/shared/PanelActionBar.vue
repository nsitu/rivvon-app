<script setup>
    const props = defineProps({
        appearance: {
            type: String,
            default: 'standard',
            validator: (value) => ['standard', 'chrome'].includes(value),
        },
        placement: {
            type: String,
            default: 'bottom',
            validator: (value) => ['top', 'bottom'].includes(value),
        },
        ariaLabel: {
            type: String,
            default: 'Panel actions',
        },
    });
</script>

<template>
    <div
        class="panel-action-bar"
        :class="[`panel-action-bar-${props.placement}`, `panel-action-bar-${props.appearance}`]"
        role="toolbar"
        :aria-label="props.ariaLabel"
    >
        <div
            v-if="$slots.leading"
            class="panel-action-bar-leading"
        >
            <slot name="leading" />
        </div>

        <div class="panel-action-bar-actions">
            <slot />
        </div>
    </div>
</template>

<style scoped>
    .panel-action-bar {
        --panel-action-bar-gap: var(--rivvon-action-gap, 0.75rem);
        --panel-action-bar-padding: 0.85rem 0 0;
        --panel-action-bar-border-color: var(--p-content-border-color, rgba(255, 255, 255, 0.1));
        --panel-action-bar-background: transparent;
        --panel-action-bar-button-min-width: var(--rivvon-panel-button-min-width, 8rem);
        --panel-action-bar-mobile-basis: 12rem;
        display: flex;
        flex-shrink: 0;
        flex-direction: column;
        gap: var(--panel-action-bar-gap);
        background: var(--panel-action-bar-background);
    }

    .panel-action-bar-bottom {
        padding: var(--panel-action-bar-padding);
        border-top: 1px solid var(--panel-action-bar-border-color);
    }

    .panel-action-bar-top {
        padding: 0 0 0.85rem;
        border-bottom: 1px solid var(--rivvon-panel-divider-color);
    }

    .panel-action-bar-leading {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }

    .panel-action-bar-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--panel-action-bar-gap);
    }

    .panel-action-bar-standard .panel-action-bar-actions :deep(.p-button) {
        min-height: var(--rivvon-button-height, 2.75rem);
        min-width: var(--panel-action-bar-button-min-width);
    }

    .panel-action-bar-actions :deep(.material-symbols-outlined) {
        font-size: 1.1rem;
        line-height: 1;
    }

    /* Higher-order viewer actions share the shell surface; dialogs keep standard. */
    .panel-action-bar-chrome {
        --panel-action-bar-background: var(--rivvon-chrome-bar-background);
        --panel-action-bar-border-color: var(--rivvon-chrome-bar-border-color);
        --panel-action-bar-gap: 0;
        --rivvon-chrome-button-padding: var(--rivvon-chrome-action-padding);
        padding: 0;
    }

    .panel-action-bar-chrome .panel-action-bar-leading {
        padding: var(--rivvon-chrome-action-padding);
    }

    .panel-action-bar-chrome .panel-action-bar-actions {
        align-items: stretch;
        gap: 0;
    }

    .panel-action-bar-chrome .panel-action-bar-actions :deep(.rivvon-chrome-button) {
        flex: 1 1 var(--rivvon-chrome-action-min-width);
        min-width: min(100%, var(--rivvon-chrome-action-min-width));
        min-height: var(--rivvon-chrome-action-height);
        flex-direction: row;
        gap: var(--rivvon-chrome-action-gap);
        font-size: var(--rivvon-chrome-action-font-size, 0.875rem);
        line-height: 1.25;
        white-space: normal;
        overflow-wrap: anywhere;
    }

    .panel-action-bar-chrome .panel-action-bar-actions :deep(.rivvon-chrome-button.active) {
        color: var(--p-primary-color, #10b981);
        box-shadow: inset 0 -2px var(--p-primary-color, #10b981);
    }

    @media (max-width: 767px) {
        .panel-action-bar-standard .panel-action-bar-actions :deep(.p-button) {
            flex: 1 1 var(--panel-action-bar-mobile-basis);
        }
    }
</style>
