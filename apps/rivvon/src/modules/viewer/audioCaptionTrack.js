const TRAIL_SECONDS = 1.5;

export function createAudioCaptionTrack(captions, viewportWidth, measure, gap) {
    const speed = viewportWidth / 3;
    const entries = [];
    const groups = [];
    for (const cue of captions) {
        const width = Math.min(viewportWidth, measure(cue.text));
        const previous = groups.at(-1);
        if (previous?.start === cue.start) {
            previous.distance += width + gap;
            previous.last = entries.length;
        } else {
            // Leave room to append the next cue at its start, even during fast speech.
            const distance = previous
                ? previous.distance + Math.max(speed * (cue.start - previous.start), width + gap)
                : 0;
            groups.push({ start: cue.start, distance, last: entries.length });
        }
        entries.push({ cue, width, right: groups.at(-1).distance });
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
