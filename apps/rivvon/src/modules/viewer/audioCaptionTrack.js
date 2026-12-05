const TRAIL_SECONDS = 1.5;

function hasVisibleCue(entries, leftEdge, time) {
    for (let index = entries.length - 1; index >= 0; index--) {
        const { cue, right } = entries[index];
        if (right <= leftEdge) break;
        if (time - cue.end < TRAIL_SECONDS) return true;
    }
    return false;
}

export function createAudioCaptionTrack(captions, viewportWidth, measure, gap) {
    const speed = viewportWidth / 3;
    const entries = [];
    const groups = [];
    for (const cue of captions) {
        const width = Math.min(viewportWidth, measure(cue.text));
        let group = groups.at(-1);
        const sameStart = group?.start === cue.start;
        if (!sameStart) {
            const distance = group ? group.distance + speed * (cue.start - group.start) : 0;
            group = { start: cue.start, distance };
            groups.push(group);
        }
        const previous = entries.at(-1);
        const followsVisibleCue = sameStart || hasVisibleCue(entries, group.distance - viewportWidth, cue.start);
        const phraseBreak = followsVisibleCue && cue.phraseStart;
        const spacing = phraseBreak ? gap * 3 : gap;
        const adjacent = followsVisibleCue ? previous.right + spacing + width : group.distance;
        // Leave room for the newcomer without jumping the earlier cues at its start.
        group.distance = Math.max(group.distance, adjacent);
        const right = phraseBreak ? group.distance : adjacent;
        group.last = entries.length;
        entries.push({ cue, width, right });
    }

    return (time) => {
        if (!Number.isFinite(time)) return [];
        let low = 0;
        let high = groups.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (groups[middle].start <= time) low = middle + 1;
            else high = middle;
        }
        const group = groups[low - 1];
        if (!group) return [];
        const next = groups[low];
        const velocity = next ? (next.distance - group.distance) / (next.start - group.start) : speed;
        const distance = group.distance + velocity * (time - group.start);
        const visible = [];
        for (let index = group.last; index >= 0; index--) {
            const { cue, width, right } = entries[index];
            const x = viewportWidth + right - distance - width;
            if (x + width <= 0) break;
            const opacity = 1 - Math.max(0, time - cue.end) / TRAIL_SECONDS;
            if (opacity > 0) visible.push({ index, text: cue.text, x, width, opacity });
        }
        return visible.reverse();
    };
}
