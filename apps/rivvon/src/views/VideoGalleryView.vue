<script setup>
    import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
    import { RouterLink, useRoute, useRouter } from 'vue-router';
    import Button from 'primevue/button';
    import Dialog from 'primevue/dialog';
    import ScrollPanel from 'primevue/scrollpanel';
    import { GALLERY_VIDEO_SIZE_ERROR, MAX_GALLERY_VIDEO_BYTES } from '../../../../packages/shared-types/src/videoPublication.js';
    import PanelActionBar from '../components/shared/PanelActionBar.vue';
    import ChromeButton from '../components/shared/ChromeButton.vue';
    import VideoGalleryPoster from '../components/shared/VideoGalleryPoster.vue';
    import VideoPublicationDialog from '../components/shared/VideoPublicationDialog.vue';
    import { useGoogleAuth } from '../composables/shared/useGoogleAuth.js';
    import { deleteVideoPublication, fetchMyVideos, fetchVideos, publishVideoBlob, updateVideoPublication } from '../services/videoService.js';
    import { useVideoDraftStore } from '../stores/videoDraftStore.js';

    const { isAuthenticated, isAdmin, login, user, isSigningIn } = useGoogleAuth();
    const route = useRoute();
    const router = useRouter();
    const videoDrafts = useVideoDraftStore();
    const draftActionError = ref('');
    const loadingDraftId = ref('');
    const storageProtection = ref('');
    const requestingProtection = ref(false);
    const storageEstimate = ref(null);
    let mounted = true;
    const activeTab = computed({
        get: () => ['mine', 'drafts'].includes(route.query.tab) ? route.query.tab : 'public',
        set: tab => router.replace({ query: { ...route.query, tab: tab === 'public' ? undefined : tab } }),
    });
    const isDrafts = computed(() => activeTab.value === 'drafts');
    const previewDraftId = ref('');
    const previewDraft = computed(() => videoDrafts.getDraft(previewDraftId.value));
    const draftPreviewVisible = computed({
        get: () => !!previewDraft.value,
        set: visible => { if (!visible) previewDraftId.value = ''; },
    });
    const discardDraftId = ref('');
    const discardDraft = computed(() => videoDrafts.getDraft(discardDraftId.value));
    const discardDialogVisible = computed({
        get: () => !!discardDraft.value,
        set: visible => { if (!visible) discardDraftId.value = ''; },
    });
    const videos = ref([]);
    const isLoading = ref(false);
    const error = ref('');
    const videoAction = ref(null);
    const videoActionPending = ref(false);
    const videoActionError = ref('');
    const videoToEdit = computed(() => videoAction.value?.type === 'edit' ? videoAction.value.video : null);
    const videoToDelete = computed(() => videoAction.value?.type === 'delete' ? videoAction.value.video : null);

    const uploadDialogVisible = ref(false);
    const uploadFile = ref(null);
    const uploadDraftId = ref('');
    const uploadMetadata = ref(null);
    const uploadThumbnail = ref(null);
    const uploadName = ref('');
    const uploadProgress = ref(0);
    const uploadStatus = ref('');
    const uploadError = ref('');
    const isUploading = ref(false);
    let uploadAbortController = null;

    const canUpload = computed(() => isAuthenticated.value && isAdmin.value);

    const isMyVideos = computed(() => activeTab.value === 'mine');
    const publishDisabledReason = computed(() => !isAuthenticated.value
        ? 'Sign in as an administrator to publish videos.' : 'Gallery publishing is currently limited to administrators.');
    let loadRequestId = 0;

    function formatDuration(seconds) {
        const total = Math.max(0, Math.round(Number(seconds) || 0));
        const minutes = Math.floor(total / 60);
        return `${minutes}:${String(total % 60).padStart(2, '0')}`;
    }

    function formatFileSize(bytes) {
        const value = Number(bytes) || 0;
        if (!value) return '0 B';
        if (value >= 1024 * 1024 * 1024) return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
        if (value >= 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
        return `${Math.max(1, Math.round(value / 1024))} KB`;
    }

    function formatDate(timestamp) {
        return new Date(Number(timestamp) * 1000).toLocaleDateString(undefined, {
            year: 'numeric', month: 'short', day: 'numeric',
        });
    }

    async function loadVideos() {
        const requestId = ++loadRequestId;
        error.value = '';
        if (isDrafts.value || (isMyVideos.value && !isAuthenticated.value)) {
            videos.value = [];
            isLoading.value = false;
            return;
        }

        isLoading.value = true;
        error.value = '';
        try {
            const response = isMyVideos.value ? await fetchMyVideos() : await fetchVideos();
            if (requestId === loadRequestId) videos.value = response.videos || [];
        } catch (loadError) {
            if (requestId === loadRequestId) error.value = loadError?.message || 'Unable to load the video gallery.';
        } finally {
            if (requestId === loadRequestId) isLoading.value = false;
        }
    }

    function getFilenameTitle(file) {
        return (videoDrafts.getDraft(uploadDraftId.value)?.filename || file.name || 'rivvon-video').replace(/\.[^.]+$/, '').trim().slice(0, 120);
    }

    function createCanvasThumbnail(video) {
        const maxWidth = 1600;
        const scale = Math.min(1, maxWidth / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) return Promise.resolve(null);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);

        return new Promise((resolve) => {
            canvas.toBlob((blob) => resolve(blob), 'image/webp', 0.82);
        });
    }

    async function inspectVideoFile(file) {
        const objectUrl = URL.createObjectURL(file);
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.src = objectUrl;

        try {
            await new Promise((resolve, reject) => {
                video.addEventListener('loadedmetadata', resolve, { once: true });
                video.addEventListener('error', () => reject(new Error('The selected file could not be read as a video.')), { once: true });
                video.load();
            });

            const duration = Number(video.duration);
            const width = Number(video.videoWidth);
            const height = Number(video.videoHeight);
            if (!Number.isFinite(duration) || duration <= 0 || !width || !height) {
                throw new Error('The selected video has invalid dimensions or duration.');
            }

            let thumbnail = null;
            try {
                const seekTime = Math.min(0.5, duration / 2);
                if (seekTime > 0) {
                    await new Promise((resolve, reject) => {
                        video.addEventListener('seeked', resolve, { once: true });
                        video.addEventListener('error', () => reject(new Error('Unable to seek video thumbnail.')), { once: true });
                        video.currentTime = seekTime;
                    });
                }
                thumbnail = await createCanvasThumbnail(video);
            } catch {
                // A thumbnail is helpful but should not prevent an admin upload.
            }

            return { duration, width, height, thumbnail };
        } finally {
            video.removeAttribute('src');
            video.load();
            URL.revokeObjectURL(objectUrl);
        }
    }

    function resetUploadForm() {
        uploadDraftId.value = '';
        uploadFile.value = null;
        uploadMetadata.value = null;
        uploadThumbnail.value = null;
        uploadName.value = '';
        uploadProgress.value = 0;
        uploadStatus.value = '';
        uploadError.value = '';
    }

    function openUploadDialog() {
        if (!canUpload.value) return;
        resetUploadForm();
        uploadDialogVisible.value = true;
    }

    async function loadDraftForAction(id) {
        draftActionError.value = '';
        loadingDraftId.value = id;
        try { return await videoDrafts.prepareDraft(id); }
        catch (failure) { draftActionError.value = failure.message || 'Could not open this video draft.'; return null; }
        finally { loadingDraftId.value = ''; }
    }

    async function previewVideoDraft(draft) {
        const ready = await loadDraftForAction(draft.id);
        if (ready && mounted) previewDraftId.value = ready.id;
    }

    async function openDraftPublication(draft) {
        if (!canUpload.value || draft.publication.isPublishing || draft.publication.videoId) return;
        draft = await loadDraftForAction(draft.id);
        if (!draft || !mounted || draft.publication.videoId) return;
        resetUploadForm();
        previewDraftId.value = '';
        uploadDraftId.value = draft.id;
        uploadFile.value = draft.blob;
        uploadMetadata.value = {
            width: draft.settings.width, height: draft.settings.height,
            duration: draft.settings.resolvedDuration || draft.settings.duration,
        };
        uploadThumbnail.value = draft.thumbnailBlob;
        uploadName.value = draft.name.slice(0, 120);
        uploadStatus.value = 'Ready to publish this draft.';
        uploadDialogVisible.value = true;
    }

    async function downloadDraft(draft) {
        draft = await loadDraftForAction(draft.id);
        if (!draft || !mounted) return;
        // The draft store owns this URL; downloading must not revoke it.
        const link = document.createElement('a');
        link.href = draft.playbackUrl;
        link.download = draft.filename;
        link.click();
    }

    async function confirmDiscardDraft() {
        const draft = discardDraft.value;
        if (!draft || draft.publication.isPublishing) return;
        if (previewDraftId.value === draft.id) previewDraftId.value = '';
        if (await videoDrafts.discardDraft(draft.id)) discardDraftId.value = '';
    }

    async function protectDrafts() {
        requestingProtection.value = true;
        try {
            const granted = await navigator.storage.persist();
            storageProtection.value = granted
                ? 'Storage protection enabled. Clearing site data will still remove saved drafts.'
                : 'Storage protection was not granted. Drafts remain saved, but the browser may clear them when space is needed.';
        } catch {
            storageProtection.value = 'Storage protection is unavailable. Download a copy for long-term storage.';
        } finally { requestingProtection.value = false; }
    }

    const canProtectDrafts = typeof navigator !== 'undefined' && !!navigator.storage?.persist;
    onMounted(async () => {
        void videoDrafts.hydrate();
        try { storageEstimate.value = await navigator.storage?.estimate?.() || null; }
        catch { /* Storage estimates are advisory; actual writes handle quota failures. */ }
    });

    function closeUploadDialog() {
        if (isUploading.value) return;
        uploadDialogVisible.value = false;
        resetUploadForm();
    }

    async function handleUploadFileSelected(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        uploadFile.value = null;
        uploadMetadata.value = null;
        uploadThumbnail.value = null;
        uploadError.value = '';
        uploadStatus.value = 'Reading video metadata…';

        if (!['video/mp4', 'video/webm'].includes(file.type)) {
            uploadStatus.value = '';
            uploadError.value = 'Choose an MP4 or WebM video.';
            return;
        }
        if (file.size <= 0 || file.size > MAX_GALLERY_VIDEO_BYTES) {
            uploadStatus.value = '';
            uploadError.value = file.size <= 0 ? 'The video file is empty.' : GALLERY_VIDEO_SIZE_ERROR;
            return;
        }

        try {
            const metadata = await inspectVideoFile(file);
            uploadFile.value = file;
            uploadMetadata.value = metadata;
            uploadThumbnail.value = metadata.thumbnail;
            uploadName.value = getFilenameTitle(file);
            uploadStatus.value = 'Ready to upload.';
        } catch (fileError) {
            uploadStatus.value = '';
            uploadError.value = fileError?.message || 'Unable to inspect the selected video.';
        }
    }

    async function handleUpload({ name, description, isPublic }) {
        if (isUploading.value) return;
        if (!canUpload.value) {
            uploadError.value = 'Only signed-in administrators can upload gallery videos.';
            return;
        }
        if (!uploadFile.value || !uploadMetadata.value) {
            uploadError.value = 'Choose a valid video before uploading.';
            return;
        }

        isUploading.value = true;
        uploadError.value = '';
        uploadProgress.value = 0;
        uploadAbortController = new AbortController();

        try {
            const publicationOptions = {
                metadata: {
                    name: name.trim() || getFilenameTitle(uploadFile.value),
                    description,
                    isPublic,
                    mimeType: uploadFile.value.type,
                    width: uploadMetadata.value.width,
                    height: uploadMetadata.value.height,
                    duration: uploadMetadata.value.duration,
                    userProfile: user.value ? {
                        name: user.value.name,
                        email: user.value.email,
                        picture: user.value.picture,
                    } : null,
                },
                blob: uploadFile.value,
                thumbnailBlob: uploadThumbnail.value,
                signal: uploadAbortController.signal,
                onProgress: (progress) => {
                    uploadProgress.value = progress;
                    uploadStatus.value = `Uploading video… ${Math.round(progress * 100)}%`;
                },
                onStatus: (status) => {
                    uploadStatus.value = status;
                },
            };
            if (uploadDraftId.value) {
                const { name, description, isPublic, userProfile } = publicationOptions.metadata;
                await videoDrafts.publishDraft(uploadDraftId.value, {
                    name, description, isPublic, userProfile,
                    signal: publicationOptions.signal,
                    onProgress: publicationOptions.onProgress,
                    onStatus: publicationOptions.onStatus,
                });
            } else {
                await publishVideoBlob(publicationOptions);
            }

            uploadStatus.value = 'Published to the video gallery.';
            await loadVideos();
            uploadDialogVisible.value = false;
            resetUploadForm();
        } catch (uploadFailure) {
            const cancelled = uploadFailure?.name === 'AbortError';
            uploadStatus.value = cancelled ? 'Upload cancelled.' : '';
            uploadError.value = cancelled ? '' : (uploadFailure?.message || 'Gallery upload failed.');
        } finally {
            isUploading.value = false;
            uploadAbortController = null;
        }
    }

    function cancelUpload() {
        if (isUploading.value) {
            uploadAbortController?.abort();
            return;
        }
        closeUploadDialog();
    }

    function canManageVideo(video) {
        return isAuthenticated.value && (isAdmin.value || user.value?.id === video.owner_id);
    }

    function openVideoAction(type, video) {
        if (videoActionPending.value || !canManageVideo(video)) return;
        videoActionError.value = '';
        videoAction.value = { type, video };
    }

    function closeVideoAction() {
        if (!videoActionPending.value) videoAction.value = null;
    }

    async function saveVideoMetadata({ name, description, isPublic }) {
        const video = videoToEdit.value;
        if (!video || videoActionPending.value || !canManageVideo(video)) return;

        videoActionPending.value = true;
        videoActionError.value = '';
        try {
            await updateVideoPublication(video.id, { name, description, isPublic });
            videoAction.value = null;
            if (!mounted) return;
            if (isLoading.value || (!isMyVideos.value && !isPublic)) {
                await loadVideos();
            } else {
                videos.value = videos.value.map(entry => entry.id === video.id
                    ? { ...entry, name, description: description.trim(), is_public: isPublic }
                    : entry);
            }
        } catch (failure) {
            videoActionError.value = failure?.message || 'Unable to save the video metadata.';
        } finally {
            videoActionPending.value = false;
        }
    }

    async function confirmDeleteVideo() {
        const video = videoToDelete.value;
        if (!video || videoActionPending.value || !canManageVideo(video)) return;

        videoActionPending.value = true;
        videoActionError.value = '';
        try {
            await deleteVideoPublication(video.id);
            videoAction.value = null;
            if (mounted) await loadVideos();
        } catch (failure) {
            videoActionError.value = failure?.message || 'Unable to delete the video.';
        } finally {
            videoActionPending.value = false;
        }
    }

    watch([activeTab, user], () => {
        closeVideoAction();
        void loadVideos();
    }, { immediate: true });
    onBeforeUnmount(() => {
        mounted = false;
        loadRequestId++;
        uploadAbortController?.abort();
        videoDrafts.releaseRestoredAssets();
    });
</script>

<template>
    <main class="video-gallery-panel viewer-panel">
        <div class="video-gallery-content viewer-chrome-panel-container">
            <PanelActionBar
                placement="top"
                appearance="chrome"
                aria-label="Video gallery controls"
                class="gallery-controls"
            >
                <ChromeButton
                    :active="activeTab === 'public'"
                    :aria-pressed="activeTab === 'public'"
                    @click="activeTab = 'public'"
                >Public</ChromeButton>
                <ChromeButton
                    :active="activeTab === 'mine'"
                    :aria-pressed="activeTab === 'mine'"
                    @click="activeTab = 'mine'"
                >My Videos</ChromeButton>
                <ChromeButton
                    :active="isDrafts"
                    :aria-pressed="isDrafts"
                    @click="activeTab = 'drafts'"
                >Drafts ({{ videoDrafts.drafts.length }})</ChromeButton>
                <ChromeButton
                    v-if="canUpload || !isAuthenticated"
                    :disabled="!canUpload"
                    :title="!canUpload ? 'Login required to upload videos' : undefined"
                    :aria-describedby="!canUpload ? (isDrafts ? 'draft-publish-notice' : 'gallery-upload-login-notice') : undefined"
                    @click="openUploadDialog"
                >
                    <span class="material-symbols-outlined" aria-hidden="true">upload_file</span>
                    <span>Upload video</span>
                </ChromeButton>
            </PanelActionBar>
            <p
                v-if="!isAuthenticated && !isDrafts"
                id="gallery-upload-login-notice"
                class="gallery-upload-login-notice"
                role="status"
            >Login required to upload videos.</p>

            <ScrollPanel class="rivvon-scroll-panel video-gallery-scroll">

                <template v-if="isDrafts">
                    <p class="draft-session-notice" role="status">
                        Saved drafts are available after signing in or reopening Rivvon in this browser.
                        They are shared by accounts using this browser profile. Download a copy for long-term storage.
                        <span v-if="videoDrafts.drafts.length">{{ formatFileSize(videoDrafts.savedBytes) }} saved · {{ formatFileSize(videoDrafts.totalBytes) }} in drafts.</span>
                    </p>
                    <p v-if="canProtectDrafts" class="draft-session-notice">
                        <Button type="button" variant="link" :loading="requestingProtection" @click="protectDrafts">Protect saved drafts</Button>
                        <span v-if="storageEstimate?.quota">{{ formatFileSize(storageEstimate.usage) }} of {{ formatFileSize(storageEstimate.quota) }} browser storage used by Rivvon.</span>
                    </p>
                    <p v-if="storageProtection" class="draft-session-notice" role="status">{{ storageProtection }}</p>
                    <p v-if="draftActionError" role="alert">{{ draftActionError }}</p>
                    <p v-if="videoDrafts.hydrationError" role="alert">
                        {{ videoDrafts.hydrationError }}
                        <Button type="button" variant="link" :loading="videoDrafts.isHydrating" @click="videoDrafts.hydrate({ refresh: true })">Retry loading drafts</Button>
                    </p>
                    <p v-if="!videoDrafts.hasHydrated && !videoDrafts.hydrationError" role="status">Loading saved drafts…</p>
                    <section v-if="videoDrafts.hasHydrated && !videoDrafts.hydrationError && !videoDrafts.drafts.length" class="gallery-empty">
                        <span class="material-symbols-outlined" aria-hidden="true">movie</span>
                        <h2>No draft encodings yet</h2>
                        <p>Encode a video from the viewer. It will appear here even after you close the export workflow.</p>
                        <RouterLink to="/" class="gallery-primary-link">Open the viewer</RouterLink>
                    </section>
                    <section v-if="videoDrafts.drafts.length" class="video-card-grid" aria-label="Draft encodings">
                        <article v-for="draft in videoDrafts.drafts" :key="draft.id" class="video-card">
                            <Button type="button" variant="text" class="video-card-poster draft-video-poster"
                                :aria-label="`Review ${draft.name}`" :loading="loadingDraftId === draft.id" :disabled="draft.storage.isDeleting" @click="previewVideoDraft(draft)">
                                <img v-if="draft.thumbnailUrl" :src="draft.thumbnailUrl" :alt="`Poster for ${draft.name}`">
                                <span v-else class="video-card-placeholder material-symbols-outlined" aria-hidden="true">movie</span>
                                <span class="video-card-play material-symbols-outlined" aria-hidden="true">play_circle</span>
                                <span class="video-card-duration">{{ formatDuration(draft.settings.resolvedDuration || draft.settings.duration) }}</span>
                            </Button>
                            <div class="video-card-content">
                                <div class="video-card-title-row">
                                    <h2>{{ draft.name }}</h2>
                                    <span v-if="draft.publication.videoId" class="private-badge">Published</span>
                                </div>
                                <div class="video-card-meta">
                                    <span>{{ draft.settings.width }}×{{ draft.settings.height }}</span>
                                    <span>{{ draft.format.toUpperCase() }}</span>
                                    <span>{{ formatFileSize(draft.size) }}</span>
                                </div>
                                <p v-if="draft.publication.isPublishing" role="status">{{ draft.publication.status }}</p>
                                <p v-else-if="draft.publication.error" role="alert">{{ draft.publication.error }}</p>
                                <p v-if="draft.storage.state === 'saving'" role="status">Saving in this browser…</p>
                                <p v-else-if="draft.storage.state === 'saved'" role="status">Saved in this browser</p>
                                <p v-else role="alert">{{ draft.storage.error }} This draft is available in this tab until you leave.</p>
                                <p v-if="draft.storage.thumbnailError || draft.storage.publicationError" role="alert">{{ draft.storage.thumbnailError || draft.storage.publicationError }}</p>
                                <p v-if="draft.storage.actionError" role="alert">{{ draft.storage.actionError }}</p>
                                <div class="draft-card-actions">
                                    <Button type="button" severity="secondary" variant="outlined" :disabled="draft.storage.isDeleting" @click="downloadDraft(draft)">Download</Button>
                                    <Button v-if="draft.storage.state === 'memory-only' || draft.storage.thumbnailError || draft.storage.publicationError"
                                        type="button" severity="secondary" variant="outlined" :disabled="draft.storage.isDeleting" @click="videoDrafts.saveDraft(draft.id)">Retry saving</Button>
                                    <Button v-if="draft.publication.videoId" type="button"
                                        @click="router.push({ name: 'video-player', params: { videoId: draft.publication.videoId } })">Open published</Button>
                                    <Button v-else type="button" :disabled="!canUpload || draft.publication.isPublishing || draft.storage.isDeleting"
                                        :title="!canUpload ? publishDisabledReason : undefined" @click="openDraftPublication(draft)">
                                        {{ draft.publication.isPublishing ? 'Uploading…' : 'Publish' }}
                                    </Button>
                                </div>
                                <div class="video-card-footer">
                                    <span>{{ formatDate(draft.createdAt / 1000) }}</span>
                                    <Button type="button" severity="secondary" variant="text" class="rivvon-icon-action"
                                        :aria-label="`Discard draft ${draft.name}`" :disabled="draft.publication.isPublishing || draft.storage.isDeleting"
                                        @click="discardDraftId = draft.id">
                                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                                    </Button>
                                </div>
                            </div>
                        </article>
                    </section>
                    <p v-if="!canUpload" id="draft-publish-notice" class="draft-session-notice">
                        {{ publishDisabledReason }} Playback and downloads are available without signing in.
                        <Button v-if="!isAuthenticated" type="button" variant="link" :loading="isSigningIn" @click="login">Sign in</Button>
                    </p>
                </template>
                <section v-else-if="isMyVideos && !isAuthenticated" class="gallery-empty">
                    <span class="material-symbols-outlined">login</span>
                    <h2>Sign in to see your videos</h2>
                    <p>Private and public videos you publish will appear here.</p>
                    <Button @click="login">Sign in</Button>
                </section>
                <section v-else-if="isLoading" class="gallery-empty" aria-live="polite">
                    <span class="material-symbols-outlined gallery-spinner">progress_activity</span>
                    <h2>Loading videos…</h2>
                </section>
                <section v-else-if="error" class="gallery-empty gallery-error" role="alert">
                    <span class="material-symbols-outlined">warning</span>
                    <h2>Gallery unavailable</h2>
                    <p>{{ error }}</p>
                    <Button severity="secondary" @click="loadVideos">Try again</Button>
                </section>
                <section v-else-if="videos.length === 0" class="gallery-empty">
                    <span class="material-symbols-outlined">video_library</span>
                    <h2>{{ isMyVideos ? 'No published videos yet' : 'The gallery is waiting for its first video' }}</h2>
                    <p>Render a video from the viewer, then choose Publish to Gallery.</p>
                    <RouterLink to="/" class="gallery-primary-link">Open the viewer</RouterLink>
                </section>
                <section v-else class="video-card-grid" aria-live="polite">
                    <article v-for="video in videos" :key="video.id" class="video-card">
                        <VideoGalleryPoster :to="{ name: 'video-player', params: { videoId: video.id } }"
                            :name="video.name" :poster="video.thumbnail_url || ''" :src="video.video_thumbnail_url || ''"
                            :duration="formatDuration(video.duration)" />
                        <div class="video-card-content">
                            <div class="video-card-title-row">
                                <div>
                                    <h2>{{ video.name }}</h2>
                                    <p v-if="video.description">{{ video.description }}</p>
                                </div>
                                <span v-if="!video.is_public" class="private-badge">Private</span>
                            </div>
                            <div class="video-card-meta">
                                <span>{{ video.width }}×{{ video.height }}</span>
                                <span>{{ video.format.toUpperCase() }}</span>
                                <span>{{ formatFileSize(video.file_size) }}</span>
                            </div>
                            <div class="video-card-footer">
                                <span>{{ video.owner_name || 'Rivvon artist' }} · {{ formatDate(video.created_at) }}</span>
                                <div v-if="canManageVideo(video)" class="video-card-actions">
                                    <Button type="button" variant="text" size="small" class="rivvon-icon-action"
                                        title="Edit metadata" :aria-label="`Edit metadata for ${video.name}`"
                                        :disabled="videoActionPending" @click="openVideoAction('edit', video)">
                                        <span class="material-symbols-outlined" aria-hidden="true">edit</span>
                                    </Button>
                                    <Button type="button" variant="text" size="small" class="rivvon-icon-action"
                                        title="Delete video" :aria-label="`Delete ${video.name}`"
                                        :disabled="videoActionPending" @click="openVideoAction('delete', video)">
                                        <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </article>
                </section>
            </ScrollPanel>
        </div>

        <Dialog v-model:visible="draftPreviewVisible" modal maximizable :header="previewDraft?.name || 'Draft encoding'"
            class="draft-preview-dialog" :style="{ width: 'min(64rem, calc(100vw - 2rem))' }">
            <!-- Native video controls supply playback, seeking, volume, and fullscreen. -->
            <video v-if="draftPreviewVisible && previewDraft" class="draft-preview-video"
                :src="previewDraft.playbackUrl" :poster="previewDraft.thumbnailUrl || undefined"
                :aria-label="`Playback of ${previewDraft.name}`" controls playsinline preload="metadata" />
            <template #footer>
                <Button type="button" severity="secondary" variant="outlined" @click="draftPreviewVisible = false">Close</Button>
                <Button v-if="previewDraft" type="button" severity="secondary" variant="outlined" @click="downloadDraft(previewDraft)">Download</Button>
                <Button v-if="previewDraft && !previewDraft.publication.videoId" type="button"
                    :disabled="!canUpload || previewDraft.publication.isPublishing"
                    :title="!canUpload ? publishDisabledReason : undefined" @click="openDraftPublication(previewDraft)">Publish</Button>
            </template>
        </Dialog>

        <Dialog v-model:visible="discardDialogVisible" modal header="Discard draft?"
            :style="{ width: 'min(30rem, calc(100vw - 2rem))' }">
            <p>This removes “{{ discardDraft?.name }}” from this browser, including other Rivvon tabs. Download or publish it first if you want to keep it.</p>
            <p v-if="discardDraft?.storage.actionError" role="alert">{{ discardDraft.storage.actionError }}</p>
            <template #footer>
                <Button type="button" severity="secondary" variant="outlined" @click="discardDialogVisible = false">Cancel</Button>
                <Button type="button" severity="danger" :loading="discardDraft?.storage.isDeleting" :disabled="discardDraft?.publication.isPublishing || discardDraft?.storage.isDeleting" @click="confirmDiscardDraft">Discard draft</Button>
            </template>
        </Dialog>

        <VideoPublicationDialog
            :visible="Boolean(videoToEdit)"
            :video-to-edit="videoToEdit"
            :is-saving="videoActionPending && Boolean(videoToEdit)"
            :error="videoToEdit ? videoActionError : ''"
            @update:visible="closeVideoAction"
            @cancel="closeVideoAction"
            @submit="saveVideoMetadata"
        />

        <Dialog :visible="Boolean(videoToDelete)" modal header="Delete video?"
            :closable="!videoActionPending" :close-on-escape="!videoActionPending"
            :style="{ width: 'min(30rem, calc(100vw - 2rem))' }"
            @update:visible="closeVideoAction">
            <p>Delete “{{ videoToDelete?.name }}” and its thumbnails from the video gallery? This is permanent.</p>
            <p v-if="videoActionError" role="alert">{{ videoActionError }}</p>
            <template #footer>
                <Button type="button" severity="secondary" variant="outlined" autofocus
                    :disabled="videoActionPending" @click="closeVideoAction">Cancel</Button>
                <Button type="button" severity="danger" :loading="videoActionPending"
                    :disabled="videoActionPending" @click="confirmDeleteVideo">Delete video</Button>
            </template>
        </Dialog>

        <VideoPublicationDialog
            :visible="uploadDialogVisible"
            :draft="Boolean(uploadDraftId)"
            :file="uploadFile"
            :filename="videoDrafts.getDraft(uploadDraftId)?.filename || uploadFile?.name || ''"
            :metadata="uploadMetadata"
            :initial-name="uploadName"
            :is-uploading="isUploading"
            :progress="uploadProgress"
            :status="uploadStatus"
            :error="uploadError"
            @update:visible="closeUploadDialog"
            @select-file="handleUploadFileSelected"
            @submit="handleUpload"
            @cancel="cancelUpload"
        />
    </main>
</template>

<style scoped>
    .video-gallery-panel {
        position: absolute;
        inset: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        color: #f8fafc;
    }
    .video-gallery-content { display: flex; flex: 1; min-height: 0; flex-direction: column; width: 100%; }
    .video-gallery-scroll { flex: 1; min-height: 0; width: 100%; }
    .video-gallery-scroll :deep(.p-scrollpanel-content) { padding: 20px; }
    .gallery-upload-login-notice { flex-shrink: 0; margin: 0; padding: .5rem 1rem; color: var(--rivvon-button-muted-color); font-size: .8rem; }
    .video-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 20px; }
    .video-card { overflow: hidden; border: 2px solid transparent; border-radius: 0; background: #252525; box-shadow: none; transition: all .2s ease; }
    .video-card:hover { border-color: #4caf50; transform: translateY(-2px); box-shadow: 0 8px 20px rgba(0, 0, 0, .3); }
    .video-card-poster { position: relative; display: grid; aspect-ratio: 16 / 9; overflow: hidden; background: #080910; place-items: center; }
    .video-card-poster img { width: 100%; height: 100%; object-fit: cover; transition: transform .25s ease; }
    .video-card:hover img { transform: scale(1.025); }
    .video-card-placeholder { font-size: 4rem; color: #5b6670; }
    .video-card-play { position: absolute; font-size: 3rem; color: rgba(255,255,255,.9); filter: drop-shadow(0 .25rem .5rem #000); }
    .video-card-duration { position: absolute; right: .6rem; bottom: .55rem; padding: .2rem .4rem; border-radius: .2rem; color: white; background: rgba(0,0,0,.78); font-size: .75rem; }
    .video-card-content { display: flex; flex-direction: column; gap: .8rem; padding: .95rem; }
    .video-card-title-row { display: flex; justify-content: space-between; gap: .8rem; }
    .video-card h2 { margin: 0; color: #f2f2f2; font-size: .98rem; }
    .draft-session-notice { margin: 0 0 1rem; color: var(--p-text-muted-color); line-height: 1.5; }
    .draft-video-poster { width: 100%; padding: 0; border-radius: 0; }
    .draft-card-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
    .video-card-title-row h2 { overflow-wrap: anywhere; min-width: 0; }
    .draft-preview-video { display: block; width: 100%; max-height: 60dvh; background: #080910; }
    .video-card p { display: -webkit-box; overflow: hidden; margin: .35rem 0 0; color: #969696; font-size: .8rem; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .private-badge { height: fit-content; padding: .2rem .45rem; border: 1px solid #5b4c2d; border-radius: .2rem; color: #e0b96b; background: #342b1b; font-size: .7rem; }
    .video-card-meta, .video-card-footer { display: flex; align-items: center; gap: .7rem; color: #929292; font-size: .72rem; }
    .video-card-meta span + span::before { content: '·'; margin-right: .7rem; }
    .video-card-footer { justify-content: space-between; flex-wrap: wrap; padding-top: .7rem; border-top: 1px solid #3a3a3a; }
    .video-card-actions { display: flex; gap: 6px; margin-inline-start: auto; }
    .video-card-actions .rivvon-icon-action { border: 1px solid transparent; }
    @media (hover: hover) and (min-width: 769px) {
        .video-card-actions { opacity: 0; pointer-events: none; }
        .video-card:hover .video-card-actions,
        .video-card:focus-within .video-card-actions { opacity: 1; pointer-events: auto; }
    }
    .gallery-empty { display: flex; min-height: 45vh; max-width: 42rem; margin: auto; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
    .gallery-empty > .material-symbols-outlined { font-size: 3rem; color: #60a5fa; }
    .gallery-empty h2 { margin: 1rem 0 .35rem; }
    .gallery-empty p { color: #929292; }
    .gallery-primary-link { margin-top: .8rem; padding: .7rem 1rem; border-radius: .35rem; color: white; background: #3987da; text-decoration: none; }
    .gallery-error > .material-symbols-outlined { color: #f87171; }
    .gallery-spinner { animation: gallery-spin .9s linear infinite; }
    @keyframes gallery-spin { to { transform: rotate(360deg); } }

</style>
