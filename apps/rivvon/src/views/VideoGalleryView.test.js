import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, createRenderer, createSSRApp, nextTick, ref, ssrContextKey } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createPinia, disposePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import PrimeVue from 'primevue/config';
import VideoGalleryView from './VideoGalleryView.vue';
import { useVideoDraftStore } from '../stores/videoDraftStore.js';
import { deleteVideoPublication, fetchMyVideos, fetchVideos, updateVideoPublication } from '../services/videoService.js';
import { IDBFactory } from 'fake-indexeddb';
import { closeVideoDraftDatabase } from '../services/videoDraftStorage.js';

vi.mock('../composables/shared/useGoogleAuth.js', () => ({
    useGoogleAuth: () => ({ isAuthenticated: computed(() => !!user.value), isAdmin, user, login: vi.fn() }),
}));
vi.mock('../services/videoService.js', () => ({
    fetchVideos: vi.fn(), fetchMyVideos: vi.fn(), deleteVideoPublication: vi.fn(), publishVideoBlob: vi.fn(),
    updateVideoPublication: vi.fn(),
}));
const user = ref(null);
const isAdmin = ref(false);
const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
});
let pinia;
let mountedGallery;
beforeEach(async () => {
    await closeVideoDraftDatabase();
    vi.stubGlobal('indexedDB', new IDBFactory());
    pinia = createPinia();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:retained-video');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    fetchVideos.mockReset().mockResolvedValue({ videos: [] });
    fetchMyVideos.mockReset().mockResolvedValue({ videos: [] });
    updateVideoPublication.mockReset();
    deleteVideoPublication.mockReset();
    user.value = null;
    isAdmin.value = false;
});
afterEach(async () => {
    mountedGallery?.unmount();
    mountedGallery = null;
    await useVideoDraftStore(pinia).flushPendingSaves().catch(() => {});
    disposePinia(pinia);
    await closeVideoDraftDatabase();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

async function galleryRouter(location) {
    const router = createRouter({ history: createMemoryHistory(), routes: [
        { path: '/', component: { render: () => null } },
        { path: '/videos', name: 'video-gallery', component: VideoGalleryView },
        { path: '/video/:videoId', name: 'video-player', component: { render: () => null } },
    ] });
    await router.push(location);
    await router.isReady();
    return router;
}

async function renderGallery(location, { restore = true } = {}) {
    if (restore) {
        await useVideoDraftStore(pinia).flushPendingSaves();
        await useVideoDraftStore(pinia).hydrate();
    }
    const router = await galleryRouter(location);
    const app = createSSRApp(VideoGalleryView);
    app.use(pinia).use(router).use(PrimeVue);
    return renderToString(app);
}

async function mountGallery(location) {
    let state;
    const router = await galleryRouter(location);
    mountedGallery = renderer.createApp({
        ...VideoGalleryView,
        render() { state = this.$.setupState; return null; },
    });
    mountedGallery.use(pinia).use(router);
    mountedGallery.provide(ssrContextKey, {});
    mountedGallery.mount({});
    await nextTick();
    return state;
}

describe('published video management', () => {
    const video = { id: 'loop', owner_id: 'owner', name: 'Loop', is_public: true };

    it('allows owners and admins to manage a public video', async () => {
        const gallery = await mountGallery('/videos');
        expect(gallery.canManageVideo(video)).toBe(false);
        user.value = { id: 'owner' };
        expect(gallery.canManageVideo(video)).toBe(true);
        user.value = { id: 'other' };
        expect(gallery.canManageVideo(video)).toBe(false);
        isAdmin.value = true;
        expect(gallery.canManageVideo(video)).toBe(true);
    });

    it('removes a video from the public gallery when its owner makes it private', async () => {
        user.value = { id: 'owner' };
        fetchVideos.mockResolvedValueOnce({ videos: [video] });
        updateVideoPublication.mockResolvedValueOnce({ videoId: video.id });
        const gallery = await mountGallery('/videos');
        gallery.openVideoAction('edit', video);
        expect(gallery.videoToEdit).toEqual(video);
        const updates = { name: 'New title', description: '', isPublic: false };
        await gallery.saveVideoMetadata(updates);
        expect(updateVideoPublication).toHaveBeenCalledExactlyOnceWith(video.id, updates);
        expect(gallery.videoToEdit).toBeNull();
        expect(gallery.videos).toEqual([]);
    });

    it('keeps a failed deletion in the confirmation dialog and supports retry', async () => {
        user.value = { id: 'owner' };
        fetchMyVideos.mockResolvedValueOnce({ videos: [video] });
        deleteVideoPublication.mockRejectedValueOnce(new Error('Try again')).mockResolvedValueOnce({});
        const gallery = await mountGallery('/videos?tab=mine');
        gallery.openVideoAction('delete', video);
        expect(deleteVideoPublication).not.toHaveBeenCalled();
        gallery.closeVideoAction();
        await gallery.confirmDeleteVideo();
        expect(deleteVideoPublication).not.toHaveBeenCalled();

        gallery.openVideoAction('delete', video);
        await gallery.confirmDeleteVideo();
        expect(gallery.videoActionError).toBe('Try again');
        expect(gallery.videoToDelete).toEqual(video);
        expect(gallery.videos).toEqual([video]);
        await gallery.confirmDeleteVideo();
        expect(deleteVideoPublication.mock.calls).toEqual([[video.id], [video.id]]);
        expect(gallery.videoToDelete).toBeNull();
        expect(gallery.videos).toEqual([]);
    });
});

describe('video gallery draft collection', () => {
    it('opens empty drafts without signing in or contacting the gallery API', async () => {
        const html = await renderGallery('/videos?tab=drafts');
        expect(html).toContain('Drafts (0)');
        expect(html).toContain('No draft encodings yet');
        expect(html).toContain('after signing in or reopening Rivvon');
        expect(html).not.toContain('Sign in to see your videos');
        expect(fetchVideos).not.toHaveBeenCalled();
        expect(fetchMyVideos).not.toHaveBeenCalled();
    });

    it('offers anonymous review and download of every completed encoding while keeping publishing restricted', async () => {
        const drafts = useVideoDraftStore(pinia);
        for (const filename of ['first.webm', 'second.webm']) drafts.addDraft({
            filename, format: 'webm', blob: new Blob(['video'], { type: 'video/webm' }),
            settings: { width: 1280, height: 720, duration: 3 },
        });
        const html = await renderGallery('/videos?tab=drafts');
        expect(html).toContain('Drafts (2)');
        expect(html).toContain('Review first');
        expect(html).toContain('Review second');
        expect(html).toContain('Download');
        expect(html).toContain('Sign in as an administrator to publish videos.');
        expect(html).toMatch(/<button[^>]*disabled[^>]*title="Sign in as an administrator/i);
        expect(html).toContain('Discard draft first');
        expect(fetchVideos).not.toHaveBeenCalled();
    });

    it('keeps the existing public gallery as the default collection', async () => {
        await renderGallery('/videos');
        expect(fetchVideos).toHaveBeenCalledOnce();
        expect(fetchMyVideos).not.toHaveBeenCalled();
    });

    it('retains the My Videos sign-in state independently from drafts', async () => {
        const html = await renderGallery('/videos?tab=mine');
        expect(html).toContain('Sign in to see your videos');
        expect(html).not.toContain('No draft encodings yet');
        expect(fetchMyVideos).not.toHaveBeenCalled();
    });

    it('shows restoration progress instead of a misleading empty gallery', async () => {
        const html = await renderGallery('/videos?tab=drafts', { restore: false });
        expect(html).toContain('Loading saved drafts');
        expect(html).not.toContain('No draft encodings yet');
    });

    it('shows a retryable storage read error instead of an empty gallery', async () => {
        useVideoDraftStore(pinia).hydrationError = 'Could not read saved video drafts.';
        const html = await renderGallery('/videos?tab=drafts', { restore: false });
        expect(html).toContain('Retry loading drafts');
        expect(html).not.toContain('No draft encodings yet');
    });

    it('shows unsaved video recovery actions without claiming it was saved', async () => {
        const drafts = useVideoDraftStore(pinia);
        const draft = drafts.addDraft({ blob: new Blob(['video']), settings: {} });
        await drafts.flushPendingSaves();
        drafts.drafts = [{ ...draft, storage: { ...draft.storage, state: 'memory-only', error: 'Browser storage is full.' } }];
        const html = await renderGallery('/videos?tab=drafts', { restore: false });
        expect(html).toContain('Browser storage is full.');
        expect(html).toContain('Retry saving');
        expect(html).toContain('Download');
        expect(html).not.toContain('Saved in this browser</p>');
    });
});
