<script setup>
    import { describeExportEncoder } from '../modules/viewer/exportColourReport.js';
    import { calculateVideoPreflight, isVideoPreflightReady } from '../modules/viewer/videoBitrateEstimate.js';
    import { CLIP_LIBRARY_KEY, fetchClip } from '../services/clipService.js';
    import { acquireBackgroundClip, invalidateBackgroundClip, setBackgroundClipAccessScope } from '../services/backgroundClip.js';
    import { IMAGE_LIBRARY_KEY, fetchImage } from '../services/imageService.js';
    import { acquireBackgroundImage, invalidateBackgroundImage, setBackgroundImageAccessScope } from '../services/backgroundImageCache.js';
    import { ref, computed, onMounted, onUnmounted, watch, shallowRef, defineAsyncComponent, nextTick, provide } from 'vue';
    import { useRoute, useRouter } from 'vue-router';
    import { useSlyceStore } from '../stores/slyceStore';
    import { useViewerStore } from '../stores/viewerStore';
    import { useVideoDraftStore } from '../stores/videoDraftStore.js';
    import { useGoogleAuth } from '../composables/shared/useGoogleAuth';
    import { useEmojiPicker } from '../composables/viewer/useEmojiPicker';
    import { useScreenWakeLock } from '../composables/viewer/useScreenWakeLock';
    import { useThreeSetup } from '../composables/viewer/useThreeSetup';
    import { useViewerAudio } from '../composables/viewer/useViewerAudio.js';
    import { VIEWER_AUDIO_KEY } from '../modules/viewer/audioReactivity.js';
    import { CAPTION_BACKDROP_KEY } from '../modules/viewer/immersiveAudioCaptions.js';
    import AudioCaptionText from '../components/viewer/AudioCaptionText.vue';
    import ImmersiveAudioCaptions from '../components/viewer/ImmersiveAudioCaptions.vue';
    import ViewerAudioControls from '../components/viewer/ViewerAudioControls.vue';
    import ViewerLoopOverlay from '../components/viewer/ViewerLoopOverlay.vue';
    import ViewerOverlayStack from '../components/viewer/ViewerOverlayStack.vue';
    import { describeAutoLoop, getAutoLoopDuration, getLoopDetails } from '../modules/viewer/loopReport.js';
    import { MOTION_LOOP_SECTION, LOOP_SETTING_LINKS } from '../modules/viewer/loopSettingsNavigation.js';
    import ViewerPlaybackControls from '../components/viewer/ViewerPlaybackControls.vue';
    import { createDefaultDrawingName, createDrawingDocument, createDrawingPayload, getKindLabel, inflateDrawingPaths, normalizeDrawingKind, serializeDrawingPaths } from '../modules/shared/drawingLibrary.js';
    import { createRenderSnapshot } from '../modules/shared/renderSnapshot.js';
    import { fetchPreset, preparePresetTextures, presetAssetUrl, presetShareUrl, savePreset } from '../services/presetService.js';
    import { resolveTextureUploader } from '../services/textureStorage.js';
    import { createLazyLoader } from '../modules/shared/lazyLoader.js';
    import { resolveOrderedContext } from '../modules/viewer/viewerHeaderContext.js';
    import { isViewerPanelVisible, VIEWER_PANEL_KEYS } from '../modules/viewer/viewerPanels.js';
    import { parseSvgContentDynamicResolution, parseSvgNodes, normalizePointsMultiPath } from '../modules/viewer/svgPathToPoints';
    import { splitAllPathsAtCusps3D } from '../modules/viewer/cuspSplitter.js';
    import { buildTextureOverviewExportInfo, exportTextureOverviewVideo } from '../modules/viewer/textureOverviewExport.js';
    import { useRivvonAPI } from '../services/api.js';
    import { useDrawingStorage } from '../services/drawingStorage.js';
    import { useLocalStorage } from '../services/localStorage.js';
    import { useGoogleDrive } from '../services/googleDrive.js';
    import { createVideoThumbnail } from '../modules/viewer/videoThumbnail.js';
    import { isVideoFile, VIDEO_FILE_ACCEPT } from '../modules/slyce/videoFile.js';
    import Toast from 'primevue/toast';
    import Button from 'primevue/button';
    import { DEFAULT_MOBIUS_SETTINGS, getProceduralSourceFrame, normalizeProceduralSourceType } from '../modules/viewer/proceduralPaths.js';
    import { useToast } from 'primevue/usetoast';
    import * as THREE from 'three';

    // Components
    import AppHeader from '../components/viewer/AppHeader.vue';
    import ViewerMenu from '../components/viewer/ViewerMenu.vue';
    import ChromeButton from '../components/shared/ChromeButton.vue';
    import CountdownNumbers from '../components/viewer/CountdownNumbers.vue';
    import CountdownProgressBar from '../components/viewer/CountdownProgressBar.vue';
    import LoadingIndicator from '../components/shared/LoadingIndicator.vue';
    const TextInputPanel = defineAsyncComponent(() => import('../components/viewer/TextInputPanel.vue'));
    const EmojiPickerPanel = defineAsyncComponent(() => import('../components/viewer/EmojiPickerPanel.vue'));
    const LogoPickerPanel = defineAsyncComponent(() => import('../components/viewer/LogoPickerPanel.vue'));
    const ContourPanel = defineAsyncComponent(() => import('../components/viewer/ContourPanel.vue'));
    const SineWavePanel = defineAsyncComponent(() => import('../components/viewer/SineWavePanel.vue'));
    const MobiusPanel = defineAsyncComponent(() => import('../components/viewer/MobiusPanel.vue'));
    const ClockPanel = defineAsyncComponent(() => import('../components/viewer/ClockPanel.vue'));
    const DrawingBrowser = defineAsyncComponent(() => import('../components/viewer/DrawingBrowser.vue'));
    const PresetBrowser = defineAsyncComponent(() => import('../components/viewer/PresetBrowser.vue'));
    const PresetSaveDialog = defineAsyncComponent(() => import('../components/viewer/PresetSaveDialog.vue'));
    const TextureBrowser = defineAsyncComponent(() => import('../components/viewer/TextureBrowser.vue'));
    const TextureOverviewPanel = defineAsyncComponent(() => import('../components/viewer/TextureOverviewPanel.vue'));
    const TextureCreator = defineAsyncComponent(() => import('../components/viewer/TextureCreator.vue'));
    const AudioCreator = defineAsyncComponent(() => import('../components/viewer/AudioCreator.vue'));
    const BetaModal = defineAsyncComponent(() => import('../components/viewer/BetaModal.vue'));
    const VideoGalleryPanel = defineAsyncComponent(() => import('./VideoGalleryView.vue'));
    const VideoPlayerPanel = defineAsyncComponent(() => import('./VideoPlayerView.vue'));
    const ClipLibraryPanel = defineAsyncComponent(() => import('./ClipLibraryView.vue'));
    const ImageLibraryPanel = defineAsyncComponent(() => import('./ImageLibraryView.vue'));
    const AudioLibraryPanel = defineAsyncComponent(() => import('./AudioLibraryView.vue'));
    const AudioPlayerPanel = defineAsyncComponent(() => import('./AudioPlayerView.vue'));
    const ExportImageDialog = defineAsyncComponent(() => import('../components/viewer/ExportImageDialog.vue'));
    const ExportVideoDialog = defineAsyncComponent(() => import('../components/viewer/ExportVideoDialog.vue'));
    const VideoPublicationDialog = defineAsyncComponent(() => import('../components/shared/VideoPublicationDialog.vue'));
    import ThreeCanvas from '../components/viewer/ThreeCanvas.vue';
    const DrawCanvas = defineAsyncComponent(() => import('../components/viewer/DrawCanvas.vue'));
    const WalkCanvas = defineAsyncComponent(() => import('../components/viewer/WalkCanvas.vue'));
    const RendererIndicator = defineAsyncComponent(() => import('../components/viewer/RendererIndicator.vue'));
    const ViewerTechnicalOverlay = defineAsyncComponent(() => import('../components/viewer/ViewerTechnicalOverlay.vue'));
    const DeviceLostOverlay = defineAsyncComponent(() => import('../components/viewer/DeviceLostOverlay.vue'));
    const TextureMetadataOverlay = defineAsyncComponent(() => import('../components/viewer/TextureMetadataOverlay.vue'));
    const RealtimeSampler = defineAsyncComponent(() => import('../components/slyce/RealtimeSampler.vue'));

    const app = useViewerStore();
    const videoDrafts = useVideoDraftStore();
    const slyce = useSlyceStore();
    const toast = useToast();
    const { isAuthenticated, isAdmin, user } = useGoogleAuth();
    const route = useRoute();
    const router = useRouter();
    const viewerAudio = useViewerAudio();
    const viewerCaptionsEnabled = ref(true);
    const viewerCaptions = computed(() => {
        const { blocked, microphoneActive, microphonePending, track } = viewerAudio.state;
        return viewerCaptionsEnabled.value && !blocked && !microphoneActive && !microphonePending
            ? track?.captions : null;
    });
    provide(VIEWER_AUDIO_KEY, viewerAudio);
    provide(CAPTION_BACKDROP_KEY, shallowRef(null));
    const audioReturnLocation = ref('/');
    watch(() => route.fullPath, (location) => {
        if (route.name === 'home' || route.name === 'texture') audioReturnLocation.value = location;
    }, { immediate: true });
    watch(isAuthenticated, (authenticated) => {
        if (!authenticated) viewerAudio.remove();
    });

    function handleAudioActivate(audio) {
        // The explicit activation gesture replaces the standalone player's preview.
        viewerAudio.setBlocked('audio-player', false);
        void viewerAudio.activate(audio);
        router.push(audioReturnLocation.value);
    }
    const isVideoGalleryRoute = computed(() => route.name === 'video-gallery');
    const isVideoPlayerRoute = computed(() => route.name === 'video-player');
    const videoPlayerTitle = ref('');
    const isImageLibraryRoute = computed(() => ['image-library', 'clip-library'].includes(route.name));
    const isClipLibraryRoute = computed(() => route.name === 'clip-library');
    const imageBusy = ref(false);
    let imageReturn = null;
    function openClipLibrary() { openImageLibrary('clip-library'); }
    function openImageLibrary(libraryRoute = 'image-library') {
        if (exportAbortController.value || imageBusy.value || isImageLibraryRoute.value) return;
        imageReturn = {
            location: route.fullPath, tools: app.toolsPanelVisible, compactMenuPath: compactMenuPath.value,
            applied: false, focus: document.activeElement,
        };
        app.toolsPanelVisible = false; // Keep the Tools original-state snapshot.
        void router.push({ name: libraryRoute, query: route.query });
    }
    function closeImageLibrary({ applied = false } = {}) {
        if (imageReturn) { imageReturn.applied = applied; router.back(); }
        else void router.replace({ name: 'home', query: route.query });
    }
    watch(isImageLibraryRoute, visible => {
        if (!visible && imageReturn) {
            const previous = imageReturn; imageReturn = null;
            const returnedToCaller = route.fullPath === previous.location;
            if (previous.tools && !previous.applied && returnedToCaller) app.toolsPanelVisible = true;
            if (previous.compactMenuPath && !previous.applied && returnedToCaller) {
                compactMenuPath.value = previous.compactMenuPath;
            }
            if (previous.applied || !returnedToCaller) app.toolsPanelOriginalState = null;
            nextTick(() => { if (returnedToCaller && previous.focus?.isConnected) previous.focus.focus(); });
        }
    });
    provide(IMAGE_LIBRARY_KEY, { open: () => openImageLibrary() });
    provide(CLIP_LIBRARY_KEY, { open: openClipLibrary });
    async function applyLibraryImage(image) {
        if (imageBusy.value || !isReady.value) return;
        imageBusy.value = true;
        closeImageLibrary({ applied: true });
        const previous = { source: { ...app.backgroundTextureSource }, presetId: app.backgroundImagePresetId,
            enabled: app.backgroundTextureEnabled, blend: app.backgroundTextureBlendMode, legacy: app.backgroundTexture };
        let lease;
        try {
            lease = await (image.source.kind === 'clip' ? acquireBackgroundClip : acquireBackgroundImage)(image.source, { maxTextureSize: threeCanvasRef.value?.renderer?.capabilities?.maxTextureSize || 4096 });
            app.isApplyingBackgroundImage = true;
            app.setBackgroundTextureSource(image.source, { persist: false });
            app.backgroundTextureEnabled = true;
            app.backgroundTextureBlendMode = image.source.kind === previous.source.kind ? previous.blend : image.source.kind !== 'builtin' ? 'normal' : 'softLight';
            await nextTick();
            await threeCanvasRef.value.setBackgroundFromTileManager();
            app.setBackgroundTextureSource(image.source);
            app.setBackgroundTextureBlendMode(app.backgroundTextureBlendMode);
            if ((image.source.kind === 'clip') !== (previous.source.kind === 'clip')) {
                app.setAlternateBackground({ source: previous.source, presetId: previous.presetId, blend: previous.blend });
            }
            app.setBackgroundTextureEnabled(true);
            await nextTick();
        } catch (error) {
            if (app.isApplyingBackgroundImage) {
                app.setBackgroundTextureSource(previous.source, { presetId: previous.presetId, persist: false });
                app.backgroundTextureEnabled = previous.enabled; app.backgroundTextureBlendMode = previous.blend;
                app.backgroundTexture = previous.legacy;
                await nextTick();
                try { await threeCanvasRef.value.setBackgroundFromTileManager({ allowMissingImage: true }); }
                catch (restoreError) { console.warn('Could not refresh the previous background:', restoreError); }
            }
            toast.add({ severity: 'error', summary: 'Could not apply background', detail: error.message, life: 6000 });
        } finally { lease?.release(); app.isApplyingBackgroundImage = false; imageBusy.value = false; }
    }
    function handleClipDeleted(id) {
        invalidateBackgroundClip(id);
        if (app.alternateBackground?.source.kind === 'clip' && app.alternateBackground.source.id === id) {
            app.setAlternateBackground(null);
        }
        if (app.backgroundTextureSource?.kind === 'clip' && app.backgroundTextureSource.id === id) {
            app.setBackgroundMediaEnabled('image', true);
            app.setBackgroundTextureEnabled(false);
            app.setAlternateBackground(null);
            app.backgroundImageError = 'This clip was deleted. Choose another background.';
        }
    }
    function handleImageDeleted(id) {
        invalidateBackgroundImage(id);
        if (app.alternateBackground?.source.kind === 'image' && app.alternateBackground.source.id === id) {
            app.setAlternateBackground(null);
        }
        if (app.backgroundTextureSource?.kind === 'image' && app.backgroundTextureSource.id === id) {
            app.setBackgroundTextureEnabled(false);
            app.setBackgroundTextureSource({ kind: 'builtin', id: 'card' });
        }
    }
    watch(() => user.value?.id || user.value?.email || '', async (identity, previous) => {
        setBackgroundImageAccessScope(identity);
        setBackgroundClipAccessScope(identity);
        if (previous === undefined || !['image', 'clip'].includes(app.backgroundTextureSource?.kind)) return;
        const source = app.backgroundTextureSource, wasEnabled = app.backgroundTextureEnabled;
        app.setBackgroundTextureEnabled(false);
        if (wasEnabled) {
            try {
                await (source.kind === 'clip' ? fetchClip : fetchImage)(source.id, app.backgroundImagePresetId);
                if (app.backgroundTextureSource === source && (user.value?.id || user.value?.email || '') === identity) app.setBackgroundTextureEnabled(true);
            } catch { /* Keep the reference visible so the user can select a replacement. */ }
        }
    }, { immediate: true });
    const isAudioLibraryRoute = computed(() => route.name === 'audio-library');
    const isAudioPlayerRoute = computed(() => route.name === 'audio-player');
    const { saveDrawing: saveLocalDrawing, updateDrawing: updateLocalDrawing } = useDrawingStorage();
    const { getDrawing, uploadTextureSet, uploadTextureSetToR2 } = useRivvonAPI();
    const {
        ensureRivvonFolder,
        createAssetFolder: createDriveAssetFolder,
        uploadFile: uploadDriveFile,
    } = useGoogleDrive();
    const {
        isDataLoaded: isEmojiDataLoaded,
        loadEmojiData,
        normalizeEmojiHexcode,
        findEmojiEntryByHexcode,
        selectEmoji,
    } = useEmojiPicker();

    function createViewerPanelModel(panelId) {
        const stateKey = VIEWER_PANEL_KEYS[panelId];

        return computed({
            get: () => Boolean(app[stateKey]),
            set: (value) => {
                app[stateKey] = Boolean(value);
            },
        });
    }

    function createViewerPanelVisibility(panelId) {
        return computed(() => isViewerPanelVisible(app, panelId));
    }

    const textPanelVisible = createViewerPanelModel('text');
    const emojiPickerVisible = createViewerPanelModel('emoji');
    const logoPickerVisible = createViewerPanelVisibility('logo');
    const logoPickerSearch = ref('');
    const contourPanelVisible = createViewerPanelVisibility('contour');
    const sineWavePanelVisible = createViewerPanelVisibility('sineWave');
    const mobiusPanelVisible = createViewerPanelVisibility('mobius');
    const clockPanelVisible = createViewerPanelVisibility('clock');
    const drawingBrowserVisible = createViewerPanelVisibility('drawings');
    const presetBrowserVisible = createViewerPanelVisibility('presets');
    const textureBrowserVisible = createViewerPanelVisibility('textureBrowser');
    const texturePreviewVisible = createViewerPanelVisibility('texturePreview');
    const textureCreatorVisible = createViewerPanelVisibility('textureCreator');
    const audioCreatorVisible = createViewerPanelVisibility('audioCreator');
    const audioCreatorMode = ref('file');
    const realtimeSamplerVisible = createViewerPanelVisibility('realtimeSampler');
    watch(() => app.isSuspended, (suspended) => viewerAudio.setBlocked('processing', suspended), { flush: 'sync' });
    watch(audioCreatorVisible, (visible) => viewerAudio.setBlocked('audio-creator', visible), { immediate: true, flush: 'sync' });
    watch(isAudioPlayerRoute, (visible) => viewerAudio.setBlocked('audio-player', visible), { immediate: true, flush: 'sync' });
    watch(isVideoPlayerRoute, (visible) => viewerAudio.setBlocked('video-player', visible), { immediate: true, flush: 'sync' });
    const isNarrowViewport = ref(false);

    let narrowViewportMediaQuery = null;

    function handleNarrowViewportChange(event) {
        isNarrowViewport.value = Boolean(event.matches);
    }

    onMounted(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return;
        }

        narrowViewportMediaQuery = window.matchMedia('(max-width: 767px)');
        isNarrowViewport.value = narrowViewportMediaQuery.matches;

        if (typeof narrowViewportMediaQuery.addEventListener === 'function') {
            narrowViewportMediaQuery.addEventListener('change', handleNarrowViewportChange);
            return;
        }

        narrowViewportMediaQuery.addListener(handleNarrowViewportChange);
    });

    onUnmounted(() => {
        if (!narrowViewportMediaQuery) {
            return;
        }

        if (typeof narrowViewportMediaQuery.removeEventListener === 'function') {
            narrowViewportMediaQuery.removeEventListener('change', handleNarrowViewportChange);
        } else {
            narrowViewportMediaQuery.removeListener(handleNarrowViewportChange);
        }

        narrowViewportMediaQuery = null;
    });

    useScreenWakeLock();

    // Realtime webcam mode
    const realtimeInstance = shallowRef(null);
    const ensureRealtime = createLazyLoader(async () => {
        const { useRealtimeSlyce } = await import('../composables/slyce/useRealtimeSlyce.js');
        const instance = useRealtimeSlyce();
        realtimeInstance.value = instance;
        return instance;
    });

    const realtime = {
        isCameraActive: computed(() => realtimeInstance.value?.isCameraActive?.value ?? false),
        isCapturing: computed(() => realtimeInstance.value?.isCapturing?.value ?? false),
        startCamera: async (...args) => (await ensureRealtime()).startCamera(...args),
        applyToViewer: async (...args) => (await ensureRealtime()).applyToViewer(...args),
        stopCamera: (...args) => realtimeInstance.value?.stopCamera?.(...args),
        stopRealtime: (...args) => realtimeInstance.value?.stopRealtime?.(...args),
    };

    const headTrackingCameraActive = computed(() => threeCanvasRef.value?.headTracking?.hasActiveCamera?.() ?? false);
    const cameraIndicatorMode = computed(() => {
        if (realtime.isCapturing.value || realtime.isCameraActive.value) {
            return 'realtime';
        }

        if (headTrackingCameraActive.value) {
            return 'headTracking';
        }

        return null;
    });
    const isCameraIndicatorVisible = computed(() => cameraIndicatorMode.value !== null);
    const cameraDismissLabel = computed(() => {
        if (cameraIndicatorMode.value === 'realtime') {
            return 'Turn off the realtime camera';
        }

        if (cameraIndicatorMode.value === 'headTracking') {
            return 'Turn off head tracking';
        }

        return 'Turn off camera';
    });

    const compactMenuPath = ref(null);
    const compactMenuTitle = computed(() => compactMenuPath.value
        ? compactMenuPath.value.at(-1) ?? 'Menu' : null);

    function syncViewerFullscreen() {
        app.setFullscreen(document.fullscreenElement === document.documentElement);
    }

    const viewerFullscreenAvailable = Boolean(globalThis.document?.fullscreenEnabled);

    async function toggleViewerFullscreen() {
        try {
            if (app.isFullscreen) await document.exitFullscreen();
            else if (viewerFullscreenAvailable) await document.documentElement.requestFullscreen();
        } catch {
            toast.add({ severity: 'warn', summary: 'Fullscreen unavailable', life: 3000 });
        }
    }

    onMounted(() => {
        document.addEventListener('fullscreenchange', syncViewerFullscreen);
        syncViewerFullscreen();
    });
    onUnmounted(() => document.removeEventListener('fullscreenchange', syncViewerFullscreen));

    function handleCompactMenuEscape(event) {
        if (!compactMenuPath.value || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        compactMenuPath.value = null;
    }

    let textToSvgInstance = null;

    const ensureTextureService = createLazyLoader(() => import('../services/textureService.js'));

    async function fetchTextureSetById(textureId) {
        const { fetchTextureSet } = await ensureTextureService();
        return fetchTextureSet(textureId);
    }

    function syncCurrentTextureMetadataFromTextureSet(textureSet = null) {
        if (!textureSet || typeof textureSet !== 'object') {
            setCurrentTextureMetadata(null);
            return;
        }

        setCurrentTextureMetadata({
            id: textureSet.id ?? null,
            name: textureSet.name ?? '',
            description: textureSet.description ?? '',
        });
    }

    const ensureTextToSvg = createLazyLoader(async () => {
        const { useTextToSvg } = await import('../composables/viewer/useTextToSvg.js');
        const instance = useTextToSvg();
        await instance.init();
        textToSvgInstance = instance;
        return instance;
    });

    function getQueryStringValue(value) {
        if (Array.isArray(value)) {
            return typeof value[0] === 'string' ? value[0] : '';
        }

        return typeof value === 'string' ? value : '';
    }

    const requestedPresetId = computed(() => getQueryStringValue(route.query.preset).trim());

    function getRequestedCloudTextureId() {
        const routeTextureId = typeof route.params.textureId === 'string'
            ? route.params.textureId.trim()
            : '';

        if (routeTextureId) {
            return routeTextureId;
        }

        return getQueryStringValue(route.query.texture).trim();
    }

    const returnToCreateTextureOnRealtimeClose = ref(false);
    const textureCreatorLaunchSource = ref(null);
    const textureCreatorPhotosLaunch = shallowRef(null);
    const textureCreatorReturnTarget = ref(null);
    let textureVideoPickerReturnPath = null;

    function openCreateTextureMode() {
        returnToCreateTextureOnRealtimeClose.value = false;
        textureCreatorLaunchSource.value = null;
        textureCreatorReturnTarget.value = null;
        app.showTextureCreator();
    }

    const INVALID_QUERY_EMOJI_FALLBACK_HEXCODE = '26A0';

    function openTextureVideoPicker() {
        textureVideoInputRef.value?.click();
    }

    async function openCreateTextureFileMode(options = {}) {
        const {
            directBrowse = false,
            file = null,
            source = 'file',
            photosLaunch = null,
            compactReturnPath = compactMenuPath.value,
        } = options;

        if (directBrowse && !file) {
            textureVideoPickerReturnPath = compactReturnPath;
            openTextureVideoPicker();
            return;
        }

        returnToCreateTextureOnRealtimeClose.value = false;
        textureCreatorLaunchSource.value = source === 'google-photos' ? 'google-photos' : 'file';
        textureCreatorPhotosLaunch.value = photosLaunch;
        textureCreatorReturnTarget.value = compactReturnPath;

        if (file) {
            await slyce.beginFileWorkflowWithFile(file);
        }

        app.showTextureCreator();
    }

    async function openCreateTextureCameraMode() {
        textureCreatorLaunchSource.value = null;
        textureCreatorReturnTarget.value = null;
        await enterRealtimeMode();
    }

    function closeCreateTextureMode(options = {}) {
        const { returnTarget = null } = options;
        try { textureCreatorPhotosLaunch.value?.popup?.close(); } catch { /* isolated window */ }
        textureCreatorPhotosLaunch.value = null;
        textureCreatorLaunchSource.value = null;
        textureCreatorReturnTarget.value = null;
        textureCreatorNavigationState.value = null;
        app.hideTextureCreator();

        if (returnTarget) compactMenuPath.value = returnTarget;
    }

    function forceOrbitControls(options = {}) {
        const controller = threeCanvasRef.value?.headTracking;
        if (controller?.exitToOrbit) {
            controller.exitToOrbit(options);
            return;
        }

        app.setViewerControlMode('orbit');

        if (options.clearFeedback) {
            app.clearHeadTrackingFeedback();
            return;
        }

        app.setHeadTrackingRuntimeState({
            supported: options.supported ?? app.headTrackingSupported,
            active: false,
            calibrating: false,
            statusMessage: options.statusMessage ?? '',
            errorMessage: options.errorMessage ?? '',
            suspendedReason: options.reason ?? null,
        });
    }

    function ensureOrbitControlsForInteraction(reason, statusMessage) {
        if (app.viewerControlMode !== 'headTracking') {
            return false;
        }

        forceOrbitControls({ reason, statusMessage });
        return true;
    }

    function handleViewerControlModeChange(mode) {
        if (mode === app.viewerControlMode) {
            return;
        }

        if (mode === 'orbit') {
            forceOrbitControls({ clearFeedback: true });
            return;
        }

        if (mode === 'mouseTilt' || mode === 'scrollTilt') {
            // Gesture-driven tilt modes need no camera access — switch directly
            app.clearHeadTrackingFeedback();
            app.setViewerControlMode(mode);
            return;
        }

        if (realtime.isCameraActive.value || realtime.isCapturing.value || realtimeSamplerVisible.value) {
            forceOrbitControls({
                reason: 'realtime-capture',
                statusMessage: 'Head tracking is unavailable while realtime webcam capture is using the camera.',
            });
            return;
        }

        if (threeCanvasRef.value?.cinematicCamera?.isPlaying?.value) {
            forceOrbitControls({
                reason: 'cinematic-playback',
                statusMessage: 'Stop cinematic playback before enabling head tracking.',
            });
            return;
        }

        app.clearHeadTrackingFeedback();
        app.setViewerControlMode('headTracking');
    }

    function handleHeadTrackingRecenter() {
        app.requestHeadTrackingRecenter();
    }

    async function handleSettingsReset(section) {
        if ((!section || section === 'Background') && (imageBusy.value || app.isApplyingBackgroundImage)) return;

        const canvas = threeCanvasRef.value;
        const resetViewer = !section || section === 'Viewer';
        const resetMobius = app.proceduralPathMode === 'mobius' && (!section || section === '3D Geometry');
        const previousPixelRatio = app.renderPixelRatio;

        if (resetViewer) {
            handleViewerControlModeChange('orbit');
            showTechnicalOverlay.value = false;
        }
        if (!section || !resetMobius) app.resetToolbarSettingsToDefaults(section === MOTION_LOOP_SECTION ? 'Animation' : section);

        if (resetViewer && canvas?.renderer && app.renderPixelRatio !== previousPixelRatio) {
            canvas.renderer.setPixelRatio(app.renderPixelRatio);
            canvas.renderer.setSize(window.innerWidth, window.innerHeight);
        }

        if (!section || section === 'Audio') viewerAudio.resetSettings();

        if (!section || section === 'Camera') {
            canvas?.cinematicCamera?.stopPlayback?.();
            canvas?.cameraMotion?.resetPlayback?.();
            canvas?.resetCamera?.();
        }

        if (resetMobius) {
            if (canvas?.updateProceduralRibbonSettings) {
                await canvas.updateProceduralRibbonSettings({ type: 'mobius', settings: DEFAULT_MOBIUS_SETTINGS });
                setCurrentViewShareState({ kind: 'unshareable' });
            } else {
                app.resetMobiusSettings();
            }
        }
    }

    async function enterRealtimeMode(options = {}) {
        ensureOrbitControlsForInteraction(
            'realtime-capture',
            'Head tracking switched back to OrbitControls because realtime webcam capture owns the camera.',
        );
        returnToCreateTextureOnRealtimeClose.value = !!options.returnToCreateTexture;
        await realtime.startCamera();
        app.showRealtimeSampler();
    }

    async function applyRealtimeResultsToViewer(metadata = null) {
        if (!threeCanvasRef.value) return false;

        // Once realtime output is being applied, the capture device is no longer
        // needed for the current flow.
        realtime.stopCamera();

        threeCanvasRef.value.clearMultiTextureState?.();

        const appliedMetadata = await realtime.applyToViewer(
            threeCanvasRef.value.tileManager,
            threeCanvasRef.value.ribbonSeries,
            {
                setBackgroundFromTileManager: threeCanvasRef.value.setBackgroundFromTileManager,
            }
        );
        app.setActiveTextureCrossSectionType(threeCanvasRef.value.tileManager?.variant);

        app.setThumbnailUrl(null);

        const nextMetadata = metadata || appliedMetadata || null;
        setCurrentTextureMetadata(nextMetadata);

        return true;
    }

    async function handleRealtimeApply(metadata = null) {
        const applied = await applyRealtimeResultsToViewer(metadata);
        if (!applied) return;

        returnToCreateTextureOnRealtimeClose.value = false;
        app.hideRealtimeSampler();
    }

    async function handleRealtimeApplyFromTextureCreator(metadata = null) {
        const applied = await applyRealtimeResultsToViewer(metadata);
        if (!applied) return;

        closeCreateTextureMode();
    }

    function handleRealtimeClose(options = {}) {
        if (realtime.isCapturing.value) {
            realtime.stopRealtime();
        }
        realtime.stopCamera();
        app.hideRealtimeSampler();

        const shouldReturnToCreateTexture = returnToCreateTextureOnRealtimeClose.value
            && !options?.suppressCreateTextureReturn;
        returnToCreateTextureOnRealtimeClose.value = false;

        if (shouldReturnToCreateTexture) {
            app.showTextureCreator();
        }
    }

    function handleTurnOffCamera() {
        if (realtime.isCapturing.value) {
            realtime.stopRealtime();
        }

        if (realtime.isCameraActive.value) {
            realtime.stopCamera();
            return;
        }

        if (headTrackingCameraActive.value || app.viewerControlMode === 'headTracking') {
            forceOrbitControls({ clearFeedback: true });
        }
    }

    // Template refs
    const threeCanvasRef = ref(null);
    const drawCanvasRef = ref(null);
    const walkCanvasRef = ref(null);
    const textInputPanelRef = ref(null);
    const emojiPickerPanelRef = ref(null);
    const textureCreatorRef = ref(null);
    const fileInputRef = ref(null);
    const textureVideoInputRef = ref(null);

    // Local state
    const isReady = ref(false);
    const showTechnicalOverlay = ref(false);
    const currentTextureSelection = ref(null);
    const activeTextureAssignments = ref([]);
    const currentDrawingKind = ref(null);
    const currentDrawingTitle = ref(null);
    const currentDrawingSource = ref(null);
    const currentSmoothingDrawingId = ref(null);
    let drawingHeaderRevision = 0;
    let smoothingModeSaveQueue = Promise.resolve();
    function saveDrawingSmoothingMode(id, source) {
        smoothingModeSaveQueue = smoothingModeSaveQueue.then(() => updateLocalDrawing(id, { source })).catch(error => {
            console.error('[RibbonView] Could not save path smoothing:', error);
            toast.add({ severity: 'error', summary: 'Could not save path smoothing', detail: error.message, life: 4000 });
        });
    }
    watch(() => [app.svgSmoothNodesEnabled, app.pathSmoothingAmount], ([enabled, amount]) => {
        if (currentDrawingKind.value && !app.proceduralPathMode) {
            currentDrawingSource.value = { ...currentDrawingSource.value, svgSmoothNodesEnabled: enabled, pathSmoothingAmount: amount };
            // Geometry interpretation belongs to the local drawing. Serialize
            // writes so rapid toggles cannot save an older mode over a newer one.
            const id = currentSmoothingDrawingId.value;
            const source = currentDrawingSource.value;
            if (id && !app.isRestoringPreset) {
                saveDrawingSmoothingMode(id, source);
            }
        }
    });
    const currentPresetId = ref(null);
    const presetCapture = shallowRef(null);
    const presetSaveVisible = ref(false);
    const presetBusy = ref(false);
    const presetProgress = ref('');
    const presetError = ref('');
    const presetLink = ref('');
    const presetInitialVisibility = ref('private');
    const presetLibraryRevision = ref(0);
    watch(presetSaveVisible, (visible) => {
        if (!visible && !presetBusy.value) {
            if (presetCapture.value?.previewUrl) URL.revokeObjectURL(presetCapture.value.previewUrl);
            presetCapture.value = null;
        }
    });
    onUnmounted(() => { if (presetCapture.value?.previewUrl) URL.revokeObjectURL(presetCapture.value.previewUrl); });

    // Live clock time shown in header when clock mode is active
    const clockHeaderTime = ref('');
    let _clockTickerId = null;

    function _formatClockTime(date) {
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        const s = String(date.getSeconds()).padStart(2, '0');
        return `${h}:${m}:${s}`;
    }

    watch(currentDrawingKind, (kind) => {
        if (kind === 'clock') {
            if (_clockTickerId !== null) return;
            clockHeaderTime.value = _formatClockTime(new Date());
            _clockTickerId = setInterval(() => {
                clockHeaderTime.value = _formatClockTime(new Date());
            }, 1000);
        } else {
            if (_clockTickerId !== null) {
                clearInterval(_clockTickerId);
                _clockTickerId = null;
            }
            clockHeaderTime.value = '';
        }
    });
    const currentViewShareState = ref({ kind: 'default' });
    const textureOverviewSelection = ref(null);
    const textureCreatorNavigationState = ref(null);
    const isTextureOverviewActive = computed(() => Boolean(textureOverviewSelection.value?.texture));
    const showTextureMetadataOverlay = computed(() => (
        app.showTextureMetadataOverlay
        && !app.multiTextureActive
        && Boolean(app.currentTextureName || app.currentTextureDescription)
    ));

    function getViewerHeaderKindTarget(kind) {
        const normalizedKind = typeof kind === 'string' && kind.trim()
            ? normalizeDrawingKind(kind.trim())
            : null;

        switch (normalizedKind) {
            case 'emoji':
                return 'emoji';
            case 'logo':
                return 'logo';
            case 'text':
                return 'text';
            case 'contour':
                return 'contour';
            case 'walk':
                return 'walk';
            case 'svg':
                return 'drawings';
            case 'gesture':
                return 'draw';
            case 'mobius':
                return 'mobius';
            case 'clock':
                return 'clock';
            case 'sineWave':
                return 'sineWave';
            default:
                return null;
        }
    }

    const viewerHeaderTitleModel = computed(() => {
        const textureName = typeof app.currentTextureName === 'string' ? app.currentTextureName.trim() : '';
        const currentKind = currentDrawingKind.value;

        // Procedural modes: show even without a texture
        if (['clock', 'sineWave', 'mobius'].includes(currentKind)) {
            const kindLabel = getKindLabel(currentKind);
            const timeLabel = currentKind === 'clock' ? clockHeaderTime.value : '';
            const textureTarget = 'texture';
            const text = textureName
                ? (timeLabel ? `${kindLabel} / ${timeLabel} / ${textureName}` : `${kindLabel} / ${textureName}`)
                : (timeLabel ? `${kindLabel} / ${timeLabel}` : kindLabel);
            return {
                text,
                kindLabel,
                drawingTitle: timeLabel || null,
                textureLabel: textureName || null,
                kindTarget: currentKind,
                kindInteractive: true,
                titleInteractive: false,
                textureTarget,
                textureInteractive: Boolean(textureName),
            };
        }

        if (!textureName) {
            return null;
        }

        const kindLabel = currentKind ? getKindLabel(currentKind) : '';
        const drawingTitle = typeof currentDrawingTitle.value === 'string' ? currentDrawingTitle.value.trim() : '';
        const textureTarget = 'texture';

        if (!kindLabel) {
            return {
                text: textureName,
                kindLabel: null,
                drawingTitle: null,
                textureLabel: textureName,
                kindTarget: null,
                kindInteractive: false,
                titleInteractive: false,
                textureTarget,
                textureInteractive: true,
            };
        }

        const kindTarget = getViewerHeaderKindTarget(currentKind);
        const text = drawingTitle
            ? `${kindLabel} / ${drawingTitle} / ${textureName}`
            : `${kindLabel} / ${textureName}`;

        return {
            text,
            kindLabel,
            drawingTitle: drawingTitle || null,
            textureLabel: textureName,
            kindTarget,
            kindInteractive: Boolean(kindTarget),
            titleInteractive: Boolean(kindTarget && drawingTitle),
            textureTarget,
            textureInteractive: true,
        };
    });
    const viewerHeaderTitle = computed(() => viewerHeaderTitleModel.value?.text || '');
    const canShareCurrentViewUrl = computed(() => isReady.value && !presetBusy.value && !isLoadingTexture.value);

    function normalizeDrawingTitleValue(value, { collapseWhitespace = true, stripSvgExtension = false } = {}) {
        if (typeof value !== 'string') {
            return null;
        }

        let normalizedValue = value.trim();
        if (!normalizedValue) {
            return null;
        }

        if (collapseWhitespace) {
            normalizedValue = normalizedValue.replace(/\s+/g, ' ').trim();
        }

        if (stripSvgExtension) {
            normalizedValue = normalizedValue.replace(/\.svg$/i, '').trim();
        }

        return normalizedValue || null;
    }

    function normalizeEmojiHeaderTitle(value) {
        const normalizedValue = normalizeDrawingTitleValue(value);
        if (!normalizedValue) {
            return null;
        }

        return normalizedValue
            .replace(/^emoji\s*[:\-]\s*/i, '')
            .replace(/^emoji\s+/i, '')
            .trim() || null;
    }

    function getDrawingHeaderTitle({ kind = null, name = '', source = null } = {}) {
        const normalizedKind = typeof kind === 'string' && kind.trim()
            ? normalizeDrawingKind(kind.trim())
            : null;

        if (!normalizedKind) {
            return null;
        }

        if (normalizedKind === 'text') {
            const nameTitle = normalizeDrawingTitleValue(name);
            const sourceTitle = normalizeDrawingTitleValue(source?.text);

            if (nameTitle && sourceTitle && nameTitle !== sourceTitle && nameTitle !== sourceTitle.slice(0, 48)) {
                return nameTitle;
            }

            return sourceTitle || nameTitle;
        }

        if (normalizedKind === 'emoji') {
            const nameTitle = normalizeEmojiHeaderTitle(name);
            const sourceLabel = normalizeDrawingTitleValue(source?.label);
            const sourceHexcode = normalizeDrawingTitleValue(source?.hexcode);

            if (nameTitle && sourceLabel && nameTitle.toLowerCase() !== sourceLabel.toLowerCase()) {
                return nameTitle;
            }

            return sourceLabel || nameTitle || sourceHexcode;
        }

        if (normalizedKind === 'logo') {
            return normalizeDrawingTitleValue(name) || normalizeDrawingTitleValue(source?.label);
        }

        if (normalizedKind === 'svg') {
            const nameTitle = normalizeDrawingTitleValue(name, { stripSvgExtension: true });
            const sourceTitle = normalizeDrawingTitleValue(source?.fileName, { stripSvgExtension: true });

            if (nameTitle && sourceTitle && nameTitle.toLowerCase() !== sourceTitle.toLowerCase()) {
                return nameTitle;
            }

            return sourceTitle || nameTitle;
        }

        return null;
    }

    function normalizeShareableTextQueryValue(value) {
        if (typeof value !== 'string') {
            return '';
        }

        const normalizedValue = value.replace(/\r\n?/g, '\n');
        return normalizedValue.trim() ? normalizedValue : '';
    }

    function buildCurrentViewShareState({ kind = null, source = null, useDefaultShape = false } = {}) {
        if (useDefaultShape) {
            return { kind: 'default' };
        }

        const normalizedKind = typeof kind === 'string' && kind.trim()
            ? normalizeDrawingKind(kind.trim())
            : null;

        if (normalizedKind === 'emoji') {
            const emojiHexcode = normalizeEmojiHexcode(source?.hexcode);
            if (emojiHexcode) {
                return {
                    kind: 'emoji',
                    hexcode: emojiHexcode,
                };
            }
        }

        if (normalizedKind === 'text') {
            const textValue = normalizeShareableTextQueryValue(source?.text);
            if (textValue) {
                return {
                    kind: 'text',
                    text: textValue,
                };
            }
        }

        return { kind: 'unshareable' };
    }

    function setCurrentViewShareState(nextState = { kind: 'unshareable' }) {
        if (!nextState || typeof nextState !== 'object') {
            currentViewShareState.value = { kind: 'unshareable' };
            return;
        }

        currentViewShareState.value = nextState;
    }

    function setCurrentDrawingHeader({ kind = null, title = null, source = null } = {}) {
        drawingHeaderRevision += 1;
        currentSmoothingDrawingId.value = null;
        if (typeof kind !== 'string') {
            currentDrawingKind.value = null;
            currentDrawingTitle.value = null;
            currentDrawingSource.value = null;
            return;
        }

        const normalizedKind = kind.trim();
        currentDrawingKind.value = normalizedKind ? normalizeDrawingKind(normalizedKind) : null;
        currentDrawingTitle.value = normalizeDrawingTitleValue(title);
        currentDrawingSource.value = source && typeof source === 'object'
            ? { ...source }
            : null;
    }

    function setCurrentTextureSelection(selection = null) {
        currentTextureSelection.value = selection;
    }

    function getTextureAssignmentSnapshot() {
        if (Array.isArray(activeTextureAssignments.value) && activeTextureAssignments.value.length > 0) {
            return activeTextureAssignments.value.map((assignment, assignmentIndex) => ({
                id: assignment.id,
                source: assignment.source || 'unknown',
                name: assignment.name || '',
                variantResolution: Number(assignment.variantResolution) || null,
                assignmentIndex,
            }));
        }

        const selectedTexture = currentTextureSelection.value;
        const textureId = selectedTexture?.texture?.id || app.currentTextureId || null;
        if (!textureId) {
            return [];
        }

        return [{
            id: textureId,
            source: selectedTexture?.source || 'unknown',
            name: selectedTexture?.texture?.name || app.currentTextureName || '',
            variantResolution: Number(selectedTexture?.texture?.tile_resolution) || null,
            assignmentIndex: 0,
        }];
    }

    function getCameraSnapshot() {
        const camera = threeCanvasRef.value?.camera;
        const controls = threeCanvasRef.value?.controls;
        const cinematicInstance = threeCanvasRef.value?.cinematicCamera?.getInstance?.();
        const toVector = (value) => value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z)
            ? { x: value.x, y: value.y, z: value.z }
            : null;

        return {
            position: toVector(camera?.position),
            quaternion: camera?.quaternion
                ? { x: camera.quaternion.x, y: camera.quaternion.y, z: camera.quaternion.z, w: camera.quaternion.w }
                : null,
            up: toVector(camera?.up),
            target: toVector(controls?.target),
            fov: Number.isFinite(camera?.fov) ? camera.fov : null,
            cinematic: cinematicInstance
                ? {
                    rois: cinematicInstance.getROIs?.().map((roi) => ({
                        position: toVector(roi.position),
                        target: toVector(roi.target),
                        fov: roi.fov,
                    })) || [],
                    minSpeedRatio: cinematicInstance.minSpeedRatio,
                    dwellRadiusFraction: cinematicInstance.dwellRadiusFraction,
                    microMotionEnabled: cinematicInstance.microMotionEnabled,
                }
                : null,
        };
    }

    function buildCurrentSourceDrawingPayload() {
        const ribbonSeries = threeCanvasRef.value?.ribbonSeries;
        const sourcePaths = ribbonSeries?.sourcePathsPoints;
        const paths = serializeDrawingPaths(sourcePaths);
        if (!paths.length) {
            return null;
        }

        const proceduralSource = ribbonSeries?.proceduralSource;
        const kind = currentDrawingKind.value || proceduralSource?.type || 'gesture';
        const source = currentDrawingSource.value || (proceduralSource
            ? {
                type: proceduralSource.type,
                settings: proceduralSource.settings,
                runtimeState: proceduralSource.runtimeState,
            }
            : null);

        return createDrawingPayload({
            kind,
            name: getSavedDrawingName(kind, source),
            paths,
            source,
        });
    }

    function buildCurrentRenderSnapshot(exportSettings, sourceDrawingPayload = null) {
        const proceduralSource = threeCanvasRef.value?.ribbonSeries?.proceduralSource;

        return createRenderSnapshot({
            source: sourceDrawingPayload
                ? {
                    kind: sourceDrawingPayload.kind,
                    version: sourceDrawingPayload.version,
                    pathCount: sourceDrawingPayload.pathCount,
                    pointCount: sourceDrawingPayload.pointCount,
                }
                : {
                    kind: exportSettings?.exportMode === 'textureOnly' ? 'textureOnly' : (currentDrawingKind.value || proceduralSource?.type || null),
                },
            textures: getTextureAssignmentSnapshot(),
            viewerSettings: app.getViewerSettingsSnapshot?.() || {},
            camera: getCameraSnapshot(),
            exportSettings,
            shareState: currentViewShareState.value,
        });
    }

    async function activateViewerHeaderDrawingTarget({ useTitleContext = false } = {}) {
        const target = viewerHeaderTitleModel.value?.kindTarget;
        if (!target) {
            return;
        }

        const drawingKind = currentDrawingKind.value;
        const drawingSource = currentDrawingSource.value;

        if (useTitleContext && target === 'text' && drawingKind === 'text' && typeof drawingSource?.text === 'string' && drawingSource.text.trim()) {
            app.showTextPanel();
            await nextTick();
            await textInputPanelRef.value?.prepareFromHeader?.(drawingSource);
            return;
        }

        if (useTitleContext && target === 'emoji' && drawingKind === 'emoji' && typeof drawingSource?.hexcode === 'string' && drawingSource.hexcode.trim()) {
            app.showEmojiPicker();
            await nextTick();
            await emojiPickerPanelRef.value?.focusEmojiFromHeader?.(drawingSource);
            return;
        }

        switch (target) {
            case 'emoji':
                app.showEmojiPicker();
                return;
            case 'logo':
                openLogoPicker(useTitleContext ? drawingSource?.slug : '');
                return;
            case 'text':
                app.showTextPanel();
                return;
            case 'contour':
                enterContourMode();
                return;
            case 'walk':
                enterWalkMode();
                return;
            case 'drawings':
                openDrawingBrowser();
                return;
            case 'draw':
                enterDrawMode();
                return;
            case 'mobius':
                openMobiusPanel();
                return;
            case 'clock':
                openClockPanel();
                return;
            case 'sineWave':
                openSineWavePanel();
                return;
            default:
                return;
        }
    }

    async function handleViewerTitleKindActivate() {
        await activateViewerHeaderDrawingTarget({ useTitleContext: false });
    }

    async function handleViewerTitleDrawingActivate() {
        await activateViewerHeaderDrawingTarget({ useTitleContext: true });
    }

    function handleViewerTitleTextureActivate() {
        const target = viewerHeaderTitleModel.value?.textureTarget;
        if (target !== 'texture') {
            return;
        }

        openTextureBrowser();
    }

    async function copyTextToClipboard(text) {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }

        if (typeof document === 'undefined') {
            throw new Error('Clipboard API is unavailable.');
        }

        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-1000px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();

        const didCopy = document.execCommand('copy');
        document.body.removeChild(textarea);

        if (!didCopy) {
            throw new Error('Clipboard copy command failed.');
        }
    }

    function setCurrentTextureMetadata(metadata = null) {
        if (!metadata) {
            setCurrentTextureSelection(null);
            app.clearActiveTextures();
            app.clearCurrentTextureMetadata();
            return;
        }

        const textureId = metadata.id ?? null;
        if (textureId) {
            app.setActiveTextures([textureId]);
        } else {
            app.clearActiveTextures();
        }

        app.setCurrentTextureMetadata({
            id: textureId,
            name: metadata.name ?? '',
            description: metadata.description ?? '',
        });
    }

    function handleTextureCreatorNavigationStateChange(state) {
        textureCreatorNavigationState.value = state;
    }

    function applyTextureResetState({ activeTextureIds = null, clearThumbnail = false } = {}) {
        if (Array.isArray(activeTextureIds) && activeTextureIds.length > 0) {
            setCurrentTextureSelection(null);
            activeTextureAssignments.value = activeTextureIds.map((id, assignmentIndex) => ({
                id,
                source: 'unknown',
                assignmentIndex,
            }));
            app.setActiveTextures(activeTextureIds);
            app.clearCurrentTextureMetadata();
        } else {
            activeTextureAssignments.value = [];
            setCurrentTextureMetadata(null);
        }

        if (clearThumbnail) {
            app.setThumbnailUrl(null);
        }
    }

    // ─── Cinematic camera keyboard bindings ────────────────────────
    let playbackKHeld = false;

    function releasePlaybackK(event) {
        if (event.type === 'blur' || event.key.toLowerCase() === 'k') playbackKHeld = false;
    }

    function handlePlaybackKeydown(event) {
        if (!showViewerPlayback.value || viewerPlaybackDisabled.value || event.defaultPrevented
            || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false;

        const target = event.target;
        if (target?.isContentEditable || target?.closest?.('input, textarea, select, [role="dialog"], [role="slider"], [role="combobox"], [role="listbox"]')) return false;

        const key = event.key.toLowerCase();
        if (key === 'k') {
            playbackKHeld = true;
            return false;
        }

        const interactive = target?.closest?.('button, a, [role="button"], [role="menuitem"]');
        if (interactive && (key === ' ' || !interactive.closest('.viewer-playback-controls'))) return false;

        let handled = false;
        if (key === ' ' && !event.shiftKey) {
            handled = event.repeat || threeCanvasRef.value.togglePlayback();
        } else if (key === 'arrowleft' || key === 'arrowright') {
            const direction = key === 'arrowleft' ? -1 : 1;
            handled = threeCanvasRef.value.stepPlayback(direction * (event.shiftKey ? 5 : 1));
        } else if (playbackKHeld && !event.shiftKey && (key === 'j' || key === 'l')) {
            handled = threeCanvasRef.value.stepPlayback(key === 'j' ? -1 : 1);
        }
        if (handled) event.preventDefault();
        return handled;
    }

    function handleCinematicKeydown(e) {
        if (handlePlaybackKeydown(e)) return;
        // Leave modified shortcuts to the browser and toggle only once per press.
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;

        // Ignore if focus is in a text input
        const tag = e.target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || e.target?.isContentEditable) return;

        // Ignore during drawing mode
        if (app.isDrawingMode || app.isWalkMode) return;

        const cinematic = threeCanvasRef.value?.cinematicCamera;
        if (!cinematic) return;

        switch (e.key.toLowerCase()) {
            case 'c': {
                handleCinematicCapture();
                break;
            }
            case 'p': {
                handleCinematicToggle();
                break;
            }
            case 'x': {
                handleCinematicClear();
                break;
            }
            case 'o': {
                handleCameraMotionRecord();
                break;
            }
            case 'd': {
                // Toggle the active contextual debug overlay
                showTechnicalOverlay.value = !showTechnicalOverlay.value;
                break;
            }
            case 'm': {
                app.setShowTextureMetadataOverlay(!app.showTextureMetadataOverlay);
                break;
            }
        }
    }

    // ─── Cinematic camera toolbar handlers ──────────────────────
    function handleCinematicCapture() {
        ensureOrbitControlsForInteraction(
            'cinematic-authoring',
            'Head tracking switched back to OrbitControls for cinematic camera authoring.',
        );
        const cinematic = threeCanvasRef.value?.cinematicCamera;
        if (!cinematic || cinematic.isPlaying.value) return;
        threeCanvasRef.value?.cameraMotion?.stopPlayback?.();
        cinematic.captureROI();
    }

    function handleCinematicToggle() {
        ensureOrbitControlsForInteraction(
            'cinematic-playback',
            'Head tracking switched back to OrbitControls for cinematic playback.',
        );
        const cinematic = threeCanvasRef.value?.cinematicCamera;
        if (!cinematic) return;
        threeCanvasRef.value?.cameraMotion?.stopPlayback?.();
        const ribbonSeries = threeCanvasRef.value?.ribbonSeries;
        cinematic.togglePlayback(ribbonSeries);
    }

    function handleCinematicClear() {
        ensureOrbitControlsForInteraction(
            'cinematic-authoring',
            'Head tracking switched back to OrbitControls for cinematic camera authoring.',
        );
        const cinematic = threeCanvasRef.value?.cinematicCamera;
        if (!cinematic || cinematic.isPlaying.value) return;
        threeCanvasRef.value?.cameraMotion?.stopPlayback?.();
        cinematic.clearROIs();
    }

    function ensureOrbitControlsForCameraMotion() {
        if (app.viewerControlMode === 'orbit') {
            return true;
        }

        forceOrbitControls({
            reason: 'camera-motion',
            statusMessage: 'Orbit Controls restored for camera motion recording.',
        });
        return app.viewerControlMode === 'orbit';
    }

    function handleCameraMotionRecord() {
        const motion = threeCanvasRef.value?.cameraMotion;
        if (!motion) return;

        if (motion.isRecording.value) {
            motion.stopRecording();
            return;
        }

        if (threeCanvasRef.value?.cinematicCamera?.isPlaying?.value) {
            threeCanvasRef.value.cinematicCamera.stopPlayback();
        }

        if (ensureOrbitControlsForCameraMotion()) {
            // Recording needs the full canvas so the user can freely drag the
            // OrbitControls. Close the Tools panel before the capture starts;
            // the compact recording overlay below is the only UI left on top
            // of the canvas.
            app.hideToolsPanel();
            motion.startRecording();
        }
    }

    function handleCameraMotionPlayback() {
        const motion = threeCanvasRef.value?.cameraMotion;
        if (!motion) return;

        if (motion.isPlaying.value || motion.isPreviewing.value) {
            motion.stopPlayback();
            return;
        }

        if (threeCanvasRef.value?.cinematicCamera?.isPlaying?.value) {
            threeCanvasRef.value.cinematicCamera.stopPlayback();
        }

        motion.startPlayback();
    }

    function handleCameraMotionSeek(seconds) {
        threeCanvasRef.value?.cameraMotion?.seek?.(seconds);
    }

    function handleCameraMotionClear() {
        threeCanvasRef.value?.cameraMotion?.clearRecording?.();
        if (app.artworkMotionMode === 'recordedOrbit') {
            app.setArtworkMotionMode('none');
        }
    }

    onMounted(() => {
        window.addEventListener('keydown', handleCinematicKeydown);
        window.addEventListener('keyup', releasePlaybackK);
        window.addEventListener('blur', releasePlaybackK);
    });

    onUnmounted(() => {
        window.removeEventListener('keydown', handleCinematicKeydown);
        window.removeEventListener('keyup', releasePlaybackK);
        window.removeEventListener('blur', releasePlaybackK);
        if (_clockTickerId !== null) {
            clearInterval(_clockTickerId);
            _clockTickerId = null;
        }
    });

    // Watch overlay modes to control renderer visibility
    watch(() => [app.isDrawingMode, app.isWalkMode, isTextureOverviewActive.value], ([isDrawing, isWalking, isOverviewActive]) => {
        const hasPathCaptureOverlay = isDrawing || isWalking || isOverviewActive;

        // Hide/show the Three.js canvas when in drawing mode
        if (threeCanvasRef.value?.renderer) {
            threeCanvasRef.value.renderer.domElement.style.opacity = hasPathCaptureOverlay ? '0' : '1';
        }

        // Also disable orbit controls when drawing
        if (threeCanvasRef.value?.controls) {
            if (hasPathCaptureOverlay) {
                threeCanvasRef.value.controls.enabled = false;
            } else if (app.viewerControlMode === 'orbit' && !threeCanvasRef.value?.cinematicCamera?.isPlaying?.value) {
                threeCanvasRef.value.controls.enabled = true;
            }
        }
    });

    // The texture overview and sampling explainer both cover the scene completely.
    watch(() => isTextureOverviewActive.value || app.howItWorksPanelVisible, (active) => {
        if (!threeCanvasRef.value) {
            return;
        }

        if (active) {
            threeCanvasRef.value.pauseRenderLoop?.();
            return;
        }

        threeCanvasRef.value.resumeRenderLoop?.();
    });

    watch(
        () => [realtime.isCameraActive.value, realtime.isCapturing.value],
        ([isCameraActive, isCapturing]) => {
            if ((isCameraActive || isCapturing) && app.viewerControlMode === 'headTracking') {
                ensureOrbitControlsForInteraction(
                    'realtime-capture',
                    'Head tracking switched back to OrbitControls because realtime webcam capture owns the camera.',
                );
            }
        }
    );

    watch(
        () => threeCanvasRef.value?.cinematicCamera?.isPlaying?.value ?? false,
        (isPlaying) => {
            if (isPlaying && app.viewerControlMode === 'headTracking') {
                ensureOrbitControlsForInteraction(
                    'cinematic-playback',
                    'Head tracking switched back to OrbitControls for cinematic playback.',
                );
            }
        }
    );

    // Watch thumbnail URL changes (used by texture browser UI, not for scene background)
    // Scene background is set directly by useThreeSetup after each texture load

    // Initialize when Three.js canvas is ready
    async function handleThreeInitialized(context) {
        isReady.value = false;
        console.log('[RibbonView] Three.js initialized with context:', context);
        console.log('[RibbonView] tileManager:', context.tileManager);
        console.log('[RibbonView] scene:', context.scene);

        const textureEntries = context.textureEntries || [];
        const presetId = requestedPresetId.value;
        if (presetId && await loadScenePreset(presetId, textureEntries)) {
            isReady.value = true;
            return;
        }

        await withTextureLoading('Loading...', async () => {
            const restoredTextures = textureEntries.length > 0 && await threeCanvasRef.value.restoreTextureEntries(textureEntries, handleTextureLoadProgress);
            if (!threeCanvasRef.value.tileManager) {
                await threeCanvasRef.value.loadDefaultTexture();
            }
            if (app.backgroundImageError) toast.add({ severity: 'warn', summary: 'Background image unavailable', detail: app.backgroundImageError, life: 6000 });
            currentPresetId.value = null;

            // Initialize default ribbon
            const initializedFromQueryEmoji = await initializeEmojiRibbonFromQuery();
            const initializedFromQueryText = initializedFromQueryEmoji
                ? false
                : await initializeTextRibbonFromQuery();

            if (!initializedFromQueryEmoji && !initializedFromQueryText) {
                await initializeDefaultRibbon();
            }

            if (!restoredTextures) {
                applyTextureResetState({ clearThumbnail: true });
                syncCurrentTextureMetadataFromTextureSet(threeCanvasRef.value.tileManager?.currentTextureSet ?? null);
                const requestedTextureId = getRequestedCloudTextureId();
                if (requestedTextureId) await loadTextureFromRoute(requestedTextureId);
            }

            isReady.value = true;
        });
    }

    watch(requestedPresetId, (id) => {
        if (isReady.value && id && id !== currentPresetId.value) void loadScenePreset(id);
    });

    // Initialize ribbon with default SVG
    async function initializeDefaultRibbon() {
        if (!threeCanvasRef.value) {
            console.warn('[RibbonView] threeCanvasRef not available');
            return;
        }

        console.log('[RibbonView] initializeDefaultRibbon - threeCanvasRef:', threeCanvasRef.value);
        console.log('[RibbonView] isInitialized:', threeCanvasRef.value.isInitialized);

        try {
            // Load default SVG path (spiral.svg exists in public folder)
            setTextureLoadingDisplay('Loading...', '');
            console.log('[RibbonView] Fetching /spiral.svg...');
            const response = await fetch('/spiral.svg');
            if (!response.ok) {
                console.warn('[RibbonView] Could not load default SVG:', response.status);
                return;
            }
            const svgContent = await response.text();
            console.log('[RibbonView] SVG loaded, length:', svgContent.length);

            const paths = parseSvgContentDynamicResolution(svgContent, {}, 5, 0);
            console.log('[RibbonView] Parsed paths:', paths.length, paths);

            if (paths.length > 0) {
                const normalizedPaths = normalizePointsMultiPath(paths);
                console.log('[RibbonView] Normalized paths:', normalizedPaths.length);
                console.log('[RibbonView] First path sample:', normalizedPaths[0]?.slice(0, 3));

                await applyDrawingPathsToViewer(normalizedPaths, {
                    kind: 'svg',
                    source: { fileName: 'spiral.svg', svgNodes: parseSvgNodes(svgContent, paths), svgSmoothNodesEnabled: false },
                    title: getDrawingHeaderTitle({
                        kind: 'svg',
                        source: {
                            fileName: 'spiral.svg',
                        },
                    }),
                    shareState: buildCurrentViewShareState({ useDefaultShape: true }),
                });
                console.log('[RibbonView] Default ribbon created with', paths.length, 'paths');
            } else {
                console.warn('[RibbonView] No paths extracted from SVG');
            }
        } catch (error) {
            logRibbonViewFailure('[RibbonView] Failed to load default ribbon:', error);
        }
    }

    async function initializeEmojiRibbonFromQuery() {
        if (!threeCanvasRef.value) {
            return false;
        }

        const emojiHexcode = normalizeEmojiHexcode(getQueryStringValue(route.query.emoji));
        if (!emojiHexcode) {
            return false;
        }

        setTextureLoadingDisplay('Loading...', '');

        try {
            await loadEmojiData();

            if (!isEmojiDataLoaded.value) {
                return false;
            }

            const emojiEntry = findEmojiEntryByHexcode(emojiHexcode);
            if (!emojiEntry) {
                console.warn('[RibbonView] Emoji query parameter did not match a local emoji:', emojiHexcode);
                const fallbackEmojiEntry = findEmojiEntryByHexcode(INVALID_QUERY_EMOJI_FALLBACK_HEXCODE);
                if (!fallbackEmojiEntry) {
                    return false;
                }

                const fallbackPoints = await selectEmoji(INVALID_QUERY_EMOJI_FALLBACK_HEXCODE);
                if (!Array.isArray(fallbackPoints) || fallbackPoints.length === 0) {
                    return false;
                }

                await applyDrawingPathsToViewer(fallbackPoints, {
                    kind: 'emoji',
                    title: getDrawingHeaderTitle({
                        kind: 'emoji',
                        source: {
                            hexcode: INVALID_QUERY_EMOJI_FALLBACK_HEXCODE,
                            label: fallbackEmojiEntry?.n || '',
                        },
                    }),
                    source: {
                        hexcode: INVALID_QUERY_EMOJI_FALLBACK_HEXCODE,
                        label: fallbackEmojiEntry?.n || '',
                    },
                    shareState: buildCurrentViewShareState({
                        kind: 'emoji',
                        source: {
                            hexcode: INVALID_QUERY_EMOJI_FALLBACK_HEXCODE,
                        },
                    }),
                });
                console.log('[RibbonView] Fallback warning emoji created for invalid emoji query parameter:', emojiHexcode);
                return true;
            }

            const points = await selectEmoji(emojiHexcode);
            if (!Array.isArray(points) || points.length === 0) {
                return false;
            }

            await applyDrawingPathsToViewer(points, {
                kind: 'emoji',
                title: getDrawingHeaderTitle({
                    kind: 'emoji',
                    source: {
                        hexcode: emojiHexcode,
                        label: emojiEntry?.n || '',
                    },
                }),
                source: {
                    hexcode: emojiHexcode,
                    label: emojiEntry?.n || '',
                },
                shareState: buildCurrentViewShareState({
                    kind: 'emoji',
                    source: {
                        hexcode: emojiHexcode,
                    },
                }),
            });
            console.log('[RibbonView] Emoji ribbon created from query parameter:', emojiHexcode);
            return true;
        } catch (error) {
            logRibbonViewFailure('[RibbonView] Failed to render emoji from query parameter:', error);
            return false;
        }
    }

    async function initializeTextRibbonFromQuery() {
        if (!threeCanvasRef.value) {
            return false;
        }

        const sourceText = getQueryStringValue(route.query.text);
        if (!sourceText.trim()) {
            return false;
        }

        setTextureLoadingDisplay('Rendering text...', '');

        try {
            const textRenderer = await ensureTextToSvg();
            const multiline = sourceText.includes('\n');
            const lineHeight = 1.1;
            const selectedFontId = textRenderer.selectedFont.value;
            const paths = await textRenderer.textToPoints(sourceText, {
                font: selectedFontId,
                multiline,
                lineHeight,
            });

            if (!paths.length) {
                return false;
            }

            await applyDrawingPathsToViewer(paths, {
                kind: 'text',
                title: getDrawingHeaderTitle({
                    kind: 'text',
                    source: {
                        text: sourceText,
                    },
                }),
                source: {
                    text: sourceText,
                    font: selectedFontId,
                    multiline,
                    lineHeight,
                },
                shareState: buildCurrentViewShareState({
                    kind: 'text',
                    source: {
                        text: sourceText,
                    },
                }),
            });
            console.log('[RibbonView] Text ribbon created from query parameter');
            return true;
        } catch (error) {
            logRibbonViewFailure('[RibbonView] Failed to render text from query parameter:', error);
            return false;
        }
    }

    // Load texture from route parameter
    async function loadTextureFromRoute(textureId) {
        if (!threeCanvasRef.value || !textureId) {
            return false;
        }

        setTextureLoadingDisplay('Loading...', '');
        console.log('[RibbonView] Loading texture:', textureId);
        return await performCloudTextureLoad({ id: textureId });
    }

    // Drawing mode handlers
    function enterDrawMode() {
        ensureOrbitControlsForInteraction(
            'draw-capture',
            'Head tracking switched back to OrbitControls for draw capture.',
        );
        app.setDrawingMode(true);
    }

    function enterWalkMode() {
        ensureOrbitControlsForInteraction(
            'walk-capture',
            'Head tracking switched back to OrbitControls for walk capture.',
        );
        app.setWalkMode(true);
    }

    function enterContourMode() {
        ensureOrbitControlsForInteraction(
            'contour-capture',
            'Head tracking switched back to OrbitControls for contour capture.',
        );
        app.showContourPanel();
    }

    function getSavedDrawingName(kind, source = null) {
        const fallbackName = createDefaultDrawingName(kind);

        if (!source || typeof source !== 'object') {
            return fallbackName;
        }

        if (kind === 'text') {
            const text = typeof source.text === 'string'
                ? source.text.trim().replace(/\s+/g, ' ')
                : '';

            if (text) {
                return text.slice(0, 48);
            }
        }

        if (kind === 'emoji') {
            const label = typeof source.label === 'string' ? source.label.trim() : '';
            if (label) {
                return `Emoji: ${label}`;
            }

            const hexcode = typeof source.hexcode === 'string' ? source.hexcode.trim() : '';
            if (hexcode) {
                return `Emoji ${hexcode}`;
            }
        }

        if (kind === 'svg') {
            const fileName = typeof source.fileName === 'string'
                ? source.fileName.trim().replace(/\.svg$/i, '')
                : '';

            if (fileName) {
                return fileName;
            }
        }

        if (kind === 'logo') {
            return normalizeDrawingTitleValue(source.label) || fallbackName;
        }

        if (kind === 'walk') {
            const pointCount = Number(source.pointCount);
            if (Number.isFinite(pointCount) && pointCount > 0) {
                return `Walk ${pointCount} pts`;
            }
        }

        if (kind === 'gesture') {
            const strokeCount = Number(source.strokeCount);
            if (Number.isFinite(strokeCount) && strokeCount > 1) {
                return `Gesture ${strokeCount} strokes`;
            }
        }

        if (kind === 'contour') {
            const pathCount = Number(source.pathCount);
            if (Number.isFinite(pathCount) && pathCount > 0) {
                return `Contour ${pathCount} path${pathCount === 1 ? '' : 's'}`;
            }
        }

        return fallbackName;
    }

    async function applyDrawingPathsToViewer(paths, { kind = null, title = null, source = null, shareState = { kind: 'unshareable' } } = {}) {
        if (!threeCanvasRef.value || !Array.isArray(paths) || paths.length === 0) {
            return false;
        }
        currentSmoothingDrawingId.value = null;

        if (paths.length === 1) {
            await threeCanvasRef.value.createRibbon(paths[0], { source });
            setCurrentDrawingHeader({ kind, title, source });
            setCurrentViewShareState(shareState);
            return true;
        }

        await threeCanvasRef.value.createRibbonSeries(paths, { source });
        setCurrentDrawingHeader({ kind, title, source });
        setCurrentViewShareState(shareState);
        return true;
    }

    function buildDrawingDraft({ kind, paths, source = null, description = '' } = {}) {
        return createDrawingDocument({
            kind,
            name: getSavedDrawingName(kind, source),
            description,
            paths,
            source,
            storageProvider: 'local',
        });
    }

    async function autosaveDrawingLocally(drawingDraft, { cachedFrom = null } = {}) {
        if (!drawingDraft?.paths?.length) {
            return null;
        }

        try {
            const revision = drawingHeaderRevision;
            const savedDrawing = await saveLocalDrawing({
                ...drawingDraft,
                storageProvider: 'local',
                cachedFrom,
            });
            if (revision === drawingHeaderRevision && !app.proceduralPathMode) {
                currentSmoothingDrawingId.value = savedDrawing.id;
                if ((savedDrawing.source?.svgSmoothNodesEnabled === true) !== app.svgSmoothNodesEnabled
                    || (savedDrawing.source?.pathSmoothingAmount ?? 1) !== app.pathSmoothingAmount) {
                    const source = { ...currentDrawingSource.value, svgSmoothNodesEnabled: app.svgSmoothNodesEnabled, pathSmoothingAmount: app.pathSmoothingAmount };
                    currentDrawingSource.value = source;
                    saveDrawingSmoothingMode(savedDrawing.id, source);
                }
            }

            console.log('[RibbonView] Saved drawing locally:', savedDrawing.id, savedDrawing.name);
            return savedDrawing;
        } catch (error) {
            console.error('[RibbonView] Failed to autosave drawing locally:', error);
            return null;
        }
    }

    async function createDrawingAndAutosave({ kind, paths, source = null, description = '' } = {}) {
        const drawingDraft = buildDrawingDraft({ kind, paths, source, description });
        const applied = await applyDrawingPathsToViewer(paths, {
            kind,
            title: getDrawingHeaderTitle({
                kind,
                name: drawingDraft.name,
                source,
            }),
            source,
            shareState: buildCurrentViewShareState({
                kind,
                source,
            }),
        });
        if (!applied) {
            return null;
        }

        return autosaveDrawingLocally(drawingDraft);
    }

    function unpackGeneratedDrawingPayload(payload) {
        if (Array.isArray(payload)) {
            return {
                paths: payload,
                source: null,
            };
        }

        if (Array.isArray(payload?.points)) {
            return {
                paths: payload.points,
                source: payload.source ?? null,
            };
        }

        return {
            paths: [],
            source: null,
        };
    }

    async function handleCapturedPathComplete(strokesData, { flipY = true, mode = 'draw' } = {}) {
        const controlPaths = strokesData?.controlPaths;
        strokesData = strokesData?.points ?? strokesData;
        if (!threeCanvasRef.value || !strokesData || strokesData.length === 0) return;

        if (mode === 'walk') {
            app.setWalkMode(false);
        } else {
            app.setDrawingMode(false);
        }

        if (threeCanvasRef.value.resetCamera) {
            threeCanvasRef.value.resetCamera();
        }

        const isMultiStroke = Array.isArray(strokesData) && strokesData.length > 0 && Array.isArray(strokesData[0]);

        console.log('[RibbonView] handleCapturedPathComplete', {
            mode,
            isMultiStroke,
            strokeCount: isMultiStroke ? strokesData.length : 1
        });

        const strokes = isMultiStroke ? strokesData : [strokesData];
        const rawPathsPoints = strokes.map(stroke =>
            stroke.map(p => new THREE.Vector3(p.x, flipY ? -p.y : p.y, 0))
        ).filter(points => points.length >= 2);

        if (rawPathsPoints.length > 0) {
            const normalizedPaths = normalizePointsMultiPath(rawPathsPoints);
            const captureControlPaths = controlPaths?.length
                ? normalizePointsMultiPath(controlPaths.map(path => path.points.map(p => new THREE.Vector3(p.x, flipY ? -p.y : p.y, 0))), 8, rawPathsPoints)
                    .map((points, index) => ({ points, passthrough: controlPaths[index].passthrough }))
                : undefined;
            await createDrawingAndAutosave({
                kind: mode === 'walk' ? 'walk' : 'gesture',
                paths: normalizedPaths,
                source: {
                    mode,
                    strokeCount: strokes.length,
                    pointCount: normalizedPaths.reduce((total, path) => total + path.length, 0),
                    ...(captureControlPaths ? { captureControlPaths } : {}),
                },
            });
        }
    }

    async function handleDrawingComplete(strokesData) {
        await handleCapturedPathComplete(strokesData, {
            flipY: true,
            mode: 'draw'
        });
    }

    async function handleWalkComplete(strokesData) {
        await handleCapturedPathComplete(strokesData, {
            flipY: false,
            mode: 'walk'
        });
    }

    const showFinishCapture = computed(() => (
        !app.isFullscreen
        && !textureCreatorVisible.value
        && !threeCanvasRef.value?.cameraMotion?.isRecording?.value
        && (app.isWalkMode ? app.hasActiveWalkPath : app.isDrawingMode && app.hasActiveStrokes)
    ));

    async function finishDrawing() {
        if (drawCanvasRef.value) {
            const strokes = drawCanvasRef.value.finalizeDrawing();
            await handleDrawingComplete(strokes);
        }
    }

    async function finishWalk() {
        if (walkCanvasRef.value) {
            const strokes = walkCanvasRef.value.finalizeWalk();
            await handleWalkComplete(strokes);
        }
    }

    // Flow toggle (cycles through: off -> forward -> backward -> off)
    function toggleFlow() {
        app.cycleFlowState();
    }

    // Text to SVG handler
    async function handleTextGenerate(payload) {
        const { paths, source } = unpackGeneratedDrawingPayload(payload);
        if (!threeCanvasRef.value || paths.length === 0) return;

        await createDrawingAndAutosave({
            kind: 'text',
            paths,
            source,
        });
    }

    function openLogoPicker(search = '') {
        logoPickerSearch.value = typeof search === 'string' ? search : '';
        app.showLogoPicker();
    }

    async function handlePickedDrawing(kind, payload) {
        const { paths, source } = unpackGeneratedDrawingPayload(payload);
        if (!threeCanvasRef.value || paths.length === 0) return;

        await createDrawingAndAutosave({
            kind,
            paths,
            source,
        });
    }

    // Contour handler
    async function handleContourGenerate(payload) {
        const { paths, source } = unpackGeneratedDrawingPayload(payload);
        if (!threeCanvasRef.value || paths.length === 0) return;

        app.hideContourPanel();

        // inferContours returns plain {x, y} objects; convert to THREE.Vector3
        // so buildFromMultiplePaths can call p.clone() on each point.
        const vector3Paths = paths
            .map(path => path.map(p => new THREE.Vector3(p.x, p.y, 0)))
            .filter(path => path.length >= 2);

        if (vector3Paths.length === 0) return;

        // Match other drawing modalities by fitting the extracted contour bounds
        // to a consistent drawing size, so subjects do not appear tiny when the
        // source image contains large empty margins.
        const normalizedPaths = normalizePointsMultiPath(vector3Paths);

        await createDrawingAndAutosave({
            kind: 'contour',
            paths: normalizedPaths,
            source,
        });
    }

    function getProceduralSettingsForType(type = app.proceduralSourceType) {
        if (type === 'mobius') return app.mobiusSettings;
        return type === 'clock'
            ? app.clockSettings
            : app.sineWaveSettings;
    }

    async function handleCreateProceduralSource(source = {}, options = {}) {
        if (!threeCanvasRef.value?.createProceduralRibbon) {
            return;
        }

        const type = source.type || app.proceduralSourceType || app.proceduralPathMode || 'sineWave';
        const settings = source.settings || getProceduralSettingsForType(type);

        ensureOrbitControlsForInteraction(
            'procedural-source',
            'Head tracking switched back to OrbitControls for procedural source creation.',
        );

        await threeCanvasRef.value.createProceduralRibbon({
            type,
            settings,
        });
        setCurrentDrawingHeader({ kind: type });
        setCurrentViewShareState({ kind: 'unshareable' });
        applyTextureResetState({ clearThumbnail: true });

        if (options.resetCamera !== false && threeCanvasRef.value.resetCamera) {
            threeCanvasRef.value.resetCamera();
        }
    }

    function normalizeProceduralSourceRequest(type) {
        return normalizeProceduralSourceType(type);
    }

    function showProceduralSourcePanel(type) {
        if (type === 'mobius') {
            app.showMobiusPanel();
            return;
        }
        if (type === 'clock') {
            app.hideSineWavePanel();
            app.showClockPanel();
            return;
        }

        app.hideClockPanel();
        app.showSineWavePanel();
    }

    async function openProceduralPanel(requestedType = null) {
        const type = normalizeProceduralSourceRequest(
            requestedType || app.proceduralSourceType || app.proceduralPathMode || 'sineWave'
        );

        app.setProceduralSourceType(type);
        showProceduralSourcePanel(type);

        if (app.proceduralPathMode !== type) {
            await handleCreateProceduralSource({
                type,
                settings: getProceduralSettingsForType(type),
            });
        }
    }

    async function openSineWavePanel() {
        await openProceduralPanel('sineWave');
    }

    async function openMobiusPanel() {
        await openProceduralPanel('mobius');
    }

    async function saveMobiusDrawing(source) {
        const frame = getProceduralSourceFrame({ type: 'mobius', settings: source.settings });
        const saved = await autosaveDrawingLocally(buildDrawingDraft({
            kind: 'mobius',
            paths: frame.paths,
            source: { type: 'mobius', settings: frame.settings },
        }));
        toast.add({
            severity: saved ? 'success' : 'error',
            summary: saved ? 'Drawing saved' : 'Drawing could not be saved',
            detail: saved ? 'Möbius parameters saved to your local drawing library.' : 'Please try saving again.',
            life: 3500,
        });
    }

    async function openClockPanel() {
        await openProceduralPanel('clock');
    }

    async function handleProceduralSettingsChange(source) {
        if (!threeCanvasRef.value?.updateProceduralRibbonSettings) {
            return;
        }

        ensureOrbitControlsForInteraction(
            'procedural-source',
            'Head tracking switched back to OrbitControls for procedural source editing.',
        );

        await threeCanvasRef.value.updateProceduralRibbonSettings(source);
        setCurrentDrawingHeader({ kind: app.proceduralPathMode });
        setCurrentViewShareState({ kind: 'unshareable' });
        applyTextureResetState({ clearThumbnail: true });
    }

    // File import handler
    function openFileImport() {
        fileInputRef.value?.click();
    }

    async function handleTextureVideoImport(event) {
        const file = event.target.files?.[0];
        const compactReturnPath = textureVideoPickerReturnPath;
        textureVideoPickerReturnPath = null;
        event.target.value = '';

        if (!isVideoFile(file)) {
            return;
        }

        await openCreateTextureFileMode({ file, compactReturnPath });
    }

    async function handleFileImport(event) {
        const file = event.target.files?.[0];
        if (!file) return;

        const fileName = file.name.toLowerCase();

        if (fileName.endsWith('.svg')) {
            // Handle SVG import
            const reader = new FileReader();
            reader.onload = async (e) => {
                const svgContent = e.target.result;
                const paths = parseSvgContentDynamicResolution(svgContent, {}, 5, 0);
                if (paths.length > 0) {
                    const splitPaths = splitAllPathsAtCusps3D(paths);
                    const normalizedPaths = normalizePointsMultiPath(splitPaths);
                    await createDrawingAndAutosave({
                        kind: 'svg',
                        paths: normalizedPaths,
                        source: {
                            fileName: file.name,
                            svgNodes: parseSvgNodes(svgContent, paths),
                            svgSmoothNodesEnabled: false,
                        },
                    });
                }
            };
            reader.readAsText(file);
        } else if (fileName.endsWith('.zip')) {
            // Handle ZIP texture pack
            await threeCanvasRef.value?.loadTextures(file);
            applyTextureResetState();
        }

        // Reset file input
        event.target.value = '';
    }

    function resolveImageExportLogoSettings(settings = {}) {
        return {
            logoOverlayEnabled: settings.logoOverlayEnabled ?? app.exportLogoOverlayEnabled,
            logoOverlayCorner: settings.logoOverlayCorner ?? app.exportLogoOverlayCorner,
        };
    }

    // Image export handler
    async function handleExportImage() {
        ensureOrbitControlsForInteraction(
            'scene-export',
            'Head tracking switched back to OrbitControls for export.',
        );

        showExportDialog.value = false;

        const filename = createTimestampedExportFilename('png');
        const logoSettings = resolveImageExportLogoSettings();

        const preview = await threeCanvasRef.value?.captureImagePreviewWithSettings?.({
            format: 'png',
            ...logoSettings,
        });
        if (!preview?.dataURL) {
            await threeCanvasRef.value?.exportImageWithSettings?.({
                format: 'png',
                filename,
                ...logoSettings,
            });
            return;
        }

        exportImagePreview.value = {
            filename,
            dataURL: preview.dataURL,
            width: preview.width,
            height: preview.height,
        };
        showExportImageDialog.value = true;
    }

    async function handleDownloadExportImage(settings = {}) {
        const { format, filename } = buildExportImageFilename(settings);
        const logoSettings = resolveImageExportLogoSettings(settings);

        if (threeCanvasRef.value?.exportImageWithSettings) {
            const didStartDownload = await threeCanvasRef.value.exportImageWithSettings({
                width: settings.width,
                height: settings.height,
                format,
                quality: settings.quality,
                ...logoSettings,
                filename,
            });

            if (!didStartDownload) {
                toast.add({
                    severity: 'error',
                    summary: 'Download Failed',
                    detail: 'Unable to generate image for download.',
                    life: 3600,
                });
                return;
            }

            toast.add({
                severity: 'success',
                summary: 'Download Started',
                detail: 'Image has been saved to your device Downloads folder.',
                life: 3200,
            });
            return;
        }

        if (!exportImagePreview.value?.dataURL) {
            return;
        }

        const link = document.createElement('a');
        link.download = filename;
        link.href = exportImagePreview.value.dataURL;
        link.click();

        toast.add({
            severity: 'success',
            summary: 'Download Started',
            detail: 'Image has been saved to your device Downloads folder.',
            life: 3200,
        });
    }

    const isMobileDevice = computed(() => {
        if (typeof navigator === 'undefined') return false;
        if (typeof navigator.userAgentData?.mobile === 'boolean') {
            return navigator.userAgentData.mobile;
        }

        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    });

    const canImageShare = computed(() => {
        if (!isMobileDevice.value || typeof navigator === 'undefined') {
            return false;
        }

        return typeof navigator.share === 'function';
    });

    function getVideoMimeType(format) {
        return format === 'webm' ? 'video/webm' : 'video/mp4';
    }

    function createTimestampedExportFilename(extension) {
        const normalizedExtension = extension === 'jpeg' ? 'jpg' : extension;
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        return `rivvon-${timestamp}.${normalizedExtension}`;
    }

    function getNormalizedImageExportFormat(settings = {}) {
        const format = settings.format === 'jpeg' || settings.format === 'webp' ? settings.format : 'png';
        const extension = format === 'jpeg' ? 'jpg' : format;

        return {
            format,
            extension,
        };
    }

    function buildExportImageFilename(settings = {}) {
        const { format, extension } = getNormalizedImageExportFormat(settings);
        const baseName = (exportImagePreview.value.filename || 'rivvon-export.png').replace(/\.[^.]+$/, '');

        return {
            format,
            filename: `${baseName}.${extension}`,
        };
    }

    function downloadBlob(blob, filename) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = filename;
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    function getImageMimeType(format) {
        if (format === 'jpeg') return 'image/jpeg';
        if (format === 'webp') return 'image/webp';
        return 'image/png';
    }

    async function dataUrlToBlob(dataUrl) {
        const response = await fetch(dataUrl);
        return response.blob();
    }

    async function handleShareExportImage(settings = {}) {
        if (!canImageShare.value) {
            toast.add({
                severity: 'warn',
                summary: 'Share Not Available',
                detail: 'Native sharing is only available on supported mobile browsers.',
                life: 3200,
            });
            return;
        }

        const { format, filename } = buildExportImageFilename(settings);
        const logoSettings = resolveImageExportLogoSettings(settings);

        try {
            let blob = null;

            if (threeCanvasRef.value?.captureImageBlobWithSettings) {
                const capture = await threeCanvasRef.value.captureImageBlobWithSettings({
                    width: settings.width,
                    height: settings.height,
                    format,
                    quality: settings.quality,
                    ...logoSettings,
                });

                blob = capture?.blob ?? null;
            }

            if (!blob && exportImagePreview.value?.dataURL) {
                blob = await dataUrlToBlob(exportImagePreview.value.dataURL);
            }

            if (!blob) {
                toast.add({
                    severity: 'error',
                    summary: 'Share Failed',
                    detail: 'Unable to prepare image for sharing.',
                    life: 3600,
                });
                return;
            }

            const mimeType = blob.type || getImageMimeType(format);
            const file = new File([blob], filename, { type: mimeType });
            const shareData = { files: [file], title: filename };

            if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
                toast.add({
                    severity: 'warn',
                    summary: 'Share Not Supported',
                    detail: 'This browser cannot share image files directly. Use Download instead.',
                    life: 3600,
                });
                return;
            }

            await navigator.share(shareData);
            toast.add({
                severity: 'success',
                summary: 'Shared',
                detail: 'Image shared successfully.',
                life: 2400,
            });
        } catch (error) {
            if (error?.name === 'AbortError') {
                return;
            }

            console.error('Image share failed:', error);
            toast.add({
                severity: 'error',
                summary: 'Share Failed',
                detail: 'Could not open the native share sheet on this device.',
                life: 3600,
            });
        }
    }

    function resetEncodedVideoExport() {
        encodedVideoExport.value = {
            blob: null,
            thumbnailBlob: null,
            filename: '',
            format: '',
            mimeType: '',
            size: 0,
            settings: null,
            sourceDrawingPayload: null,
            renderSnapshot: null,
            colourReport: null,
        };
        videoExportStatus.value = '';
        activeVideoEncoder.value = null;
        resetVideoPublishState();
        resetVideoDriveState();
    }

    function clearVideoExportDialogState({
        clearInitialSettings = false,
        clearSourceContext = false,
    } = {}) {
        resetEncodedVideoExport();
        videoPreflight.value = null;
        videoPreflightRevision++;

        if (clearInitialSettings) {
            exportDialogInitialSettings.value = null;
        }

        if (clearSourceContext) {
            exportSourceContext.value = null;
        }
    }

    async function handleVideoExportSettingsChange(settings) {
        rememberedVideoExportSettings.value = settings;
        videoPreflight.value = null;
        videoPreflightRevision++;
        if (isPreflightingVideo.value) exportAbortController.value?.abort();
        await refreshVideoExportInfo();

        if (
            exportAbortController.value
            || videoPublishState.value.isPublishing
            || videoDriveState.value.isSaving
            || !encodedVideoExport.value?.blob
        ) {
            return;
        }

        clearVideoExportDialogState();
    }

    function handleDownloadEncodedVideo() {
        const exportRecord = encodedVideoExport.value;
        if (!exportRecord?.blob) {
            toast.add({
                severity: 'warn',
                summary: 'Video Not Ready',
                detail: 'Encode the video before downloading it.',
                life: 3200,
            });
            return;
        }

        downloadBlob(exportRecord.blob, exportRecord.filename || 'rivvon-export.mp4');
        toast.add({
            severity: 'success',
            summary: 'Download Started',
            detail: 'Video has been saved to your device Downloads folder.',
            life: 3200,
        });
    }

    async function handleShareEncodedVideo() {
        if (!canImageShare.value) {
            toast.add({
                severity: 'warn',
                summary: 'Share Not Available',
                detail: 'Native sharing is only available on supported mobile browsers.',
                life: 3200,
            });
            return;
        }

        const exportRecord = encodedVideoExport.value;
        if (!exportRecord?.blob) {
            toast.add({
                severity: 'warn',
                summary: 'Video Not Ready',
                detail: 'Encode the video before sharing it.',
                life: 3200,
            });
            return;
        }

        try {
            const mimeType = exportRecord.mimeType || getVideoMimeType(exportRecord.format);
            const file = new File([exportRecord.blob], exportRecord.filename || 'rivvon-export.mp4', { type: mimeType });
            const shareData = { files: [file], title: exportRecord.filename || 'rivvon-export.mp4' };

            if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
                toast.add({
                    severity: 'warn',
                    summary: 'Share Not Supported',
                    detail: 'This browser cannot share video files directly. Use Download instead.',
                    life: 3600,
                });
                return;
            }

            await navigator.share(shareData);
            toast.add({
                severity: 'success',
                summary: 'Shared',
                detail: 'Video shared successfully.',
                life: 2400,
            });
        } catch (error) {
            if (error?.name === 'AbortError') {
                return;
            }

            console.error('Video share failed:', error);
            toast.add({
                severity: 'error',
                summary: 'Share Failed',
                detail: 'Could not open the native share sheet on this device.',
                life: 3600,
            });
        }
    }

    function resetVideoPublishState() {
        showVideoPublishDialog.value = false;
        videoPublishState.value = {
            isPublishing: false,
            status: '',
            progress: 0,
            videoId: '',
            error: '',
        };
    }

    function openVideoPublicationDialog() {
        if (!encodedVideoExport.value?.blob || !isAuthenticated.value || !isAdmin.value
            || videoPublishState.value.isPublishing || videoDriveState.value.isSaving) return;
        resetVideoPublishState();
        showVideoPublishDialog.value = true;
    }

    function closeVideoPublicationDialog() {
        if (!videoPublishState.value.isPublishing) showVideoPublishDialog.value = false;
    }

    function cancelVideoPublicationDialog() {
        if (videoPublishState.value.isPublishing) handleCancelVideoPublish();
        else closeVideoPublicationDialog();
    }

    async function handlePublishEncodedVideo({ name, description = '', isPublic = true } = {}) {
        const exportRecord = encodedVideoExport.value;
        if (!exportRecord?.blob || videoPublishState.value.isPublishing || videoDriveState.value.isSaving) {
            return;
        }
        if (!isAuthenticated.value || !isAdmin.value) {
            toast.add({
                severity: 'warn',
                summary: 'Publishing unavailable',
                detail: 'Gallery publishing is currently limited to signed-in administrators.',
                life: 4000,
            });
            return;
        }

        const controller = new AbortController();
        videoPublishAbortController.value = controller;
        videoPublishState.value.error = '';
        videoPublishState.value.progress = 0;
        videoPublishState.value.isPublishing = true;
        videoPublishState.value.status = 'Preparing gallery publication…';
        try {
            const publication = await videoDrafts.publishDraft(exportRecord.id, {
                name: name?.trim() || exportRecord.filename.replace(/\.[^.]+$/, ''),
                description,
                isPublic,
                userProfile: user.value ? {
                    name: user.value.name,
                    email: user.value.email,
                    picture: user.value.picture,
                } : null,
                signal: controller.signal,
                onProgress: (progress) => {
                    videoPublishState.value.progress = progress;
                    videoPublishState.value.status = `Uploading video… ${Math.round(progress * 100)}%`;
                },
                onStatus: (status) => {
                    videoPublishState.value.status = status;
                },
            });

            videoPublishState.value = {
                isPublishing: false,
                status: 'Published to the video gallery.',
                progress: 1,
                videoId: publication.videoId,
                error: '',
            };
            showVideoPublishDialog.value = false;
            toast.add({
                severity: 'success',
                summary: 'Video published',
                detail: isPublic ? 'The video is now available in the public gallery.' : 'The private video is available in My Videos.',
                life: 5000,
            });
        } catch (error) {
            const cancelled = error?.name === 'AbortError';
            videoPublishState.value = {
                isPublishing: false,
                status: cancelled ? 'Upload cancelled.' : '',
                progress: 0,
                videoId: '',
                error: cancelled ? '' : (error?.message || 'Gallery publication failed'),
            };
            if (!cancelled) {
                toast.add({
                    severity: 'error',
                    summary: 'Publish failed',
                    detail: videoPublishState.value.error,
                    life: 5000,
                });
            }
        } finally {
            videoPublishAbortController.value = null;
        }
    }

    function handleCancelVideoPublish() {
        videoPublishAbortController.value?.abort();
    }

    function handleOpenPublishedVideo() {
        if (videoPublishState.value.videoId) {
            router.push({ name: 'video-player', params: { videoId: videoPublishState.value.videoId } });
        }
    }

    function resetVideoDriveState() {
        videoDriveState.value = {
            isSaving: false,
            status: '',
            progress: 0,
            fileId: '',
            folderId: '',
            error: '',
        };
    }

    async function handleSaveEncodedVideoToDrive() {
        const exportRecord = encodedVideoExport.value;
        if (!exportRecord?.blob || videoDriveState.value.isSaving || videoPublishState.value.isPublishing) {
            return;
        }
        if (!isAuthenticated.value) {
            toast.add({ severity: 'warn', summary: 'Sign in required', detail: 'Sign in before saving to Google Drive.', life: 3600 });
            return;
        }

        const controller = new AbortController();
        videoDriveAbortController.value = controller;
        resetVideoDriveState();
        videoDriveState.value.isSaving = true;
        videoDriveState.value.status = 'Preparing Google Drive folder…';

        try {
            const rootFolderId = await ensureRivvonFolder();
            const baseName = exportRecord.filename.replace(/\.[^.]+$/, '');
            const date = new Date().toISOString().slice(0, 10);
            const folderId = await createDriveAssetFolder(rootFolderId, `${baseName} (${date})`);
            videoDriveState.value.folderId = folderId;
            videoDriveState.value.status = 'Uploading video to Google Drive…';

            const driveFile = await uploadDriveFile(folderId, exportRecord.filename, exportRecord.blob, {
                contentType: exportRecord.mimeType,
                makePublic: false,
                signal: controller.signal,
                onProgress: (progress) => {
                    videoDriveState.value.progress = progress / 100;
                    videoDriveState.value.status = `Uploading to Google Drive… ${Math.round(progress)}%`;
                },
            });

            if (exportRecord.thumbnailBlob) {
                videoDriveState.value.status = 'Uploading thumbnail to Google Drive…';
                await uploadDriveFile(folderId, 'thumbnail.webp', exportRecord.thumbnailBlob, {
                    contentType: 'image/webp',
                    makePublic: false,
                    signal: controller.signal,
                });
            }

            videoDriveState.value = {
                isSaving: false,
                status: 'Saved privately to Google Drive.',
                progress: 1,
                fileId: driveFile.id,
                folderId,
                error: '',
            };
            toast.add({ severity: 'success', summary: 'Saved to Google Drive', detail: exportRecord.filename, life: 4200 });
        } catch (error) {
            const cancelled = error?.name === 'AbortError';
            videoDriveState.value = {
                ...videoDriveState.value,
                isSaving: false,
                status: cancelled ? 'Google Drive upload cancelled.' : '',
                progress: 0,
                error: cancelled ? '' : (error?.message || 'Google Drive upload failed'),
            };
            if (!cancelled) {
                toast.add({ severity: 'error', summary: 'Drive save failed', detail: videoDriveState.value.error, life: 5000 });
            }
        } finally {
            videoDriveAbortController.value = null;
        }
    }

    function handleCancelVideoDriveSave() {
        videoDriveAbortController.value?.abort();
    }

    function handleOpenDriveVideo() {
        if (videoDriveState.value.fileId) {
            window.open(`https://drive.google.com/file/d/${videoDriveState.value.fileId}/view`, '_blank', 'noopener,noreferrer');
        }
    }

    async function handleShareCurrentViewUrl() {
        await openPresetSave('unlisted');
    }

    async function openPresetSave(visibility = 'private') {
        if (presetBusy.value || !isReady.value) return;
        if (!isAuthenticated.value) {
            app.showPresetBrowser();
            toast.add({ severity: 'info', summary: 'Sign in to save presets', detail: 'Your ribbon is ready. Sign in from the preset library to save or share it.', life: 4000 });
            return;
        }
        const canvas = threeCanvasRef.value;
        presetBusy.value = true;
        presetError.value = '';
        presetLink.value = '';
        presetInitialVisibility.value = visibility;
        canvas.pauseRenderLoop();
        const controls = canvas.controls;
        const damping = controls?.enableDamping;
        try {
            if (controls) { controls.enableDamping = false; controls.update(); }
            const state = viewerAudio.state;
            const capture = canvas.captureScene({
                kind: currentDrawingKind.value, title: currentDrawingTitle.value || viewerHeaderTitle.value,
                source: currentDrawingSource.value,
                textureAssignments: await Promise.all(getTextureAssignmentSnapshot().map(async assignment => {
                    if (assignment.source === 'local') {
                        const local = await getLocalTextureSet(assignment.id);
                        if (local?.cached_from) return { ...assignment, id: local.cached_from, source: 'cloud' };
                    }
                    return assignment;
                })),
                audio: state.track || state.reactiveEnabled ? {
                    assetId: state.track?.id || '',
                    sourcePresetId: state.track?.sourcePresetId || '', loop: state.loop,
                    reactiveEnabled: state.reactiveEnabled, sensitivity: state.sensitivity, amount: state.amount,
                } : null,
            });
            const renderCanvas = canvas.renderer.domElement;
            const width = 640;
            const height = Math.max(1, Math.round(width * renderCanvas.height / renderCanvas.width));
            const image = await canvas.captureImageBlobWithSettings({ width, height: Math.min(960, height), format: 'webp', quality: 0.74, logoOverlayEnabled: false, audioReactive: false });
            if (!image?.blob) throw new Error('Could not capture the preset thumbnail.');
            if (presetCapture.value?.previewUrl) URL.revokeObjectURL(presetCapture.value.previewUrl);
            presetCapture.value = { ...capture, backgroundSourcePresetId: app.backgroundImagePresetId, thumbnail: image.blob, previewUrl: URL.createObjectURL(image.blob), microphoneExcluded: state.microphoneActive || state.microphonePending };
            presetSaveVisible.value = true;
        } catch (error) {
            toast.add({ severity: 'error', summary: 'Could not capture preset', detail: error.message, life: 5000 });
        } finally {
            if (controls) controls.enableDamping = damping;
            canvas.resumeRenderLoop();
            presetBusy.value = false;
        }
    }

    async function handleSavePreset({ name, visibility, storageProvider }) {
        if (presetBusy.value || !presetCapture.value) return;
        presetBusy.value = true;
        presetError.value = '';
        try {
            const needsUpload = presetCapture.value.uploads.some(upload => !presetCapture.value.scene.textures[upload.assignment].id);
            const uploadTexture = needsUpload ? resolveTextureUploader(storageProvider, { uploadTextureSet, uploadTextureSetToR2 },
                { isAuthenticated: isAuthenticated.value, isAdmin: isAdmin.value }) : null;
            const saved = await savePreset({ ...presetCapture.value, name, visibility,
                uploadTexture, storageProvider,
                parentPresetId: currentPresetId.value, onProgress: value => { presetProgress.value = value; } });
            currentPresetId.value = saved.id;
            activeTextureAssignments.value = presetCapture.value.scene.textures.map((texture, assignmentIndex) => ({ id: texture.id, source: 'cloud', name: texture.name, assignmentIndex }));
            presetLibraryRevision.value++;
            if (visibility === 'private') {
                presetSaveVisible.value = false;
                URL.revokeObjectURL(presetCapture.value.previewUrl);
                presetCapture.value = null;
                toast.add({ severity: 'success', summary: 'Preset saved', detail: name, life: 3000 });
            } else presetLink.value = presetShareUrl(saved.id);
        } catch (error) { presetError.value = error.message; }
        finally { presetBusy.value = false; presetProgress.value = ''; }
    }

    async function copyPresetLink(link = presetLink.value) {
        try {
            await copyTextToClipboard(link);
            toast.add({ severity: 'success', summary: 'Link copied', life: 2400 });
        } catch {
            toast.add({ severity: 'warn', summary: 'Select and copy the link', detail: 'The browser could not access the clipboard. The link is shown in the dialog.', life: 4000 });
        }
    }

    async function nativeSharePreset() {
        try { await navigator.share({ title: 'Rivvon preset', url: presetLink.value }); }
        catch (error) { if (error.name !== 'AbortError') await copyPresetLink(); }
    }

    async function loadScenePreset(id, textureEntries = []) {
        if (presetBusy.value) return false;
        presetBusy.value = true;
        presetProgress.value = 'Loading preset…';
        app.hidePresetBrowser();
        try {
            await startTextureLoading('Loading preset…');
            const saved = await fetchPreset(id);
            const entries = await preparePresetTextures(id, saved.scene, (value, progress) => {
                presetProgress.value = value;
                handleTextureLoadProgress(progress.stage, progress.current, progress.total);
            }, { textureEntries });
            const scene = await threeCanvasRef.value.restoreScene(saved.scene, entries, handleTextureLoadProgress, { backgroundPresetId: id });
            setCurrentDrawingHeader({ kind: scene.geometry.kind, title: scene.geometry.title, source: scene.geometry.source });
            setCurrentViewShareState({ kind: 'unshareable' });
            currentPresetId.value = id;
            app.setActiveTextures(entries.map(entry => entry.textureSet.id));
            setCurrentTextureSelection(null);
            activeTextureAssignments.value = entries.map((entry, assignmentIndex) => ({ id: entry.textureSet.id, source: 'cloud', name: entry.textureSet.name, assignmentIndex }));
            app.setCurrentTextureMetadata({ id: entries[0].textureSet.id, name: scene.textures[0].name });
            app.setActiveTextureCrossSectionType(new Set(scene.textures.map(texture => texture.variant)).size === 1 ? scene.textures[0].variant : null);
            viewerAudio.remove();
            if (saved.audio) viewerAudio.activate({ ...saved.audio, sourcePresetId: id, playback_url: presetAssetUrl(id, 'audio') }, { autoplay: false });
            if (scene.audio) {
                viewerAudio.setLoop(scene.audio.loop);
                viewerAudio.state.reactiveEnabled = scene.audio.reactiveEnabled;
                viewerAudio.state.sensitivity = scene.audio.sensitivity;
                viewerAudio.state.amount = scene.audio.amount;
            } else viewerAudio.state.reactiveEnabled = false;
            return true;
        } catch (error) {
            toast.add({ severity: 'error', summary: 'Could not open preset', detail: error.message, life: 6000 });
            return false;
        } finally {
            finishTextureLoading();
            presetBusy.value = false;
            presetProgress.value = '';
        }
    }

    async function handlePresetOpen(preset) {
        const opened = await loadScenePreset(preset.id);
        if (opened) await router.replace({ path: '/', query: { preset: preset.id } });
    }

    function handleCancelVideoExport() {
        if (!exportAbortController.value) {
            handleExportVideoDialogVisibleChange(false);
            return;
        }

        videoExportStatus.value = isPreflightingVideo.value ? 'Cancelling preflight…' : 'Cancelling export…';
        exportAbortController.value.abort();
    }

    async function handleRecaptureExportImagePreview(settings = {}) {
        const width = Math.max(1, Math.round(Number(settings.width) || exportImagePreview.value.width || 1920));
        const height = Math.max(1, Math.round(Number(settings.height) || exportImagePreview.value.height || 1080));
        const logoSettings = resolveImageExportLogoSettings(settings);

        const preview = await threeCanvasRef.value?.captureImagePreviewWithSettings?.({
            width,
            height,
            format: 'png',
            ...logoSettings,
        });

        if (!preview?.dataURL) {
            return;
        }

        exportImagePreview.value = {
            ...exportImagePreview.value,
            dataURL: preview.dataURL,
            width: preview.width,
            height: preview.height,
        };
    }

    function resetExportImagePreview() {
        exportImagePreview.value = {
            filename: '',
            dataURL: '',
            width: 0,
            height: 0,
        };
    }

    function clearExportImageDialogState() {
        resetExportImagePreview();
    }

    const showExportImageDialog = ref(false);
    const exportImagePreview = ref({
        filename: '',
        dataURL: '',
        width: 0,
        height: 0,
    });

    // Video export dialog state
    const showExportDialog = ref(false);
    const exportInfo = ref({});
    const exportDialogInitialSettings = ref(null);
    const rememberedVideoExportSettings = ref(null);
    const exportSourceContext = ref(null);
    const exportAbortController = ref(null);
    const encodedVideoExport = ref({
        blob: null,
        thumbnailBlob: null,
        filename: '',
        format: '',
        mimeType: '',
        size: 0,
        settings: null,
        sourceDrawingPayload: null,
        renderSnapshot: null,
        colourReport: null,
    });
    const encodedVideoDraft = computed(() => videoDrafts.getDraft(encodedVideoExport.value.id));
    const videoExportStatus = ref('');
    const activeVideoEncoder = ref(null);
    const videoPreflight = ref(null);
    const isPreflightingVideo = ref(false);
    let videoPreflightRevision = 0;
    const videoPublishAbortController = ref(null);
    const showVideoPublishDialog = ref(false);
    const videoPublishState = ref({
        isPublishing: false,
        status: '',
        progress: 0,
        videoId: '',
        error: '',
    });
    const videoDriveAbortController = ref(null);
    const videoDriveState = ref({
        isSaving: false,
        status: '',
        progress: 0,
        fileId: '',
        folderId: '',
        error: '',
    });
    let exportInfoRequestId = 0;

    function getViewerAnimationSettings() {
        return {
            flowState: app.flowState,
            flowSpeed: app.flowSpeed,
            flowCycleAlignmentEnabled: app.flowCycleAlignmentEnabled,
            textureAnimationEnabled: app.textureAnimationEnabled,
            textureAnimationReversed: app.textureAnimationReversed,
            textureRepeatMode: app.textureRepeatMode,
            textureFlipVertical: app.textureFlipVertical,
            textureOverviewLayoutStrategy: app.textureOverviewLayoutStrategy,
        };
    }

    function getSingleTextureExportContext() {
        if (app.multiTextureActive || !currentTextureSelection.value?.texture) {
            return null;
        }

        return {
            kind: 'viewer',
            source: currentTextureSelection.value.source,
            texture: currentTextureSelection.value.texture,
            isCached: Boolean(currentTextureSelection.value.isCached),
        };
    }

    async function buildVideoExportInfo(sourceContext = null, preferredMode = 'ribbons') {
        const requestId = ++exportInfoRequestId;
        const modes = {};

        if (!sourceContext || sourceContext.kind !== 'preview') {
            modes.ribbons = threeCanvasRef.value?.getExportInfo?.() ?? {};
        }

        const textureOnlyContext = sourceContext?.kind === 'preview'
            ? sourceContext
            : getSingleTextureExportContext();

        if (textureOnlyContext?.texture) {
            const previewTextureOnlyInfo = sourceContext?.kind === 'preview'
                ? await Promise.resolve(sourceContext.getTextureOnlyExportInfo?.())
                : null;

            modes.textureOnly = previewTextureOnlyInfo || await buildTextureOverviewExportInfo({
                texture: textureOnlyContext.texture,
                isLocal: textureOnlyContext.source === 'local',
                isCached: textureOnlyContext.isCached,
                getLocalTiles: getTiles,
                getCachedLocalId,
                viewerSettings: getViewerAnimationSettings(),
            });
        }

        if (requestId !== exportInfoRequestId) {
            return null;
        }

        const supportsRibbonExport = sourceContext?.kind !== 'preview';
        const defaultExportMode = preferredMode === 'textureOnly' && modes.textureOnly
            ? 'textureOnly'
            : (supportsRibbonExport ? 'ribbons' : 'textureOnly');

        return {
            hasWebCodecs: typeof VideoEncoder !== 'undefined',
            supportsRibbonExport,
            defaultExportMode,
            modes,
        };
    }

    async function refreshVideoExportInfo() {
        try {
            const nextInfo = await buildVideoExportInfo(
                exportSourceContext.value,
                exportInfo.value?.defaultExportMode || (exportSourceContext.value?.kind === 'preview' ? 'textureOnly' : 'ribbons'),
            );
            if (nextInfo) {
                exportInfo.value = nextInfo;
            }
        } catch (error) {
            console.error('Failed to refresh export info:', error);
        }
    }

    function prepareVideoExportDialog({
        sourceContext = null,
        exportSettings = null,
    } = {}) {
        ensureOrbitControlsForInteraction(
            'scene-export',
            'Head tracking switched back to OrbitControls for export.',
        );

        showExportImageDialog.value = false;
        clearExportImageDialogState();
        clearVideoExportDialogState();
        exportDialogInitialSettings.value = { ...rememberedVideoExportSettings.value, ...exportSettings };
        exportSourceContext.value = sourceContext;
    }

    // Video export handler — opens dialog instead of recording immediately
    async function handleExportVideo() {
        prepareVideoExportDialog();

        try {
            exportInfo.value = await buildVideoExportInfo(null, 'ribbons') ?? {};
        } catch (error) {
            console.error('Failed to prepare video export info:', error);
            exportInfo.value = {
                hasWebCodecs: typeof VideoEncoder !== 'undefined',
                supportsRibbonExport: true,
                defaultExportMode: 'ribbons',
                modes: {
                    ribbons: threeCanvasRef.value?.getExportInfo?.() ?? {},
                },
            };
        }

        showExportDialog.value = true;
    }

    async function handleTexturePreviewExport(payload) {
        const sourceContext = {
            kind: 'preview',
            source: payload.source,
            texture: payload.texture,
            isCached: Boolean(payload.isCached),
            getTextureOnlyExportInfo: payload.getTextureOnlyExportInfo,
            exportTextureOnlyVideo: payload.exportTextureOnlyVideo,
        };

        prepareVideoExportDialog({
            sourceContext,
            exportSettings: payload.exportSettings || null,
        });

        try {
            exportInfo.value = await buildVideoExportInfo(exportSourceContext.value, 'textureOnly') ?? {};
            showExportDialog.value = true;
        } catch (error) {
            const errorMessage = logRibbonViewFailure('Failed to prepare texture-only export info:', error, 'Could not prepare the texture-only export.');
            toast.add({
                severity: 'error',
                summary: 'Export Unavailable',
                detail: errorMessage,
                life: 4200,
            });
            exportSourceContext.value = null;
        }
    }

    const primaryWorkflowNavigation = computed(() => {
        if (isImageLibraryRoute.value) return { id: 'imageLibrary', group: 'image', breadcrumbs: [isClipLibraryRoute.value ? 'Clip Library' : 'Image Library'],
            statusLabel: null, canGoBack: false, back: () => false, canExit: true,
            exit: () => { closeImageLibrary(); return true; } };
        if (isAudioPlayerRoute.value) {
            return {
                id: 'audioPlayer',
                group: 'audio',
                breadcrumbs: ['Audio Library', 'Audio Player'],
                statusLabel: null,
                canGoBack: true,
                back: () => {
                    closeAudioPlayer();
                    return true;
                },
                canExit: true,
                exit: () => {
                    router.push({ name: 'home' });
                    return true;
                },
            };
        }

        if (isAudioLibraryRoute.value) {
            return {
                id: 'audioLibrary',
                group: 'audio',
                breadcrumbs: ['Audio Library'],
                statusLabel: null,
                canGoBack: false,
                back: () => false,
                canExit: true,
                exit: () => {
                    router.push({ name: 'home' });
                    return true;
                },
            };
        }

        if (isVideoPlayerRoute.value) {
            return {
                id: 'videoPlayer',
                group: 'gallery',
                breadcrumbs: ['Video Gallery', videoPlayerTitle.value || 'Video Player'],
                statusLabel: null,
                canGoBack: true,
                back: () => {
                    closeVideoPlayer();
                    return true;
                },
                canExit: true,
                exit: () => {
                    router.push({ name: 'home' });
                    return true;
                },
            };
        }

        if (isVideoGalleryRoute.value) {
            return {
                id: 'videoGallery',
                group: 'gallery',
                breadcrumbs: ['Video Gallery'],
                statusLabel: null,
                canGoBack: false,
                back: () => false,
                canExit: true,
                exit: () => {
                    router.push({ name: 'home' });
                    return true;
                },
            };
        }

        if (textureCreatorVisible.value) {
            return {
                id: 'textureCreator',
                group: 'texture',
                breadcrumbs: textureCreatorNavigationState.value?.breadcrumbs ?? ['Create Texture'],
                statusLabel: textureCreatorNavigationState.value?.statusLabel ?? null,
                canGoBack: textureCreatorNavigationState.value?.canGoBack === true,
                back: () => {
                    if (
                        textureCreatorReturnTarget.value
                        && textureCreatorLaunchSource.value === 'file'
                        && textureCreatorNavigationState.value?.canGoBack === true
                    ) {
                        closeCreateTextureMode({ returnTarget: textureCreatorReturnTarget.value });
                        return true;
                    }

                    return textureCreatorRef.value?.handleNavigationBack?.() ?? false;
                },
                canExit: textureCreatorNavigationState.value?.canExit !== false,
                exit: () => textureCreatorRef.value?.handleNavigationExit?.() ?? closeCreateTextureMode(),
            };
        }

        if (realtimeSamplerVisible.value) {
            return {
                id: 'realtimeSampler',
                group: 'texture',
                breadcrumbs: ['Create Texture', 'Camera'],
                statusLabel: 'Capture',
                canGoBack: false,
                back: () => false,
                canExit: true,
                exit: () => {
                    handleRealtimeClose({ suppressCreateTextureReturn: true });
                    return true;
                },
            };
        }

        const mobileTexturePreviewActive = texturePreviewVisible.value && isNarrowViewport.value;

        if (isTextureOverviewActive.value || mobileTexturePreviewActive || textureBrowserVisible.value) {
            return {
                id: 'textures',
                group: 'texture',
                breadcrumbs: isTextureOverviewActive.value
                    ? ['Textures', 'Overview']
                    : (mobileTexturePreviewActive ? ['Textures', 'Preview'] : ['Textures']),
                statusLabel: null,
                canGoBack: isTextureOverviewActive.value || mobileTexturePreviewActive,
                back: () => {
                    if (isTextureOverviewActive.value) {
                        closeTextureOverview({ reopenTextureBrowser: true });
                        return true;
                    }

                    if (mobileTexturePreviewActive) {
                        app.hideTexturePreview();
                        return true;
                    }

                    return false;
                },
                canExit: true,
                exit: () => {
                    if (isTextureOverviewActive.value) {
                        closeTextureOverview({ reopenTextureBrowser: false });
                        return true;
                    }

                    app.hideTextureBrowser();
                    return true;
                },
            };
        }

        if (presetBrowserVisible.value) {
            return { id: 'presets', group: 'presets', breadcrumbs: ['Presets'], statusLabel: null,
                canGoBack: false, back: () => false, canExit: true,
                exit: () => { if (!presetBusy.value) app.hidePresetBrowser(); return true; } };
        }

        if (drawingBrowserVisible.value) {
            return {
                id: 'drawings',
                group: 'drawings',
                breadcrumbs: ['Drawings'],
                statusLabel: null,
                canGoBack: false,
                back: () => false,
                canExit: true,
                exit: () => {
                    app.hideDrawingBrowser();
                    return true;
                },
            };
        }

        return null;
    });
    const activeNavigationModal = computed(() => {
        if (isImageLibraryRoute.value) return null;
        if (showExportDialog.value) {
            return {
                id: 'exportVideo',
                label: 'Export Video',
                close: () => {
                    handleExportPanelClose();
                    return true;
                },
            };
        }

        if (showExportImageDialog.value) {
            return {
                id: 'exportImage',
                label: 'Export Image',
                close: () => {
                    handleExportPanelClose();
                    return true;
                },
            };
        }

        return null;
    });
    const activeNavigationOverlay = computed(() => {
        if (app.toolsPanelVisible) {
            return {
                id: 'tools',
                label: 'Settings',
                close: () => {
                    app.hideToolsPanel();
                    return true;
                },
            };
        }

        if (sineWavePanelVisible.value) {
            return {
                id: 'sineWave',
                label: 'Sine Wave',
                close: () => {
                    app.hideSineWavePanel();
                    return true;
                },
            };
        }

        if (mobiusPanelVisible.value) {
            return {
                id: 'mobius',
                label: 'Möbius Strip',
                close: () => {
                    app.hideMobiusPanel();
                    return true;
                },
            };
        }

        if (clockPanelVisible.value) {
            return {
                id: 'clock',
                label: 'Clock',
                close: () => {
                    app.hideClockPanel();
                    return true;
                },
            };
        }

        if (compactMenuTitle.value) {
            return {
                id: 'compactMenu',
                label: compactMenuTitle.value,
                close: () => {
                    compactMenuPath.value = null;
                    return true;
                },
            };
        }

        return null;
    });
    const navigationBreadcrumbs = computed(() => {
        const breadcrumbs = primaryWorkflowNavigation.value
            ? [...primaryWorkflowNavigation.value.breadcrumbs]
            : [];

        if (activeNavigationOverlay.value?.label) {
            breadcrumbs.push(activeNavigationOverlay.value.label);
        }

        if (activeNavigationModal.value?.label) {
            breadcrumbs.push(activeNavigationModal.value.label);
        }

        return breadcrumbs;
    });
    const navigationCanGoBack = computed(() => {
        return primaryWorkflowNavigation.value?.canGoBack === true;
    });
    const navigationCanExitWorkflow = computed(() => Boolean(primaryWorkflowNavigation.value?.canExit));
    const navigationHasActiveWorkflow = computed(() => Boolean(primaryWorkflowNavigation.value));
    const headerNavigationModel = computed(() => {
        if (!navigationHasActiveWorkflow.value && !activeNavigationOverlay.value && !activeNavigationModal.value) {
            return null;
        }

        return {
            breadcrumbs: navigationBreadcrumbs.value,
            statusLabel: primaryWorkflowNavigation.value?.statusLabel ?? null,
            canGoBack: navigationCanGoBack.value,
            canExit: navigationCanExitWorkflow.value,
            canDismiss: Boolean(activeNavigationModal.value || activeNavigationOverlay.value),
        };
    });

    async function handleNavigationDismiss() {
        if (activeNavigationModal.value) {
            await activeNavigationModal.value.close?.();
            return;
        }

        if (activeNavigationOverlay.value) {
            await activeNavigationOverlay.value.close?.();
        }
    }

    async function handleNavigationBack() {
        if (activeNavigationModal.value) {
            activeNavigationModal.value.close();
            return;
        }

        if (activeNavigationOverlay.value) {
            activeNavigationOverlay.value.close();
            return;
        }

        if (primaryWorkflowNavigation.value?.canGoBack) {
            await primaryWorkflowNavigation.value.back?.();
        }
    }

    async function handleNavigationExit() {
        if (!primaryWorkflowNavigation.value?.canExit) {
            return;
        }

        await primaryWorkflowNavigation.value.exit?.();
    }

    const activePanelContext = computed(() => resolveOrderedContext([
        { title: 'Clip Library', isActive: () => isClipLibraryRoute.value, close: () => closeImageLibrary() },
        { title: 'Image Library', isActive: () => isImageLibraryRoute.value, close: () => closeImageLibrary() },
        {
            title: 'Audio Player',
            isActive: () => isAudioPlayerRoute.value,
            close: () => closeAudioPlayer(),
        },
        {
            title: 'Audio Library',
            isActive: () => isAudioLibraryRoute.value,
            close: () => closeAudioLibrary(),
        },
        {
            title: 'Video Player',
            isActive: () => isVideoPlayerRoute.value,
            close: () => closeVideoPlayer(),
        },
        {
            title: 'Video Gallery',
            isActive: () => isVideoGalleryRoute.value,
            close: () => closeVideoGallery(),
        },
        {
            title: 'Export Video',
            isActive: () => showExportDialog.value,
            close: () => handleExportPanelClose(),
        },
        {
            title: 'Export Image',
            isActive: () => showExportImageDialog.value,
            close: () => handleExportPanelClose(),
        },
        {
            title: 'Texture Overview',
            isActive: () => isTextureOverviewActive.value,
            close: () => closeTextureOverview(),
        },
    ]));
    const activePanelTitle = computed(() => activePanelContext.value?.title ?? null);
    const showViewerPlayback = computed(() => (
        app.showPlaybackControls
        && !compactMenuPath.value
        && !activePanelTitle.value
        && !activeNavigationModal.value
        && !primaryWorkflowNavigation.value
        && !presetSaveVisible.value
        && !app.betaModalVisible
        && !app.isDrawingMode
        && !app.isWalkMode
        && !threeCanvasRef.value?.cameraMotion?.isRecording?.value
        && !Object.values(VIEWER_PANEL_KEYS).some(key => app[key])
    ));
    const viewerPlaybackDisabled = computed(() => (
        !threeCanvasRef.value?.playbackReady
        || imageBusy.value || isLoadingTexture.value || presetBusy.value
        || app.isReinitializing || app.isFlowTransitioning || app.isGeometryRebuilding
    ));
    const compactMenuAvailable = computed(() => (
        !app.isFullscreen
        && !activePanelTitle.value
        && !activeNavigationModal.value
        && !primaryWorkflowNavigation.value
        && !presetSaveVisible.value
        && !app.betaModalVisible
        && !threeCanvasRef.value?.cameraMotion?.isRecording?.value
        && !Object.values(VIEWER_PANEL_KEYS).some(key => app[key])
    ));

    watch(compactMenuAvailable, available => {
        if (!available) compactMenuPath.value = null;
    });

    function handleExportPanelClose() {
        showExportDialog.value = false;
        showExportImageDialog.value = false;
        clearExportImageDialogState();
        clearVideoExportDialogState({
            clearInitialSettings: true,
            clearSourceContext: true,
        });
    }

    function handleHeaderPanelClose() {
        activePanelContext.value?.close?.();
    }

    function closeVideoGallery() {
        if (isVideoGalleryRoute.value) {
            router.push({ name: 'home' });
        }
    }

    function closeVideoPlayer() {
        if (isVideoPlayerRoute.value) {
            router.push({ name: 'video-gallery' });
        }
    }

    function handleVideoPlayerTitleChange(title) {
        videoPlayerTitle.value = typeof title === 'string' ? title.trim() : '';
    }

    function closeAudioLibrary() {
        if (isAudioLibraryRoute.value) router.push({ name: 'home' });
    }

    function closeAudioPlayer() {
        if (isAudioPlayerRoute.value) router.push({ name: 'audio-library' });
    }

    function handleExportVideoDialogVisibleChange(visible) {
        showExportDialog.value = visible;

        if (!visible && !exportAbortController.value) {
            clearVideoExportDialogState({
                clearInitialSettings: true,
                clearSourceContext: true,
            });
        }
    }

    function handleExportImageDialogVisibleChange(visible) {
        showExportImageDialog.value = visible;
        if (!visible) {
            clearExportImageDialogState();
        }
    }

    function openVideoDrafts() {
        handleExportVideoDialogVisibleChange(false);
        router.push({ name: 'video-gallery', query: { tab: 'drafts' } });
    }

    async function renderVideoWithSettings(settings, handlers) {
        let blob = null;

        if (settings.exportMode === 'textureOnly') {
            const sourceContext = exportSourceContext.value?.kind === 'preview'
                ? exportSourceContext.value
                : getSingleTextureExportContext();

            if (!sourceContext?.texture) {
                throw new Error('Texture-only export requires a single active texture.');
            }

            if (sourceContext.kind === 'preview' && sourceContext.exportTextureOnlyVideo) {
                blob = await sourceContext.exportTextureOnlyVideo({
                    width: settings.width,
                    height: settings.height,
                    fps: settings.fps,
                    format: settings.format,
                    targetDuration: settings.targetDuration,
                    loopCount: settings.loopCount,
                    quality: settings.quality,
                    logoOverlayEnabled: settings.logoOverlayEnabled,
                    logoOverlayCorner: settings.logoOverlayCorner,
                    ...handlers,
                });
            } else {
                blob = await exportTextureOverviewVideo({
                    texture: sourceContext.texture,
                    isLocal: sourceContext.source === 'local',
                    isCached: sourceContext.isCached,
                    getLocalTiles: getTiles,
                    getCachedLocalId,
                    viewerSettings: getViewerAnimationSettings(),
                    width: settings.width,
                    height: settings.height,
                    fps: settings.fps,
                    format: settings.format,
                    targetDuration: settings.targetDuration,
                    loopCount: settings.loopCount,
                    quality: settings.quality,
                    logoOverlayEnabled: settings.logoOverlayEnabled,
                    logoOverlayCorner: settings.logoOverlayCorner,
                    ...handlers,
                });
            }
        } else {
            blob = await threeCanvasRef.value?.exportVideo({
                width: settings.width,
                height: settings.height,
                fps: settings.fps,
                format: settings.format,
                targetDuration: settings.targetDuration,
                loopCount: settings.loopCount,
                artworkMotionMode: settings.artworkMotionMode,
                backgroundInterpolation: settings.backgroundInterpolation,
                audioTrackId: settings.audioTrackId,
                audioLoop: settings.audioLoop,
                audioCaptions: settings.audioCaptions,
                audioSensitivity: settings.audioSensitivity,
                audioZoomAmount: settings.audioZoomAmount,
                quality: settings.quality,
                logoOverlayEnabled: settings.logoOverlayEnabled,
                logoOverlayCorner: settings.logoOverlayCorner,
                ...handlers,
            });
        }
        return blob;
    }

    async function handleVideoPreflight(settings) {
        if (exportAbortController.value) return;
        ensureOrbitControlsForInteraction('scene-export', 'Head tracking switched back to OrbitControls for export.');
        const controller = new AbortController();
        const revision = ++videoPreflightRevision;
        exportAbortController.value = controller;
        isPreflightingVideo.value = true;
        videoPreflight.value = null;
        videoExportStatus.value = 'Preparing preflight...';
        activeVideoEncoder.value = null;
        viewerAudio.setBlocked('encoding', true);
        const startedAt = performance.now();
        let encodingStartedAt = null;
        try {
            const sample = await renderVideoWithSettings(settings, {
                videoCodec: settings.videoCodec, encodingMethod: settings.encodingMethod,
                hardwareAcceleration: settings.hardwareAcceleration, videoRange: settings.videoRange,
                yuvConversion: settings.yuvConversion, videoTransfer: settings.videoTransfer, videoMatrix: settings.videoMatrix, bitrateMode: settings.bitrateMode, bitrate: settings.bitrate,
                quantizer: settings.quantizer, crf: settings.crf, encoderPreset: settings.encoderPreset,
                measurementOnly: true, signal: controller.signal,
                onEncodingReady: () => { encodingStartedAt = performance.now(); },
                onColourMetadata: report => {
                    if (revision === videoPreflightRevision && !controller.signal.aborted) {
                        activeVideoEncoder.value = describeExportEncoder(report);
                    }
                },
                onStatus: status => { videoExportStatus.value = `Preflight: ${status}`; },
            });
            if (controller.signal.aborted || !sample || revision !== videoPreflightRevision) {
                videoExportStatus.value = 'Preflight cancelled. Run preflight again before encoding.';
                return;
            }
            if (encodingStartedAt == null) throw new Error('Encoder timing was unavailable.');
            videoPreflight.value = {
                ...calculateVideoPreflight(sample, { settings,
                    processingSeconds: (performance.now() - encodingStartedAt) / 1000,
                    setupSeconds: (encodingStartedAt - startedAt) / 1000 }),
                encoder: activeVideoEncoder.value,
            };
            videoExportStatus.value = '';
        } catch (error) {
            videoExportStatus.value = controller.signal.aborted ? 'Preflight cancelled. Run preflight again before encoding.' : `Preflight failed: ${error.message}`;
        } finally {
            exportAbortController.value = null;
            isPreflightingVideo.value = false;
            activeVideoEncoder.value = null;
            viewerAudio.setBlocked('encoding', false);
        }
    }

    // Called when user confirms export settings in the dialog
    async function handleExportConfirm(settings) {
        if (exportAbortController.value) return;
        if (!isVideoPreflightReady(videoPreflight.value, settings)) {
            videoExportStatus.value = 'Run preflight with the current settings before encoding.';
            return;
        }
        const preflight = videoPreflight.value;
        ensureOrbitControlsForInteraction(
            'scene-export',
            'Head tracking switched back to OrbitControls for export.',
        );

        const filename = createTimestampedExportFilename(settings.format === 'webm' ? 'webm' : 'mp4');
        const sourceDrawingPayload = settings.exportMode === 'textureOnly'
            ? null
            : buildCurrentSourceDrawingPayload();
        const renderSnapshot = buildCurrentRenderSnapshot(settings, sourceDrawingPayload);

        clearVideoExportDialogState();
        videoPreflight.value = preflight;
        videoExportStatus.value = 'Preparing export…';

        exportAbortController.value = new AbortController();
        viewerAudio.setBlocked('encoding', true);
        let colourReport = null;

        try {
            const progressHandlers = {
                videoCodec: settings.videoCodec,
                encodingMethod: settings.encodingMethod,
                hardwareAcceleration: settings.hardwareAcceleration,
                videoRange: settings.videoRange,
                yuvConversion: settings.yuvConversion,
                videoTransfer: settings.videoTransfer,
                videoMatrix: settings.videoMatrix,
                bitrateMode: settings.bitrateMode,
                bitrate: settings.bitrate,
                quantizer: settings.quantizer,
                crf: settings.crf, encoderPreset: settings.encoderPreset,
                signal: exportAbortController.value.signal,
                onColourMetadata: report => {
                    colourReport = report;
                    activeVideoEncoder.value = describeExportEncoder(report);
                },
                onStatus: (status) => {
                    videoExportStatus.value = status;
                },
            };

            const blob = await renderVideoWithSettings(settings, progressHandlers);

            if (!blob) {
                videoExportStatus.value = 'Export cancelled.';
                return;
            }

            const { readVideoAudioTracks } = await import('../modules/viewer/videoAudioMetadata.js');
            const audioTracks = await readVideoAudioTracks(blob);
            const draftSettings = audioTracks === undefined ? settings : { ...settings, audioTracks };

            // Retain completed bytes before thumbnail work or any workflow reset.
            if (renderSnapshot?.export) renderSnapshot.export.colourReport = colourReport;
            const draft = videoDrafts.addDraft({
                blob, filename, format: settings.format,
                mimeType: blob.type || getVideoMimeType(settings.format),
                settings: draftSettings, sourceDrawingPayload, renderSnapshot, colourReport,
                thumbnailBlob: null,
            });
            encodedVideoExport.value = draft;
            try {
                videoExportStatus.value = 'Preparing thumbnail…';
                const thumbnailBlob = await createVideoThumbnail(blob);
                const updated = videoDrafts.setThumbnail(draft.id, thumbnailBlob);
                if (updated && encodedVideoExport.value.id === draft.id) encodedVideoExport.value = updated;
            } catch (thumbnailError) {
                console.warn('Video thumbnail generation failed:', thumbnailError);
            }

            videoExportStatus.value = '';
            toast.add({
                severity: 'success',
                summary: 'Encoding complete',
                detail: `${filename} · ${(blob.size / 1024 / 1024).toFixed(1)} MB · Available in Video Gallery → Drafts`,
                life: 5000,
            });
        } catch (error) {
            const errorMessage = logRibbonViewFailure('Video export failed:', error);
            videoExportStatus.value = 'Export failed: ' + errorMessage;
        } finally {
            exportAbortController.value = null;
            activeVideoEncoder.value = null;
            viewerAudio.setBlocked('encoding', false);
        }
    }

    // Texture browser handler
    function openTextureBrowser() {
        textureOverviewSelection.value = null;
        app.showTextureBrowser();
    }

    function openTextureOverview(payload) {
        if (!payload?.texture) {
            return;
        }

        app.setExportDimensionSettings({
            aspectRatioPreset: 'square',
            resolutionPreset: 'square-2160',
        });

        textureOverviewSelection.value = {
            texture: payload.texture,
            source: payload.source === 'local' ? 'local' : 'cloud',
            isCached: Boolean(payload.isCached),
        };

        app.hideTextureBrowser();
    }

    function closeTextureOverview({ reopenTextureBrowser = true } = {}) {
        textureOverviewSelection.value = null;

        if (reopenTextureBrowser) {
            app.showTextureBrowser();
            return;
        }

        app.hideTextureBrowser();
    }

    async function handleTextureOverviewApply(payload) {
        if (!payload?.texture) {
            return;
        }

        let applied = false;

        if (payload.source === 'local') {
            applied = await handleLocalTextureSelect(payload.texture);
        } else {
            applied = await handleTextureSelect(payload.texture);
        }

        if (applied) {
            closeTextureOverview({ reopenTextureBrowser: false });
        }
    }

    function openDrawingBrowser() {
        app.showDrawingBrowser();
    }

    function openAudioCreator(mode = 'file') {
        app.hideToolsPanel();
        audioCreatorMode.value = mode;
        app.showAudioCreator();
    }

    function handleAudioCreatorModeChange(mode) {
        audioCreatorMode.value = mode;
    }

    async function resolveSavedDrawingPaths(drawing) {
        const localPaths = inflateDrawingPaths(drawing?.paths);
        if (localPaths.length) {
            return localPaths;
        }

        const cloudDrawingId = drawing?.cloud_id
            || (drawing?.is_cloud ? drawing?.id : null)
            || null;

        if (!cloudDrawingId) {
            return [];
        }

        try {
            const cloudDrawing = await getDrawing(cloudDrawingId);
            if (cloudDrawing?.payload?.source) drawing.source = cloudDrawing.payload.source;
            return inflateDrawingPaths(cloudDrawing?.payload?.paths);
        } catch (error) {
            console.error('[RibbonView] Failed to fetch drawing payload from cloud:', error);
            return [];
        }
    }

    async function handleSavedDrawingSelect(drawing) {
        if (drawing?.kind === 'mobius') {
            try {
                let source = drawing.source;
                if (!source?.settings) {
                    const cloudId = drawing.cloud_id || (drawing.is_cloud ? drawing.id : null);
                    if (cloudId) source = (await getDrawing(cloudId))?.payload?.source;
                }
                if (source?.type !== 'mobius' || !source.settings) {
                    throw new Error('The saved Möbius parameters are missing.');
                }
                await handleCreateProceduralSource({ type: 'mobius', settings: source.settings });
            } catch (error) {
                toast.add({ severity: 'error', summary: 'Could not load Möbius strip', detail: error.message, life: 4000 });
            }
            return;
        }
        const paths = await resolveSavedDrawingPaths(drawing);
        if (!paths.length) {
            return;
        }

        if (threeCanvasRef.value?.resetCamera) {
            threeCanvasRef.value.resetCamera();
        }

        await applyDrawingPathsToViewer(paths, {
            kind: drawing?.kind,
            title: getDrawingHeaderTitle({
                kind: drawing?.kind,
                name: drawing?.name,
                source: drawing?.source,
            }),
            source: drawing?.source ?? null,
            shareState: buildCurrentViewShareState({
                kind: drawing?.kind,
                source: drawing?.source,
            }),
        });
        if (drawing && !app.proceduralPathMode) {
            currentSmoothingDrawingId.value = drawing.local_id || (!drawing.is_cloud ? drawing.id : null);
        }
    }

    // Track the initial tab for the texture browser
    const textureBrowserInitialTab = ref('all');

    // Check for texture browser query param on mount
    watch(() => route.query.textures, (texturesParam) => {
        if (texturesParam === 'mine' || texturesParam === 'all' || texturesParam === 'local' || texturesParam === 'my-cloud' || texturesParam === 'public') {
            textureBrowserInitialTab.value = texturesParam;
            app.showTextureBrowser();
            // Clear the query param to prevent reopening on refresh
            router.replace({ path: route.path, query: {} });
        }
    }, { immediate: true });

    // Open the creator from the canonical query param while accepting the
    // legacy Slyce param for existing links and bookmarks.
    watch(() => route.query.create ?? route.query.slyce, (creatorParam) => {
        if (creatorParam === 'true') {
            app.showTextureCreator();
            // Clear the query param to prevent reopening on refresh
            router.replace({ path: route.path, query: {} });
        }
    }, { immediate: true });

    // Check for realtime webcam query param
    watch(() => route.query.realtime, async (realtimeParam) => {
        if (realtimeParam === 'true') {
            try {
                await enterRealtimeMode();
            } finally {
                router.replace({ path: route.path, query: {} });
            }
        }
    }, { immediate: true });

    // Check for local texture query param
    const { getTextureSet: getLocalTextureSet, getTiles, cacheCloudTexture, getCachedLocalId, evictCachedTexture } = useLocalStorage();

    watch(() => route.query.local, async (localTextureId) => {
        if (localTextureId && threeCanvasRef.value?.isInitialized) {
            await loadLocalTexture(localTextureId);
            // Clear the query param to prevent reloading on refresh
            router.replace({ path: route.path, query: {} });
        }
    }, { immediate: true });

    // Load local texture by ID
    async function loadLocalTexture(textureId) {
        console.log('[RibbonView] Loading local texture:', textureId);
        return await withTextureLoading('Loading local texture...', async () => {
            try {
                const textureSet = await getLocalTextureSet(textureId);

                if (!textureSet) {
                    throw new Error('Local texture not found');
                }

                console.log(`[RibbonView] Found local texture set: ${textureSet.name}`);

                // Load textures from local storage via TileManager
                const success = await threeCanvasRef.value?.loadTexturesFromLocal(textureSet, getTiles, handleTextureLoadProgress);

                if (!success) {
                    throw new Error('Local texture data is incomplete or unreadable on this device.');
                }

                applyLoadedTextureState({
                    source: 'local',
                    texture: textureSet,
                    isCached: false,
                    thumbnailUrl: textureSet.thumbnail_data_url || null,
                    metadata: {
                        id: textureSet.id,
                        name: textureSet.name || '',
                        description: textureSet.description || '',
                    },
                });

                console.log('[RibbonView] Local texture loaded successfully');
                return true;
            } catch (error) {
                handleTextureLoadFailure({
                    error,
                    consoleMessage: '[RibbonView] Failed to load local texture:',
                    alertPrefix: 'Failed to load local texture: ',
                });
                return false;
            }
        });
    }

    // Handle local texture selection from browser
    async function handleLocalTextureSelect(texture) {
        console.log('[RibbonView] Selected local texture from browser:', texture.name);
        return await loadLocalTexture(texture.id);
    }

    /**
     * Handle multi-texture selection from TextureBrowser
     * @param {Array<{id: string, source: string, name: string}>} selections
     *   Each entry has id, source ('cloud'|'local'), and name
     */
    async function handleMultiTextureSelect(selections) {
        console.log('[RibbonView] Multi-texture selection:', selections.length, 'textures');
        await withTextureLoading('Loading multiple textures...', async () => {
            try {
                // Build texture set entries in parallel
                const textureSetsWithMeta = await Promise.all(
                    selections.map(async (sel) => {
                        if (sel.source === 'local') {
                            const textureSet = await getLocalTextureSet(sel.id);
                            if (!textureSet) throw new Error(`Local texture not found: ${sel.name}`);
                            return { textureSet, source: 'local', getTiles };
                        } else {
                            const textureSet = await fetchTextureSetById(sel.id);
                            if (!textureSet || !textureSet.tiles || textureSet.tiles.length === 0) {
                                throw new Error(`No tiles found for: ${sel.name}`);
                            }
                            return { textureSet, source: 'remote' };
                        }
                    })
                );

                // Load all TileManagers and rebuild ribbons
                const success = await threeCanvasRef.value?.loadMultipleTextures(textureSetsWithMeta);

                if (success) {
                    applyTextureResetState({
                        activeTextureIds: selections.map(s => s.id),
                    });
                    activeTextureAssignments.value = selections.map((selection, assignmentIndex) => ({
                        id: selection.id,
                        source: selection.source || 'unknown',
                        name: selection.name || '',
                        variantResolution: Number(selection.tileResolution || selection.tile_resolution) || null,
                        assignmentIndex,
                    }));

                    // Use first texture's thumbnail for background
                    const firstTextureSetWithMeta = textureSetsWithMeta[0];
                    if (firstTextureSetWithMeta?.source === 'local' && firstTextureSetWithMeta.textureSet?.thumbnail_data_url) {
                        app.setThumbnailUrl(firstTextureSetWithMeta.textureSet.thumbnail_data_url);
                    }

                    console.log('[RibbonView] Multi-texture load complete');
                }
            } catch (error) {
                handleTextureLoadFailure({
                    error,
                    consoleMessage: '[RibbonView] Failed to load multiple textures:',
                    alertPrefix: 'Failed to load textures: ',
                });
            }
        });
    }

    // Loading state for remote texture
    const isLoadingTexture = ref(true);
    const loadingMessage = ref('Loading...');
    const loadingStatusText = ref('');

    const animationLoopInfo = shallowRef(null);
    const loopDetailsOpen = ref(false);
    const loopSettingTarget = shallowRef(null);
    const overlayStack = ref(null);
    const loopOverlay = ref(null);
    let loopDetailsOpener = null;

    const loopSettingsOpen = computed(() =>
        compactMenuPath.value?.[0] === 'Settings' && [MOTION_LOOP_SECTION, 'Background'].includes(compactMenuPath.value[1]),
    );
    const viewerLoopDetails = computed(() => getLoopDetails(animationLoopInfo.value, app.artworkMotionMode));
    const viewerLoopSummary = computed(() => describeAutoLoop(animationLoopInfo.value, app.artworkMotionMode,
        getAutoLoopDuration(animationLoopInfo.value, app.artworkMotionMode, app.viewerMotionLoopCount)));

    async function openLoopDetails(event) {
        loopDetailsOpener = event?.currentTarget ?? document.activeElement;
        loopDetailsOpen.value = true;
        await nextTick();
        await overlayStack.value?.scrollToStart();
        loopOverlay.value?.focus();
    }

    function dismissLoopDetails() {
        loopDetailsOpen.value = false;
        if (loopDetailsOpener?.getClientRects().length) loopDetailsOpener.focus({ preventScroll: true });
        loopDetailsOpener = null;
    }

    function openLoopSetting(key) {
        const setting = LOOP_SETTING_LINKS[key];
        if (!setting) return;
        if (compactMenuPath.value?.[0] !== 'Settings' || compactMenuPath.value[1] !== setting.section) {
            compactMenuPath.value = ['Settings', setting.section];
        }
        loopSettingTarget.value = { key };
    }

    // TileManager is a shallow ref. Read its timing after the canvas has applied the
    // settings, and refresh again when asynchronous scene changes finish.
    watch(() => {
        if (!loopDetailsOpen.value && !loopSettingsOpen.value) return null;
        const canvas = threeCanvasRef.value;
        return [
            canvas?.tileManager, canvas?.isInitialized, isReady.value, isLoadingTexture.value,
            app.isRestoringPreset, app.isFlowTransitioning, app.isGeometryRebuilding,
            app.flowState, app.flowSpeed, app.flowCycleAlignmentEnabled,
            app.textureRepeatMode, app.textureAnimationEnabled, app.undulationEnabled, app.proceduralPathMode,
            app.filmstripStyleEnabled, app.filmstripMotionEnabled, app.filmstripMotionSpeed,
            app.filmstripGapLength, app.filmstripHoleLength,
            app.artworkMotionMode, app.viewerMotionLoopCount, app.isTubeJoinOffsetAnimating, app.tubeJoinOffsetSpeed,
            app.backgroundBaseEnabled, app.animatedBackgroundEnabled, app.backgroundCycleDurationMode,
            app.backgroundAnimationSyncEnabled, app.backgroundCycleDuration, app.backgroundLayerCount, app.backgroundLayerTargetFps,
            app.backgroundFlowEnabled, app.backgroundFlowSpeed, app.backgroundWaterEnabled, app.backgroundWaterSpeed,
            app.backgroundTextureEnabled, app.backgroundTextureSource, app.backgroundClipDuration,
            app.backgroundClipPlaybackMode, app.backgroundImageMotion,
        ];
    }, (dependencies) => {
        if (!dependencies || !isReady.value || !threeCanvasRef.value?.isInitialized) {
            animationLoopInfo.value = null;
        } else if (!isLoadingTexture.value && !app.isRestoringPreset && !app.isFlowTransitioning && !app.isGeometryRebuilding) {
            animationLoopInfo.value = threeCanvasRef.value.getExportInfo();
        }
    }, { flush: 'post' });

    function setTextureLoadingDisplay(message = 'Loading...', statusText = '') {
        loadingMessage.value = message;
        loadingStatusText.value = statusText;
    }

    function formatTextureLoadPercent(stage, current, total) {
        const numericTotal = Math.max(0, Number(total) || 0);
        const numericCurrent = Math.max(0, Number(current) || 0);
        const stageProgress = numericTotal > 0
            ? Math.min(1, Math.max(0, numericCurrent / numericTotal))
            : 0;

        const stageWeights = {
            downloading: [0, 55],
            loading: [0, 55],
            building: [55, 92],
            applying: [92, 99],
        };
        const [start, end] = stageWeights[stage] || [0, 99];
        const percent = Math.round(start + ((end - start) * stageProgress));

        return `${Math.min(99, Math.max(0, percent))}%`;
    }

    function setTextureLoadingProgress(stage, current, total) {
        const percent = formatTextureLoadPercent(stage, current, total);

        if (stage === 'downloading') {
            setTextureLoadingDisplay('Downloading...', percent);
            return;
        }

        if (stage === 'building') {
            setTextureLoadingDisplay('Building...', percent);
            return;
        }

        if (stage === 'applying') {
            setTextureLoadingDisplay('Preparing viewer...', percent);
            return;
        }

        if (stage === 'loading') {
            setTextureLoadingDisplay('Loading...', percent);
            return;
        }

        setTextureLoadingDisplay(loadingMessage.value || 'Loading...', percent);
    }

    const handleTextureLoadProgress = (stage, current, total) => {
        setTextureLoadingProgress(stage, current, total);
    };

    function applyLoadedTextureState({
        source,
        texture,
        isCached = false,
        thumbnailUrl = null,
        metadata = null,
    } = {}) {
        if (thumbnailUrl) {
            app.setThumbnailUrl(thumbnailUrl);
        }

        setCurrentTextureSelection({
            source,
            texture,
            isCached,
        });
        activeTextureAssignments.value = texture?.id
            ? [{
                id: texture.id,
                source,
                name: texture.name || metadata?.name || '',
                variantResolution: Number(texture.tile_resolution) || null,
                assignmentIndex: 0,
            }]
            : [];
        setCurrentTextureMetadata(metadata);
    }

    async function startTextureLoading(message = 'Loading...') {
        setTextureLoadingDisplay(message, '');

        if (!isLoadingTexture.value) {
            isLoadingTexture.value = true;
            await nextTick();
        }
    }

    function finishTextureLoading() {
        isLoadingTexture.value = false;
        setTextureLoadingDisplay('', '');
    }

    function resolveErrorMessage(error, fallbackMessage = 'Unknown error') {
        if (error instanceof Error && error.message) {
            return error.message;
        }

        if (typeof error === 'string' && error.trim()) {
            return error;
        }

        return fallbackMessage;
    }

    function logRibbonViewFailure(consoleMessage, error, fallbackMessage) {
        const errorMessage = resolveErrorMessage(error, fallbackMessage);
        console.error(consoleMessage, error);
        return errorMessage;
    }

    function handleTextureLoadFailure({
        error,
        consoleMessage,
        alertPrefix = null,
        showAccessDeniedModal = false,
    } = {}) {
        const errorMessage = logRibbonViewFailure(consoleMessage, error);

        if (showAccessDeniedModal && (errorMessage.includes('Not authenticated') || errorMessage.includes('Access denied'))) {
            app.showBetaModal('access-denied');
            return;
        }

        if (alertPrefix) {
            alert(`${alertPrefix}${errorMessage}`);
        }
    }

    async function withTextureLoading(message, task) {
        await startTextureLoading(message);

        try {
            return await task();
        } finally {
            finishTextureLoading();
        }
    }

    async function performCloudTextureLoad(texture) {
        try {
            if (!texture?.id) {
                throw new Error('Texture id is required');
            }

            const { cacheCloudTextureInBackground, getCachedTextureTiles, resolveTextureLoadTarget } = await import('../services/textureCacheCoordinator.js');
            const resolvedTexture = await resolveTextureLoadTarget({
                texture,
                getLocalTextureSet,
                getLocalTiles: getTiles,
                getCachedLocalId,
                onInvalidCachedLocal: async ({ cloudTextureId }) => {
                    await evictCachedTexture(cloudTextureId);
                },
                fetchRemoteTextureSet: fetchTextureSetById,
                includeLocalTiles: true,
                preferSessionCache: true,
            });

            if (resolvedTexture.kind === 'remote' && (!resolvedTexture.textureSet || !resolvedTexture.textureSet.tiles || resolvedTexture.textureSet.tiles.length === 0)) {
                throw new Error('No tiles found in texture set');
            }

            if (resolvedTexture.hasDriveTiles && !isAuthenticated.value) {
                app.showBetaModal('texture-auth');
                return false;
            }

            const textureRecord = {
                ...(resolvedTexture.textureSet || {}),
                ...(texture || {}),
                id: texture?.id || resolvedTexture.textureSet?.id || null,
            };

            const success = resolvedTexture.kind === 'session'
                ? await threeCanvasRef.value?.loadTexturesFromSession(resolvedTexture.textureSet, resolvedTexture.sessionTileEntry || null, handleTextureLoadProgress)
                : resolvedTexture.kind === 'remote'
                    ? await threeCanvasRef.value?.loadTexturesFromRemote(resolvedTexture.textureSet, handleTextureLoadProgress)
                    : await threeCanvasRef.value?.loadTexturesFromTileRecords(resolvedTexture.textureSet, resolvedTexture.localTiles, handleTextureLoadProgress);

            if (!success) {
                throw new Error('Texture data is incomplete or unreadable.');
            }

            applyLoadedTextureState({
                source: 'cloud',
                texture: textureRecord,
                isCached: resolvedTexture.kind === 'cached-local',
                thumbnailUrl: resolvedTexture.textureSet?.thumbnail_url || textureRecord.thumbnail_url || null,
                metadata: {
                    id: textureRecord.id,
                    name: resolvedTexture.textureSet?.name || textureRecord.name || '',
                    description: resolvedTexture.textureSet?.description || textureRecord.description || '',
                },
            });

            if (resolvedTexture.kind === 'remote') {
                const tileEntry = getCachedTextureTiles(resolvedTexture.textureSet);
                const tileManagerRef = threeCanvasRef.value?.tileManager;
                const tm = tileManagerRef?.value ?? tileManagerRef;
                cacheCloudTextureInBackground({
                    texture: textureRecord,
                    textureSet: resolvedTexture.textureSet,
                    cacheCloudTexture,
                    tileEntry,
                    tileManager: tm,
                    logPrefix: '[RibbonView]',
                });
            }

            console.log('[RibbonView] Remote texture loaded successfully');
            return true;
        } catch (error) {
            handleTextureLoadFailure({
                error,
                consoleMessage: '[RibbonView] Failed to load remote texture:',
                alertPrefix: 'Failed to load texture: ',
                showAccessDeniedModal: true,
            });
            return false;
        }
    }

    // Handle texture selection from browser
    async function handleTextureSelect(texture) {
        console.log('[RibbonView] Loading remote texture:', texture?.name || texture?.id);
        return await withTextureLoading('Loading...', async () => {
            return await performCloudTextureLoad(texture);
        });
    }

    // GPU device-loss recovery
    const isDeviceLost = computed(() => threeCanvasRef.value?.isDeviceLost?.value ?? false);

    async function handleDeviceLostRestart() {
        threeCanvasRef.value?.teardownViewer();
        await threeCanvasRef.value?.reinitialize();
    }

    // Handle applying a newly created texture 
    async function handleApplyCreatedTexture(texture) {
        console.log('[RibbonView] Applying created texture:', texture);

        // Close the texture creator panel
        closeCreateTextureMode();

        if (texture?.source === 'local' || texture?.isLocal) {
            await handleLocalTextureSelect(texture);
            return;
        }

        // Load the texture using the same mechanism as the texture browser
        await handleTextureSelect(texture);
    }
</script>

<template>
    <div
        class="ribbon-view"
        :class="{ 'ribbon-view--finishing-capture': showFinishCapture,
            'ribbon-view--loop-with-menu': loopDetailsOpen && compactMenuPath }"
        @keydown.esc="handleCompactMenuEscape"
    >
        <!-- Checkerboard for drawing mode -->
        <div
            class="checkerboard"
            :class="{ visible: app.isDrawingMode }"
        ></div>

        <!-- Renderer indicator (debug mode) -->
        <RendererIndicator />

        <!-- Header with logo and auth -->
        <AppHeader
            :camera-active="isCameraIndicatorVisible"
            :camera-dismiss-label="cameraDismissLabel"
            :navigation-model="headerNavigationModel"
            :panel-title="activePanelTitle"
            :viewer-title="viewerHeaderTitle"
            :viewer-title-model="viewerHeaderTitleModel"
            :compact-menu-available="compactMenuAvailable"
            :compact-menu-open="Boolean(compactMenuPath)"
            @request-toggle-compact-menu="compactMenuPath = compactMenuPath ? null : []"
            @request-navigation-dismiss="handleNavigationDismiss"
            @request-navigation-exit="handleNavigationExit"
            @request-close-realtime-mode="handleRealtimeClose"
            @request-close-panel="handleHeaderPanelClose"
            @request-viewer-title-kind-activate="handleViewerTitleKindActivate"
            @request-viewer-title-drawing-activate="handleViewerTitleDrawingActivate"
            @request-viewer-title-texture-activate="handleViewerTitleTextureActivate"
            @request-turn-off-camera="handleTurnOffCamera"
        />

        <ChromeButton
            v-if="app.isFullscreen"
            type="button"
            class="viewer-exit-fullscreen"
            aria-label="Exit fullscreen"
            @click="toggleViewerFullscreen"
        >
            <span class="material-symbols-outlined" aria-hidden="true">fullscreen_exit</span>
        </ChromeButton>

        <PresetBrowser v-if="presetBrowserVisible" :busy="presetBusy" :revision="presetLibraryRevision"
            @request-close="app.hidePresetBrowser" @request-open="handlePresetOpen" @request-save="openPresetSave()" @request-copy="copyPresetLink" />
        <PresetSaveDialog v-if="presetSaveVisible" v-model:visible="presetSaveVisible" :capture="presetCapture"
            :busy="presetBusy" :progress="presetProgress" :error="presetError" :link="presetLink" :initial-visibility="presetInitialVisibility"
            @save="handleSavePreset" @copy="copyPresetLink()" @share="nativeSharePreset" />

        <!-- Three.js canvas -->
        <ThreeCanvas
            ref="threeCanvasRef"
            :renderer-type="app.rendererType"
            :defer-default-texture="Boolean(requestedPresetId)"
            :initialize-scene="handleThreeInitialized"
        />

        <!-- Drawing canvas overlay -->
        <DrawCanvas
            ref="drawCanvasRef"
            :active="app.isDrawingMode"
            @drawing-complete="handleDrawingComplete"
        />

        <WalkCanvas
            ref="walkCanvasRef"
            :active="app.isWalkMode"
        />

        <!-- Countdown display (numbers in center of screen) -->
        <CountdownNumbers />

        <!-- Countdown progress bar -->
        <CountdownProgressBar />

        <Button
            v-if="showFinishCapture"
            type="button"
            severity="success"
            class="viewer-finish-capture rivvon-workflow-button"
            :aria-label="app.isWalkMode ? 'Finish walk and create ribbon' : 'Finish drawing and create ribbons'"
            @click="app.isWalkMode ? finishWalk() : finishDrawing()"
        >
            <span class="material-symbols-outlined" aria-hidden="true">check</span>
            <span>{{ app.isWalkMode ? 'Finish walk' : 'Finish drawing' }}</span>
        </Button>

        <ViewerMenu
            v-if="!threeCanvasRef?.cameraMotion?.isRecording?.value"
            :cinematic-playing="threeCanvasRef?.cinematicCamera?.isPlaying?.value ?? false"
            :cinematic-roi-count="threeCanvasRef?.cinematicCamera?.roiCount?.value ?? 0"
            :camera-motion-recording="threeCanvasRef?.cameraMotion?.isRecording?.value ?? false"
            :camera-motion-playing="threeCanvasRef?.cameraMotion?.isPlaying?.value ?? false"
            :camera-motion-previewing="threeCanvasRef?.cameraMotion?.isPreviewing?.value ?? false"
            :camera-motion-has-recording="threeCanvasRef?.cameraMotion?.hasRecording?.value ?? false"
            :camera-motion-duration="threeCanvasRef?.cameraMotion?.duration?.value ?? 0"
            :camera-motion-current-time="threeCanvasRef?.cameraMotion?.currentTime?.value ?? 0"
            :camera-motion-sample-count="threeCanvasRef?.cameraMotion?.sampleCount?.value ?? 0"
            :camera-motion-closure-duration="threeCanvasRef?.cameraMotion?.closureDuration?.value ?? 0"
            :technical-overlay="showTechnicalOverlay"
            :compact-menu-path="compactMenuPath"
            :loop-details="viewerLoopDetails"
            :loop-details-open="loopDetailsOpen"
            :loop-setting-target="loopSettingTarget"
            :fullscreen-available="viewerFullscreenAvailable"
            :background-reset-disabled="imageBusy || app.isApplyingBackgroundImage"
            :audio-creator-mode="audioCreatorMode"
            :can-share-view-url="canShareCurrentViewUrl"
            :export-image-visible="showExportImageDialog"
            :export-video-visible="showExportDialog"
            :navigation-can-go-back="navigationCanGoBack"
            :navigation-can-exit-workflow="navigationCanExitWorkflow"
            :navigation-has-active-workflow="navigationHasActiveWorkflow"
            @request-enter-draw-mode="enterDrawMode"
            @request-enter-walk-mode="enterWalkMode"
            @request-enter-contour-mode="enterContourMode"
            @request-open-drawing-browser="openDrawingBrowser"
            @request-open-preset-browser="app.showPresetBrowser"
            @request-save-preset="openPresetSave()"
            @request-open-audio-creator="openAudioCreator"
            @request-open-audio-recorder="() => openAudioCreator('record')"
            @request-open-texture-file="openCreateTextureFileMode"
            @request-open-texture-camera="openCreateTextureCameraMode"
            @request-close-realtime-mode="handleRealtimeClose"
            @request-viewer-control-mode-change="handleViewerControlModeChange"
            @request-reset-settings="handleSettingsReset"
            @request-toggle-flow="toggleFlow"
            @request-open-text-panel="app.showTextPanel"
            @request-open-emoji-picker="app.showEmojiPicker"
            @request-open-logo-picker="openLogoPicker()"
            @request-open-sine-wave-panel="openSineWavePanel"
            @request-open-clock-panel="openClockPanel"
            @request-open-mobius-panel="openMobiusPanel"
            @request-open-texture-browser="openTextureBrowser"
            @request-import-file="openFileImport"
            @request-close-export-image="handleExportPanelClose"
            @request-close-export-video="handleExportPanelClose"
            @request-share-view-url="handleShareCurrentViewUrl"
            @request-navigation-back="handleNavigationBack"
            @request-navigation-exit="handleNavigationExit"
            @request-compact-menu-navigation="compactMenuPath = $event"
            @request-loop-details="openLoopDetails"
            @request-loop-setting="openLoopSetting"
            @request-fullscreen="toggleViewerFullscreen"
            @request-export-image="handleExportImage"
            @request-export-video="handleExportVideo"
            @request-cinematic-capture="handleCinematicCapture"
            @request-cinematic-toggle="handleCinematicToggle"
            @request-cinematic-clear="handleCinematicClear"
            @request-motion-record="handleCameraMotionRecord"
            @request-motion-playback="handleCameraMotionPlayback"
            @request-motion-clear="handleCameraMotionClear"
            @request-motion-seek="handleCameraMotionSeek"
            @request-technical-overlay-toggle="showTechnicalOverlay = !showTechnicalOverlay"
        />

        <Transition name="fade">
            <div
                v-if="threeCanvasRef?.cameraMotion?.isRecording?.value"
                class="camera-motion-recording-overlay"
                role="status"
                aria-live="polite"
            >
                <span class="camera-motion-recording-dot" aria-hidden="true"></span>
                <span class="camera-motion-recording-label">Recording camera motion</span>
                <Button
                    type="button"
                    variant="text"
                    class="camera-motion-recording-stop"
                    aria-label="Stop recording camera motion"
                    @click="handleCameraMotionRecord"
                >
                    <span class="material-symbols-outlined" aria-hidden="true">stop</span>
                    <span>Stop</span>
                </Button>
            </div>
        </Transition>

        <ViewerOverlayStack ref="overlayStack">
            <ViewerLoopOverlay v-if="loopDetailsOpen" ref="loopOverlay" :info="viewerLoopDetails" :summary="viewerLoopSummary"
                @dismiss="dismissLoopDetails" @open-setting="openLoopSetting" />
            <ViewerPlaybackControls
                v-if="showViewerPlayback"
                :paused="threeCanvasRef?.playbackPaused"
                :disabled="viewerPlaybackDisabled"
                @toggle="threeCanvasRef?.togglePlayback()"
                @step="threeCanvasRef?.stepPlayback($event)"
            />
            <TextureMetadataOverlay
                :visible="showTextureMetadataOverlay"
                :title="app.currentTextureName"
                :description="app.currentTextureDescription"
            />
            <ViewerAudioControls v-model:captions-enabled="viewerCaptionsEnabled" :audio="viewerAudio" />
            <ViewerTechnicalOverlay
                :cinematic-camera="threeCanvasRef?.cinematicCamera"
                :head-tracking="threeCanvasRef?.headTracking"
                :viewer-control-mode="app.viewerControlMode"
                :visible="showTechnicalOverlay"
                :fps="threeCanvasRef?.fps ?? 0"
                :perf-telemetry="threeCanvasRef?.perfTelemetry ?? null"
                @dismiss="showTechnicalOverlay = false"
            />
        </ViewerOverlayStack>

        <div v-if="viewerCaptions?.length" class="viewer-captions" :class="{ 'viewer-captions--immersive': app.captionAppearance.immersive }">
            <ImmersiveAudioCaptions v-if="app.captionAppearance.immersive" :captions="viewerCaptions"
                :time="viewerAudio.state.currentTime" :duration="viewerAudio.state.duration" />
            <AudioCaptionText v-else :captions="viewerCaptions" :time="viewerAudio.state.currentTime" />
        </div>

        <!-- Hidden file input -->
        <input
            ref="fileInputRef"
            type="file"
            accept=".svg,.zip"
            style="display: none"
            @change="handleFileImport"
        />

        <input
            ref="textureVideoInputRef"
            type="file"
            :accept="VIDEO_FILE_ACCEPT"
            style="display: none"
            @change="handleTextureVideoImport"
        />

        <!-- Modals -->
        <TextInputPanel
            ref="textInputPanelRef"
            v-model:visible="textPanelVisible"
            @request-generate="handleTextGenerate"
        />
        <EmojiPickerPanel
            ref="emojiPickerPanelRef"
            v-model:visible="emojiPickerVisible"
            @request-generate="handlePickedDrawing('emoji', $event)"
        />
        <LogoPickerPanel
            v-if="logoPickerVisible"
            :initial-search="logoPickerSearch"
            @request-close="app.hideLogoPicker"
            @request-generate="handlePickedDrawing('logo', $event)"
        />
        <ContourPanel
            v-if="contourPanelVisible"
            :active="contourPanelVisible"
            @contour-complete="handleContourGenerate"
        />
        <SineWavePanel
            v-if="sineWavePanelVisible"
            :active="sineWavePanelVisible"
            @request-close="app.hideSineWavePanel"
            @settings-change="handleProceduralSettingsChange"
        />
        <MobiusPanel
            v-if="mobiusPanelVisible"
            :active="mobiusPanelVisible"
            @request-close="app.hideMobiusPanel"
            @settings-change="handleProceduralSettingsChange"
            @save-drawing="saveMobiusDrawing"
        />
        <ClockPanel
            v-if="clockPanelVisible"
            :active="clockPanelVisible"
            @request-close="app.hideClockPanel"
            @settings-change="handleProceduralSettingsChange"
        />
        <DrawingBrowser
            v-if="drawingBrowserVisible"
            :visible="drawingBrowserVisible"
            @request-close="app.hideDrawingBrowser"
            @request-select="handleSavedDrawingSelect"
        />
        <TextureOverviewPanel
            v-if="textureOverviewSelection?.texture"
            :texture="textureOverviewSelection.texture"
            :source="textureOverviewSelection.source"
            :is-cached="textureOverviewSelection.isCached"
            @request-apply="handleTextureOverviewApply"
            @request-close="closeTextureOverview"
            @request-export-preview="handleTexturePreviewExport"
        />
        <TextureBrowser
            v-if="textureBrowserVisible"
            :visible="textureBrowserVisible"
            :initial-tab="textureBrowserInitialTab"
            @request-close="app.hideTextureBrowser"
            @request-open-overview="openTextureOverview"
            @request-select="handleTextureSelect"
            @request-select-local="handleLocalTextureSelect"
            @request-select-multi="handleMultiTextureSelect"
        />

        <VideoGalleryPanel
            v-if="isVideoGalleryRoute"
        />

        <VideoPlayerPanel
            v-if="isVideoPlayerRoute"
            @video-title-change="handleVideoPlayerTitleChange"
        />

        <ClipLibraryPanel v-if="isClipLibraryRoute" :can-apply="isReady && !imageBusy" @apply="applyLibraryImage" @close="closeImageLibrary" @deleted="handleClipDeleted" />
        <ImageLibraryPanel v-else-if="isImageLibraryRoute" :can-apply="isReady && !imageBusy" @apply="applyLibraryImage" @close="closeImageLibrary" @deleted="handleImageDeleted" />

        <AudioLibraryPanel
            v-if="isAudioLibraryRoute"
            @request-use-audio="handleAudioActivate"
        />

        <AudioPlayerPanel
            v-if="isAudioPlayerRoute"
            @request-use-audio="handleAudioActivate"
        />

        <!-- Full-page texture creator panel (like drawing mode) -->
        <TextureCreator
            ref="textureCreatorRef"
            v-if="textureCreatorVisible"
            :active="textureCreatorVisible"
            :launch-source="textureCreatorLaunchSource"
            :photos-launch="textureCreatorPhotosLaunch"
            @photos-launch-consumed="textureCreatorPhotosLaunch = null"
            @navigation-state-change="handleTextureCreatorNavigationStateChange"
            @request-close="closeCreateTextureMode"
            @request-apply-realtime-texture="handleRealtimeApplyFromTextureCreator"
            @request-apply-texture="handleApplyCreatedTexture"
        />

        <AudioCreator
            v-if="audioCreatorVisible"
            :initial-mode="audioCreatorMode"
            @mode-change="handleAudioCreatorModeChange"
            @request-close="app.hideAudioCreator"
        />

        <!-- Full-page Realtime Sampler -->
        <RealtimeSampler
            v-if="realtimeSamplerVisible"
            :active="realtimeSamplerVisible"
            @request-apply="handleRealtimeApply"
            @request-close="handleRealtimeClose"
        />

        <BetaModal />

        <!-- GPU device lost recovery overlay -->
        <DeviceLostOverlay
            :visible="isDeviceLost"
            @request-restart="handleDeviceLostRestart"
        />

        <!-- Export Video Dialog -->
        <ExportVideoDialog
            v-if="showExportDialog"
            v-show="!isImageLibraryRoute"
            :visible="showExportDialog"
            :export-info="exportInfo"
            :preflight="videoPreflight"
            :is-preflighting="isPreflightingVideo"
            :initial-settings="exportDialogInitialSettings"
            :is-encoding="!!exportAbortController"
            :export-status="videoExportStatus"
            :active-encoder="activeVideoEncoder"
            :encoded-filename="encodedVideoExport.filename"
            :encoded-size="encodedVideoExport.size"
            :draft-storage="encodedVideoDraft?.storage"
            :colour-report="encodedVideoExport.colourReport"
            :can-share="canImageShare"
            :can-publish="isAuthenticated && isAdmin"
            :is-authenticated="isAuthenticated"
            :publish-state="videoPublishState"
            :can-save-to-drive="isAuthenticated"
            :drive-state="videoDriveState"
            @update:visible="handleExportVideoDialogVisibleChange"
            @request-export="handleExportConfirm"
            @request-preflight="handleVideoPreflight"
            @request-download="handleDownloadEncodedVideo"
            @request-share="handleShareEncodedVideo"
            @request-publish="openVideoPublicationDialog"
            @request-cancel-publish="handleCancelVideoPublish"
            @request-open-published="handleOpenPublishedVideo"
            @request-save-to-drive="handleSaveEncodedVideoToDrive"
            @request-cancel-drive="handleCancelVideoDriveSave"
            @request-open-drive="handleOpenDriveVideo"
            @request-open-drafts="openVideoDrafts"
            @request-retry-save="videoDrafts.saveDraft(encodedVideoExport.id)"
            @request-cancel="handleCancelVideoExport"
            @settings-change="handleVideoExportSettingsChange"
        />

        <VideoPublicationDialog
            v-if="showVideoPublishDialog"
            :visible="showVideoPublishDialog"
            draft
            :file="encodedVideoExport.blob"
            :filename="encodedVideoExport.filename"
            :metadata="{
                width: encodedVideoExport.settings?.width,
                height: encodedVideoExport.settings?.height,
                duration: encodedVideoExport.settings?.resolvedDuration || encodedVideoExport.settings?.duration,
            }"
            :initial-name="encodedVideoExport.filename.replace(/\.[^.]+$/, '')"
            :is-uploading="videoPublishState.isPublishing"
            :progress="videoPublishState.progress"
            :status="videoPublishState.status"
            :error="videoPublishState.error"
            @update:visible="closeVideoPublicationDialog"
            @submit="handlePublishEncodedVideo"
            @cancel="cancelVideoPublicationDialog"
        />

        <ExportImageDialog
            :visible="showExportImageDialog"
            :image-data-url="exportImagePreview.dataURL"
            :filename="exportImagePreview.filename"
            :image-width="exportImagePreview.width"
            :image-height="exportImagePreview.height"
            :can-share="canImageShare"
            @update:visible="handleExportImageDialogVisibleChange"
            @request-recapture-preview="handleRecaptureExportImagePreview"
            @request-download="handleDownloadExportImage"
            @request-share="handleShareExportImage"
        />

        <Toast position="top-center" />

        <!-- Loading overlay for texture loading or viewer reinitialization -->
        <Transition name="fade">
            <div
                v-if="imageBusy || isLoadingTexture || app.isReinitializing || (presetBusy && !presetSaveVisible)"
                class="loading-overlay"
                :class="{ 'loading-overlay--preset': presetBusy && !presetSaveVisible }"
            >
                <LoadingIndicator
                    class="loading-content"
                    :message="imageBusy ? 'Loading background media…' : isLoadingTexture || app.isReinitializing ? (loadingMessage || 'Loading...') : (presetProgress || 'Preparing preset…')"
                    :status-text="isLoadingTexture ? loadingStatusText : ''"
                />
            </div>
        </Transition>

        <Transition name="fade">
            <div
                v-if="app.isFlowTransitioning || app.isGeometryRebuilding"
                class="loading-overlay loading-overlay--flow"
            >
                <LoadingIndicator
                    class="loading-content"
                    :message="app.isGeometryRebuilding ? 'Building grid pattern…' : 'Preparing conveyor flow…'"
                />
            </div>
        </Transition>
    </div>
</template>

<style scoped>
    .ribbon-view {
        --viewer-bottom-inset: env(safe-area-inset-bottom, 0px);
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        /* Allow pointer events to pass through to Three.js canvas underneath */
        pointer-events: none;
    }

    .ribbon-view--finishing-capture {
        --viewer-capture-button-height: var(--rivvon-button-height, 2.75rem);
        --viewer-bottom-inset: calc(env(safe-area-inset-bottom, 0px) + var(--viewer-capture-button-height) + 0.5rem);
    }

    .ribbon-view--loop-with-menu {
        --viewer-overlay-stack-layer: 9;
        --viewer-overlay-stack-width: calc(100% - 27rem);
    }

    /* On narrow screens the overlays and compact menu share the available height. */
    @media (max-width: 60rem) {
        .ribbon-view--loop-with-menu {
            --viewer-loop-overlay-space: min(40dvh, 18rem);
            --viewer-overlay-top-gap: 0px;
            --viewer-overlay-stack-width: initial;
            --viewer-overlay-stack-limit: var(--viewer-loop-overlay-space);
            --viewer-compact-menu-offset: calc(var(--viewer-loop-overlay-space) + 0.5rem);
        }
    }

    .viewer-captions {
        position: absolute;
        inset-inline: max(1rem, env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
        inset-block-end: calc(var(--viewer-bottom-inset) + 0.5rem);
        max-inline-size: 52rem;
        margin-inline: auto;
        z-index: 4;
        pointer-events: none;
    }

    .viewer-captions--immersive {
        inset: 0;
        max-inline-size: none;
    }

    /* Re-enable pointer events only on specific interactive containers */
    .ribbon-view :deep(.app-header),
    .ribbon-view :deep(.export-image-panel.active),
    .ribbon-view :deep(.export-video-panel.active),
    .ribbon-view :deep(.tools-panel.active),
    .ribbon-view :deep(.about-panel.active),
    .ribbon-view :deep(.how-it-works-panel),
    .ribbon-view :deep(.text-input-panel.active),
    .ribbon-view :deep(.beta-modal),
    .ribbon-view :deep(.texture-browser.active),
    .ribbon-view :deep(.video-gallery-panel),
    .ribbon-view :deep(.video-player-panel),
    .ribbon-view :deep(.audio-creator-panel),
    .ribbon-view :deep(.audio-library-panel),
    .ribbon-view :deep(.clip-library-panel),
    .ribbon-view :deep(.image-library-panel),
    .ribbon-view :deep(.preset-browser),
    .ribbon-view :deep(.audio-player-panel),
    .ribbon-view :deep(.texture-creator-panel.active),
    .ribbon-view :deep(.realtime-panel.active),
    .ribbon-view :deep(.draw-canvas.active),
    .ribbon-view :deep(.walk-canvas.active),
    .ribbon-view .loading-overlay {
        pointer-events: auto;
    }

    .viewer-finish-capture {
        position: absolute;
        inset-block-end: calc(env(safe-area-inset-bottom, 0px) + 0.5rem);
        inset-inline-start: 50%;
        transform: translateX(-50%);
        z-index: 10;
        height: var(--viewer-capture-button-height);
        pointer-events: auto;
    }

    .viewer-exit-fullscreen {
        position: absolute;
        inset-block-start: 0;
        inset-inline-end: 0;
        z-index: 10;
        pointer-events: auto;
        --rivvon-chrome-button-padding: var(--rivvon-chrome-action-padding);
        background-color: var(--rivvon-chrome-bar-background);
    }

    .camera-motion-recording-overlay {
        position: fixed;
        top: 1rem;
        left: 50%;
        z-index: 11;
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-height: 2.5rem;
        padding: 0.35rem 0.45rem 0.35rem 0.7rem;
        color: rgba(255, 255, 255, 0.92);
        background: rgba(12, 12, 12, 0.82);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 999px;
        box-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.3);
        backdrop-filter: blur(10px);
        pointer-events: auto;
        transform: translateX(-50%);
    }

    .camera-motion-recording-dot {
        width: 0.55rem;
        height: 0.55rem;
        flex: 0 0 auto;
        background: #ff4d5e;
        border-radius: 50%;
        box-shadow: 0 0 0 0.2rem rgba(255, 77, 94, 0.16);
        animation: camera-motion-recording-pulse 1.4s ease-in-out infinite;
    }

    .camera-motion-recording-label {
        font-size: 0.78rem;
        font-weight: 600;
        letter-spacing: 0.01em;
        white-space: nowrap;
    }

    .camera-motion-recording-stop {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        min-height: var(--rivvon-button-height-compact);
        padding: 0.2rem 0.6rem;
        color: var(--rivvon-button-text-color);
        background: var(--rivvon-button-surface-hover);
        border: 1px solid var(--rivvon-button-border-color);
        border-radius: var(--rivvon-button-inline-radius);
        font: inherit;
        font-size: 0.74rem;
        font-weight: 600;
        transition: var(--rivvon-button-transition);
    }

    .camera-motion-recording-stop:hover {
        background: color-mix(in srgb, var(--rivvon-button-text-color) 20%, transparent);
    }

    .camera-motion-recording-stop:focus-visible {
        outline: none;
        box-shadow: var(--rivvon-button-focus-ring);
    }

    .camera-motion-recording-stop .material-symbols-outlined {
        font-size: 1rem;
    }

    @keyframes camera-motion-recording-pulse {
        0%,
        100% {
            opacity: 1;
            transform: scale(1);
        }

        50% {
            opacity: 0.5;
            transform: scale(0.82);
        }
    }

    .checkerboard {
        position: fixed;
        inset: 0;
        z-index: 1;
        pointer-events: none;
        opacity: 0;
        background-color: #1a1a1a;
        background-image:
            linear-gradient(45deg, #222 25%, transparent 25%),
            linear-gradient(-45deg, #222 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #222 75%),
            linear-gradient(-45deg, transparent 75%, #222 75%);
        background-size: 20px 20px;
        background-position: 0 0, 0 10px, 10px -10px, -10px 0px;
        transition: opacity 0.3s ease;
    }

    .checkerboard.visible {
        opacity: 1;
    }

    /* Loading overlay */
    .loading-overlay {
        position: fixed;
        inset: 0;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.7);
        backdrop-filter: blur(8px);
    }

    .loading-overlay--flow {
        background: #080808;
        backdrop-filter: none;
    }

    /* Preset loading must cover its library (z-index 8) and viewer chrome (10). */
    .loading-overlay--preset {
        z-index: 11;
    }

    /* Fade transition */
    .fade-enter-active,
    .fade-leave-active {
        transition: opacity 0.3s ease;
    }

    .fade-enter-from,
    .fade-leave-to {
        opacity: 0;
    }
</style>
