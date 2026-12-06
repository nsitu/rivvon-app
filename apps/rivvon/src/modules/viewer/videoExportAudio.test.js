import { afterEach, expect, it, vi } from 'vitest';
import { prepareVideoExportAudio } from './videoExportAudio.js';

afterEach(() => vi.unstubAllGlobals());

it('fades the soundtrack at source repeats and at the end of the video', async () => {
    const events = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(8))));
    vi.stubGlobal('OfflineAudioContext', class {
        decodeAudioData() { return { duration: 1, sampleRate: 48_000, numberOfChannels: 1 }; }
        createBufferSource() { return { connect() {}, start() {} }; }
        createGain() {
            return {
                connect() {},
                gain: {
                    setValueAtTime(value, time) { events.push(['set', value, time]); },
                    linearRampToValueAtTime(value, time) { events.push(['ramp', value, time]); },
                },
            };
        }
        startRendering() { return {}; }
    });

    await prepareVideoExportAudio({ playback_url: 'https://example.test/soundtrack' }, { duration: 1.5, loop: true });

    expect(events).toEqual([
        ['set', 0, 0], ['ramp', 1, 0.02], ['set', 1, 0.98], ['ramp', 0, 1],
        ['set', 0, 1], ['ramp', 1, 1.02], ['set', 1, 1.48], ['ramp', 0, 1.5],
    ]);
});
