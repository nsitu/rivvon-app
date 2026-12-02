<script setup>
    import { ref, computed, nextTick, onMounted, onBeforeUnmount, watch, inject, useId } from 'vue';
    import { CLIP_LIBRARY_KEY } from '../../services/clipService.js';
    import { IMAGE_LIBRARY_KEY } from '../../services/imageService.js';
    import Button from 'primevue/button';
    import ChromeButton from '../shared/ChromeButton.vue';
    import CompactViewerMenu from './CompactViewerMenu.vue';
    import PanelActionBar from '../shared/PanelActionBar.vue';
    import CinematicCameraControls from './CinematicCameraControls.vue';
    import CameraMotionControls from './CameraMotionControls.vue';
    import ScrollPanel from 'primevue/scrollpanel';
    import Select from 'primevue/select';
import InputNumber from 'primevue/inputnumber';
    import ToggleSwitch from 'primevue/toggleswitch';
    import AnimationSettingsControls from './AnimationSettingsControls.vue';
    import AudioSettingsControls from './AudioSettingsControls.vue';
    import AboutPanel from './AboutPanel.vue';
    import GeometrySettingsControls from './GeometrySettingsControls.vue';
    import LightingSettingsControls from './LightingSettingsControls.vue';
    import TextureSettingsControls from './TextureSettingsControls.vue';
    import TransparencyMaskingControls from './TransparencyMaskingControls.vue';
    import ViewerSettingsControls from './ViewerSettingsControls.vue';
    import { EXPORT_LOGO_CORNER_OPTIONS } from '../../modules/viewer/exportLogoOverlay.js';
    import {
        EXPORT_ASPECT_RATIO_OPTIONS,
        getExportResolutionOptions,
        normalizeExportDimensionSettings,
    } from '../../modules/viewer/exportVideoDimensions.js';
    import { createViewerContexts, resolveOrderedContext } from '../../modules/viewer/viewerHeaderContext.js';
    import { useViewerStore } from '../../stores/viewerStore';
    import { useSlyceStore } from '../../stores/slyceStore';
    import { useGoogleAuth } from '../../composables/shared/useGoogleAuth';
    import { isVideoFile } from '../../modules/slyce/videoFile.js';
    import { openGooglePhotosWindow } from '../../services/googlePhotos.js';
    import { useRouter } from 'vue-router';

    const imageLibrary = inject(IMAGE_LIBRARY_KEY, null);
    const clipLibrary = inject(CLIP_LIBRARY_KEY, null);
    const app = useViewerStore();
    const slyce = useSlyceStore();
    const router = useRouter();
    const { user, isAuthenticated, logout } = useGoogleAuth();

    const showInfoDialog = ref(false);
    const isFinePointerDevice = ref(false);
    let finePointerMediaQuery = null;

    function handleFinePointerChange(event) {
        isFinePointerDevice.value = Boolean(event.matches);
    }

    function handleAbout() {
        closeCompactMenu();
        app.hideToolsPanel();
        app.showAboutPanel();
    }

    function handleLoginClick() {
        closeCompactMenu();
        app.hideToolsPanel();
        app.showBetaModal();
    }

    function handleLogout() {
        closeCompactMenu();
        app.hideToolsPanel();
        logout();
    }

    // Detect touch device to disable tooltips on mobile
    // Uses pointer: coarse media query which is more reliable than touch event detection
    const isTouchDevice = computed(() => {
        if (typeof window === 'undefined') return false;
        return window.matchMedia('(pointer: coarse)').matches;
    });

    // Helper to conditionally return tooltip text (null disables tooltip)
    const tip = (text) => isTouchDevice.value ? null : text;

    function closeLaunchers() {
        emit('request-toolbar-overlay-change', null);
    }

    function closeCompactMenu() {
        if (props.compactMenuPath) emit('request-compact-menu-navigation', null);
    }

    function requestCinematicAction(event) {
        closeCompactMenu();
        emit(event);
    }

    function hideAboutIfActive() {
        if (isToolbarContextActive('about')) {
            app.hideAboutPanel();
        }
    }

    function toggleLauncher(name) {
        const nextLauncher = props.activeToolbarOverlay === name ? null : name;

        if (!nextLauncher) {
            closeLaunchers();
            return;
        }

        if (props.exportImageVisible || props.exportVideoVisible) {
            return;
        }

        hideAboutIfActive();
        app.hideToolsPanel();
        emit('request-toolbar-overlay-change', nextLauncher);
    }

    const exportAspectRatioOptions = EXPORT_ASPECT_RATIO_OPTIONS;

    const exportDimensionSettings = computed(() => normalizeExportDimensionSettings({
        aspectRatioPreset: app.exportAspectRatioPreset,
        resolutionPreset: app.exportResolutionPreset,
        customWidth: app.exportCustomWidth,
        customHeight: app.exportCustomHeight,
    }));

    const exportAspectRatioPresetModel = computed({
        get: () => exportDimensionSettings.value.aspectRatioPreset,
        set: (value) => {
            app.setExportAspectRatioPreset(value);
        }
    });

    const exportResolutionPresetModel = computed({
        get: () => exportDimensionSettings.value.resolutionPreset,
        set: (value) => {
            app.setExportResolutionPreset(value);
        }
    });

    const exportCustomWidthModel = computed({
        get: () => exportDimensionSettings.value.customWidth,
        set: (value) => {
            app.setExportCustomWidth(value);
        }
    });

    const exportCustomHeightModel = computed({
        get: () => exportDimensionSettings.value.customHeight,
        set: (value) => {
            app.setExportCustomHeight(value);
        }
    });

    const exportResolutionOptions = computed(() => getExportResolutionOptions(exportAspectRatioPresetModel.value));
    const exportLogoCornerOptions = EXPORT_LOGO_CORNER_OPTIONS;

    const exportLogoOverlayEnabledModel = computed({
        get: () => app.exportLogoOverlayEnabled,
        set: (value) => {
            app.setExportLogoOverlayEnabled(value);
        }
    });

    const exportLogoOverlayCornerModel = computed({
        get: () => app.exportLogoOverlayCorner,
        set: (value) => {
            app.setExportLogoOverlayCorner(value);
        }
    });

const buildTimestampRaw = import.meta.env.VITE_BUILD_TIMESTAMP || '';

    function formatBuildTimestamp(value) {
        if (!value) return 'Unavailable';

        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return value;

        return new Intl.DateTimeFormat(undefined, {
            dateStyle: 'medium',
            timeStyle: 'medium',
        }).format(parsed);
    }

    const buildTimestampDisplay = computed(() => formatBuildTimestamp(buildTimestampRaw));

    function handleImport(type) {
        closeLaunchers();
        app.hideToolsPanel();
        emit('request-import-file', type);
    }

    function handleExportImage() {
        closeLaunchers();
        app.hideToolsPanel();
        emit('request-export-image');
    }

    function handleExportVideo() {
        closeLaunchers();
        app.hideToolsPanel();
        emit('request-export-video');
    }

    function handleShareViewUrl() {
        closeLaunchers();
        app.hideToolsPanel();
        emit('request-share-view-url');
    }

    function handleOpenGallery() {
        closeLaunchers();
        app.hideToolsPanel();
        router.push({ name: 'video-gallery' });
    }

    function handleOpenAudioLibrary() {
        closeLaunchers();
        app.hideToolsPanel();
        router.push({ name: 'audio-library' });
    }

    // Cinematic camera props (reactive state from composable)
    const props = defineProps({
        cinematicPlaying: { type: Boolean, default: false },
        cinematicRoiCount: { type: Number, default: 0 },
        cameraMotionRecording: { type: Boolean, default: false },
        cameraMotionPlaying: { type: Boolean, default: false },
        cameraMotionPreviewing: { type: Boolean, default: false },
        cameraMotionHasRecording: { type: Boolean, default: false },
        cameraMotionDuration: { type: Number, default: 0 },
        cameraMotionCurrentTime: { type: Number, default: 0 },
        cameraMotionSampleCount: { type: Number, default: 0 },
        cameraMotionClosureDuration: { type: Number, default: 0 },
        technicalOverlay: { type: Boolean, default: false },
        activeToolbarOverlay: { type: String, default: null },
        compactMenuPath: { type: Array, default: null },
        fullscreenAvailable: Boolean,
        backgroundResetDisabled: Boolean,
        audioCreatorMode: {
            type: String,
            default: 'file',
            validator: (value) => ['file', 'record'].includes(value),
        },
        canShareViewUrl: { type: Boolean, default: false },
        exportImageVisible: { type: Boolean, default: false },
        exportVideoVisible: { type: Boolean, default: false },
        navigationCanGoBack: { type: Boolean, default: false },
        navigationCanExitWorkflow: { type: Boolean, default: false },
        navigationHasActiveWorkflow: { type: Boolean, default: false },
        navigationWorkflowGroup: { type: String, default: null },
    });

    // Store-backed settings sections write directly to Pinia.
    // Any action that requires RibbonView-owned scene, camera, or panel orchestration
    // crosses this boundary as an explicit request event.
    const emit = defineEmits([
        'request-enter-draw-mode',
        'request-enter-walk-mode',
        'request-enter-contour-mode',
        'request-open-drawing-browser',
        'request-open-preset-browser',
        'request-save-preset',
        'request-toggle-flow',
        'request-open-text-panel',
        'request-open-emoji-picker',
        'request-open-sine-wave-panel',
        'request-open-clock-panel',
        'request-open-mobius-panel',
        'request-open-texture-file',
        'request-open-texture-camera',
        'request-open-texture-browser',
        'request-open-audio-creator',
        'request-open-audio-recorder',
        'request-close-realtime-mode',
        'request-import-file',
        'request-export-image',
        'request-export-video',
        'request-share-view-url',
        'request-finish-drawing',
        'request-finish-walk',
        'request-viewer-control-mode-change',
        'request-reset-settings',
        'request-cinematic-capture',
        'request-cinematic-toggle',
        'request-cinematic-clear',
        'request-motion-record',
        'request-motion-playback',
        'request-motion-clear',
        'request-motion-seek',
        'request-technical-overlay-toggle',
        'request-close-export-image',
        'request-close-export-video',
        'request-navigation-back',
        'request-navigation-exit',
        'request-toolbar-overlay-change',
        'request-compact-menu-navigation',
        'request-fullscreen',
    ]);

    const isSlyceProcessing = computed(() => Object.keys(slyce.status).length > 0);

    // Check if Slyce processing is active (has status messages)
    const hasExistingTextureFileFlow = computed(() => (
        !!slyce.file
        || Object.keys(slyce.ktx2BlobURLs).length > 0
        || slyce.currentStep !== '1'
    ));

    const viewerToolbarContextMap = computed(() => Object.fromEntries(createViewerContexts(app, {
        order: ['walk', 'draw', 'drawings', 'presets', 'textureCreator', 'audioCreator', 'textureBrowser', 'text', 'emoji', 'contour', 'sineWave', 'clock', 'mobius', 'tools', 'about', 'realtimeSampler'],
        onCloseRealtimeMode: (payload) => emit('request-close-realtime-mode', payload),
        onResetSlyceProcessing: () => slyce.resetProcessing(),
        isSlyceProcessing: isSlyceProcessing.value,
    }).map((context) => [context.id, context])));

    const toolbarBackContexts = computed(() => ([
        {
            id: 'exportImage',
            title: 'Export Image',
            isActive: () => props.exportImageVisible,
            close: () => {
                emit('request-close-export-image');
                return true;
            }
        },
        {
            id: 'exportVideo',
            title: 'Export Video',
            isActive: () => props.exportVideoVisible,
            close: () => {
                emit('request-close-export-video');
                return true;
            }
        },
        {
            id: 'toolbarOverlay',
            title: null,
            isActive: () => Boolean(props.activeToolbarOverlay),
            close: () => {
                closeLaunchers();
                return true;
            }
        },
        viewerToolbarContextMap.value.tools,
        {
            id: 'navigationBack',
            title: null,
            isActive: () => props.navigationCanGoBack,
            close: () => {
                emit('request-navigation-back');
                return true;
            }
        },
        viewerToolbarContextMap.value.walk,
        viewerToolbarContextMap.value.draw,
        viewerToolbarContextMap.value.drawings,
        viewerToolbarContextMap.value.presets,
        viewerToolbarContextMap.value.textureCreator,
        viewerToolbarContextMap.value.audioCreator,
        viewerToolbarContextMap.value.textureBrowser,
        viewerToolbarContextMap.value.text,
        viewerToolbarContextMap.value.emoji,
        viewerToolbarContextMap.value.contour,
        viewerToolbarContextMap.value.sineWave,
        viewerToolbarContextMap.value.clock,
        viewerToolbarContextMap.value.mobius,
        viewerToolbarContextMap.value.realtimeSampler,
        viewerToolbarContextMap.value.about,
    ].filter(Boolean)));

    const toolbarCloseAllContexts = computed(() => ([
        ...toolbarBackContexts.value.filter((context) => ['exportImage', 'exportVideo', 'toolbarOverlay', 'tools'].includes(context.id)),
        {
            id: 'navigationExit',
            title: null,
            isActive: () => props.navigationHasActiveWorkflow && props.navigationCanExitWorkflow,
            close: () => {
                emit('request-navigation-exit');
                return true;
            }
        },
        viewerToolbarContextMap.value.walk,
        viewerToolbarContextMap.value.draw,
        viewerToolbarContextMap.value.drawings,
        viewerToolbarContextMap.value.presets,
        viewerToolbarContextMap.value.textureCreator,
        viewerToolbarContextMap.value.audioCreator,
        viewerToolbarContextMap.value.textureBrowser,
        viewerToolbarContextMap.value.text,
        viewerToolbarContextMap.value.emoji,
        viewerToolbarContextMap.value.contour,
        viewerToolbarContextMap.value.sineWave,
        viewerToolbarContextMap.value.clock,
        viewerToolbarContextMap.value.mobius,
        viewerToolbarContextMap.value.about,
        viewerToolbarContextMap.value.realtimeSampler,
    ]));

    function runActiveContexts(contexts, { firstOnly = false } = {}) {
        if (firstOnly) {
            const activeContext = resolveOrderedContext(contexts);
            return activeContext ? activeContext.close() !== false : true;
        }

        for (const context of contexts) {
            if (!context?.isActive?.()) {
                continue;
            }

            if (context.close?.() === false) {
                return false;
            }
        }

        return true;
    }

    /**
     * Handle the back button press.
     * If Slyce is visible and processing, confirm before cancelling and closing.
     */
    function handleBack() {
        runActiveContexts(toolbarBackContexts.value, { firstOnly: true });
    }

    // Computed: is any panel/mode currently active?
    const hasActiveContext = computed(() => Boolean(resolveOrderedContext(toolbarBackContexts.value)));

    function isToolbarContextActive(contextId) {
        return viewerToolbarContextMap.value[contextId]?.isActive?.() ?? false;
    }

    function isAudioCreatorModeActive(mode) {
        return isToolbarContextActive('audioCreator') && props.audioCreatorMode === mode;
    }

    function toggleAudioCreator(mode, openAction) {
        if (isToolbarContextActive('audioCreator')) {
            if (props.audioCreatorMode === mode) {
                handleBack();
                return;
            }

            // Keep the shared panel open while changing its source workflow.
            closeLaunchers();
            openAction();
            return;
        }

        activateContext(openAction);
    }

    const createGroupActive = computed(() => (
        props.navigationWorkflowGroup === 'draw'
        || isToolbarContextActive('draw')
        || isToolbarContextActive('walk')
        || isToolbarContextActive('text')
        || isToolbarContextActive('emoji')
        || isToolbarContextActive('contour')
        || isToolbarContextActive('sineWave')
        || isToolbarContextActive('clock')
        || isToolbarContextActive('mobius')
        || isToolbarContextActive('textureCreator')
        || isToolbarContextActive('realtimeSampler')
        || props.activeToolbarOverlay === 'create'
    ));

    const browseGroupActive = computed(() => (
        props.navigationWorkflowGroup === 'drawings'
        || isToolbarContextActive('drawings')
        || isToolbarContextActive('presets')
        || isToolbarContextActive('textureBrowser')
        || props.activeToolbarOverlay === 'browse'
    ));

    const compactQuickLoad = computed(() => props.compactMenuPath?.[0] === 'Create'
        && props.compactMenuPath[1] === 'Quick Load');
    const showVideoDropZone = computed(() => (
        compactQuickLoad.value || (props.activeToolbarOverlay === 'create' && isFinePointerDevice.value)
    ));
    const isVideoDragActive = ref(false);
    let videoDragDepth = 0;

    function isFileDrag(event) {
        return Array.from(event.dataTransfer?.types || []).includes('Files');
    }

    function resetVideoDragState() {
        videoDragDepth = 0;
        isVideoDragActive.value = false;
    }

    function handleVideoDragEnter(event) {
        if (!showVideoDropZone.value || !isFileDrag(event)) return;

        event.preventDefault();
        event.stopPropagation();
        videoDragDepth += 1;
        isVideoDragActive.value = true;
    }

    function handleVideoDragOver(event) {
        if (!showVideoDropZone.value || !isFileDrag(event)) return;

        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'copy';
        isVideoDragActive.value = true;
    }

    function handleVideoDragLeave(event) {
        if (!showVideoDropZone.value || !isFileDrag(event)) return;

        event.preventDefault();
        event.stopPropagation();
        videoDragDepth = Math.max(0, videoDragDepth - 1);
        if (videoDragDepth === 0) {
            isVideoDragActive.value = false;
        }
    }

    function handleVideoDrop(event) {
        if (!showVideoDropZone.value) return;

        event.preventDefault();
        event.stopPropagation();
        const file = event.dataTransfer?.files?.[0];
        resetVideoDragState();

        if (isVideoFile(file)) {
            emit('request-open-texture-file', { file });
            if (compactQuickLoad.value) closeCompactMenu();
        }
    }

    watch(showVideoDropZone, (visible) => {
        if (!visible) {
            resetVideoDragState();
        }
    });

    const showFinishCaptureButton = computed(() => {
        if (app.isWalkMode) {
            return app.hasActiveWalkPath;
        }

        return app.isDrawingMode && app.hasActiveStrokes;
    });

    const finishCaptureLabel = computed(() => {
        if (app.isWalkMode) {
            return 'Finish walk and create ribbon';
        }

        return 'Finish drawing and create ribbons';
    });
    const finishCaptureTooltip = computed(() => tip(finishCaptureLabel.value));

    const showToolsPanelCheckmark = computed(() => app.toolsPanelHasChanges);



    function handleToolsPanelCheckmark() {
        app.hideToolsPanel();
    }

    function handleFinishCapture() {
        if (app.isWalkMode) {
            emit('request-finish-walk');
            return;
        }

        emit('request-finish-drawing');
    }

    /**
     * Close any active context before switching to a new one.
     * Returns false if the user cancelled (e.g., Slyce processing confirmation).
     */
    function closeActiveContext() {
        return runActiveContexts(toolbarCloseAllContexts.value);
    }

    function activateContext(action) {
        if (!closeActiveContext()) return;
        closeLaunchers();
        action();
    }

    function openToolsOverlay() {
        if (props.exportImageVisible || props.exportVideoVisible) {
            return;
        }

        closeLaunchers();
        hideAboutIfActive();
        app.showToolsPanel();
    }

    function toggleContextItem(contextId, openAction) {
        if (isToolbarContextActive(contextId)) {
            handleBack();
            return;
        }

        activateContext(openAction);
    }

    function isEditableTarget(target) {
        if (!(target instanceof Element)) {
            return false;
        }

        const tag = target.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') {
            return true;
        }

        return target.isContentEditable || Boolean(target.closest('[contenteditable="true"]'));
    }

    function handleGlobalKeydown(event) {
        if (event.key !== 'Escape') {
            return;
        }

        if (isEditableTarget(event.target)) {
            return;
        }

        if (!hasActiveContext.value) {
            return;
        }

        event.preventDefault();
        handleBack();
    }

    onMounted(() => {
        window.addEventListener('keydown', handleGlobalKeydown);
        setupPanelMasonry();

        if (typeof window.matchMedia !== 'function') {
            return;
        }

        finePointerMediaQuery = window.matchMedia('(pointer: fine) and (min-width: 769px)');
        isFinePointerDevice.value = finePointerMediaQuery.matches;

        if (typeof finePointerMediaQuery.addEventListener === 'function') {
            finePointerMediaQuery.addEventListener('change', handleFinePointerChange);
        } else {
            finePointerMediaQuery.addListener(handleFinePointerChange);
        }
    });

    onBeforeUnmount(() => {
        window.removeEventListener('keydown', handleGlobalKeydown);
        teardownPanelMasonry();

        if (!finePointerMediaQuery) {
            return;
        }

        if (typeof finePointerMediaQuery.removeEventListener === 'function') {
            finePointerMediaQuery.removeEventListener('change', handleFinePointerChange);
        } else {
            finePointerMediaQuery.removeListener(handleFinePointerChange);
        }

        finePointerMediaQuery = null;
    });

    // --- Panel masonry (span trick) ----------------------------------------
    // The desktop tools and launcher panels use CSS Grid
    // (`repeat(auto-fill, minmax(24rem, 1fr))`)
    // for performance: CSS multi-column with `column-fill: balance` triggered a full
    // column reflow on every text mutation (~60ms per slider drag tick). A row-based
    // grid is free during mutations but leaves vertical gaps because every grid row
    // is sized to the tallest item across all columns.
    //
    // The span trick: a tiny base row height plus a JS
    // observer that sets each child's `grid-row: span N` to ceil(height / row).
    // This packs each column independently, eliminating the gaps without giving up
    // grid's performance characteristics.
    const toolsPanelContentRef = ref(null);
    const launcherPanelContentRef = ref(null);
    // Smaller row size → smaller worst-case gap overhead. Final gaps land in
    // [MASONRY_GAP_PX, MASONRY_GAP_PX + MASONRY_ROW_PX + MASONRY_GAP_PX).
    const MASONRY_ROW_PX = 2;
    const MASONRY_GAP_PX = 20; // matches row-gap: 1.25rem (20px @ default font size)
    let masonryResizeObserver = null;
    let masonryMutationObserver = null;
    let masonryRecomputePending = false;

    function getMasonryRoots() {
        return [toolsPanelContentRef.value, launcherPanelContentRef.value].filter(Boolean);
    }

    function recomputePanelMasonry() {
        masonryRecomputePending = false;
        const totalRow = MASONRY_ROW_PX + MASONRY_GAP_PX;

        for (const root of getMasonryRoots()) {
            // Only apply the trick when the grid is actually a multi-column grid.
            const cs = getComputedStyle(root);
            if (cs.display !== 'grid') {
                for (const child of root.children) child.style.gridRow = '';
                continue;
            }

            for (const child of root.children) {
                // Measure intrinsic height excluding the span we previously set.
                child.style.gridRow = '';
                const h = child.getBoundingClientRect().height;
                const span = Math.max(1, Math.ceil((h + MASONRY_GAP_PX) / totalRow));
                child.style.gridRow = `span ${span}`;
            }
        }
    }

    function schedulePanelMasonry() {
        if (masonryRecomputePending) return;
        masonryRecomputePending = true;
        requestAnimationFrame(recomputePanelMasonry);
    }

    function observeMasonryRoots() {
        if (!masonryResizeObserver) return;

        masonryResizeObserver.disconnect();
        for (const root of getMasonryRoots()) {
            masonryResizeObserver.observe(root);
            for (const child of root.children) masonryResizeObserver.observe(child);
        }
    }

    function setupPanelMasonry() {
        nextTick(() => {
            masonryResizeObserver = new ResizeObserver(() => schedulePanelMasonry());
            observeMasonryRoots();

            masonryMutationObserver = new MutationObserver(() => {
                observeMasonryRoots();
                schedulePanelMasonry();
            });
            for (const root of getMasonryRoots()) {
                // Launcher sections can appear/disappear when the active overlay changes.
                masonryMutationObserver.observe(root, { childList: true });
            }
            schedulePanelMasonry();
        });
    }

    function teardownPanelMasonry() {
        if (masonryResizeObserver) {
            masonryResizeObserver.disconnect();
            masonryResizeObserver = null;
        }
        if (masonryMutationObserver) {
            masonryMutationObserver.disconnect();
            masonryMutationObserver = null;
        }
    }

    const activeLauncherSections = computed(() => {
        if (props.activeToolbarOverlay === 'create') {
            return createLauncherSections.value;
        }

        if (props.activeToolbarOverlay === 'browse') {
            return browseLauncherSections.value;
        }

        if (props.activeToolbarOverlay === 'share') {
            return [{ label: 'Actions', items: shareLauncherItems.value }];
        }

        return [];
    });

const activeLauncherTitle = computed(() => {
        if (props.activeToolbarOverlay === 'create') return 'Create';
        if (props.activeToolbarOverlay === 'browse') return 'Browse';
        if (props.activeToolbarOverlay === 'share') return 'Share';
        return '';
    });

    const freehandIcon = 'gesture';
    const drawLauncherSections = computed(() => [
        {
            label: 'Create',
            items: [
                {
                    contextLabel: 'SVG File',
                    label: 'Import',
                    description: 'Create vector paths from SVG artwork.',
                    icon: 'polyline',
                    command: () => {
                        handleImport('svg');
                    }
                },
                {
                    contextLabel: 'GPS Route',
                    label: 'Walk',
                    description: 'Track the shape of a journey on a map.',
                    icon: 'directions_walk',
                    active: isToolbarContextActive('walk'),
                    command: () => toggleContextItem('walk', () => emit('request-enter-walk-mode'))
                },
                {
                    label: 'Write',
                    contextLabel: 'Text',
                    description: 'Use single-line fonts to make word-art.',
                    icon: 'text_fields',
                    active: isToolbarContextActive('text'),
                    command: () => toggleContextItem('text', () => emit('request-open-text-panel'))
                },
                {
                    contextLabel: 'Emoji',
                    label: 'Express',
                    description: 'Use OpenMoji to make expressive ribbons.',
                    icon: 'mood',
                    active: isToolbarContextActive('emoji'),
                    command: () => toggleContextItem('emoji', () => emit('request-open-emoji-picker'))
                },
                {
                    label: 'Trace',
                    contextLabel: 'Contour',
                    description: 'Use AI to outline the subject in a picture.',
                    icon: 'vr180_create2d',
                    active: isToolbarContextActive('contour'),
                    command: () => toggleContextItem('contour', () => emit('request-enter-contour-mode'))
                },
                {
                    contextLabel: 'Freehand',
                    label: 'Gesture',
                    description: 'Draw on screen with touch or mouse.',
                    icon: freehandIcon,
                    active: isToolbarContextActive('draw'),
                    command: () => toggleContextItem('draw', () => emit('request-enter-draw-mode'))
                },
            ]
        },
        {
            type: 'column-group',
            sections: [
                {
                    label: 'Procedural',
                    items: [
                        {
                            label: 'Generate',
                            contextLabel: 'Waveform',
                            description: 'Animate a parametric sine oscillation.',
                            icon: 'airwave',
                            active: isToolbarContextActive('sineWave'),
                            command: () => toggleContextItem('sineWave', () => emit('request-open-sine-wave-panel'))
                        },
                        {
                            label: 'Möbius',
                            contextLabel: 'Möbius Strip',
                            description: 'Shape a closed ribbon with a half-twist.',
                            icon: 'all_inclusive',
                            active: isToolbarContextActive('mobius'),
                            command: () => toggleContextItem('mobius', () => emit('request-open-mobius-panel'))
                        },
                        {
                            label: 'Temporal',
                            contextLabel: 'Clock',
                            description: 'Animate clock hands to mark the moment.',
                            icon: 'schedule',
                            active: isToolbarContextActive('clock'),
                            command: () => toggleContextItem('clock', () => emit('request-open-clock-panel'))
                        },
                    ]
                },
                {
                    label: 'Explore',
                    items: [
                        {
                            label: 'Browse',
                            contextLabel: 'Shapes',
                            description: 'Browse and load saved drawing shapes.',
                            icon: 'grid_view',
                            active: isToolbarContextActive('drawings'),
                            command: () => toggleContextItem('drawings', () => emit('request-open-drawing-browser'))
                        }
                    ]
                },
            ]
        }
    ]);

    const textureLauncherSections = computed(() => [
        {
            label: 'Create',
            items: [
                {
                    contextLabel: 'Import ZIP',
                    label: 'Upload...',
                    description: 'Load a previously exported texture archive.',
                    icon: 'folder_zip',
                    command: () => {
                        handleImport('zip');
                    }
                },
                {
                    contextLabel: 'Live Camera',
                    label: 'Sample...',
                    description: 'Capture texture slices from a live camera feed.',
                    icon: 'camera_video',
                    active: isToolbarContextActive('realtimeSampler'),
                    command: () => activateContext(() => emit('request-open-texture-camera'))
                },
                {
                    contextLabel: 'Video File',
                    label: hasExistingTextureFileFlow.value ? 'Continue...' : 'Browse...',
                    description: hasExistingTextureFileFlow.value
                        ? 'Return to the current video workflow.'
                        : 'Create texture from video file.',
                    icon: 'video_file',
                    active: isToolbarContextActive('textureCreator'),
                    command: () => activateContext(() => emit('request-open-texture-file', {
                        directBrowse: !hasExistingTextureFileFlow.value,
                    }))
                },
                ...(isAuthenticated.value ? [{
                    contextLabel: 'Google Photos',
                    label: 'Import...',
                    description: 'Choose a video from your Google Photos account.',
                    icon: 'photo_library',
                    command: () => activateContext(() => emit('request-open-texture-file', {
                        source: 'google-photos',
                        photosLaunch: { popup: openGooglePhotosWindow() },
                    }))
                }] : []),
            ]
        },
        {
            label: 'Explore',
            items: [
                {
                    contextLabel: 'Textures',
                    label: 'Browse...',
                    description: 'Explore and load saved textures from your library.',
                    icon: 'grid_view',
                    active: isToolbarContextActive('textureBrowser'),
                    command: () => toggleContextItem('textureBrowser', () => emit('request-open-texture-browser'))
                }
            ]
        }
    ]);

    const createLauncherSections = computed(() => ([
        {
            label: 'Drawing',
            icon: freehandIcon,
            items: drawLauncherSections.value[0].items,
        },
        {
            label: 'Procedural Art',
            icon: 'airwave',
            items: drawLauncherSections.value[1].sections[0].items,
        },
        {
            label: 'Texture',
            icon: 'texture',
            items: textureLauncherSections.value[0].items,
        },
        {
            label: 'Audio',
            icon: 'equalizer',
            items: [
                {
                    contextLabel: 'Audio File',
                    label: 'Create...',
                    description: 'Trim audio from an audio or video file.',
                    icon: 'equalizer',
                    active: isAudioCreatorModeActive('file'),
                    command: () => toggleAudioCreator('file', () => emit('request-open-audio-creator')),
                },
                {
                    contextLabel: 'Audio Recording',
                    label: 'Record...',
                    description: 'Record audio from your microphone, trim it, and save it to your library.',
                    icon: 'mic',
                    active: isAudioCreatorModeActive('record'),
                    command: () => toggleAudioCreator('record', () => emit('request-open-audio-recorder')),
                },
            ],
        },
    ]));

    const browseLauncherSections = computed(() => ([
        { label: 'Clips', items: [{ label: 'Browse', contextLabel: 'Clips', description: 'Upload and choose looping background clips.', icon: 'movie', command: () => { closeLaunchers(); clipLibrary?.open(); } }] },
        { label: 'Image', items: [{ label: 'Browse', contextLabel: 'Images', description: 'Upload and choose background images.', icon: 'image', command: () => { closeLaunchers(); imageLibrary?.open(); } }] },
        {
            label: 'Preset',
            items: [{ label: 'Browse', contextLabel: 'Presets', description: 'Reopen saved ribbons and complete scenes.',
                icon: 'collections_bookmark', active: isToolbarContextActive('presets'),
                command: () => toggleContextItem('presets', () => emit('request-open-preset-browser')) }],
        },
        {
            label: 'Drawing',
            items: [drawLauncherSections.value[1].sections[1].items[0]],
        },
        {
            label: 'Texture',
            items: textureLauncherSections.value[1].items,
        },
        {
            label: 'Video',
            items: [
                {
                    label: 'Browse',
                    contextLabel: 'Videos',
                    description: 'View and play published videos.',
                    icon: 'video_library',
                    command: () => handleOpenGallery(),
                },
            ],
        },
        {
            label: 'Audio',
            items: [
                {
                    label: 'Browse',
                    contextLabel: 'Audio',
                    description: 'Play and manage your saved audio.',
                    icon: 'equalizer',
                    command: () => handleOpenAudioLibrary(),
                },
            ],
        },
    ]));

    const shareLauncherItems = computed(() => ([
        {
            label: 'Save Preset', icon: 'bookmark_add', description: 'Save the complete ribbon and its scene settings.',
            disabled: !props.canShareViewUrl,
            command: () => { closeLaunchers(); app.hideToolsPanel(); emit('request-save-preset'); },
        },
        {
            label: 'Export Image',
            icon: 'image',
            command: () => {
                handleExportImage();
            }
        },
        {
            label: 'Share View URL',
            icon: 'link',
            description: props.canShareViewUrl
                ? 'Save a preset and share a link that recreates this ribbon.'
                : 'Finish creating the ribbon before sharing.',
            disabled: !props.canShareViewUrl,
            command: () => {
                handleShareViewUrl();
            }
        },
        {
            label: 'Export Video',
            icon: 'videocam',
            command: () => {
                handleExportVideo();
            }
        }
    ]));

    const compactMenuContentId = `viewer-menu-content-${useId()}`;
    const compactMenuTarget = `#${compactMenuContentId}`;
    const compactSettingsSection = computed(() => (
        props.compactMenuPath?.[0] === 'Settings' ? props.compactMenuPath[1] : null
    ));
    const geometry2dAvailable = computed(() => app.proceduralPathMode !== 'mobius'
        && (app.svgNodesAvailable || !app.proceduralPathMode));
    const toolSections = computed(() => [
        { label: 'Viewer', icon: '3d_rotation' },
        { label: 'Animation', icon: 'animation' },
        { label: 'Background', icon: 'wallpaper' },
        { label: 'Audio', icon: 'equalizer' },
        { label: 'Texture', icon: 'texture' },
        { label: 'Scene', icon: 'panorama' },
        { label: 'Transparency', icon: 'opacity' },
        { label: 'Export', icon: 'file_export' },
        ...(geometry2dAvailable.value ? [{ label: '2D Geometry', icon: 'polyline' }] : []),
        { label: '3D Geometry', icon: 'view_in_ar' },
        { label: 'Lighting', icon: 'lightbulb' },
        { label: 'Camera', icon: 'camera_video' },
    ]);
    const compactMenuGroups = [
        { label: 'Create', icon: 'add' },
        { label: 'Browse', icon: 'grid_view' },
        { label: 'Settings', icon: 'instant_mix' },
        { label: 'Share', icon: 'share' },
        { label: 'Account', icon: 'account_circle' },
    ];
    const compactCreateSections = computed(() => [
        ...createLauncherSections.value,
        { label: 'Quick Load', icon: 'upload_file', items: [], visible: isFinePointerDevice.value },
    ]);
    const compactBreadcrumbs = computed(() => {
        const [group, section] = props.compactMenuPath ?? [];
        const breadcrumbs = [{ label: 'Menu', icon: 'menu' }];
        if (group) {
            const icon = compactMenuGroups.find(entry => entry.label === group)?.icon;
            breadcrumbs.push({ label: group, icon });
        }
        if (section) {
            const sections = group === 'Create' ? compactCreateSections.value : toolSections.value;
            const icon = sections.find(entry => entry.label === section)?.icon;
            breadcrumbs.push({ label: section, icon });
        }
        return breadcrumbs;
    });

    function showToolSection(...labels) {
        return !compactSettingsSection.value || labels.includes(compactSettingsSection.value);
    }

    function compactMenuLink(label, path, icon) {
        return { label, icon, command: () => emit('request-compact-menu-navigation', path) };
    }

    function compactMenuAction(item) {
        return {
            ...item,
            label: item.contextLabel ?? item.label,
            command: () => {
                item.command();
                closeCompactMenu();
            },
        };
    }

    const compactMenuItems = computed(() => {
        if (!props.compactMenuPath) return [];
        const [group, section] = props.compactMenuPath;

        switch (group) {
            case 'Create': {
                if (section) {
                    return compactCreateSections.value.find(entry => entry.label === section)
                        ?.items.map(compactMenuAction) ?? [];
                }
                return compactCreateSections.value
                    .filter(entry => entry.visible !== false)
                    .map(({ label, icon }) => compactMenuLink(label, [group, label], icon));
            }
            case 'Browse':
                return browseLauncherSections.value.map(entry => compactMenuAction(entry.items[0]));
            case 'Settings':
                if (section) return [];
                return [
                    ...toolSections.value.map(({ label, icon }) => compactMenuLink(label, [group, label], icon)),
                    compactMenuAction({
                        label: 'Reset All', icon: 'restart_alt', disabled: props.backgroundResetDisabled,
                        command: () => emit('request-reset-settings'),
                    }),
                ];
            case 'Share':
                return shareLauncherItems.value.map(compactMenuAction);
            case 'Account':
                return [
                    { label: 'About Rivvon', icon: 'info', command: handleAbout },
                    ...(isAuthenticated.value ? [
                        { label: user.value?.name || user.value?.email || 'User', icon: 'account_circle', disabled: true },
                        { label: 'Sign Out', icon: 'logout', command: handleLogout },
                    ] : [
                        { label: 'Sign In with Google', icon: 'login', command: handleLoginClick },
                    ]),
                ];
            default:
                return [
                    ...compactMenuGroups.map(({ label, icon }) => compactMenuLink(label, [label], icon)),
                    compactMenuAction({
                        label: 'Fullscreen', icon: 'fullscreen', disabled: !props.fullscreenAvailable,
                        command: () => emit('request-fullscreen'),
                    }),
                ];
        }
    });
</script>

<template>
    <CompactViewerMenu
        :path="props.compactMenuPath"
        :items="compactMenuItems"
        :breadcrumbs="compactBreadcrumbs"
        :show-section-headings="compactSettingsSection === 'Camera'"
        :content-id="compactMenuContentId"
        @navigate="emit('request-compact-menu-navigation', $event)"
    />

    <div
        class="bottom-toolbar"
        :class="{ hidden: app.isFullscreen || isToolbarContextActive('textureCreator') }"
    >
        <div class="toolbar-launcher">
            <ChromeButton
                type="button"
                class="toolbar-main-button"
                :active="createGroupActive"
                :aria-expanded="props.activeToolbarOverlay === 'create'"
                aria-label="Create actions"
                aria-haspopup="dialog"
                @click="toggleLauncher('create')"
            >
                <span class="toolbar-button-content">
                    <span class="material-symbols-outlined toolbar-button-icon" aria-hidden="true">add</span>
                    <span class="toolbar-button-label">Create</span>
                </span>
            </ChromeButton>
        </div>

<div class="toolbar-launcher">
            <ChromeButton
                type="button"
                class="toolbar-main-button"
                :active="browseGroupActive"
                :aria-expanded="props.activeToolbarOverlay === 'browse'"
                aria-label="Browse actions"
                aria-haspopup="dialog"
                @click="toggleLauncher('browse')"
            >
                <span class="toolbar-button-content">
                    <span class="material-symbols-outlined toolbar-button-icon" aria-hidden="true">grid_view</span>
                    <span class="toolbar-button-label">Browse</span>
                </span>
            </ChromeButton>
        </div>

        <!-- Tools panel toggle -->
        <ChromeButton
            class="toolbar-utility-button"
            :active="isToolbarContextActive('tools')"
            :aria-expanded="isToolbarContextActive('tools')"
            aria-label="Settings"
            aria-haspopup="dialog"
            @click="isToolbarContextActive('tools') ? handleBack() : openToolsOverlay()"
        >
            <span class="toolbar-button-content">
                <span class="material-symbols-outlined toolbar-button-icon" aria-hidden="true">instant_mix</span>
                <span class="toolbar-button-label">Settings</span>
            </span>
        </ChromeButton>

        <div class="toolbar-launcher">
            <ChromeButton
                type="button"
                class="toolbar-main-button"
                :active="props.activeToolbarOverlay === 'share' || props.exportImageVisible || props.exportVideoVisible"
                :aria-expanded="props.activeToolbarOverlay === 'share'"
                aria-label="Share actions"
                aria-haspopup="dialog"
                @click="toggleLauncher('share')"
            >
                <span class="toolbar-button-content">
                    <span class="material-symbols-outlined toolbar-button-icon" aria-hidden="true">share</span>
                    <span class="toolbar-button-label">Share</span>
                </span>
            </ChromeButton>
        </div>

        <!-- Finish capture button (draw or walk mode) -->
        <Button
            v-if="showFinishCaptureButton"
            severity="success"
            class="toolbar-utility-button finish-drawing-btn rivvon-workflow-button"
            v-tooltip.top="finishCaptureTooltip"
            :aria-label="finishCaptureLabel"
            @click="handleFinishCapture"
        >
            <span class="material-symbols-outlined" aria-hidden="true">check</span>
        </Button>
    </div>

    <div
        class="launcher-panel"
        :inert="!props.activeToolbarOverlay"
        :class="{
            active: !!props.activeToolbarOverlay,
            'create-launcher-panel': props.activeToolbarOverlay === 'create',
            'share-launcher-panel': props.activeToolbarOverlay === 'share',
        }"
        role="dialog"
        :aria-label="`${activeLauncherTitle} actions`"
    >
        <div class="launcher-panel-container viewer-chrome-panel-container">
            <ScrollPanel class="rivvon-scroll-panel">
                <div ref="launcherPanelContentRef" class="launcher-panel-content">
                    <template
                        v-for="entry in activeLauncherSections"
                        :key="entry.type === 'column-group' ? entry.sections.map(s => s.label).join('-') : entry.label"
                    >
                        <!-- Column group: multiple sections share one flex column -->
                        <div
                            v-if="entry.type === 'column-group'"
                            class="launcher-column-group"
                        >
                            <div
                                v-for="section in entry.sections"
                                :key="section.label"
                                class="tools-section"
                            >
                                <div class="tools-section-label">{{ section.label }}</div>
                                <div class="tools-section-items">
                                    <button
                                        v-for="item in section.items"
                                        :key="`${props.activeToolbarOverlay}-${item.label}`"
                                        type="button"
                                        class="tools-option launcher-menu-action"
                                        :class="{
                                            selected: item.active,
                                            'launcher-menu-action-rich': item.contextLabel || item.description,
                                        }"
                                        role="menuitem"
                                        :disabled="item.disabled"
                                        @click="item.command()"
                                    >
                                        <span class="material-symbols-outlined">{{ item.icon }}</span>
                                        <span class="launcher-menu-copy">
                                            <span
                                                v-if="item.contextLabel"
                                                class="launcher-menu-context-label"
                                            >{{ item.label }}</span>
                                            <span class="launcher-menu-primary-label">{{ item.contextLabel ?? item.label
                                                }}</span>
                                            <span
                                                v-if="item.description"
                                                class="launcher-menu-description"
                                            >{{ item.description }}</span>
                                        </span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <!-- Regular section -->
                        <div
                            v-else
                            class="tools-section"
                        >
                            <div class="tools-section-label">{{ entry.label }}</div>
                            <div class="tools-section-items">
                                <button
                                    v-for="item in entry.items"
                                    :key="`${props.activeToolbarOverlay}-${item.label}`"
                                    type="button"
                                    class="tools-option launcher-menu-action"
                                    :class="{
                                        selected: item.active,
                                        'launcher-menu-action-rich': item.contextLabel || item.description,
                                    }"
                                    role="menuitem"
                                    :disabled="item.disabled"
                                    @click="item.command()"
                                >
                                    <span class="material-symbols-outlined">{{ item.icon }}</span>
                                    <span class="launcher-menu-copy">
                                        <span
                                            v-if="item.contextLabel"
                                            class="launcher-menu-context-label"
                                        >{{ item.label }}</span>
                                        <span class="launcher-menu-primary-label">{{ item.contextLabel ?? item.label
                                            }}</span>
                                        <span
                                            v-if="item.description"
                                            class="launcher-menu-description"
                                        >{{ item.description }}</span>
                                    </span>
                                </button>
                            </div>
                        </div>
                    </template>

                    <Teleport defer :to="compactMenuTarget" :disabled="!compactQuickLoad">
                        <div
                            v-if="showVideoDropZone"
                            class="tools-section video-drop-section"
                        >
                            <div class="tools-section-label">Quick Load</div>
                            <div class="tools-section-items video-drop-section-items">
                                <div
                                    class="video-drop-zone"
                                    :class="{ active: isVideoDragActive }"
                                    role="region"
                                    aria-label="Drop a video file to create a texture"
                                    @dragenter="handleVideoDragEnter"
                                    @dragover="handleVideoDragOver"
                                    @dragleave="handleVideoDragLeave"
                                    @drop="handleVideoDrop"
                                >
                                    <span class="material-symbols-outlined video-drop-icon">upload_file</span>
                                    <span class="video-drop-copy">
                                        <span class="video-drop-title">Drop video here</span>
                                        <span class="video-drop-description">Start a texture from a video file.</span>
                                    </span>
                                </div>
                            </div>
                        </div>
                    </Teleport>
                </div>
            </ScrollPanel>
        </div>
    </div>

    <!-- Tools panel (full-screen overlay, like TextureBrowser) -->
    <div
        class="tools-panel"
        :class="{ active: isToolbarContextActive('tools') }"
        :inert="!isToolbarContextActive('tools')"
    >
        <div class="tools-panel-container viewer-chrome-panel-container">
            <ScrollPanel class="rivvon-scroll-panel">
                <!-- Reuse the live controls in either surface without remounting them. -->
                <Teleport defer :to="compactMenuTarget" :disabled="!compactSettingsSection">
                    <div
                        ref="toolsPanelContentRef"
                        :class="{
                            'tools-panel-content': !compactSettingsSection,
                            'compact-camera-settings': compactSettingsSection === 'Camera',
                        }"
                    >
                        <div v-show="showToolSection('Viewer')" class="tools-section-host">
                            <ViewerSettingsControls
                                :technical-overlay="props.technicalOverlay"
                                @request-viewer-control-mode-change="emit('request-viewer-control-mode-change', $event)"
                                @request-technical-overlay-toggle="emit('request-technical-overlay-toggle')"
                            />
                        </div>

                        <div v-show="showToolSection('Animation', 'Background')" class="tools-section-host">
                            <AnimationSettingsControls
                                :section="compactSettingsSection"
                                @request-viewer-control-mode-change="emit('request-viewer-control-mode-change', $event)"
                            />
                        </div>

                        <div v-show="showToolSection('Audio')" class="tools-section-host">
                            <AudioSettingsControls v-if="isToolbarContextActive('tools') || compactSettingsSection === 'Audio'" />
                        </div>

                        <div v-show="showToolSection('Texture', 'Scene')" class="tools-section-host">
                            <TextureSettingsControls
                                :section="compactSettingsSection"
                                :show-preferred-resolution="true"
                                :show-duotone-filter="true"
                            />
                        </div>

                        <div v-show="showToolSection('Transparency')" class="tools-section-host">
                            <TransparencyMaskingControls />
                        </div>

                        <div v-show="showToolSection('Export')" class="tools-section">
                            <div class="tools-section-label">Export</div>
                            <div class="tools-section-items">
                                <div class="tools-select-block">
                                    <label class="tools-select-label">Aspect Ratio</label>
                                    <div class="tools-select-wrap">
                                        <Select
                                            v-model="exportAspectRatioPresetModel"
                                            :options="exportAspectRatioOptions"
                                            option-label="label"
                                            option-value="value"
                                            class="tools-select"
                                        >
                                            <template #value="slotProps">
                                                <div
                                                    v-if="slotProps.value"
                                                    class="tools-select-row"
                                                >
                                                    <span class="material-symbols-outlined tools-select-icon">{{
                                                        exportAspectRatioOptions.find((option) => option.value ===
                                                            slotProps.value)?.icon}}</span>
                                                    <span>{{exportAspectRatioOptions.find((option) => option.value ===
                                                        slotProps.value)?.label}}</span>
                                                </div>
                                                <span v-else>{{ slotProps.placeholder }}</span>
                                            </template>
                                            <template #option="slotProps">
                                                <div class="tools-select-row">
                                                    <span class="material-symbols-outlined tools-select-icon">{{
                                                        slotProps.option.icon }}</span>
                                                    <span>{{ slotProps.option.label }}</span>
                                                </div>
                                            </template>
                                        </Select>
                                    </div>
                                </div>

                                <div class="tools-select-block">
                                    <label class="tools-select-label">Resolution</label>
                                    <div class="tools-select-wrap">
                                        <Select
                                            v-model="exportResolutionPresetModel"
                                            :options="exportResolutionOptions"
                                            option-label="label"
                                            option-value="value"
                                            class="tools-select"
                                        />
                                    </div>
                                </div>

                                <div
                                    v-if="exportAspectRatioPresetModel === 'custom' || exportResolutionPresetModel === 'custom'"
                                    class="tools-select-block tools-dimensions-block"
                                >
                                    <div class="tools-dimension-field">
                                        <label class="tools-select-label">Width</label>
                                        <InputNumber
                                            v-model="exportCustomWidthModel"
                                            :min="320"
                                            :max="8192"
                                            :step="2"
                                            input-id="exportCustomWidth"
                                            class="tools-dimension-input"
                                        />
                                    </div>
                                    <span class="tools-dimension-x" aria-hidden="true">x</span>
                                    <div class="tools-dimension-field">
                                        <label class="tools-select-label">Height</label>
                                        <InputNumber
                                            v-model="exportCustomHeightModel"
                                            :min="240"
                                            :max="8192"
                                            :step="2"
                                            input-id="exportCustomHeight"
                                            class="tools-dimension-input"
                                        />
                                    </div>
                                </div>

                                <div class="tools-select-block">
                                    <div class="tools-toggle-row">
                                        <label
                                            for="exportLogoOverlayToggle"
                                            class="tools-toggle-main"
                                        >
                                            <span class="material-symbols-outlined">branding_watermark</span>
                                            <span>Logo Overlay</span>
                                        </label>
                                        <div class="tools-toggle-control">
                                            <span class="tools-toggle-copy">{{ exportLogoOverlayEnabledModel ? 'On' : 'Off'
                                            }}</span>
                                            <ToggleSwitch
                                                inputId="exportLogoOverlayToggle"
                                                v-model="exportLogoOverlayEnabledModel"
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div
                                    v-if="exportLogoOverlayEnabledModel"
                                    class="tools-select-block"
                                >
                                    <label class="tools-select-label">Logo Corner</label>
                                    <div class="tools-select-wrap">
                                        <Select
                                            v-model="exportLogoOverlayCornerModel"
                                            :options="exportLogoCornerOptions"
                                            option-label="label"
                                            option-value="value"
                                            class="tools-select"
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div v-show="showToolSection('2D Geometry', '3D Geometry')" class="tools-section-host">
                            <GeometrySettingsControls
                                :show2d="geometry2dAvailable && showToolSection('2D Geometry')"
                                :show3d="showToolSection('3D Geometry')"
                            />
                        </div>

                        <div v-show="showToolSection('Lighting')" class="tools-section-host">
                            <LightingSettingsControls />
                        </div>

                        <div v-show="showToolSection('Camera')" class="tools-section-host">
                            <CinematicCameraControls
                                :cinematic-playing="props.cinematicPlaying"
                                :cinematic-roi-count="props.cinematicRoiCount"
                                @request-cinematic-capture="requestCinematicAction('request-cinematic-capture')"
                                @request-cinematic-toggle="requestCinematicAction('request-cinematic-toggle')"
                                @request-cinematic-clear="requestCinematicAction('request-cinematic-clear')"
                            />
                        </div>

                        <div v-show="showToolSection('Camera')" class="tools-section-host">
                            <CameraMotionControls
                                :recording="props.cameraMotionRecording"
                                :playing="props.cameraMotionPlaying"
                                :previewing="props.cameraMotionPreviewing"
                                :has-recording="props.cameraMotionHasRecording"
                                :duration="props.cameraMotionDuration"
                                :current-time="props.cameraMotionCurrentTime"
                                :sample-count="props.cameraMotionSampleCount"
                                :closure-duration="props.cameraMotionClosureDuration"
                                :disabled="props.cinematicPlaying"
                                @request-motion-record="emit('request-motion-record')"
                                @request-motion-playback="emit('request-motion-playback')"
                                @request-motion-clear="emit('request-motion-clear')"
                                @request-motion-seek="emit('request-motion-seek', $event)"
                            />
                        </div>

                        <Button
                            v-if="compactSettingsSection"
                            type="button"
                            variant="text"
                            class="rivvon-tool-option"
                            :disabled="compactSettingsSection === 'Background' && props.backgroundResetDisabled"
                            @click="emit('request-reset-settings', compactSettingsSection)"
                        >
                            <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>
                            <span>Reset {{ compactSettingsSection }}</span>
                        </Button>
                    </div>
                </Teleport>
            </ScrollPanel>
            <!-- Apply changes footer -->
            <PanelActionBar
                v-if="showToolsPanelCheckmark"
                appearance="chrome"
                class="tools-panel-footer"
            >
                <ChromeButton
                    type="button"
                    @click="handleToolsPanelCheckmark"
                >
                    <span class="material-symbols-outlined" aria-hidden="true">check</span>
                    <span>Done</span>
                </ChromeButton>
            </PanelActionBar>
        </div>
    </div>

    <AboutPanel
        :active="isToolbarContextActive('about')"
        :build-timestamp-display="buildTimestampDisplay"
    />
</template>

<style scoped>
    .compact-camera-settings {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
    }

    .bottom-toolbar {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        z-index: 10;
        display: flex;
        height: var(--viewer-bottom-chrome-height);
        min-height: var(--viewer-bottom-chrome-height);
        background: var(--rivvon-chrome-bar-background);
        justify-content: center;
        align-items: center;
        pointer-events: none;
        padding: 0;
        transition: opacity 0.3s ease, transform 0.3s ease;
    }

    .bottom-toolbar.hidden {
        opacity: 0;
        transform: translateY(100%);
        pointer-events: none;
    }

    .toolbar-launcher {
        position: relative;
        pointer-events: auto;
        display: flex;
        height: 100%;
        align-items: flex-end;
    }

    .toolbar-main-button,
    .toolbar-utility-button {
        height: 100%;
        pointer-events: auto;
    }

    .finish-drawing-btn {
        min-width: var(--rivvon-button-min-target-size);
        padding: 2rem;
        border-radius: 0;
    }

    .finish-drawing-btn .material-symbols-outlined {
        font-size: 1.5rem;
    }

    .launcher-panel {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 8;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.3s ease;
        display: flex;
        flex-direction: column;
    }

    .launcher-panel.active {
        pointer-events: auto;
        opacity: 1;
    }

    .launcher-panel-container {
        display: flex;
        flex-direction: column;
        position: relative;
        height: 100%;
        min-height: 0;
        width: 100%;
        background: transparent;
    }

    .launcher-panel-content {
        box-sizing: border-box;
        padding: 1.5rem 1.25rem;
        width: 100%;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        gap: 1.5rem;
        min-height: 100%;
    }

@media (min-width: 769px) {
        .launcher-panel-content {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr));
            grid-auto-rows: 2px;
            column-gap: 2rem;
            row-gap: 20px;
            justify-content: center;
            align-content: end;
            align-items: flex-start;
        }

        .launcher-panel-content>.tools-section,
        .launcher-panel-content>.launcher-column-group {
            min-width: 15rem;
            width: 100%;
            margin-bottom: 0;
        }

        .launcher-panel-content > .video-drop-section {
            order: -1;
            flex: 0 0 100%;
        }

        .launcher-column-group {
            display: flex;
            flex-direction: column;
            gap: 1.5rem;
        }

    }

    .share-launcher-panel .launcher-panel-content {
        display: flex;
        align-items: center;
        justify-content: flex-end;
    }

    .share-launcher-panel .launcher-panel-content > .tools-section {
        width: min(100%, 24rem);
    }

    .toolbar-button-content {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.22rem;
        line-height: 1;
    }

    .toolbar-button-icon {
        font-size: 1.45rem;
        line-height: 1;
    }

    .launcher-menu-action {
        width: 100%;
        pointer-events: auto;
    }

    .launcher-menu-action-rich {
        align-items: flex-start;
    }

    .launcher-menu-copy {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.12rem;
        min-width: 0;
        text-align: left;
    }

    .launcher-menu-context-label {
        font-size: 0.68rem;
        line-height: 1.15;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: rgba(255, 255, 255, 0.54);
    }

    .launcher-menu-primary-label {
        font-size: 0.95rem;
        line-height: 1.25;
    }

    .launcher-menu-description {
        font-size: 0.78rem;
        line-height: 1.35;
        color: rgba(255, 255, 255, 0.66);
        text-wrap: balance;
    }

    .video-drop-section-items {
        padding: 0.5rem;
    }

    .video-drop-zone {
        box-sizing: border-box;
        display: flex;
        min-height: 14.5rem;
        align-items: center;
        justify-content: center;
        gap: 0.875rem;
        padding: 1rem;
        border: 1px dashed rgba(255, 255, 255, 0.32);
        border-radius: 8px;
        color: rgba(255, 255, 255, 0.82);
        text-align: left;
        transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
    }

    .video-drop-zone.active {
        border-color: var(--p-primary-color, #10b981);
        background: color-mix(in srgb, var(--p-primary-color, #10b981) 16%, transparent);
        color: #fff;
    }

    .video-drop-icon {
        flex-shrink: 0;
        font-size: 1.75rem;
        opacity: 0.9;
    }

    .video-drop-copy {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        min-width: 0;
    }

    .video-drop-title {
        font-size: 0.95rem;
        line-height: 1.25;
    }

    .video-drop-description {
        color: rgba(255, 255, 255, 0.62);
        font-size: 0.78rem;
        line-height: 1.35;
    }

    .toolbar-button-label {
        font-size: 0.68rem;
        line-height: 1.1;
        text-align: center;
    }

    /* Mobile: buttons expand to fill available space */
    @media (max-width: 768px) {

        .bottom-toolbar {
            --rivvon-chrome-button-padding: 0 0.5rem;
            display: grid;
            grid-auto-flow: column;
            grid-auto-columns: minmax(var(--rivvon-button-min-target-size), 1fr);
        }

        .toolbar-launcher {
            min-width: 0;
            justify-content: center;
        }

        .toolbar-main-button {
            width: 100%;
        }

        .finish-drawing-btn {
            padding: 0 0.5rem;
        }

        .launcher-panel-content > .video-drop-section {
            display: none;
        }
    }

    /* ─── Tools panel (full-screen overlay) ─────────────────────── */
    .tools-panel {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 8;
        pointer-events: none;
        opacity: 0;
        transition: opacity 0.3s ease;
        display: flex;
        flex-direction: column;
    }

    .tools-panel.active {
        pointer-events: auto;
        opacity: 1;
    }

    .tools-panel-container {
        display: flex;
        flex-direction: column;
        position: relative;
        height: 100%;
        min-height: 0;
        width: 100%;
        background: transparent;
    }

    .tools-panel-content {
        box-sizing: border-box;
        padding: 1.5rem 1.25rem;
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 1.5rem;
        min-height: 100%;
    }

    /* Desktop: width-driven multi-column layout with vertical scrolling preserved.
       Uses CSS Grid (not CSS multi-column) because CSS multi-column with
       `column-fill: balance` triggers a full column-flow reflow on every
       descendant text mutation (~60ms per slider tick). Grid has no
       fragmentation context, so per-tick mutations stay free.

       To eliminate the per-row vertical gaps that a row-based grid produces
       (rows size to the tallest item across all columns), each child's
       `grid-row` span is set imperatively by `recomputePanelMasonry()`
       based on its measured height. The grid auto-rows are tiny (8px) so the
       span math gives near-pixel-accurate packing per column. */
    @media (min-width: 769px) {
        .tools-panel-content {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(24rem, 1fr));
            grid-auto-rows: 2px;
            column-gap: 2rem;
            row-gap: 20px;
            align-items: start;
            align-content: start;
        }

        .tools-section,
        .tools-section-host {
            margin-bottom: 0;
        }
    }

    .tools-select-block {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        padding: 0.5rem;
    }

    .tools-select-label {
        font-size: 0.8rem;
        color: rgba(255, 255, 255, 0.6);
        padding: 0 0.1rem;
    }

    .tools-select-wrap {
        padding: 0;
    }

    .tools-select {
        width: 100%;
    }

    .tools-dimensions-block {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
        align-items: end;
        gap: 0.5rem;
    }

    .tools-dimension-field {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        min-width: 0;
    }

    .tools-dimension-input,
    :deep(.tools-dimension-input .p-inputnumber-input) {
        width: 100%;
        min-width: 0;
    }

    .tools-dimension-x {
        padding-bottom: 0.65rem;
        color: rgba(255, 255, 255, 0.5);
    }

    .tools-toggle-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.625rem;
        padding: 0.25rem 0.1rem 0.1rem;
    }

    .tools-toggle-main {
        display: flex;
        align-items: center;
        gap: 0.875rem;
        min-width: 0;
        color: inherit;
        cursor: pointer;
    }

    .tools-toggle-main .material-symbols-outlined {
        font-size: 1.35rem;
        opacity: 0.85;
        flex-shrink: 0;
    }

    .tools-toggle-control {
        display: inline-flex;
        align-items: center;
        gap: 0.625rem;
        flex-shrink: 0;
    }

    .tools-toggle-copy {
        min-width: 1.8rem;
        font-size: 0.78rem;
        font-weight: 500;
        color: rgba(255, 255, 255, 0.6);
        text-align: right;
    }

    .tools-select-row {
        display: flex;
        align-items: center;
        gap: 0.75rem;
    }

    .tools-select-icon {
        font-size: 1.2rem;
        opacity: 0.85;
    }

    .tools-text-icon {
        font-size: 1.4rem;
        font-weight: 700;
        opacity: 0.85;
        width: 1.2rem;
        text-align: center;
        line-height: 0.5rem;
    }

    :deep(.tools-select .p-select-label) {
        font-size: 0.95rem;
    }

    .tools-option {
        display: flex;
        align-items: center;
        gap: 0.875rem;
        padding: 0.875rem 1rem;
        background: transparent;
        border: none;
        border-radius: 8px;
        color: var(--p-text-color, #fff);
        cursor: pointer;
        font-size: 0.95rem;
        transition: background 0.15s ease;
    }

    .tools-option:hover {
        background: rgba(255, 255, 255, 0.08);
    }

    .tools-option.selected {
        color: var(--p-primary-color, #10b981);
        border: 1px solid color-mix(in srgb, var(--p-primary-color, #10b981) 42%, transparent);
        background: color-mix(in srgb, var(--p-primary-color, #10b981) 12%, transparent);
    }

    .tools-option .material-symbols-outlined {
        font-size: 1.35rem;
        opacity: 0.85;
    }

    .tools-option:disabled {
        opacity: 0.35;
        cursor: not-allowed;
    }

    .tools-option:disabled:hover {
        background: transparent;
    }
</style>
