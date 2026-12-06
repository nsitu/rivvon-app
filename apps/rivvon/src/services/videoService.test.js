import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createVideoPreviewThumbnail } from '../modules/viewer/videoPreviewThumbnail.js';
import { readVideoAudioTracks } from '../modules/viewer/videoAudioMetadata.js';
import { publishVideoBlob } from './videoService.js';

vi.mock('../modules/viewer/videoPreviewThumbnail.js', () => ({ createVideoPreviewThumbnail: vi.fn() }));
vi.mock('../modules/viewer/videoAudioMetadata.js', () => ({ readVideoAudioTracks: vi.fn() }));
const calls = [];
beforeEach(() => {
    calls.length = 0;
    createVideoPreviewThumbnail.mockReset().mockResolvedValue(new Blob(['preview'], { type: 'video/mp4' }));
    readVideoAudioTracks.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
        calls.push([url, options]);
        return new Response(JSON.stringify(url.endsWith('/video') ? { videoId: 'published', uploadUrl: 'https://upload.example', uploadHeaders: {} } : {}));
    }));
    vi.stubGlobal('XMLHttpRequest', class {
        upload = { addEventListener() {} };
        listeners = {};
        status = 200;
        open() {} setRequestHeader() {} getResponseHeader() { return ''; }
        addEventListener(name, listener) { this.listeners[name] = listener; }
        send() { this.listeners.load(); }
    });
});
describe('gallery publication', () => {
    it('reports an oversized video before generating a thumbnail', async () => {
        const blob = new Blob(['video'], { type: 'video/mp4' });
        Object.defineProperty(blob, 'size', { value: 3_221_225_473 });

        await expect(publishVideoBlob({ blob })).rejects.toThrow('The video must be 3 GiB or smaller.');
        expect(createVideoPreviewThumbnail).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });
    it('generates and uploads a video preview by default before completing publication', async () => {
        const blob = new Blob(['video'], { type: 'video/mp4' });
        await publishVideoBlob({ blob, thumbnailBlob: new Blob(['poster'], { type: 'image/webp' }) });
        expect(createVideoPreviewThumbnail).toHaveBeenCalledWith(blob, expect.any(Object));
        expect(calls.map(([url]) => new URL(url).pathname)).toEqual([
            '/video', '/video/published/thumbnail', '/video/published/video-thumbnail', '/video/published/complete',
        ]);
        expect(calls[2][1].headers['Content-Type']).toBe('video/mp4');
    });
    it('does not create a remote record if encoding fails', async () => {
        createVideoPreviewThumbnail.mockRejectedValue(new Error('Unsupported codec'));
        await expect(publishVideoBlob({ blob: new Blob(['video']) })).rejects.toThrow('Unsupported codec');
        expect(fetch).not.toHaveBeenCalled();
    });
    it('publishes tracks from the original upload while preserving export settings', async () => {
        const original = new Blob(['video'], { type: 'video/mp4' });
        const audioTracks = [{ codec: 'aac', sampleRate: 48_000, channelCount: 2 }];
        readVideoAudioTracks.mockResolvedValue(audioTracks);

        await publishVideoBlob({ blob: original, metadata: { exportSettings: { videoRange: 'limited' } } });

        expect(readVideoAudioTracks).toHaveBeenCalledWith(original);
        expect(JSON.parse(calls[0][1].body).exportSettings).toEqual({ videoRange: 'limited', audioTracks });
    });
    it('preserves an inspected draft with no audio without inspecting it again', async () => {
        await publishVideoBlob({
            blob: new Blob(['video']),
            metadata: { exportSettings: { audioTracks: [] } },
        });

        expect(readVideoAudioTracks).not.toHaveBeenCalled();
        expect(JSON.parse(calls[0][1].body).exportSettings.audioTracks).toEqual([]);
    });
    it('leaves audio unreported when the file could not be inspected', async () => {
        await publishVideoBlob({ blob: new Blob(['video']), metadata: { exportSettings: { audioTrackId: 'soundtrack' } } });

        expect(JSON.parse(calls[0][1].body).exportSettings).toEqual({ audioTrackId: 'soundtrack' });
    });
    it('removes partial publication when preview upload fails', async () => {
        fetch.mockImplementation(async (url, options) => {
            calls.push([url, options]);
            return new Response(JSON.stringify(url.endsWith('/video') ? { videoId: 'published', uploadUrl: 'https://upload.example' } : { error: 'Upload failed' }),
                { status: url.endsWith('/video-thumbnail') ? 500 : 200 });
        });
        await expect(publishVideoBlob({ blob: new Blob(['video']) })).rejects.toThrow('Upload failed');
        expect(calls.at(-1)[1].method).toBe('DELETE');
        expect(calls.some(([url]) => url.endsWith('/complete'))).toBe(false);
    });
});
