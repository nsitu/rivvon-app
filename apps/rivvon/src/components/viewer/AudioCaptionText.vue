<script setup>
defineProps({ text: { type: String, default: '' } });
</script>

<template>
    <div v-if="text" class="caption-text" aria-live="off">{{ text }}</div>
</template>

<style scoped>
.caption-text {
    width: fit-content;
    max-width: 100%;
    margin: .5rem auto;
    padding: .35rem .6rem;
    background: #111;
    color: #fff;
    text-align: center;
    white-space: pre-line;
    overflow-wrap: anywhere;
}
</style>
