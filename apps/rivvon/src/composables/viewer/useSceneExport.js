// src/composables/viewer/useSceneExport.js
// Scene export: PNG, legacy WebM, and frame-accurate SDR MP4 / WebCodecs WebM.

import { Quaternion, Vector3 } from 'three';
import { getClipExportPeriod } from '../../modules/viewer/clipTiming.js';
import { getVideoRenderFrameCount } from '../../modules/viewer/videoBitrateEstimate.js';
import { createCanvasVideoExport } from '../../modules/viewer/canvasVideoExport.js';
import { createExportAudioEnvelope, prepareVideoExportAudio } from '../../modules/viewer/videoExportAudio.js';
import { createVideoExportProgress } from '../../modules/viewer/videoExportProgress.js';
import { EXPORT_LOGO_DEFAULT_CORNER, drawExportLogoOverlay, loadExportLogoAsset } from '../../modules/viewer/exportLogoOverlay';
import { createExportLogoPass } from '../../modules/viewer/exportLogoPass.js';
import { createMouseTiltController, getEllipticalTiltAnglesAtProgress } from '../../modules/viewer/mouseTiltMotion';
import { getTumbleOrbitQuaternionAtProgress } from '../../modules/viewer/viewerMotion.js';
import { alignSceneLoopDuration as alignDurations, getBackgroundSceneLoopDuration } from '../../modules/viewer/backgroundAnimation.js';
import {
    DEFAULT_SEAMLESS_LOOP_COUNT,
    getLoopAlignedJoinOffsetDegrees,
    getSeamlessLoopDuration as getSharedSeamlessLoopDuration,
    normalizeMotionLoopDurationMultiplier,
    normalizeSeamlessLoopCount,
} from '../../modules/viewer/seamlessLoop.js';

const EXPORT_CIRCULAR_TURN_RADIANS = Math.PI * 2;
const EXPORT_WORLD_UP = new Vector3(0, 1, 0);

/**
 * Provides image and video export capabilities for the Three.js scene.
 *
 * @param {Object} ctx  - Shared context refs from useThreeSetup
 * @param {Object} deps - Cross-composable dependencies
 * @param {Function} deps.pauseRenderLoop  - Pause the live render loop during export
 * @param {Function} deps.resumeRenderLoop - Resume the live render loop after export
 */
export function useSceneExport(ctx, deps = {}) {
    function getRepeatModeLabel(mode) {
        if (mode === 'mirrorTile') {
            return 'mirror-bounce';
        }

        if (mode === 'bounce') {
            return 'bounce';
        }

        return 'wrap';
    }

    function renderScene(renderOptions = {}) {
        if (deps.renderScene) {
            deps.renderScene(renderOptions);
            return;
        }

        ctx.renderer.value.render(ctx.scene.value, ctx.camera.value);
    }

    function getSeamlessLoopDuration() {
        return getSharedSeamlessLoopDuration(
            ctx.tileManager.value,
            (ctx.app.proceduralPathMode !== 'mobius' && ctx.app.undulationEnabled),
            3.0,
        );
    }

    async function createImageExportCanvas(options = {}) {
        await deps.ensureBackgroundReady?.();
        if (!ctx.renderer.value || !ctx.scene.value || !ctx.camera.value) {
            console.error('[ThreeSetup] Cannot capture image export canvas - not initialized');
            return null;
        }

        const renderer = ctx.renderer.value;
        const renderCanvas = renderer.domElement;

        const width = Math.max(1, Math.round(Number(options.width) || renderCanvas.width));
        const height = Math.max(1, Math.round(Number(options.height) || renderCanvas.height));
        const logoOverlayEnabled = options.logoOverlayEnabled !== false;
        const logoOverlayCorner = options.logoOverlayCorner ?? EXPORT_LOGO_DEFAULT_CORNER;

        const savedPixelRatio = renderer.getPixelRatio();
        const savedWidth = renderCanvas.width;
        const savedHeight = renderCanvas.height;
        const savedAspect = ctx.camera.value.aspect;
        const mediaTime = deps.getBackgroundMediaTime?.() || 0;
        const mediaCapture = await deps.beginBackgroundMediaExport?.({ targetDuration: getCycleInfo().cinematicAutoDuration || getSeamlessLoopDuration(), playbackMode: ctx.app.backgroundClipPlaybackMode });

        let logoPass = null;
        try {
            try {
                logoPass = await createExportLogoPass(renderer, width, height, logoOverlayEnabled, logoOverlayCorner);
            } catch (logoError) {
                console.warn('[ThreeSetup] Failed to prepare the image export logo pass:', logoError);
            }
            await mediaCapture?.prepareFrame(mediaTime);
            renderer.setPixelRatio(1);
            renderer.setSize(width, height, false);
            ctx.camera.value.aspect = width / height;
            ctx.camera.value.updateProjectionMatrix();

            if (ctx.controls.value) {
                ctx.controls.value.update();
            }

            renderScene({ audioReactive: options.audioReactive, blurMode: 'export', width, height });
            logoPass?.render();

            const exportCanvas = document.createElement('canvas');
            exportCanvas.width = width;
            exportCanvas.height = height;

            const exportContext = exportCanvas.getContext('2d', { alpha: true });
            if (!exportContext) {
                throw new Error('Failed to create image export compositor.');
            }

            exportContext.drawImage(renderCanvas, 0, 0, width, height);

            if (logoOverlayEnabled && !logoPass) {
                try {
                    const exportLogoAsset = await loadExportLogoAsset();
                    drawExportLogoOverlay(
                        exportContext,
                        exportLogoAsset.image,
                        width,
                        height,
                        exportLogoAsset.aspectRatio,
                        logoOverlayCorner,
                    );
                } catch (logoError) {
                    console.warn('[ThreeSetup] Failed to apply image export logo overlay:', logoError);
                }
            }

            return {
                canvas: exportCanvas,
                width,
                height,
            };
        } catch (error) {
            console.error('[ThreeSetup] Failed to create image export canvas:', error);
            return null;
        } finally {
            logoPass?.dispose();
            mediaCapture?.dispose();
            renderer.setPixelRatio(savedPixelRatio);
            renderer.setSize(savedWidth / savedPixelRatio, savedHeight / savedPixelRatio, false);
            deps.restoreLightingPreview?.();
            ctx.camera.value.aspect = savedAspect;
            ctx.camera.value.updateProjectionMatrix();

            if (ctx.controls.value) {
                ctx.controls.value.update();
            }
        }
    }

    function getCycleRepeatCount(loopDuration, cycleDuration) {
        if (!Number.isFinite(loopDuration) || !Number.isFinite(cycleDuration) || cycleDuration <= 0) {
            return null;
        }

        const rawRepeatCount = loopDuration / cycleDuration;
        const roundedRepeatCount = Math.round(rawRepeatCount);

        return Math.abs(rawRepeatCount - roundedRepeatCount) < 1e-3
            ? roundedRepeatCount
            : Number(rawRepeatCount.toFixed(2));
    }

    function getCycleInfo() {
        const tm = ctx.tileManager.value;
        const seamlessLoopDuration = getSeamlessLoopDuration();

        if (!tm) {
            return {
                seamlessLoopDuration,
                textureCyclePeriod: 0,
                undulationPeriod: 0,
                flowCyclePeriod: 0,
                filmstripCyclePeriod: 0,
                cinematicAutoDuration: seamlessLoopDuration,
                cycleDetails: [],
            };
        }

        const layerCount = tm.getLayerCount?.() ?? 0;
        const fps = tm.getFps?.() ?? 30;
        const variant = tm.variant === 'planes' ? 'planes' : 'waves';
        const textureAnimationEnabled = tm.isLayerAnimationEnabled?.() ?? true;
        const textureCyclePeriod = textureAnimationEnabled && layerCount > 1 ? (tm.getLayerCyclePeriod?.() ?? 0) : 0;
        const undulationPeriod = (ctx.app.proceduralPathMode !== 'mobius' && ctx.app.undulationEnabled) ? (tm.getOptimalUndulationPeriod?.(3.0) ?? 0) : 0;
        const flowEnabled = tm.isFlowEnabled?.() ?? false;
        const flowSpeed = tm.getFlowSpeed?.() ?? 0;
        const flowAlignmentInfo = tm.getFlowAlignmentInfo?.() ?? null;
        const requestedFlowSpeed = Math.abs(flowAlignmentInfo?.requestedSpeed ?? flowSpeed);
        const appliedFlowSpeed = Math.abs(flowAlignmentInfo?.appliedSpeed ?? flowSpeed);
        const effectiveTileCount = tm.getEffectiveTileCount?.() ?? 0;
        const flowCyclePeriod = flowEnabled && flowSpeed !== 0 && effectiveTileCount > 0
            ? (flowAlignmentInfo?.flowCyclePeriod ?? (effectiveTileCount / appliedFlowSpeed))
            : 0;

        const filmstripCyclePeriod = tm.getFilmstripCyclePeriod?.() ?? 0;

        const buildCycleDetail = ({ key, label, active, duration, detail, inactiveDetail, statusLabel }) => {
            const repeatCount = active ? getCycleRepeatCount(seamlessLoopDuration, duration) : null;
            const implication = active
                ? (repeatCount === 1
                    ? 'This cycle currently defines the seamless material loop.'
                    : `It repeats ${repeatCount} times before the seamless material loop resets.`)
                : inactiveDetail;

            return {
                key,
                label,
                active,
                duration,
                detail,
                implication,
                repeatCount,
                statusLabel,
            };
        };

        const cycleDetails = [
            buildCycleDetail({
                key: 'texture',
                label: 'Texture Cycle',
                active: textureCyclePeriod > 0,
                duration: textureCyclePeriod,
                detail: textureCyclePeriod > 0
                    ? `${layerCount} layers animate at ${fps} fps in ${variant === 'planes' ? 'ping-pong' : 'wrap'} mode.`
                    : (!textureAnimationEnabled && layerCount > 1
                        ? 'Animate Layers is turned off, so export will hold a single fixed KTX2 layer.'
                        : 'Current texture set is static, so there is no animated texture cycle.'),
                inactiveDetail: !textureAnimationEnabled && layerCount > 1
                    ? 'Texture animation does not contribute to the seamless loop while disabled.'
                    : 'Texture animation is not extending the loop right now.',
                statusLabel: !textureAnimationEnabled && layerCount > 1 ? 'Off' : 'Static',
            }),
            buildCycleDetail({
                key: 'undulation',
                label: 'Undulation Cycle',
                active: undulationPeriod > 0,
                duration: undulationPeriod,
                detail: undulationPeriod > 0
                    ? 'Ribbon motion is snapped to a nearby multiple of the texture cycle for cleaner loop alignment.'
                    : 'Ribbon undulation is turned off, so it is excluded from loop matching.',
                inactiveDetail: 'Undulation does not contribute to the seamless loop while disabled.',
                statusLabel: 'Off',
            }),
            buildCycleDetail({
                key: 'flow',
                label: 'Flow Cycle',
                active: flowCyclePeriod > 0,
                duration: flowCyclePeriod,
                detail: flowCyclePeriod > 0
                    ? (flowAlignmentInfo?.enabled && flowAlignmentInfo.canAlign && flowAlignmentInfo.cycleMultiple
                        ? (flowAlignmentInfo.aligned
                            ? `${effectiveTileCount} tile positions cycle at ${appliedFlowSpeed.toFixed(2)} tiles/s in ${getRepeatModeLabel(tm.getRepeatMode?.())} mode. Requested ${requestedFlowSpeed.toFixed(2)} tiles/s is snapped so one flow loop spans ${flowAlignmentInfo.cycleMultiple} texture cycles.`
                            : `${effectiveTileCount} tile positions cycle at ${appliedFlowSpeed.toFixed(2)} tiles/s in ${getRepeatModeLabel(tm.getRepeatMode?.())} mode. It already lands on a ${flowAlignmentInfo.cycleMultiple}-texture-cycle flow loop.`)
                        : `${effectiveTileCount} tile positions cycle at ${appliedFlowSpeed.toFixed(2)} tiles/s in ${getRepeatModeLabel(tm.getRepeatMode?.())} mode.`)
                    : 'Tile flow is disabled, so streaming does not extend the loop.',
                inactiveDetail: 'Flow does not contribute to the seamless loop while disabled.',
                statusLabel: 'Off',
            }),
            buildCycleDetail({
                key: 'filmstrip',
                label: 'Filmstrip Cycle',
                active: filmstripCyclePeriod > 0,
                duration: filmstripCyclePeriod,
                detail: 'The holes and gaps move along the ribbon and repeat once per hole-and-gap spacing.',
                inactiveDetail: 'Filmstrip motion does not contribute to the loop while disabled.',
                statusLabel: 'Off',
            }),
        ];

        const cinematicDuration = ctx.cinematicCamera.getLoopDuration();
        const cinematicAutoDuration = ctx.cinematicCamera.hasROIs.value
            ? alignDurations(cinematicDuration, seamlessLoopDuration, fps)
            : seamlessLoopDuration;

        return {
            seamlessLoopDuration,
            textureCyclePeriod,
            undulationPeriod,
            flowCyclePeriod,
            filmstripCyclePeriod,
            cinematicAutoDuration,
            cycleDetails,
        };
    }

    /**
     * Capture the current scene as a PNG data URL for preview/download flows.
     * @returns {{ dataURL: string, width: number, height: number } | null}
     */
    async function captureImagePreview() {
        return captureImagePreviewWithSettings({
            format: 'png',
            logoOverlayEnabled: true,
        });
    }

    /**
     * Capture the current scene as an image preview at explicit dimensions.
     * @param {Object} options
     * @param {number} options.width
     * @param {number} options.height
     * @param {'png'|'jpeg'|'webp'} options.format
     * @param {'very-low'|'low'|'medium'|'high'|'very-high'|number} options.quality
     * @returns {{ dataURL: string, width: number, height: number } | null}
     */
    async function captureImagePreviewWithSettings(options = {}) {
        const capture = await createImageExportCanvas(options);
        if (!capture?.canvas) {
            return null;
        }

        const format = options.format ?? 'png';
        const mimeType = getImageMimeType(format);
        const quality = resolveImageQuality(options.quality);
        const qualityEnabled = mimeType !== 'image/png';

        try {
            const dataURL = qualityEnabled
                ? capture.canvas.toDataURL(mimeType, quality)
                : capture.canvas.toDataURL(mimeType);

            return {
                dataURL,
                width: capture.width,
                height: capture.height,
            };
        } catch (error) {
            console.error('[ThreeSetup] Failed to capture image preview with settings:', error);
            return null;
        }
    }

    function getImageMimeType(format) {
        if (format === 'jpeg' || format === 'jpg') {
            return 'image/jpeg';
        }

        if (format === 'webp') {
            return 'image/webp';
        }

        return 'image/png';
    }

    function resolveImageQuality(quality) {
        if (typeof quality === 'number') {
            return Math.min(1, Math.max(0, quality));
        }

        const qualityMap = {
            'very-low': 0.4,
            'low': 0.58,
            'medium': 0.74,
            'high': 0.88,
            'very-high': 0.96,
        };

        return qualityMap[quality] ?? qualityMap.high;
    }

    function dataURLToBlob(dataURL) {
        const [header, base64] = dataURL.split(',');
        const mimeMatch = /data:(.*?);base64/.exec(header);
        const mimeType = mimeMatch?.[1] || 'application/octet-stream';
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);

        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }

        return new Blob([bytes], { type: mimeType });
    }

    function canvasToBlob(canvas, mimeType, qualityEnabled, quality) {
        return new Promise((resolve) => {
            if (typeof canvas.toBlob !== 'function') {
                const fallbackDataURL = qualityEnabled
                    ? canvas.toDataURL(mimeType, quality)
                    : canvas.toDataURL(mimeType);
                resolve(dataURLToBlob(fallbackDataURL));
                return;
            }

            canvas.toBlob((blob) => {
                if (blob) {
                    resolve(blob);
                    return;
                }

                const fallbackDataURL = qualityEnabled
                    ? canvas.toDataURL(mimeType, quality)
                    : canvas.toDataURL(mimeType);
                resolve(dataURLToBlob(fallbackDataURL));
            }, mimeType, qualityEnabled ? quality : undefined);
        });
    }

    /**
     * Capture the current scene as an image Blob using explicit output settings.
     * @param {Object} options
     * @param {number} options.width
     * @param {number} options.height
     * @param {'png'|'jpeg'|'webp'} options.format
     * @param {'very-low'|'low'|'medium'|'high'|'very-high'|number} options.quality
     * @returns {Promise<{ blob: Blob, width: number, height: number, format: string, mimeType: string } | null>}
     */
    async function captureImageBlobWithSettings(options = {}) {
        const captureCanvas = await createImageExportCanvas(options);
        if (!captureCanvas?.canvas) {
            return null;
        }

        const format = options.format ?? 'png';
        const mimeType = getImageMimeType(format);
        const quality = resolveImageQuality(options.quality);
        const qualityEnabled = mimeType !== 'image/png';

        try {
            const blob = await canvasToBlob(captureCanvas.canvas, mimeType, qualityEnabled, quality);
            if (!blob) {
                return null;
            }

            return {
                blob,
                width: captureCanvas.width,
                height: captureCanvas.height,
                format,
                mimeType,
            };
        } catch (error) {
            console.error('[ThreeSetup] Failed to capture image blob with settings:', error);
            return null;
        }
    }

    /**
     * Export the current scene as an image using explicit output settings.
     * @param {Object} options
     * @param {number} options.width
     * @param {number} options.height
     * @param {'png'|'jpeg'|'webp'} options.format
     * @param {'very-low'|'low'|'medium'|'high'|'very-high'|number} options.quality
     * @param {string} options.filename
     */
    async function exportImageWithSettings(options = {}) {
        const format = options.format ?? 'png';
        const filename = options.filename || `rivvon-export.${format === 'jpeg' ? 'jpg' : format}`;

        const capture = await captureImageBlobWithSettings(options);
        if (!capture?.blob) {
            return false;
        }

        try {
            const dataURL = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error || new Error('Failed to serialize image blob'));
                reader.readAsDataURL(capture.blob);
            });

            const link = document.createElement('a');
            link.download = filename;
            link.href = dataURL;
            link.click();

            console.log('[ThreeSetup] Image exported with settings:', filename, capture.width, capture.height, format);
            return true;
        } catch (error) {
            console.error('[ThreeSetup] Failed to export image with settings:', error);
        }

        return false;
    }

    /**
     * Export the current scene as a PNG image
     * @param {string} filename - Optional filename (default: 'rivvon-export.png')
     */
    async function exportImage(filename = 'rivvon-export.png') {
        const capture = await captureImagePreview();
        if (!capture) {
            return;
        }

        try {
            const { dataURL } = capture;

            // Create a download link and trigger download
            const link = document.createElement('a');
            link.download = filename;
            link.href = dataURL;
            link.click();

            console.log('[ThreeSetup] Image exported:', filename);
        } catch (error) {
            console.error('[ThreeSetup] Failed to export image:', error);
        }
    }

    /**
     * Export the current scene as a video clip using MediaRecorder (legacy)
     * @param {Object} options - Export options
     * @param {number} options.duration - Duration in seconds (default: 5)
     * @param {number} options.fps - Frames per second (default: 30)
     * @param {string} options.filename - Output filename (default: 'rivvon-export.webm')
     * @param {Function} options.onProgress - Progress callback receiving value 0-1
     * @param {Function} options.onStart - Called when recording starts
     * @param {Function} options.onComplete - Called when recording completes with blob
     * @returns {Promise<Blob>} The recorded video blob
     */
    async function exportVideoLegacy(options = {}) {
        await deps.ensureBackgroundReady?.();
        const {
            duration = 5,
            fps = 30,
            filename = 'rivvon-export.webm',
            onProgress = null,
            onStart = null,
            onComplete = null
        } = options;

        if (!ctx.renderer.value || !ctx.scene.value || !ctx.camera.value) {
            console.error('[ThreeSetup] Cannot export video - not initialized');
            return null;
        }

        const canvas = ctx.renderer.value.domElement;
        const stream = canvas.captureStream(fps);

        // Check for codec support - prefer VP9 for better quality
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
            ? 'video/webm;codecs=vp9'
            : 'video/webm';

        const recorder = new MediaRecorder(stream, {
            mimeType,
            videoBitsPerSecond: 8000000 // 8 Mbps for good quality
        });

        const chunks = [];

        console.log(`[ThreeSetup] Starting video export: ${duration}s at ${fps}fps, codec: ${mimeType}`);

        return new Promise((resolve, reject) => {
            recorder.ondataavailable = (e) => {
                if (e.data.size > 0) {
                    chunks.push(e.data);
                }
            };

            recorder.onstop = () => {
                const blob = new Blob(chunks, { type: mimeType });
                const url = URL.createObjectURL(blob);

                // Trigger download
                const link = document.createElement('a');
                link.download = filename;
                link.href = url;
                link.click();

                // Clean up
                setTimeout(() => URL.revokeObjectURL(url), 1000);

                console.log('[ThreeSetup] Video exported:', filename, `(${(blob.size / 1024 / 1024).toFixed(2)} MB)`);

                if (onComplete) onComplete(blob);
                resolve(blob);
            };

            recorder.onerror = (event) => {
                console.error('[ThreeSetup] Video export failed:', event.error);
                reject(event.error);
            };

            // Start recording
            recorder.start(100); // Collect data every 100ms for smoother progress
            if (onStart) onStart();

            // Progress tracking
            const startTime = performance.now();
            const durationMs = duration * 1000;

            const progressInterval = setInterval(() => {
                const elapsed = performance.now() - startTime;
                const progress = Math.min(elapsed / durationMs, 1);
                if (onProgress) onProgress(progress);
            }, 100);

            // Stop after duration
            setTimeout(() => {
                clearInterval(progressInterval);
                if (recorder.state === 'recording') {
                    recorder.stop();
                }
                if (onProgress) onProgress(1);
            }, durationMs);
        });
    }

    /**
     * Render a single frame at a precise synthetic time.
     * Used by the frame-accurate video export pipeline.
     * Advances animation state by deltaSec and renders at the given wave time.
     *
     * @param {number} waveTime - Elapsed time in seconds (for undulation phase)
     * @param {number} deltaSec - Time step since last frame (for texture cycling)
     * @param {Object} renderOptions - Background/render options for this frame
     */
    function renderFrameAtTime(waveTime, deltaSec, {
        tubeJoinOffsetLoopDuration,
        tubeJoinOffsetPlaybackDuration,
        ...renderOptions
    } = {}) {
        if (!ctx.renderer.value || !ctx.scene.value || !ctx.camera.value) return;

        // 1. Advance texture layer cycling + flow with deterministic delta
        //    Tick ALL TileManagers (multi-texture mode) so secondary textures 
        //    don't freeze during export.
        if (ctx.tileManagers.value && ctx.tileManagers.value.length > 1) {
            for (const tm of ctx.tileManagers.value) {
                if (tm.tickDeterministic) tm.tickDeterministic(deltaSec);
            }
        } else if (ctx.tileManager.value?.tickDeterministic) {
            ctx.tileManager.value.tickDeterministic(deltaSec);
        }

        // 2. Swap texture pairs if flow offset crossed threshold
        if (ctx.ribbonSeries.value?.updateFlowMaterials) {
            ctx.ribbonSeries.value.updateFlowMaterials();
        }

        // 3. Update geometry animation at the exact synthetic time
        if (ctx.ribbonSeries.value) {
            ctx.ribbonSeries.value.updateProcedural?.(waveTime);
            const tubeJoinOffsetDegrees = ctx.app.isTubeJoinOffsetAnimating
                ? getLoopAlignedJoinOffsetDegrees(
                    waveTime,
                    ctx.app.tubeJoinOffsetSpeed,
                    tubeJoinOffsetLoopDuration ?? getBackgroundSceneLoopDuration(ctx),
                    tubeJoinOffsetPlaybackDuration,
                )
                : null;
            ctx.ribbonSeries.value.update(waveTime, tubeJoinOffsetDegrees);
        }

        // 4. Render
        renderScene({
            ...renderOptions,
            audioReactive: false,
            blurMode: 'export',
            timeSeconds: waveTime,
            deterministicBackground: true,
            width: ctx.renderer.value.domElement.width,
            height: ctx.renderer.value.domElement.height,
        });
    }

    /**
     * Frame-accurate video export using deterministic software SDR AVC for MP4,
     * or WebCodecs/Mediabunny for WebM.
     * Pauses the live render loop, resizes the renderer, renders each frame
     * under a synthetic clock, encodes, and restores state.
     *
     * @param {Object} options
     * @param {number} options.width - Output width in pixels (default: 1920)
     * @param {number} options.height - Output height in pixels (default: 1080)
     * @param {number} options.fps - Frames per second (default: 30)
     * @param {string} options.format - 'mp4' | 'webm' (default: 'mp4')
     * @param {number|null} options.duration - Duration in seconds, or null for auto (one seamless loop)
    * @param {number} options.loopCount - Number of seamless auto loops when duration is null (default: 1)
     * @param {string} options.filename - Output filename
     * @param {Function} options.onProgress - Progress callback (0-1)
     * @param {Function} options.onStatus - Status text callback
     * @param {AbortSignal} options.signal - Optional AbortSignal to cancel export
    * @param {string} options.artworkMotionMode - 'none' | 'recordedOrbit' | 'cinematic' | 'circularTilt' | 'circularOrbit' | 'circularOrbitReverse' | 'tumbleOrbit'
     * @param {string} options.logoOverlayCorner - Export logo corner for video overlays
     * @param {string} options.quality - 'very-low' | 'low' | 'medium' | 'high' | 'very-high' (default: 'very-high')
     * @param {'crossfade'|'rife'} options.backgroundInterpolation - Export-only temporal interpolation (default: 'crossfade')
     * @returns {Promise<Blob|null>} The encoded video blob, or null on cancel
     */
    async function exportVideo(options = {}) {
        await deps.ensureBackgroundReady?.();
        const {
            width = 1920,
            height = 1080,
            fps = 30,
            format = 'mp4',
            videoCodec,
            encodingMethod = 'ffmpeg',
            hardwareAcceleration = 'no-preference',
            videoRange = 'auto',
            yuvConversion = 'gpu',
            duration = null,
            loopCount = DEFAULT_SEAMLESS_LOOP_COUNT,
            filename = null,
            onProgress = null,
            onStatus = null,
            signal = null,
            artworkMotionMode = 'none',
            quality = 'very-high',
            bitrateMode, bitrate, quantizer, crf, encoderPreset,
            backgroundInterpolation = 'crossfade',
            logoOverlayEnabled = true,
            logoOverlayCorner = 'bottomLeft',
            onColourMetadata = null,
        } = options;

        if (!ctx.renderer.value || !ctx.scene.value || !ctx.camera.value || !ctx.tileManager.value) {
            console.error('[ThreeSetup] Cannot export video — not initialized');
            return null;
        }
        if (!['crossfade', 'rife'].includes(backgroundInterpolation)) {
            throw new Error('Unknown background interpolation method.');
        }

        // AV1 MP4, WebM and explicitly selected browser encoding require WebCodecs.
        if ((['av1', 'hevc'].includes(videoCodec) || format === 'webm' || encodingMethod === 'webcodecs') && typeof VideoEncoder === 'undefined') {
            throw new Error('WebCodecs API is not available in this browser. Use Chrome 94+, Edge 94+, or Firefox 130+.');
        }

        // --- Determine codec ---
        const codec = videoCodec ?? (format === 'webm' ? 'vp9' : 'avc');

        // --- Calculate duration ---
        const loopDuration = getSeamlessLoopDuration();
        const cyclicArtworkMotion = ['circularTilt', 'circularOrbit', 'circularOrbitReverse', 'tumbleOrbit'].includes(artworkMotionMode);
        const motionDurationMultiplier = normalizeMotionLoopDurationMultiplier(ctx.app.viewerMotionLoopCount);
        const artworkMotionDuration = loopDuration * motionDurationMultiplier;
        // When cinematic is active and no explicit duration, use the cinematic timeline duration.
        // Note: exportDuration may be updated later by prepareForExport if auto-ROIs are generated.
        let exportDuration;
        if (duration != null) {
            exportDuration = duration;
        } else if (artworkMotionMode === 'cinematic' && ctx.cinematicCamera.hasROIs.value) {
            const cinematicDuration = ctx.cinematicCamera.getLoopDuration();
            // Align with texture loop: snap to nearest frame boundary that is
            // >= cinematic duration and a near-integer multiple of the texture loop.
            // Cap at 2× cinematic duration to prevent excessively long exports.
            exportDuration = alignDurations(cinematicDuration, loopDuration, fps);
        } else if (artworkMotionMode === 'recordedOrbit' && ctx.cameraMotion?.hasRecording?.value) {
            exportDuration = alignDurations(ctx.cameraMotion.getLoopDuration(), loopDuration, fps);
        } else {
            exportDuration = loopDuration * (cyclicArtworkMotion ? Math.max(1, motionDurationMultiplier) : 1);
        }
        const normalizedLoopCount = normalizeSeamlessLoopCount(loopCount);
        const deltaSec = 1 / fps;

        // --- Save current state ---
        const savedWidth = ctx.renderer.value.domElement.width;
        const savedHeight = ctx.renderer.value.domElement.height;
        const savedAspect = ctx.camera.value.aspect;
        const savedPixelRatio = ctx.renderer.value.getPixelRatio();
        const savedCameraPos = ctx.camera.value.position.clone();
        const savedCameraQuat = ctx.camera.value.quaternion.clone();
        const savedControlsTarget = ctx.controls.value?.target?.clone() ?? null;
        const savedControlsEnabled = ctx.controls.value?.enabled;

        // --- Cinematic camera setup for export ---
        let cinematicReady = false;
        let recordedMotionReady = false;
        if (artworkMotionMode === 'cinematic') {
            const inst = ctx.cinematicCamera.getInstance();
            if (inst) {
                // Pass ribbonSeries so auto-ROIs can be generated if none exist
                cinematicReady = inst.prepareForExport(ctx.ribbonSeries.value);
                if (cinematicReady) {
                    // Re-compute duration from the (possibly auto-generated) timeline
                    if (duration == null) {
                        exportDuration = inst.getLoopDuration();
                    }
                    console.log(`[ThreeSetup] Cinematic camera export: ${inst.roiCount} ROIs, ${inst.getLoopDuration().toFixed(1)}s loop`);
                }
            }
            if (!cinematicReady) {
                console.warn('[ThreeSetup] Cinematic camera requested but no ROIs — camera will stay fixed');
            }
        }

        if (artworkMotionMode === 'recordedOrbit') {
            recordedMotionReady = Boolean(ctx.cameraMotion?.hasRecording?.value);
            if (!recordedMotionReady) {
                console.warn('[ThreeSetup] Recorded camera motion requested but no recording is available — camera will stay fixed');
            }
        }

        const backgroundLoopDuration = exportDuration;
        if (duration == null && normalizedLoopCount > 1) {
            exportDuration *= normalizedLoopCount;
        }

        let circularTiltController = null;
        let circularTiltReady = false;
        let circularOrbitRoot = null;
        let circularOrbitReady = false;
        let circularOrbitPivot = null;
        let circularOrbitBasePosition = null;
        let circularOrbitBaseQuaternion = null;
        const circularOrbitDirection = artworkMotionMode === 'circularOrbitReverse' ? -1 : 1;
        const circularOrbitRotation = new Quaternion();
        const circularOrbitOffset = new Vector3();
        let tumbleOrbitRoot = null;
        let tumbleOrbitBasePosition = null;
        let tumbleOrbitBaseQuaternion = null;
        const tumbleOrbitRotation = new Quaternion();
        const tumbleOrbitWobble = new Quaternion();

        // Compute total frames (after cinematic setup which may have updated exportDuration)
        const clipPeriod = ctx.app.backgroundTextureEnabled && ctx.app.backgroundTextureSource?.kind === 'clip'
            ? getClipExportPeriod(backgroundLoopDuration, fps, normalizedLoopCount, duration != null) : null;
        const totalFrames = clipPeriod?.totalFrames ?? Math.ceil(exportDuration * fps);
        // Align animation seams to the encoded frame count, including rounded durations.
        const encodedLoopDuration = totalFrames / fps / (duration == null ? normalizedLoopCount : 1);
        const renderedFrames = getVideoRenderFrameCount(totalFrames, fps, options.measurementOnly);
        const progress = createVideoExportProgress({ totalFrames: renderedFrames, onProgress, onStatus });

        console.log(`[ThreeSetup] Frame-accurate export: ${totalFrames} frames, ${exportDuration.toFixed(2)}s @ ${fps}fps, ${format}/${codec}, ${width}×${height}`);
        progress.status(`Preparing ${format.toUpperCase()} export…`);

        // --- Pause live render loop ---
        deps.pauseRenderLoop?.();

        let videoExport = null;
        let logoPass = null;
        let backgroundInterpolator = null;
        let backgroundMediaExport = null;
        try {
            let soundtrack = null;
            let audioEnvelope = null;
            let captionTrack = null;
            if (options.audioTrackId != null) {
                const track = ctx.audio?.state?.track;
                if (track?.id !== options.audioTrackId || !track.playback_url) {
                    throw new Error('The selected export soundtrack is no longer available.');
                }
                const captions = options.audioCaptions !== false ? track.captions : null;
                let sourceDuration = track.duration;
                if (!options.measurementOnly || options.audioZoomAmount > 0) {
                    progress.status('Preparing soundtrack…');
                    soundtrack = await prepareVideoExportAudio(track, {
                        duration: renderedFrames / fps, loop: options.audioLoop, signal,
                        ...(captions?.length ? { onSourceDuration: (duration) => { sourceDuration = duration; } } : {}),
                    });
                }
                if (captions?.length) captionTrack = { cues: captions, duration: sourceDuration, loop: options.audioLoop };
                if (options.audioZoomAmount > 0) {
                    audioEnvelope = createExportAudioEnvelope(soundtrack, options.audioSensitivity, (totalFrames - 1) * deltaSec);
                }
            }
            backgroundMediaExport = await deps.beginBackgroundMediaExport?.({ targetDuration: clipPeriod?.targetDuration || backgroundLoopDuration, playbackMode: ctx.app.backgroundClipPlaybackMode, signal });
            if (backgroundMediaExport?.plan?.mode === 'alignLoop') {
                const plan = backgroundMediaExport.plan;
                progress.status(`Background clip: ${plan.rate.toFixed(3)}× (+${((plan.rate - 1) * 100).toFixed(1)}%), ${plan.repetitions} repetitions per ${plan.targetDuration.toFixed(3)}s loop`);
            }
            // --- Resize renderer for export ---
            ctx.renderer.value.setPixelRatio(1); // Exact pixel output
            ctx.renderer.value.setSize(width, height);
            ctx.camera.value.aspect = width / height;
            ctx.camera.value.updateProjectionMatrix();

            // Disable orbit control damping during export
            if (ctx.controls.value) ctx.controls.value.enabled = false;

            if (artworkMotionMode === 'circularTilt') {
                circularTiltController = createMouseTiltController();
                circularTiltController.attach(ctx.camera.value, ctx.controls.value);
                circularTiltController.setRibbonSeries(ctx.ribbonSeries.value);
                circularTiltReady = circularTiltController.activate(savedControlsTarget);

                if (!circularTiltReady) {
                    console.warn('[ThreeSetup] Elliptical tilt export requested but no camera baseline could be captured — camera will stay fixed');
                }
            }

            if (artworkMotionMode === 'circularOrbit' || artworkMotionMode === 'circularOrbitReverse') {
                circularOrbitRoot = ctx.ribbonSeries.value?.getTransformRoot?.() ?? null;

                if (circularOrbitRoot) {
                    circularOrbitBasePosition = circularOrbitRoot.position.clone();
                    circularOrbitBaseQuaternion = circularOrbitRoot.quaternion.clone();
                    circularOrbitPivot = ctx.app.sphericalProjectionEnabled
                        ? new Vector3(0, 0, 0)
                        : (savedControlsTarget?.clone() ?? circularOrbitBasePosition.clone());
                    circularOrbitReady = true;
                } else {
                    console.warn('[ThreeSetup] Circular orbit export requested but no ribbon root is available — artwork will stay fixed');
                }
            }

            if (artworkMotionMode === 'tumbleOrbit') {
                tumbleOrbitRoot = ctx.ribbonSeries.value?.getTransformRoot?.() ?? null;

                if (tumbleOrbitRoot) {
                    tumbleOrbitBasePosition = tumbleOrbitRoot.position.clone();
                    tumbleOrbitBaseQuaternion = tumbleOrbitRoot.quaternion.clone();
                } else {
                    console.warn('[ThreeSetup] Tumble orbit export requested but no ribbon root is available — artwork will stay fixed');
                }
            }

            // --- Reset animation to t=0 (all TileManagers) ---
            if (ctx.tileManagers.value && ctx.tileManagers.value.length > 1) {
                for (const tm of ctx.tileManagers.value) {
                    tm.resetAnimationState?.();
                }
            } else {
                ctx.tileManager.value.resetAnimationState();
            }

            // Resetting tileFlowOffset alone is not enough for export time-zero.
            // Flow materials cache concrete tile pairs on the meshes, so rebuild
            // them to match the reset state before rendering frame 0.
            ctx.ribbonSeries.value?.initFlowMaterials?.();

            if (backgroundInterpolation === 'rife') {
                if (!deps.createBackgroundExportInterpolation) throw new Error('Background motion interpolation is unavailable in this viewer.');
                backgroundInterpolator = await deps.createBackgroundExportInterpolation({ signal, onStatus: progress.status });
            }

            logoPass = await createExportLogoPass(ctx.renderer.value, width, height, logoOverlayEnabled, logoOverlayCorner);
            videoExport = await createCanvasVideoExport(ctx.renderer.value.domElement, {
                width, height, fps, totalFrames: renderedFrames, measurementOnly: options.measurementOnly, format, videoCodec, encodingMethod, hardwareAcceleration, videoRange, yuvConversion, videoTransfer: options.videoTransfer, videoMatrix: options.videoMatrix,
                quality, bitrateMode, bitrate, quantizer, crf, encoderPreset, logoOverlayEnabled, logoOverlayCorner,
                logoOverlayRendered: Boolean(logoPass),
                ...(soundtrack && !options.measurementOnly ? { soundtrack } : {}),
                ...(captionTrack ? { captionTrack, captionAppearance: ctx.app.captionAppearance } : {}),
                renderContext: ctx.renderer.value.getContext?.(),
                signal, onStatus: progress.status, onColourMetadata, onEncodingReady: options.onEncodingReady,
            });

            progress.start();

            // --- Frame loop ---
            for (let frame = 0; frame < renderedFrames; frame++) {
                // Check for cancellation
                if (signal?.aborted) {
                    console.log('[ThreeSetup] Export cancelled by user');
                    return null;
                }

                const t = frame * deltaSec;
                const animationDelta = frame === 0 ? 0 : deltaSec;

                // --- Cinematic camera animation ---
                if (cinematicReady) {
                    ctx.cinematicCamera.getInstance().updateAtTime(t);
                } else if (recordedMotionReady) {
                    ctx.cameraMotion.applyAtTime(t);
                }

                if (circularTiltReady) {
                    const motionProgress = t / artworkMotionDuration;
                    circularTiltController.apply(getEllipticalTiltAnglesAtProgress(motionProgress, ctx.app));
                }

                if (circularOrbitReady) {
                    const motionProgress = t / artworkMotionDuration;
                    const orbitAngle = motionProgress * EXPORT_CIRCULAR_TURN_RADIANS * circularOrbitDirection;

                    circularOrbitRotation.setFromAxisAngle(EXPORT_WORLD_UP, orbitAngle);
                    circularOrbitOffset.copy(circularOrbitBasePosition)
                        .sub(circularOrbitPivot)
                        .applyQuaternion(circularOrbitRotation);

                    circularOrbitRoot.position.copy(circularOrbitPivot).add(circularOrbitOffset);
                    circularOrbitRoot.quaternion.copy(circularOrbitBaseQuaternion).premultiply(circularOrbitRotation);
                    circularOrbitRoot.updateMatrixWorld(true);
                }

                if (tumbleOrbitRoot && tumbleOrbitBasePosition && tumbleOrbitBaseQuaternion) {
                    const motionProgress = t / artworkMotionDuration;
                    getTumbleOrbitQuaternionAtProgress(
                        motionProgress,
                        tumbleOrbitRotation,
                        tumbleOrbitWobble,
                    );
                    tumbleOrbitRoot.position.copy(tumbleOrbitBasePosition);
                    tumbleOrbitRoot.quaternion
                        .copy(tumbleOrbitBaseQuaternion)
                        .premultiply(tumbleOrbitRotation);
                    tumbleOrbitRoot.updateMatrixWorld(true);
                }

                const frameOptions = {
                    backgroundLoopDuration,
                    backgroundImageMotionDuration: encodedLoopDuration,
                    ...(duration == null && ctx.app.isTubeJoinOffsetAnimating ? {
                        tubeJoinOffsetLoopDuration: backgroundLoopDuration,
                        tubeJoinOffsetPlaybackDuration: encodedLoopDuration,
                    } : {}),
                    blurMode: 'export',
                    width,
                    height,
                    timeSeconds: t,
                    deterministicBackground: true,
                    ...(audioEnvelope ? { audioZoomAmplitude: audioEnvelope(t, animationDelta), audioZoomAmount: options.audioZoomAmount } : {}),
                };
                await backgroundMediaExport?.prepareFrame(t);
                const backgroundFrame = await backgroundInterpolator?.prepareFrame(frameOptions);
                if (signal?.aborted) return null;
                // Render only after the generated pixels match this synthetic timestamp.
                renderFrameAtTime(t, animationDelta, { ...frameOptions, backgroundFrame });
                logoPass?.render();

                await videoExport.add(t, deltaSec);

                // Report progress
                progress.frameComplete(frame + 1);
            }

            // --- Finalize ---
            progress.status('Finalizing…');
            const blob = await videoExport.finalize();
            progress.complete();

            console.log(`[ThreeSetup] Export complete: ${(blob.size / 1024 / 1024).toFixed(2)} MB`);

            return blob;
        } catch (error) {
            if (signal?.aborted) return null;
            throw error;
        } finally {
            // Cleanup failures must not prevent restoring the scene and live loop.
            await Promise.allSettled([
                Promise.resolve().then(() => logoPass?.dispose()),
                Promise.resolve().then(() => videoExport?.dispose()),
                Promise.resolve().then(() => backgroundInterpolator?.dispose()),
                Promise.resolve().then(() => backgroundMediaExport?.dispose()),
            ]);
            circularTiltController?.deactivate({ restoreBaseline: true });

            if (circularOrbitRoot && circularOrbitBasePosition && circularOrbitBaseQuaternion) {
                circularOrbitRoot.position.copy(circularOrbitBasePosition);
                circularOrbitRoot.quaternion.copy(circularOrbitBaseQuaternion);
                circularOrbitRoot.updateMatrixWorld(true);
            }

            if (tumbleOrbitRoot && tumbleOrbitBasePosition && tumbleOrbitBaseQuaternion) {
                tumbleOrbitRoot.position.copy(tumbleOrbitBasePosition);
                tumbleOrbitRoot.quaternion.copy(tumbleOrbitBaseQuaternion);
                tumbleOrbitRoot.updateMatrixWorld(true);
            }

            // --- Restore renderer state ---
            ctx.renderer.value.setPixelRatio(savedPixelRatio);
            ctx.renderer.value.setSize(
                savedWidth / savedPixelRatio,
                savedHeight / savedPixelRatio
            );
            ctx.camera.value.aspect = savedAspect;
            ctx.camera.value.updateProjectionMatrix();

            if (ctx.controls.value) ctx.controls.value.enabled = savedControlsEnabled;

            // Restore camera position and orientation
            ctx.camera.value.position.copy(savedCameraPos);
            ctx.camera.value.quaternion.copy(savedCameraQuat);
            if (ctx.controls.value && savedControlsTarget) {
                ctx.controls.value.target.copy(savedControlsTarget);
                ctx.controls.value.update();
            }

            // Reset animation state back so live view starts clean (all TileManagers)
            if (ctx.tileManagers.value && ctx.tileManagers.value.length > 1) {
                for (const tm of ctx.tileManagers.value) {
                    tm.resetAnimationState?.();
                }
            } else {
                ctx.tileManager.value.resetAnimationState();
            }

            // Resume live render loop
            try {
                deps.restoreLightingPreview?.();
                deps.restoreBackgroundPreview?.();
            } finally {
                deps.resumeRenderLoop?.();
            }
        }
    }

    /**
     * Get export metadata for the UI (cycle duration, available codecs, etc.)
     * @returns {Object} Export info
     */
    function getExportInfo() {
        const tm = ctx.tileManager.value;
        const cycleInfo = getCycleInfo();
        return {
            seamlessLoopDuration: cycleInfo.seamlessLoopDuration,
            layerCyclePeriod: cycleInfo.textureCyclePeriod || 0,
            textureCyclePeriod: cycleInfo.textureCyclePeriod,
            undulationPeriod: cycleInfo.undulationPeriod,
            undulationEnabled: (ctx.app.proceduralPathMode !== 'mobius' && ctx.app.undulationEnabled),
            flowCyclePeriod: cycleInfo.flowCyclePeriod,
            filmstripCyclePeriod: cycleInfo.filmstripCyclePeriod,
            cycleDetails: cycleInfo.cycleDetails,
            layerCount: tm?.getLayerCount?.() ?? 0,
            fps: tm?.getFps?.() ?? 30,
            flowEnabled: tm?.isFlowEnabled?.() ?? false,
            flowSpeed: tm?.getFlowSpeed?.() ?? 0,
            tileCount: tm?.getTileCount?.() ?? 0,
            hasWebCodecs: typeof VideoEncoder !== 'undefined',
            hasROIs: ctx.cinematicCamera.hasROIs.value,
            cinematicDuration: ctx.cinematicCamera.getLoopDuration(),
            cinematicAutoDuration: cycleInfo.cinematicAutoDuration,
            hasRecordedCameraMotion: Boolean(ctx.cameraMotion?.hasRecording?.value),
            recordedCameraMotionDuration: ctx.cameraMotion?.getLoopDuration?.() ?? 0,
        };
    }

    async function withViewerPlaybackPaused(exporter, options) {
        ctx.audio?.setBlocked('scene-export', true);
        try {
            return await exporter(options);
        } finally {
            ctx.audio?.setBlocked('scene-export', false);
        }
    }

    return {
        captureImagePreview,
        captureImagePreviewWithSettings,
        captureImageBlobWithSettings,
        exportImageWithSettings,
        exportImage,
        exportVideoLegacy: (options) => withViewerPlaybackPaused(exportVideoLegacy, options),
        exportVideo: (options) => withViewerPlaybackPaused(exportVideo, options),
        renderFrameAtTime,
        getExportInfo
    };
}
