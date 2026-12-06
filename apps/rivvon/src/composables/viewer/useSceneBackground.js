import { ARTWORK_BACKDROP_FLAG } from '../../modules/viewer/artworkBlend.js';
// src/composables/viewer/useSceneBackground.js
// Scene background management via a camera-locked textured plane.

import * as THREE from "three";
import { ARTWORK_DEFAULTS } from "../../../../../packages/shared-types/src/scenePreset.js";
import {
  createExportGaussianKernel,
  createExportGaussianTexture,
  getExportBlurSigma,
} from "../../modules/viewer/backgroundExportBlur.js";
import { acquireBackgroundClip } from '../../services/backgroundClip.js';
import { acquireBackgroundImage } from "../../services/backgroundImageCache.js";
import { createBackgroundTextureAdjustments, STATIC_TEXTURE_ADJUSTMENTS_GLSL } from "../../modules/viewer/backgroundTextureAdjustments.js";
import {
  createGradientPaletteCache, createGradientNode, samplePaletteNode, sampleWebGPUBackgroundTarget,
  PALETTE_SAMPLE_GLSL, GRADIENT_GLSL, GRADIENT_GRID_SIZE,
  normalizeBackgroundGradientInfluence, normalizeBackgroundGradientFalloff,
} from "../../modules/viewer/backgroundGradient.js";
import {
  createBackgroundFlowTimeline,
  createBackgroundLayerTimeline,
  getBackgroundImageMotionAngle,
  getBackgroundLayerFrame,
  getBackgroundNaturalCycleDuration,
  getBackgroundWaterTiming,
  getSceneLoopPlan,
} from "../../modules/viewer/backgroundAnimation.js";
import { getSceneClipPlaybackMode } from '../../modules/viewer/clipTiming.js';
import {
  createBackgroundSurfaceGeometry,
  deformBackgroundSurface,
} from "../../modules/viewer/backgroundCurvature.js";

const BACKGROUND_DISTANCE = 100;
const BACKGROUND_RENDER_ORDER = -10000;
const REALTIME_BLUR_MAX_SIDE = 384;
const MAX_BACKGROUND_BLUR_AMOUNT = 200;
const MAX_BACKGROUND_BLUR_RADIUS_PASSES = 128;
const MAX_REALTIME_GAUSSIAN_PASSES = 6;
const BACKGROUND_FLOW_TIME_ORIGIN =
  typeof performance !== "undefined" ? performance.now() : Date.now();


function positiveModulo(value, modulus) {
  if (!modulus) return 0;
  return ((value % modulus) + modulus) % modulus;
}

function clampLayer(layerIndex, arrayTexture) {
  const layerCount = Math.max(1, arrayTexture?.image?.depth || 1);
  const parsedLayer = Number(layerIndex);

  if (!Number.isFinite(parsedLayer)) {
    return 0;
  }

  return Math.max(0, Math.min(Math.round(parsedLayer), layerCount - 1));
}

function resolveTileSample(tileManager, effectiveIndex = 0) {
  if (!tileManager) {
    return { tileIndex: 0, mirrorX: false };
  }

  const sample = tileManager.resolveSegmentToTile?.(effectiveIndex);
  if (sample && Number.isFinite(sample.tileIndex)) {
    return {
      tileIndex: sample.tileIndex,
      mirrorX: !!sample.mirrorX,
    };
  }

  const tileCount = Math.max(
    1,
    tileManager.tileCount || tileManager.arrayTextures?.length || 1,
  );
  return {
    tileIndex: positiveModulo(effectiveIndex, tileCount),
    mirrorX: false,
  };
}

function getTextureAt(tileManager, tileIndex) {
  const textures = tileManager?.arrayTextures || [];
  const count = textures.length;

  if (count <= 0) {
    return null;
  }

  return textures[positiveModulo(tileIndex, count)] || null;
}

function getBackgroundLayerCount(tileManager) {
  const managerLayerCount = Number(tileManager?.getLayerCount?.());
  if (Number.isFinite(managerLayerCount) && managerLayerCount > 0) {
    return Math.max(1, Math.floor(managerLayerCount));
  }

  const textureLayerCount = Number(getTextureAt(tileManager, 0)?.image?.depth);
  return Number.isFinite(textureLayerCount) && textureLayerCount > 0
    ? Math.max(1, Math.floor(textureLayerCount))
    : 1;
}

function getBackgroundBlurRadius() {
  return 0;
}

function getBackgroundBlurAmount(ctx) {
  const amount = Number(ctx.app.backgroundBlurAmount);
  return Number.isFinite(amount)
    ? Math.max(1, Math.min(MAX_BACKGROUND_BLUR_AMOUNT, amount))
    : 8;
}

function getBlurTargetSize(ctx, renderOptions = {}) {
  const renderer = ctx.renderer.value;
  const canvas = renderer?.domElement;
  const sourceWidth = Math.max(
    1,
    Number(renderOptions.width) || canvas?.width || canvas?.clientWidth || 1,
  );
  const sourceHeight = Math.max(
    1,
    Number(renderOptions.height) ||
      canvas?.height ||
      canvas?.clientHeight ||
      1,
  );
  const aspect = sourceWidth / sourceHeight;
  if (renderOptions.blurMode === "export") {
    return { width: Math.round(sourceWidth), height: Math.round(sourceHeight) };
  }
  const sourceMaxSide = Math.max(sourceWidth, sourceHeight);
  const maxSide = Math.max(64, Math.min(REALTIME_BLUR_MAX_SIDE, sourceMaxSide));

  if (aspect >= 1) {
    return {
      width: maxSide,
      height: Math.max(64, Math.round(maxSide / aspect)),
    };
  }

  return {
    width: Math.max(64, Math.round(maxSide * aspect)),
    height: maxSide,
  };
}

function getBlurPassCount(ctx) {
  const amount = getBackgroundBlurAmount(ctx);
  return Math.max(
    1,
    Math.min(MAX_BACKGROUND_BLUR_RADIUS_PASSES, Math.round(2 + amount * 0.6)),
  );
}

function getGaussianPassCount(ctx) {
  const amount = getBackgroundBlurAmount(ctx);
  const maximumPasses = MAX_REALTIME_GAUSSIAN_PASSES;
  const amountPerPass = 18;

  return Math.max(
    1,
    Math.min(maximumPasses, Math.ceil(amount / amountPerPass)),
  );
}

function getBlurPassOffset(passIndex, passCount) {
  const progress = passCount <= 1 ? 1 : passIndex / (passCount - 1);
  return 1 + passIndex * 0.75 + progress * 2.25;
}

function getBlurPassScale(width, height, renderOptions = {}) {
  if (renderOptions.blurMode !== "export") {
    return 1;
  }

  // The existing offsets are measured in texels of the 384px realtime target.
  // Scale them with the export target so the visible blur radius stays stable
  // as the target becomes denser instead of becoming narrower at export size.
  return Math.max(width, height) / REALTIME_BLUR_MAX_SIDE;
}

function getExportKernel(ctx, width, height, renderOptions) {
  if (renderOptions.blurMode !== "export") return null;
  const passCount = getBlurPassCount(ctx);
  const radius = getBlurPassOffset(passCount - 1, passCount) *
    getBlurPassScale(width, height, renderOptions);
  return createExportGaussianKernel(getExportBlurSigma(radius));
}

function createBackgroundRenderTarget(ctx, width, height, exportMode = false) {
  const options = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: exportMode ? THREE.HalfFloatType : THREE.UnsignedByteType,
    // Preview stores display RGB numerically. Export stores linear RGB for blur.
    colorSpace: THREE.LinearSRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  };

  const target =
    ctx.app.rendererType === "webgpu"
      ? new THREE.RenderTarget(width, height, options)
      : new THREE.WebGLRenderTarget(width, height, options);

  target.texture.colorSpace = options.colorSpace;
  target.texture.generateMipmaps = false;
  return target;
}

function getBackgroundOpacity(options = {}) {
  const parsed = Number(options.opacity);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : 0.7;
}

function getBackgroundTimeSeconds(renderOptions = {}) {
  const time = renderOptions.backgroundTimeSeconds ?? renderOptions.timeSeconds;
  if (Number.isFinite(Number(time))) {
    return Math.max(0, Number(time));
  }

  return Math.max(
    0,
    ((typeof performance !== "undefined" ? performance.now() : Date.now()) -
      BACKGROUND_FLOW_TIME_ORIGIN) /
      1000,
  );
}

function getWaterTiming(ctx, renderOptions) {
  const duration = renderOptions.backgroundLoopPlan?.duration ?? getSceneLoopPlan(ctx).duration;
  return getBackgroundWaterTiming(getBackgroundTimeSeconds(renderOptions), duration);
}

async function loadBackgroundTexture(ctx) {
  if (!ctx.app.backgroundTextureEnabled) return null;
  const acquire = ctx.app.backgroundTextureSource?.kind === 'clip' ? acquireBackgroundClip : acquireBackgroundImage;
  return acquire(ctx.app.backgroundTextureSource, {
    onError: message => { ctx.app.backgroundClipPlaybackError = message; },
    legacy: ctx.app.backgroundTexture,
    presetId: ctx.app.backgroundImagePresetId,
    maxTextureSize: ctx.renderer.value?.capabilities?.maxTextureSize || 4096,
  });
}

function getBackgroundOverlayState(ctx) {
  const color = new THREE.Color();
  color.set(ctx.app.backgroundOverlayColor || "#ffffff");

  return {
    enabled: !!ctx.app.backgroundOverlayEnabled,
    color,
    opacity: Math.max(
      0,
      Math.min(1, Number(ctx.app.backgroundOverlayOpacity) || 0),
    ),
  };
}

function getBackgroundBaseColor(ctx, target = new THREE.Color()) {
  return target.setStyle(ctx.app.backgroundBaseColor ?? ARTWORK_DEFAULTS.backgroundBaseColor, THREE.LinearSRGBColorSpace);
}

function getBackgroundLayerState(ctx) {
  const waterColor = new THREE.Color();
  waterColor.set(ctx.app.backgroundWaterColor || "#66c7d8");
  const waterScale = Number(ctx.app.backgroundWaterScale);
  const waterFlow = Number(ctx.app.backgroundWaterFlow);
  const waterSpeed = Number(ctx.app.backgroundWaterSpeed);
  const waterStrength = Number(ctx.app.backgroundWaterStrength);

  return {
    baseEnabled: ctx.app.backgroundBaseEnabled !== false,
    staticEnabled: !!ctx.app.backgroundTextureEnabled,
    waterEnabled: !!ctx.app.backgroundWaterEnabled,
    waterColor,
    waterFlow: Number.isFinite(waterFlow)
      ? Math.max(0, Math.min(360, waterFlow))
      : 35,
    waterScale: Number.isFinite(waterScale)
      ? Math.max(2, Math.min(24, waterScale))
      : 8,
    waterSpeed: Number.isFinite(waterSpeed)
      ? Math.max(0, Math.min(3, waterSpeed))
      : 1,
    waterStrength: Number.isFinite(waterStrength)
      ? Math.max(0.05, Math.min(0.6, waterStrength))
      : 0.28,
  };
}

function createWebGLBackgroundDisplayMaterial(
  textureOverlay = null,
  gradient = false,
  textureAdjustments,
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uLinearBlur: { value: false },
      uGradientInfluence: { value: 0.5 },
      uGradientFalloff: { value: 2 },
      uTexture: { value: textureOverlay },
      uStaticTextureEnabled: { value: textureOverlay ? 1 : 0 },
      ...textureAdjustments.uniforms,
      uWaterEnabled: { value: 0 },
      uWaterColor: { value: new THREE.Color("#66c7d8") },
      uWaterFlow: { value: 35 },
      uWaterScale: { value: 8 },
      uWaterSpeed: { value: 1 },
      uWaterStrength: { value: 0.28 },
      uWaterTiming: { value: new THREE.Vector3() },
      uOverlayColor: { value: new THREE.Color(0xffffff) },
      uOverlayOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
    fragmentShader: /* glsl */ `
            precision highp float;
            uniform sampler2D tDiffuse;
            uniform bool uLinearBlur;
            uniform sampler2D uTexture;
            uniform int uStaticTextureEnabled;
            uniform int uWaterEnabled;
            uniform float uWaterScale;
            uniform float uWaterSpeed;
            uniform float uWaterStrength;
            uniform vec3 uWaterColor;
            uniform float uWaterFlow;
            uniform vec3 uWaterTiming;
            uniform vec3 uOverlayColor;
            uniform float uOverlayOpacity;
            varying vec2 vUv;

            ${gradient ? GRADIENT_GLSL : ''}
            ${STATIC_TEXTURE_ADJUSTMENTS_GLSL}

            vec3 softLightBlend(vec3 base, vec3 blend) {
                vec3 low = base - (1.0 - 2.0 * blend) * base * (1.0 - base);
                vec3 high = base + (2.0 * blend - 1.0) * (sqrt(base) - base);
                return mix(low, high, step(vec3(0.5), blend));
            }

            float waterField(vec2 coord, float time) {
                vec2 flow = vec2(cos(radians(uWaterFlow)), sin(radians(uWaterFlow)));
                vec2 p = coord * uWaterScale - flow * time * uWaterSpeed * 0.12;
                float field = 0.0;
                float weight = 1.0;
                for (int i = 0; i < 4; i++) {
                    float iteration = float(i);
                    float frequency = 1.0 + iteration * 1.35;
                    vec2 direction = normalize(vec2(
                        1.0 + iteration * 0.7,
                        0.35 - iteration * 0.9
                    ));
                    vec2 crossDirection = vec2(-direction.y, direction.x);
                    float phase = time * (0.35 + iteration * 0.11) * uWaterSpeed;
                    float primary = sin(dot(direction, p) * frequency + phase);
                    float cross = sin(dot(crossDirection, p) * frequency * 1.7 - phase * 0.63);
                    field += (primary * 0.72 + cross * 0.28) * weight;
                    weight *= 0.58;
                    p += direction * primary * weight * 0.12;
                }
                return field / 2.085;
            }

            vec3 proceduralWater(vec2 uv, float time) {
                float broadField = waterField(uv, time);
                float detailField = waterField(uv * 1.77 + vec2(3.1, -1.7), time * 0.67);
                float waterValue = clamp(
                    0.5 + broadField * (0.2 + uWaterStrength * 0.34) + detailField * 0.14,
                    0.05,
                    0.95
                );
                float glint = pow(max((waterValue - 0.54) * 2.4, 0.0), 3.0);
                vec3 tint = mix(vec3(0.92, 0.97, 1.0), uWaterColor, 0.72);
                vec3 water = tint * (0.78 + waterValue * 0.34);
                water += vec3(0.32, 0.78, 0.96) * glint * (0.08 + uWaterStrength * 0.34);
                return clamp(water, 0.02, 0.98);
            }

            void main() {
                vec4 background = ${gradient ? 'sampleGradient(tDiffuse, vUv)' : 'texture2D(tDiffuse, vUv)'};
                // Return to the legacy display-referred RGB contract before
                // applying the crisp overlay layers.
                if (uLinearBlur) background = sRGBTransferOETF(background);
                vec3 color = mix(background.rgb, uOverlayColor, uOverlayOpacity);
                if (uStaticTextureEnabled == 1) {
                    vec4 staticSample = texture2D(uTexture, getStaticTextureUv(vUv));
                    vec3 staticColor = adjustStaticTexture(staticSample.rgb);
                    color = mix(color, rivvonBlend(color, staticColor, uStaticTextureBlendMode, uStaticTextureBlendStrength), staticSample.a);
                }
                if (uWaterEnabled == 1) {
                    color = softLightBlend(color, mix(proceduralWater(vUv, uWaterTiming.x), proceduralWater(vUv, uWaterTiming.y), uWaterTiming.z));
                }
                gl_FragColor = vec4(color, background.a);
            }
        `,
    transparent: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function updateWebGLBackgroundDisplayMaterial(
  material,
  ctx,
  texture,
  textureOverlay = null,
  waterTiming = [0, 0, 0],
) {
  if (!material) {
    return;
  }

  const overlayState = getBackgroundOverlayState(ctx);
  const layerState = getBackgroundLayerState(ctx);
  material.uniforms.uGradientInfluence.value = normalizeBackgroundGradientInfluence(ctx.app.backgroundGradientInfluence);
  material.uniforms.uGradientFalloff.value = normalizeBackgroundGradientFalloff(ctx.app.backgroundGradientFalloff);
  material.uniforms.tDiffuse.value = texture;
  material.uniforms.uTexture.value = textureOverlay;
  material.uniforms.uStaticTextureEnabled.value =
    layerState.staticEnabled && !!textureOverlay ? 1 : 0;
  material.uniforms.uWaterEnabled.value = layerState.waterEnabled ? 1 : 0;
  material.uniforms.uWaterColor.value.copy(layerState.waterColor);
  material.uniforms.uWaterFlow.value = layerState.waterFlow;
  material.uniforms.uWaterScale.value = layerState.waterScale;
  material.uniforms.uWaterSpeed.value = layerState.waterSpeed;
  material.uniforms.uWaterStrength.value = layerState.waterStrength;
  material.uniforms.uWaterTiming.value.set(...waterTiming);
  material.uniforms.uOverlayColor.value.copy(overlayState.color);
  material.uniforms.uOverlayOpacity.value = overlayState.enabled
    ? overlayState.opacity
    : 0;
}

/**
 * Manages the Three.js scene background as geometry locked to the active camera.
 *
 * Three's native scene.background accepts textures but not materials. The
 * camera-locked plane keeps background behavior visually similar while letting
 * the texture-set shader use the same multi-tile and mirror rules as ribbons.
 *
 * @param {Object} ctx - Shared context refs from useThreeSetup
 */
export function useSceneBackground(ctx) {
  ctx = {
    ...ctx,
    backgroundLayerTimeline: createBackgroundLayerTimeline(),
    backgroundFlowTimeline: createBackgroundFlowTimeline(),
  };
  let timelineTileManager = null;
  let activeRuntime = null;
  let activeMedia = null;
  let clipTimeOrigin = null;
  let clipSourceId = null;
  let tileBackgroundActive = false;
  let backgroundGenerationToken = 0;

  function disposeBackground() {
    tileBackgroundActive = false;
    backgroundGenerationToken += 1;
    activeRuntime?.dispose?.();
    activeRuntime = null;
    activeMedia = null;
    ctx.onBackgroundImageCoverZoom?.(null);
    ctx.backgroundTexture.value = null;
    ctx.app.setBackgroundLayerCount?.(1);
    ctx.app.backgroundNaturalCycleDuration = 0;
    ctx.backgroundFlowTimeline.reset();

    if (ctx.scene.value) {
      ctx.scene.value.background = null;
    }
  }

  let pendingBackgroundUpdate = Promise.resolve();
  function setBackgroundFromTileManager(options = {}) {
    pendingBackgroundUpdate = buildBackgroundFromTileManager(options);
    pendingBackgroundUpdate.catch(() => {}); // Callers still observe the failure.
    return pendingBackgroundUpdate;
  }
  async function buildBackgroundFromTileManager(options = {}) {
    if (timelineTileManager !== ctx.tileManager.value) {
      ctx.backgroundLayerTimeline.reset();
      ctx.backgroundFlowTimeline.reset();
      timelineTileManager = ctx.tileManager.value;
    }
    const requestToken = ++backgroundGenerationToken;

    if (
      !ctx.scene.value ||
      !ctx.camera.value ||
      !ctx.renderer.value ||
      !ctx.tileManager.value
    ) {
      console.warn("[ThreeSetup] Cannot set background - not initialized");
      return;
    }

    const firstTexture =
      ctx.tileManager.value.getArrayTexture?.(0) ||
      getTextureAt(ctx.tileManager.value, 0);
    ctx.app.setBackgroundLayerCount?.(
      getBackgroundLayerCount(ctx.tileManager.value),
    );
    if (!firstTexture) {
      console.warn("[ThreeSetup] No array texture available for background");
      return;
    }

    let textureLease;
    const isBackgroundVideo = ctx.app.backgroundTextureSource?.kind === 'clip';
    try { textureLease = await loadBackgroundTexture(ctx); }
    catch (error) {
      if (requestToken !== backgroundGenerationToken) return;
      if (!options.allowMissingImage) throw error;
      ctx.app.backgroundImageError = error.message || 'Background image unavailable';
    }
    if (textureLease || !ctx.app.backgroundTextureEnabled) ctx.app.backgroundImageError = '';
    const textureOverlay = textureLease?.texture || null;

    if (requestToken !== backgroundGenerationToken) {
      textureLease?.release();
      return;
    }

    const isWebGPU = ctx.app.rendererType === "webgpu";
    let runtime = null;
    let gradientCache = null;
    const textureAdjustments = createBackgroundTextureAdjustments(ctx.app, textureOverlay, { isVideo: isBackgroundVideo });

    try {
      if (ctx.app.backgroundMode === 'gradient') {
        gradientCache = await createGradientPaletteCache(ctx.renderer.value, isWebGPU);
      }
      const runtimeOptions = { ...options, textureOverlay, gradientCache, textureAdjustments };
      runtime = isWebGPU
        ? await createTileBackgroundRuntimeWebGPU(ctx, runtimeOptions)
        : createTileBackgroundRuntimeWebGL(ctx, runtimeOptions);

      const disposeRuntime = runtime.dispose;
      const updateRuntime = runtime.update;
      runtime.update = (renderOptions = {}) => {
        const plan = renderOptions.backgroundLoopPlan ?? getSceneLoopPlan(ctx, { duration: renderOptions.backgroundLoopDuration });
        const sceneLoopDuration = plan.duration;
        const timeSeconds = renderOptions.timeSeconds ?? ctx.getBackgroundTime?.() ?? getBackgroundTimeSeconds();
        if (textureLease?.duration && ctx.getBackgroundTime && !renderOptions.deterministicBackground) {
          ctx.app.backgroundClipLiveDuration = sceneLoopDuration;
        }
        textureLease?.update?.({
          timeSeconds: Math.max(0, timeSeconds - (clipTimeOrigin || 0)),
          targetDuration: sceneLoopDuration,
          playbackMode: getSceneClipPlaybackMode(ctx.app.backgroundClipPlaybackMode),
          paused: ctx.app.backgroundClipPaused,
          scrubbing: !renderOptions.deterministicBackground && ctx.playbackPaused?.value,
        });
        // Match the surface's projection, including temporary export cameras.
        const camera = ctx.camera.value;
        const aspect = camera.isOrthographicCamera
          ? (camera.right - camera.left) / (camera.top - camera.bottom)
          : camera.aspect;
        const canvas = ctx.renderer.value.domElement;
        const coverZoom = isBackgroundVideo
          ? textureAdjustments.update(aspect)
          : textureAdjustments.update(
            aspect, renderOptions.width ?? canvas?.width, renderOptions.height ?? canvas?.height,
            getBackgroundImageMotionAngle(timeSeconds, renderOptions.backgroundImageMotionDuration ?? sceneLoopDuration),
          );
        updateRuntime({ ...renderOptions, timeSeconds, backgroundLoopPlan: plan });
        if (renderOptions.blurMode !== 'export') ctx.onBackgroundImageCoverZoom?.(coverZoom);
      };
      runtime.dispose = () => { disposeRuntime(); gradientCache?.dispose(); textureAdjustments.dispose(); textureLease?.release(); };

      if (requestToken !== backgroundGenerationToken) {
        runtime.dispose();
        return;
      }

      const previousRuntime = activeRuntime;
      const previousTimeOrigin = clipTimeOrigin, previousSourceId = clipSourceId;
      if (!textureLease?.duration) { clipSourceId = null; clipTimeOrigin = null; }
      else if (clipSourceId !== ctx.app.backgroundTextureSource?.id) {
        clipSourceId = ctx.app.backgroundTextureSource.id; clipTimeOrigin = ctx.getBackgroundTime?.() ?? getBackgroundTimeSeconds();
      }
      try { runtime.update(); }
      catch (error) { clipTimeOrigin = previousTimeOrigin; clipSourceId = previousSourceId; throw error; }
      activeRuntime = runtime;
      activeMedia = textureLease;
      ctx.app.backgroundClipDuration = textureLease?.duration || 0;
      previousRuntime?.dispose?.();
      ctx.scene.value.background = null;
      tileBackgroundActive = true;
    } catch (error) {
      runtime?.dispose?.();
      gradientCache?.dispose();
      textureAdjustments.dispose();
      textureLease?.release();
      if (requestToken !== backgroundGenerationToken) {
        return;
      }
      throw error;
    }
  }

  async function setBackgroundFromUrl(imageUrl, options = {}) {
    tileBackgroundActive = false;
    const requestToken = ++backgroundGenerationToken;
    activeRuntime?.dispose?.();
    activeRuntime = null;
    activeMedia = null;
    ctx.onBackgroundImageCoverZoom?.(null);
    ctx.backgroundTexture.value = null;

    if (ctx.scene.value) {
      ctx.scene.value.background = null;
    }

    if (!imageUrl) {
      return;
    }

    if (!ctx.scene.value || !ctx.camera.value || !ctx.renderer.value) {
      console.warn(
        "[ThreeSetup] Cannot set background - scene/renderer not initialized",
      );
      return;
    }

    try {
      const runtime = await createUrlBackgroundRuntime(ctx, imageUrl, options);
      if (requestToken !== backgroundGenerationToken) {
        runtime.dispose();
        return;
      }

      activeRuntime = runtime;
      activeRuntime.update();
    } catch (error) {
      console.error("[ThreeSetup] Failed to set URL background:", error);
    }
  }

  function updateBackground(renderOptions = {}) {
    activeRuntime?.update?.(renderOptions);
  }

  async function createExportInterpolation(options = {}) {
    const { createBackgroundExportInterpolation } = await import('../../modules/viewer/backgroundExportInterpolation.js');
    const interpolation = createBackgroundExportInterpolation({ ...options, tileManager: ctx.tileManager.value });
    return {
      async prepareFrame(renderOptions) {
        if (!tileBackgroundActive || ctx.app.backgroundBaseEnabled === false
          || ctx.app.backgroundMode === 'gradient'
          || !ctx.app.animatedBackgroundEnabled || ctx.app.textureAnimationEnabled === false) return null;
        return interpolation.prepareFrame(resolveBackgroundFrame(ctx, renderOptions));
      },
      dispose: () => interpolation.dispose(),
    };
  }

  function restoreLayerProgress(progress, timeSeconds) {
    const plan = getSceneLoopPlan(ctx);
    const duration = plan.duration / (plan.layerRepeats || 1);
    ctx.backgroundLayerTimeline.restore(progress, timeSeconds, duration,
      !!ctx.app.animatedBackgroundEnabled && ctx.app.textureAnimationEnabled !== false);
    updateBackground({ timeSeconds });
  }

  return {
    pauseMedia: () => activeMedia?.pause?.(),
    resumeMedia: () => activeMedia?.resume?.(),
    beginMediaExport: options => activeMedia?.beginExport?.(options),
    getMediaTime: () => activeMedia?.getTime?.() ?? 0,
    disposeBackground,
    async ensureReady() {
      await pendingBackgroundUpdate;
      if (ctx.app.backgroundTextureEnabled && ctx.app.backgroundImageError) throw new Error(ctx.app.backgroundImageError);
    },
    setBackgroundFromTileManager,
    setBackgroundFromUrl,
    updateBackground,
    createExportInterpolation,
    getLayerProgress: () => ctx.backgroundLayerTimeline.snapshot(),
    restoreLayerProgress,
  };
}

function attachCameraBackgroundPlane(ctx, material) {
  const camera = ctx.camera.value;
  const scene = ctx.scene.value;
  const coarsePointer =
    typeof window !== "undefined" &&
    window.matchMedia?.("(pointer: coarse)").matches;
  const geometry = createBackgroundSurfaceGeometry(coarsePointer);
  const mesh = new THREE.Mesh(geometry, material);
  let previousWidth = 0;
  let previousHeight = 0;
  let previousCurvature = -1;

  mesh.name = "RivvonCameraLockedBackground";
  mesh.userData[ARTWORK_BACKDROP_FLAG] = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = BACKGROUND_RENDER_ORDER;
  mesh.position.set(0, 0, -BACKGROUND_DISTANCE);

  if (!camera.parent && scene) {
    scene.add(camera);
  }

  camera.add(mesh);

  function syncGeometry(width, height) {
    const curvature = ctx.app.backgroundSphericalLayersEnabled
      ? ctx.app.backgroundCurvature
      : 0;
    if (
      Math.abs(previousWidth - width) < 0.0001 &&
      Math.abs(previousHeight - height) < 0.0001 &&
      Math.abs(previousCurvature - curvature) < 0.0001
    ) {
      return;
    }
    previousWidth = width;
    previousHeight = height;
    previousCurvature = curvature;
    deformBackgroundSurface(geometry, width, height, curvature);
  }

  function syncSize() {
    if (camera.isPerspectiveCamera) {
      const height =
        2 *
        Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) *
        BACKGROUND_DISTANCE;
      // Compensate projection zoom without deforming every background vertex
      // on each audio sample. The underlying FOV still owns the base geometry.
      mesh.scale.set(1 / camera.zoom, 1 / camera.zoom, 1);
      syncGeometry(height * camera.aspect, height);
      return;
    }

    if (camera.isOrthographicCamera) {
      mesh.position.z = -1;
      mesh.scale.set(1, 1, 1);
      syncGeometry(
        camera.right - camera.left,
        camera.top - camera.bottom,
      );
    }
  }

  function dispose() {
    camera.remove(mesh);
    geometry.dispose();
    material?.dispose?.();
  }

  syncSize();

  return {
    mesh,
    syncSize,
    dispose,
  };
}

function resolveBackgroundFrame(ctx, renderOptions = {}) {
  if (renderOptions.backgroundFrame) return renderOptions.backgroundFrame;
  const tileManager = ctx.tileManager.value;
  const backgroundTexture = getTextureAt(tileManager, 0);
  const layerCount = backgroundTexture?.image?.depth;
  const timeSeconds = getBackgroundTimeSeconds({
    timeSeconds: ctx.getBackgroundTime?.(),
    ...renderOptions,
  });
  const plan = renderOptions.backgroundLoopPlan ?? getSceneLoopPlan(ctx, { duration: renderOptions.backgroundLoopDuration });
  const sceneLoopDuration = plan.duration;
  if (!renderOptions.deterministicBackground) ctx.app.backgroundSceneLoopDuration = sceneLoopDuration;
  const naturalDuration = getBackgroundNaturalCycleDuration(layerCount, tileManager?.variant, tileManager?.getFps?.());
  ctx.app.backgroundNaturalCycleDuration = naturalDuration;
  const duration = sceneLoopDuration / (plan.layerRepeats || 1);
  const animationEnabled = !!ctx.app.animatedBackgroundEnabled && ctx.app.textureAnimationEnabled !== false;
  const progress = ctx.backgroundLayerTimeline.getProgress(timeSeconds, duration, {
    deterministic: renderOptions.deterministicBackground === true,
    enabled: animationEnabled,
    scrubbing: ctx.playbackPaused?.value,
  });
  const fixedLayer = clampLayer(ctx.app.backgroundLayerIndex, backgroundTexture);
  const layerFrame = animationEnabled
    ? getBackgroundLayerFrame({ layerCount,
        variant: tileManager?.variant, reversed: !!ctx.app.textureAnimationReversed, progress })
    : { currentLayer: fixedLayer, nextLayer: fixedLayer, layerBlend: 0 };
  const flowSpeed = plan.flowSpeed;
  const flowActive = flowSpeed > 0;
  const flowStep = flowActive && ctx.app.backgroundFlowReversed ? -1 : 1;
  const flowPosition = ctx.backgroundFlowTimeline.getPosition(timeSeconds, flowSpeed * flowStep, {
    deterministic: renderOptions.deterministicBackground === true,
    scrubbing: ctx.playbackPaused?.value,
  });
  const baseIndex = flowStep < 0 ? Math.ceil(flowPosition) : Math.floor(flowPosition);
  const currentSample = resolveTileSample(tileManager, baseIndex);
  const nextSample = resolveTileSample(tileManager, baseIndex + flowStep);
  const currentTexture = getTextureAt(tileManager, currentSample.tileIndex);
  const nextTexture =
    getTextureAt(tileManager, nextSample.tileIndex) || currentTexture;

  return {
    ...layerFrame,
    flowActive,
    flowOffset: flowPosition - baseIndex,
    reverseFlow: flowStep < 0,
    rotate90: tileManager?.rotate90 ? 1 : 0,
    flipVertical: ctx.app.backgroundFlipVertical ? 1 : 0,
    flipHorizontal: ctx.app.backgroundFlipHorizontal ? 1 : 0,
    blurRadius: getBackgroundBlurRadius(ctx),
    currentSample,
    nextSample,
    currentTexture,
    nextTexture,
  };
}

function gradientFrameKey(frame, ctx) {
  return [frame.currentTexture?.uuid, frame.currentTexture?.version,
    frame.nextTexture?.uuid, frame.nextTexture?.version, frame.currentLayer,
    frame.nextLayer, frame.layerBlend, frame.flowActive, frame.flowOffset,
    frame.reverseFlow, frame.currentSample.mirrorX, frame.nextSample.mirrorX,
    frame.rotate90, frame.flipHorizontal, frame.flipVertical,
    ctx.app.backgroundBaseEnabled, ctx.app.backgroundBaseEnabled === false ? ctx.app.backgroundBaseColor : null].join(':');
}

function createTileBackgroundRuntimeWebGL(ctx, options = {}) {
  const initialFrame = resolveBackgroundFrame(ctx);
  const initialLayerState = getBackgroundLayerState(ctx);
  const sourceSampler = options.gradientCache ? 'sampler2D' : 'sampler2DArray';
  // Process only the KTX2 base. Paper, water, and tint remain crisp in the
  // final display material for both blur and gradient backgrounds.
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      uTexArrayCurrent: { value: initialFrame.currentTexture },
      uTexArrayNext: { value: initialFrame.nextTexture },
      uLayer: { value: initialFrame.currentLayer },
      uNextLayer: { value: initialFrame.nextLayer },
      uLayerBlend: { value: initialFrame.layerBlend },
      uFlowOffset: { value: initialFrame.flowOffset },
      uFlowActive: { value: initialFrame.flowActive ? 1 : 0 },
      uReverseFlow: { value: initialFrame.reverseFlow ? 1 : 0 },
      uMirrorCurrent: { value: initialFrame.currentSample.mirrorX ? 1 : 0 },
      uMirrorNext: { value: initialFrame.nextSample.mirrorX ? 1 : 0 },
      uRotate90: { value: initialFrame.rotate90 },
      uFlipVertical: { value: initialFrame.flipVertical },
      uFlipHorizontal: { value: initialFrame.flipHorizontal },
      uBlurRadius: { value: initialFrame.blurRadius },
      uExportLinear: { value: false },
      uBaseEnabled: { value: initialLayerState.baseEnabled ? 1 : 0 },
      uBaseColor: { value: getBackgroundBaseColor(ctx) },
      uTexture: { value: options.textureOverlay || null },
      ...options.textureAdjustments.uniforms,
      uStaticTextureEnabled: {
        value:
          initialLayerState.staticEnabled && options.textureOverlay ? 1 : 0,
      },
      uWaterEnabled: { value: initialLayerState.waterEnabled ? 1 : 0 },
      uWaterScale: { value: initialLayerState.waterScale },
      uWaterSpeed: { value: initialLayerState.waterSpeed },
      uWaterStrength: { value: initialLayerState.waterStrength },
      uWaterTiming: { value: new THREE.Vector3() },
      uOverlayColor: { value: new THREE.Color(0xffffff) },
      uOverlayOpacity: { value: 0 },
      uOpacity: { value: getBackgroundOpacity(options) },
    },
    vertexShader: /* glsl */ `
            out vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
    fragmentShader: /* glsl */ `
            precision highp float;
            precision highp ${sourceSampler};

            uniform ${sourceSampler} uTexArrayCurrent;
            uniform ${sourceSampler} uTexArrayNext;
            uniform int uLayer;
            uniform int uNextLayer;
            uniform float uLayerBlend;
            uniform float uFlowOffset;
            uniform int uFlowActive;
            uniform int uReverseFlow;
            uniform int uMirrorCurrent;
            uniform int uMirrorNext;
            uniform int uRotate90;
            uniform int uFlipVertical;
            uniform int uFlipHorizontal;
            uniform float uBlurRadius;
            uniform bool uExportLinear;
            uniform int uBaseEnabled;
            uniform vec3 uBaseColor;
            uniform sampler2D uTexture;
            uniform int uStaticTextureEnabled;
            uniform int uWaterEnabled;
            uniform float uWaterScale;
            uniform float uWaterSpeed;
            uniform float uWaterStrength;
            uniform vec3 uWaterTiming;
            uniform vec3 uOverlayColor;
            uniform float uOverlayOpacity;
            uniform float uOpacity;
            ${STATIC_TEXTURE_ADJUSTMENTS_GLSL}

            in vec2 vUv;
            out vec4 outColor;

            vec3 softLightBlend(vec3 base, vec3 blend) {
                vec3 low = base - (1.0 - 2.0 * blend) * base * (1.0 - base);
                vec3 high = base + (2.0 * blend - 1.0) * (sqrt(base) - base);
                return mix(low, high, step(vec3(0.5), blend));
            }

            vec3 proceduralWater(vec2 uv, float time) {
                vec2 p = uv * uWaterScale;
                float waveSum = 0.0;
                float ridgeSum = 0.0;
                float weightSum = 0.0;
                float weight = 1.0;

                for (int i = 0; i < 4; i++) {
                    float iteration = float(i);
                    float frequency = 1.0 + iteration * 1.35;
                    vec2 direction = normalize(vec2(
                        1.0 + iteration * 0.7,
                        0.35 - iteration * 0.9
                    ));
                    float phase = time * (0.35 + iteration * 0.11) * uWaterSpeed;
                    float wave = sin(dot(direction, p) * frequency + phase);
                    float ridge = pow(max(wave, 0.0), 5.0);

                    p += direction * wave * weight * 0.13;
                    waveSum += wave * weight;
                    ridgeSum += ridge * weight;
                    weightSum += weight;
                    weight *= 0.58;
                }

                float centered = waveSum / weightSum;
                float ridge = ridgeSum / weightSum;
                float trough = pow(max(-centered * 1.6, 0.0), 1.35);
                float contrast = 0.55 + uWaterStrength * 1.8;
                float waterValue = clamp(
                    0.5 + centered * contrast + ridge * (0.08 + uWaterStrength * 0.38) - trough * 0.06,
                    0.02,
                    0.98
                );
                return vec3(waterValue);
            }

            vec2 orientUv(vec2 inputUv, int mirrorX) {
                vec2 sampleUv = inputUv;
                if (mirrorX == 1) {
                    sampleUv.x = 1.0 - sampleUv.x;
                }
                if (uRotate90 == 1) {
                    sampleUv = vec2(sampleUv.y, 1.0 - sampleUv.x);
                }
                return vec2(sampleUv.x, 1.0 - sampleUv.y);
            }

            ${options.gradientCache ? PALETTE_SAMPLE_GLSL : ''}
            vec4 sampleLayers(${sourceSampler} texArray, vec2 uv) {
                return ${options.gradientCache
                  ? 'mix(samplePalette(texArray, uv, float(uLayer)), samplePalette(texArray, uv, float(uNextLayer)), uLayerBlend)'
                  : 'mix(texture(texArray, vec3(uv, float(uLayer))), texture(texArray, vec3(uv, float(uNextLayer))), uLayerBlend)'};
            }

            vec4 sampleTile(${sourceSampler} texArray, vec2 sourceUv, int mirrorX) {
                vec2 uv = orientUv(sourceUv, mirrorX);
                vec4 center = sampleLayers(texArray, uv);

                if (uBlurRadius <= 0.0001) {
                    return center;
                }

                vec2 b = vec2(uBlurRadius);
                vec2 h = b * 0.5;
                vec2 w = b * 1.45;
                vec4 color = center * 0.08;

                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-h.x,  0.0), mirrorX)) * 0.05;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( h.x,  0.0), mirrorX)) * 0.05;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( 0.0, -h.y), mirrorX)) * 0.05;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( 0.0,  h.y), mirrorX)) * 0.05;

                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-b.x, -b.y), mirrorX)) * 0.06;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( b.x, -b.y), mirrorX)) * 0.06;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-b.x,  b.y), mirrorX)) * 0.06;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( b.x,  b.y), mirrorX)) * 0.06;

                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-w.x,  0.0), mirrorX)) * 0.08;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( w.x,  0.0), mirrorX)) * 0.08;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( 0.0, -w.y), mirrorX)) * 0.08;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( 0.0,  w.y), mirrorX)) * 0.08;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-w.x, -w.y), mirrorX)) * 0.04;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( w.x, -w.y), mirrorX)) * 0.04;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2(-w.x,  w.y), mirrorX)) * 0.04;
                color += sampleLayers(texArray, orientUv(sourceUv + vec2( w.x,  w.y), mirrorX)) * 0.04;

                return color;
            }

            void main() {
                // Flip in display space before flow, tile mirroring, and orientation.
                // Flipping after uRotate90 swaps the visible horizontal/vertical axes.
                vec2 backgroundUv = vec2(
                    uFlipHorizontal == 1 ? 1.0 - vUv.x : vUv.x,
                    uFlipVertical == 1 ? 1.0 - vUv.y : vUv.y
                );
                float shiftedU = backgroundUv.x + (uFlowActive == 1 ? uFlowOffset : 0.0);
                float nextShiftedU = uReverseFlow == 1 ? shiftedU + 1.0 : shiftedU - 1.0;

                vec4 currentColor = sampleTile(uTexArrayCurrent, vec2(shiftedU, backgroundUv.y), uMirrorCurrent);
                vec4 nextColor = sampleTile(uTexArrayNext, vec2(nextShiftedU, backgroundUv.y), uMirrorNext);
                // Assemble the scrolling tiles before the blur pass. At a whole-tile
                // boundary the incoming tile becomes the current tile at the same UV.
                vec4 color = uFlowActive == 1
                    ? ((uReverseFlow == 1)
                        ? (shiftedU < 0.0 ? nextColor : currentColor)
                        : (shiftedU >= 1.0 ? nextColor : currentColor))
                    : currentColor;

                if (uBaseEnabled == 0) {
                    color = vec4(uBaseColor, 1.0);
                }

                vec3 compositedColor = mix(color.rgb, uOverlayColor, uOverlayOpacity);
                if (uStaticTextureEnabled == 1) {
                    vec4 staticSample = texture(uTexture, getStaticTextureUv(vUv));
                    vec3 staticColor = adjustStaticTexture(staticSample.rgb);
                    compositedColor = mix(compositedColor, rivvonBlend(compositedColor, staticColor, uStaticTextureBlendMode, uStaticTextureBlendStrength), staticSample.a);
                }
                if (uWaterEnabled == 1) {
                    compositedColor = softLightBlend(compositedColor, mix(proceduralWater(vUv, uWaterTiming.x), proceduralWater(vUv, uWaterTiming.y), uWaterTiming.z));
                }
                float alpha = uBaseEnabled == 1 ? color.a * uOpacity : 1.0;
                outColor = vec4(compositedColor, alpha);
                if (uExportLinear) outColor = sRGBTransferEOTF(outColor);
            }
        `,
    transparent: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  if (ctx.app.backgroundBlurEnabled || options.gradientCache) {
    // The display material owns the water/paper layer and is attached after
    // the blurred render target, keeping that layer unaffected by blur.
    return createProcessedTileBackgroundRuntimeWebGL(ctx, material, options);
  }

  const plane = attachCameraBackgroundPlane(ctx, material);

  function update(renderOptions = {}) {
    const frame = resolveBackgroundFrame(ctx, renderOptions);
    if (!frame.currentTexture) {
      return;
    }

    plane?.syncSize?.();
    material.uniforms.uTexArrayCurrent.value = frame.currentTexture;
    material.uniforms.uTexArrayNext.value =
      frame.nextTexture || frame.currentTexture;
    material.uniforms.uLayer.value = frame.currentLayer;
    material.uniforms.uNextLayer.value = frame.nextLayer;
    material.uniforms.uLayerBlend.value = frame.layerBlend;
    material.uniforms.uFlowOffset.value = frame.flowOffset;
    material.uniforms.uFlowActive.value = frame.flowActive ? 1 : 0;
    material.uniforms.uReverseFlow.value = frame.reverseFlow ? 1 : 0;
    material.uniforms.uMirrorCurrent.value = frame.currentSample.mirrorX
      ? 1
      : 0;
    material.uniforms.uMirrorNext.value = frame.nextSample.mirrorX ? 1 : 0;
    material.uniforms.uRotate90.value = frame.rotate90;
    material.uniforms.uFlipVertical.value = frame.flipVertical;
    material.uniforms.uFlipHorizontal.value = frame.flipHorizontal;
    material.uniforms.uBlurRadius.value = frame.blurRadius;
    updateWebGLTileBackgroundMaterial(
      material,
      frame,
      ctx,
      true,
      options.textureOverlay,
      getWaterTiming(ctx, renderOptions),
    );
  }

  return {
    update,
    dispose: plane.dispose,
  };
}

function updateWebGLTileBackgroundMaterial(
  material,
  frame,
  ctx,
  includeOverlay,
  textureOverlay = null,
  waterTiming = [0, 0, 0],
) {
  material.uniforms.uTexArrayCurrent.value = frame.currentTexture;
  material.uniforms.uTexArrayNext.value =
    frame.nextTexture || frame.currentTexture;
  material.uniforms.uLayer.value = frame.currentLayer;
  material.uniforms.uNextLayer.value = frame.nextLayer;
  material.uniforms.uLayerBlend.value = frame.layerBlend;
  material.uniforms.uFlowOffset.value = frame.flowOffset;
  material.uniforms.uFlowActive.value = frame.flowActive ? 1 : 0;
  material.uniforms.uReverseFlow.value = frame.reverseFlow ? 1 : 0;
  material.uniforms.uMirrorCurrent.value = frame.currentSample.mirrorX ? 1 : 0;
  material.uniforms.uMirrorNext.value = frame.nextSample.mirrorX ? 1 : 0;
  material.uniforms.uRotate90.value = frame.rotate90;
  material.uniforms.uFlipVertical.value = frame.flipVertical;
  material.uniforms.uFlipHorizontal.value = frame.flipHorizontal;
  material.uniforms.uBlurRadius.value = frame.blurRadius;
  const layerState = getBackgroundLayerState(ctx);
  material.uniforms.uBaseEnabled.value = layerState.baseEnabled ? 1 : 0;
  getBackgroundBaseColor(ctx, material.uniforms.uBaseColor.value);
  material.uniforms.uTexture.value = textureOverlay;
  material.uniforms.uStaticTextureEnabled.value =
    includeOverlay && layerState.staticEnabled && !!textureOverlay ? 1 : 0;
  material.uniforms.uWaterEnabled.value =
    includeOverlay && layerState.waterEnabled ? 1 : 0;
  material.uniforms.uWaterScale.value = layerState.waterScale;
  material.uniforms.uWaterSpeed.value = layerState.waterSpeed;
  material.uniforms.uWaterStrength.value = layerState.waterStrength;
  material.uniforms.uWaterTiming.value.set(...waterTiming);
  const overlayState = getBackgroundOverlayState(ctx);
  material.uniforms.uOverlayColor.value.copy(overlayState.color);
  material.uniforms.uOverlayOpacity.value =
    includeOverlay && overlayState.enabled ? overlayState.opacity : 0;
}

function createWebGLGaussianBlurMaterial(width, height, direction) {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uResolution: { value: new THREE.Vector2(width, height) },
      uRadius: { value: 1 },
      uDirection: { value: new THREE.Vector2(...direction) },
    },
    vertexShader: /* glsl */ `
            precision highp float;
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
    fragmentShader: /* glsl */ `
            precision highp float;
            uniform sampler2D tDiffuse;
            uniform vec2 uResolution;
            uniform float uRadius;
            uniform vec2 uDirection;
            varying vec2 vUv;

            void main() {
                vec2 texelStep = uDirection * (uRadius / uResolution);
                vec4 color = texture2D(tDiffuse, vUv) * 0.1032;
                color += texture2D(tDiffuse, vUv + texelStep * 0.125) * 0.1000;
                color += texture2D(tDiffuse, vUv - texelStep * 0.125) * 0.1000;
                color += texture2D(tDiffuse, vUv + texelStep * 0.250) * 0.0910;
                color += texture2D(tDiffuse, vUv - texelStep * 0.250) * 0.0910;
                color += texture2D(tDiffuse, vUv + texelStep * 0.375) * 0.0779;
                color += texture2D(tDiffuse, vUv - texelStep * 0.375) * 0.0779;
                color += texture2D(tDiffuse, vUv + texelStep * 0.500) * 0.0626;
                color += texture2D(tDiffuse, vUv - texelStep * 0.500) * 0.0626;
                color += texture2D(tDiffuse, vUv + texelStep * 0.625) * 0.0472;
                color += texture2D(tDiffuse, vUv - texelStep * 0.625) * 0.0472;
                color += texture2D(tDiffuse, vUv + texelStep * 0.750) * 0.0335;
                color += texture2D(tDiffuse, vUv - texelStep * 0.750) * 0.0335;
                color += texture2D(tDiffuse, vUv + texelStep * 0.875) * 0.0223;
                color += texture2D(tDiffuse, vUv - texelStep * 0.875) * 0.0223;
                color += texture2D(tDiffuse, vUv + texelStep * 1.000) * 0.0140;
                color += texture2D(tDiffuse, vUv - texelStep * 1.000) * 0.0140;
                gl_FragColor = color;
            }
        `,
    depthTest: false,
    depthWrite: false,
  });
}

function createWebGLExportGaussianBlurMaterial(width, height, direction, kernelTexture) {
  const material = createWebGLGaussianBlurMaterial(width, height, direction);
  material.uniforms.uKernel = { value: kernelTexture };
  material.uniforms.uTapCount = { value: kernelTexture.image.width };
  material.fragmentShader = /* glsl */ `
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform sampler2D uKernel;
    uniform int uTapCount;
    uniform vec2 uResolution;
    uniform vec2 uDirection;
    varying vec2 vUv;
    void main() {
      float kernelWidth = float(uTapCount);
      vec2 center = texture2D(uKernel, vec2(0.5 / kernelWidth, 0.5)).rg;
      vec4 color = texture2D(tDiffuse, vUv) * center.y;
      for (int i = 1; i < uTapCount; i++) {
        vec2 tap = texture2D(uKernel, vec2((float(i) + 0.5) / kernelWidth, 0.5)).rg;
        vec2 offset = uDirection * tap.x / uResolution;
        color += (texture2D(tDiffuse, vUv + offset) + texture2D(tDiffuse, vUv - offset)) * tap.y;
      }
      gl_FragColor = color;
    }
  `;
  return material;
}

function createProcessedTileBackgroundRuntimeWebGL(
  ctx,
  sourceMaterial,
  options = {},
) {
  const sampleScene = new THREE.Scene();
  const sampleCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sampleGeometry = new THREE.PlaneGeometry(2, 2);
  const sampleQuad = new THREE.Mesh(sampleGeometry, sourceMaterial);
  sampleQuad.frustumCulled = false;
  sampleScene.add(sampleQuad);

  const blurScene = new THREE.Scene();
  const blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurGeometry = new THREE.PlaneGeometry(2, 2);
  const blurQuad = new THREE.Mesh(blurGeometry, null);
  blurQuad.frustumCulled = false;
  blurScene.add(blurQuad);

  let sampleTarget = null;
  let rtA = null;
  let rtB = null;
  let targetWidth = 0;
  let targetHeight = 0;
  let outputTexture = null;
  let gaussianHorizontalMaterial = null;
  let gaussianVerticalMaterial = null;
  let exportKernelTexture = null;
  let targetProfile = "";
  let paletteFrameKey = null;

  const displayMaterial = createWebGLBackgroundDisplayMaterial(
    options.textureOverlay,
    !!options.gradientCache,
    options.textureAdjustments,
  );
  const plane = attachCameraBackgroundPlane(ctx, displayMaterial);

  function ensureRenderTargets(renderOptions = {}) {
    if (options.gradientCache) {
      sampleTarget ??= new THREE.WebGLRenderTarget(GRADIENT_GRID_SIZE, GRADIENT_GRID_SIZE, {
        type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false,
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        generateMipmaps: false,
      });
      return;
    }
    const { width, height } = getBlurTargetSize(ctx, renderOptions);
    const exportMode = renderOptions.blurMode === "export";
    const profile = exportMode ? `export:${getBackgroundBlurAmount(ctx)}` : "preview";
    if (sampleTarget && targetWidth === width && targetHeight === height && targetProfile === profile) {
      return;
    }

    sampleTarget?.dispose?.();
    rtA?.dispose?.();
    rtB?.dispose?.();
    gaussianHorizontalMaterial?.dispose?.();
    gaussianVerticalMaterial?.dispose?.();
    exportKernelTexture?.dispose();

    sampleTarget = createBackgroundRenderTarget(ctx, width, height, exportMode);
    rtA = createBackgroundRenderTarget(ctx, width, height, exportMode);
    rtB = createBackgroundRenderTarget(ctx, width, height, exportMode);
    const kernel = getExportKernel(ctx, width, height, renderOptions);
    exportKernelTexture = kernel ? createExportGaussianTexture(kernel) : null;
    const createMaterial = exportMode ? createWebGLExportGaussianBlurMaterial : createWebGLGaussianBlurMaterial;
    gaussianHorizontalMaterial = createMaterial(width, height, [1, 0], exportKernelTexture);
    gaussianVerticalMaterial = createMaterial(width, height, [0, 1], exportKernelTexture);
    targetProfile = profile;
    targetWidth = width;
    targetHeight = height;
    outputTexture = null;
  }

  function update(renderOptions = {}) {
    const frame = resolveBackgroundFrame(ctx, renderOptions);
    if (!frame.currentTexture) {
      return;
    }

    plane.syncSize();
    updateWebGLTileBackgroundMaterial(sourceMaterial, frame, ctx, false);
    if (options.gradientCache) {
      sourceMaterial.uniforms.uTexArrayCurrent.value = options.gradientCache.get(frame.currentTexture);
      sourceMaterial.uniforms.uTexArrayNext.value = options.gradientCache.get(frame.nextTexture || frame.currentTexture);
      sourceMaterial.uniforms.uBlurRadius.value = 0;
    }
    ensureRenderTargets(renderOptions);

    const renderer = ctx.renderer.value;
    if (
      !renderer ||
      !sampleTarget ||
      (!options.gradientCache && (!rtA || !rtB || !gaussianHorizontalMaterial || !gaussianVerticalMaterial))
    ) {
      return;
    }

    const exportMode = !options.gradientCache && renderOptions.blurMode === "export";
    sourceMaterial.uniforms.uExportLinear.value = exportMode;
    displayMaterial.uniforms.uLinearBlur.value = exportMode;
    const previousTarget = renderer.getRenderTarget();
    let outputTarget = options.gradientCache ? sampleTarget : rtB;
    try {
      const key = options.gradientCache ? gradientFrameKey(frame, ctx) : null;
      if (!options.gradientCache || key !== paletteFrameKey) {
        renderer.setRenderTarget(sampleTarget);
        renderer.render(sampleScene, sampleCamera);
        paletteFrameKey = key;
      }

      const radiusPassCount = getBlurPassCount(ctx);
      const gaussianPassCount = options.gradientCache ? 0 : exportMode ? 1 : getGaussianPassCount(ctx);
      const radius =
        (getBlurPassOffset(radiusPassCount - 1, radiusPassCount) *
          getBlurPassScale(targetWidth, targetHeight, renderOptions)) /
        Math.sqrt(Math.max(1, gaussianPassCount));
      let inputTexture = sampleTarget.texture;

      for (let i = 0; i < gaussianPassCount; i++) {
        gaussianHorizontalMaterial.uniforms.tDiffuse.value = inputTexture;
        gaussianHorizontalMaterial.uniforms.uRadius.value = radius;
        blurQuad.material = gaussianHorizontalMaterial;
        renderer.setRenderTarget(rtA);
        renderer.render(blurScene, blurCamera);

        gaussianVerticalMaterial.uniforms.tDiffuse.value = rtA.texture;
        gaussianVerticalMaterial.uniforms.uRadius.value = radius;
        blurQuad.material = gaussianVerticalMaterial;
        renderer.setRenderTarget(rtB);
        renderer.render(blurScene, blurCamera);

        inputTexture = rtB.texture;
        outputTarget = rtB;
      }

    } finally {
      renderer.setRenderTarget(previousTarget);
    }

    if (outputTexture !== outputTarget.texture) {
      outputTexture = outputTarget.texture;
      updateWebGLBackgroundDisplayMaterial(
        displayMaterial,
        ctx,
        outputTexture,
        options.textureOverlay,
        getWaterTiming(ctx, renderOptions),
      );
      displayMaterial.needsUpdate = true;
      ctx.backgroundTexture.value = outputTexture;
    }

    updateWebGLBackgroundDisplayMaterial(
      displayMaterial,
      ctx,
      outputTarget.texture,
      options.textureOverlay,
      getWaterTiming(ctx, renderOptions),
    );
  }

  function dispose() {
    plane.dispose();
    sampleTarget?.dispose?.();
    rtA?.dispose?.();
    rtB?.dispose?.();
    sourceMaterial.dispose();
    sampleGeometry.dispose();
    gaussianHorizontalMaterial?.dispose?.();
    gaussianVerticalMaterial?.dispose?.();
    exportKernelTexture?.dispose();
    blurGeometry.dispose();
  }

  return {
    update,
    dispose,
  };
}

async function createTileBackgroundRuntimeWebGPU(ctx, options = {}) {
  const { MeshBasicNodeMaterial } = await import("three/webgpu");
  const tsl = await import("three/tsl");
  const {
    texture: textureNode,
    uniform,
    uv,
    float,
    max,
    pow,
    mix,
    sin,
    cos,
    vec2,
    vec3,
    vec4,
    sRGBTransferEOTF,
  } = tsl;

  let frame = resolveBackgroundFrame(ctx);
  let signature = "";
  let plane = null;

  function makeSignature(nextFrame) {
    return [
      nextFrame.currentTexture?.uuid,
      nextFrame.currentTexture?.version,
      nextFrame.nextTexture?.uuid,
      nextFrame.nextTexture?.version,
      nextFrame.currentSample.tileIndex,
      nextFrame.nextSample.tileIndex,
      nextFrame.currentSample.mirrorX ? 1 : 0,
      nextFrame.nextSample.mirrorX ? 1 : 0,
      nextFrame.reverseFlow ? 1 : 0,
    ].join(":");
  }

  function createMaterial(nextFrame, includeOverlay = false) {
    const material = new MeshBasicNodeMaterial();
    const linearBlur = uniform(false);
    const baseUv = uv();
    const layerUniform = uniform(nextFrame.currentLayer);
    const nextLayerUniform = uniform(nextFrame.nextLayer);
    const layerBlendUniform = uniform(float(nextFrame.layerBlend));
    const flowOffsetUniform = uniform(float(nextFrame.flowOffset));
    const flowActiveUniform = uniform(nextFrame.flowActive ? 1 : 0);
    const rotateUniform = uniform(nextFrame.rotate90);
    const flipVerticalUniform = uniform(nextFrame.flipVertical);
    const flipHorizontalUniform = uniform(nextFrame.flipHorizontal);
    const blurUniform = uniform(float(nextFrame.blurRadius));
    const waterTimingUniform = uniform(new THREE.Vector3(...getWaterTiming(ctx, {})));
    const baseColorUniform = uniform(getBackgroundBaseColor(ctx));
    const baseEnabledUniform = uniform(
      getBackgroundLayerState(ctx).baseEnabled ? 1 : 0,
    );
    const staticTextureEnabledUniform = uniform(
      getBackgroundLayerState(ctx).staticEnabled && options.textureOverlay
        ? 1
        : 0,
    );
    const waterEnabledUniform = uniform(
      getBackgroundLayerState(ctx).waterEnabled ? 1 : 0,
    );
    const waterColorUniform = uniform(
      getBackgroundLayerState(ctx).waterColor,
    );
    const waterFlowUniform = uniform(
      float(getBackgroundLayerState(ctx).waterFlow),
    );
    const waterScaleUniform = uniform(
      float(getBackgroundLayerState(ctx).waterScale),
    );
    const waterSpeedUniform = uniform(
      float(getBackgroundLayerState(ctx).waterSpeed),
    );
    const waterStrengthUniform = uniform(
      float(getBackgroundLayerState(ctx).waterStrength),
    );
    const opacityUniform = uniform(float(getBackgroundOpacity(options)));
    const overlayState = getBackgroundOverlayState(ctx);
    const layerState = getBackgroundLayerState(ctx);
    const overlayRedUniform = uniform(float(overlayState.color.r));
    const overlayGreenUniform = uniform(float(overlayState.color.g));
    const overlayBlueUniform = uniform(float(overlayState.color.b));
    const overlayOpacityUniform = uniform(
      float(includeOverlay && overlayState.enabled ? overlayState.opacity : 0),
    );
    const overlayColor = vec3(
      overlayRedUniform,
      overlayGreenUniform,
      overlayBlueUniform,
    );

    function waterField(coord, time) {
      const angle = waterFlowUniform.mul(Math.PI / 180);
      const flow = vec2(cos(angle), sin(angle));
      let p = coord
        .mul(waterScaleUniform)
        .sub(flow.mul(time.mul(waterSpeedUniform).mul(0.12)));
      let field = float(0);
      let weight = 1.0;
      const directions = [
        [0.943, 0.330],
        [0.951, -0.308],
        [0.856, -0.517],
        [0.796, -0.605],
      ];

      for (let i = 0; i < 4; i += 1) {
        const iteration = i;
        const frequency = 1.0 + iteration * 1.35;
        const directionX = directions[i][0];
        const directionY = directions[i][1];
        const crossX = -directionY;
        const crossY = directionX;
        const phase = time
          .mul(0.35 + iteration * 0.11)
          .mul(waterSpeedUniform);
        const primary = p.x
          .mul(directionX * frequency)
          .add(p.y.mul(directionY * frequency))
          .add(phase)
          .sin();
        const cross = p.x
          .mul(crossX * frequency * 1.7)
          .add(p.y.mul(crossY * frequency * 1.7))
          .sub(phase.mul(0.63))
          .sin();
        field = field.add(primary.mul(0.72).add(cross.mul(0.28)).mul(weight));
        p = p.add(vec2(directionX, directionY).mul(primary.mul(weight * 0.12)));
        weight *= 0.58;
      }

      return field.div(2.085);
    }

    function proceduralWater(coord, time) {
      const broadField = waterField(coord, time);
      const detailField = waterField(
        coord.mul(1.77).add(vec2(3.1, -1.7)),
        time.mul(0.67),
      );
      const waterValue = broadField
        .mul(waterStrengthUniform.mul(0.34).add(0.2))
        .add(detailField.mul(0.14))
        .add(0.5)
        .max(0.05)
        .min(0.95);
      const glint = pow(
        max(waterValue.sub(0.54).mul(2.4), float(0)),
        float(3),
      );
      const tint = mix(vec3(0.92, 0.97, 1.0), waterColorUniform, 0.72);
      return tint
        .mul(waterValue.mul(0.34).add(0.78))
        .add(vec3(0.32, 0.78, 0.96).mul(glint.mul(waterStrengthUniform.mul(0.34).add(0.08))));
    }

    function softLightBlend(base, blend) {
      const low = base.sub(
        float(1)
          .sub(blend.mul(2))
          .mul(base)
          .mul(float(1).sub(base)),
      );
      const high = base.add(
        blend.mul(2).sub(1).mul(base.sqrt().sub(base)),
      );
      return blend.lessThan(float(0.5)).select(low, high);
    }

    // Match WebGL: these axes belong to the displayed background, before rotation.
    const backgroundUv = vec2(
      flipHorizontalUniform.equal(1).select(float(1).sub(baseUv.x), baseUv.x),
      flipVerticalUniform.equal(1).select(float(1).sub(baseUv.y), baseUv.y),
    );
    const currentShiftedU = backgroundUv.x.add(
      flowActiveUniform.equal(1).select(flowOffsetUniform, float(0)),
    );
    const nextShiftedU = nextFrame.reverseFlow
      ? currentShiftedU.add(1)
      : currentShiftedU.sub(1);
    const currentSourceUv = vec2(
      nextFrame.currentSample.mirrorX
        ? float(1).sub(currentShiftedU)
        : currentShiftedU,
      backgroundUv.y,
    );
    const nextSourceUv = vec2(
      nextFrame.nextSample.mirrorX ? float(1).sub(nextShiftedU) : nextShiftedU,
      backgroundUv.y,
    );

    function orient(sourceUv) {
      const rotated = rotateUniform
        .equal(1)
        .select(vec2(sourceUv.y, float(1).sub(sourceUv.x)), sourceUv);
      return vec2(rotated.x, float(1).sub(rotated.y));
    }

    function sampleLayers(textureValue, sourceUv) {
      const sampleUv = orient(sourceUv);
      if (options.gradientCache) {
        const palette = options.gradientCache.get(textureValue);
        return mix(samplePaletteNode(tsl, palette, sampleUv, layerUniform),
          samplePaletteNode(tsl, palette, sampleUv, nextLayerUniform), layerBlendUniform);
      }
      return mix(textureNode(textureValue, sampleUv).depth(layerUniform),
        textureNode(textureValue, sampleUv).depth(nextLayerUniform), layerBlendUniform);
    }

    function sample(textureValue, sourceUv) {
      const center = sampleLayers(textureValue, sourceUv);
      if (options.gradientCache) return center;
      const offset = blurUniform;
      const negativeOffset = float(0).sub(offset);
      const halfOffset = offset.mul(0.5);
      const negativeHalfOffset = float(0).sub(halfOffset);
      const wideOffset = offset.mul(1.45);
      const negativeWideOffset = float(0).sub(wideOffset);

      function sampleAt(xOffset, yOffset) {
        return sampleLayers(textureValue, sourceUv.add(vec2(xOffset, yOffset)));
      }

      const blurred = center
        .mul(0.08)
        .add(sampleAt(negativeHalfOffset, float(0)).mul(0.05))
        .add(sampleAt(halfOffset, float(0)).mul(0.05))
        .add(sampleAt(float(0), negativeHalfOffset).mul(0.05))
        .add(sampleAt(float(0), halfOffset).mul(0.05))
        .add(sampleAt(negativeOffset, negativeOffset).mul(0.06))
        .add(sampleAt(offset, negativeOffset).mul(0.06))
        .add(sampleAt(negativeOffset, offset).mul(0.06))
        .add(sampleAt(offset, offset).mul(0.06))
        .add(sampleAt(negativeWideOffset, float(0)).mul(0.08))
        .add(sampleAt(wideOffset, float(0)).mul(0.08))
        .add(sampleAt(float(0), negativeWideOffset).mul(0.08))
        .add(sampleAt(float(0), wideOffset).mul(0.08))
        .add(sampleAt(negativeWideOffset, negativeWideOffset).mul(0.04))
        .add(sampleAt(wideOffset, negativeWideOffset).mul(0.04))
        .add(sampleAt(negativeWideOffset, wideOffset).mul(0.04))
        .add(sampleAt(wideOffset, wideOffset).mul(0.04));

      return blurUniform.greaterThan(float(0.0001)).select(blurred, center);
    }

    const currentColor = sample(nextFrame.currentTexture, currentSourceUv);
    const nextColor = sample(
      nextFrame.nextTexture || nextFrame.currentTexture,
      nextSourceUv,
    );
    const flowColor = nextFrame.reverseFlow
      ? currentShiftedU.lessThan(float(0)).select(nextColor, currentColor)
      : currentShiftedU
          .greaterThanEqual(float(1))
          .select(nextColor, currentColor);
    // The blur pass receives the assembled scrolling tiles, as in WebGL.
    const color = flowActiveUniform
      .equal(1)
      .select(flowColor, currentColor);

    const baseColor = baseEnabledUniform.equal(1).select(color, vec4(baseColorUniform, 1));
    const outputColor = vec4(baseColor.rgb, baseEnabledUniform.equal(1).select(baseColor.a.mul(opacityUniform), float(1)));
    const colorWithOverlay = includeOverlay
      ? mix(outputColor.rgb, overlayColor, overlayOpacityUniform)
      : outputColor.rgb;
    const staticTextureColor = options.textureOverlay
      ? options.textureAdjustments.compositeNode(tsl, baseUv, material, colorWithOverlay)
      : null;
    const withStaticTexture =
      includeOverlay && staticTextureColor
        ? staticTextureEnabledUniform
            .equal(1)
            .select(
              staticTextureColor,
              colorWithOverlay,
            )
        : colorWithOverlay;
    const waterColor = includeOverlay && layerState.waterEnabled
      ? mix(
          proceduralWater(baseUv, waterTimingUniform.x),
          proceduralWater(baseUv, waterTimingUniform.y),
          waterTimingUniform.z,
        )
      : vec3(0.5);
    const texturedColor = includeOverlay
      ? waterEnabledUniform
          .equal(1)
          .select(softLightBlend(withStaticTexture, waterColor), withStaticTexture)
      : withStaticTexture;
    const linearColor = sRGBTransferEOTF(texturedColor.max(0));
    material.colorNode = vec4(includeOverlay ? linearColor : linearBlur.select(linearColor, texturedColor), outputColor.a);
    material._linearBlurUniform = linearBlur;
    material.blending = THREE.NoBlending;
    material.toneMapped = false;
    material.transparent = false;
    material.depthTest = false;
    material.depthWrite = false;
    material.side = THREE.DoubleSide;
    material._layerUniform = layerUniform;
    material._nextLayerUniform = nextLayerUniform;
    material._layerBlendUniform = layerBlendUniform;
    material._flowOffsetUniform = flowOffsetUniform;
    material._flowActiveUniform = flowActiveUniform;
    material._rotateUniform = rotateUniform;
    material._flipVerticalUniform = flipVerticalUniform;
    material._flipHorizontalUniform = flipHorizontalUniform;
    material._blurUniform = blurUniform;
    material._waterTimingUniform = waterTimingUniform;
    material._baseEnabledUniform = baseEnabledUniform;
    material._baseColorUniform = baseColorUniform;
    material._staticTextureEnabledUniform = staticTextureEnabledUniform;
    material._waterEnabledUniform = waterEnabledUniform;
    material._waterColorUniform = waterColorUniform;
    material._waterFlowUniform = waterFlowUniform;
    material._waterScaleUniform = waterScaleUniform;
    material._waterSpeedUniform = waterSpeedUniform;
    material._waterStrengthUniform = waterStrengthUniform;
    material._hasStaticTexture = !!options.textureOverlay;
    material._overlayRedUniform = overlayRedUniform;
    material._overlayGreenUniform = overlayGreenUniform;
    material._overlayBlueUniform = overlayBlueUniform;
    material._overlayOpacityUniform = overlayOpacityUniform;
    material._includeOverlay = includeOverlay;

    return material;
  }

    function syncOverlayMaterial(
      material,
      includeOverlay = false,
      renderOptions = {},
  ) {
    if (
      !material?._overlayRedUniform ||
      !material?._overlayGreenUniform ||
      !material?._overlayBlueUniform ||
      !material?._overlayOpacityUniform
    ) {
      return;
    }

    const overlayState = getBackgroundOverlayState(ctx);
    const layerState = getBackgroundLayerState(ctx);
    material._overlayRedUniform.value = overlayState.color.r;
    material._overlayGreenUniform.value = overlayState.color.g;
    material._overlayBlueUniform.value = overlayState.color.b;
    material._overlayOpacityUniform.value =
      includeOverlay && overlayState.enabled ? overlayState.opacity : 0;
    if (material._baseEnabledUniform) {
      material._baseEnabledUniform.value = layerState.baseEnabled ? 1 : 0;
      getBackgroundBaseColor(ctx, material._baseColorUniform.value);
    }
    if (material._staticTextureEnabledUniform) {
      material._staticTextureEnabledUniform.value =
        includeOverlay && layerState.staticEnabled && options.textureOverlay
          ? 1
          : 0;
    }
    if (material._waterEnabledUniform) {
      material._waterEnabledUniform.value =
        includeOverlay && layerState.waterEnabled ? 1 : 0;
    }
    if (material._waterScaleUniform) {
      material._waterScaleUniform.value = layerState.waterScale;
    }
    if (material._waterColorUniform) {
      material._waterColorUniform.value.copy(layerState.waterColor);
    }
    if (material._waterFlowUniform) {
      material._waterFlowUniform.value = layerState.waterFlow;
    }
    if (material._waterSpeedUniform) {
      material._waterSpeedUniform.value = layerState.waterSpeed;
    }
    if (material._waterStrengthUniform) {
      material._waterStrengthUniform.value = layerState.waterStrength;
    }
    if (material._waterTimingUniform) {
      material._waterTimingUniform.value.set(...getWaterTiming(ctx, renderOptions));
    }
  }

  if (ctx.app.backgroundBlurEnabled || options.gradientCache) {
    return await createProcessedTileBackgroundRuntimeWebGPU(
      ctx,
      frame,
      createMaterial,
      makeSignature,
      options,
    );
  }

  function installMaterial(nextFrame) {
    const material = createMaterial(nextFrame, true);

    if (!plane) {
      plane = attachCameraBackgroundPlane(ctx, material);
    } else {
      plane.mesh.material?.dispose?.();
      plane.mesh.material = material;
    }

    signature = makeSignature(nextFrame);
  }

  installMaterial(frame);

  function update(renderOptions = {}) {
    frame = resolveBackgroundFrame(ctx, renderOptions);
    if (!frame.currentTexture) {
      return;
    }

    plane.syncSize();
    const nextSignature = makeSignature(frame);
    if (nextSignature !== signature) {
      installMaterial(frame);
      return;
    }

    const material = plane.mesh.material;
    material._layerUniform.value = frame.currentLayer;
    material._nextLayerUniform.value = frame.nextLayer;
    material._layerBlendUniform.value = frame.layerBlend;
    material._flowOffsetUniform.value = frame.flowOffset;
    material._flowActiveUniform.value = frame.flowActive ? 1 : 0;
    material._rotateUniform.value = frame.rotate90;
    material._flipVerticalUniform.value = frame.flipVertical;
    material._flipHorizontalUniform.value = frame.flipHorizontal;
    material._blurUniform.value = frame.blurRadius;
    material._waterTimingUniform.value.set(...getWaterTiming(ctx, renderOptions));
    syncOverlayMaterial(material, true, renderOptions);
  }

  return {
    update,
    dispose: () => {
      plane?.dispose?.();
      plane = null;
    },
  };
}

function syncWebGPUTileBackgroundMaterial(
  material,
  frame,
  ctx,
  includeOverlay,
  renderOptions = {},
) {
  material._layerUniform.value = frame.currentLayer;
  material._nextLayerUniform.value = frame.nextLayer;
  material._layerBlendUniform.value = frame.layerBlend;
  material._flowOffsetUniform.value = frame.flowOffset;
  material._flowActiveUniform.value = frame.flowActive ? 1 : 0;
  material._rotateUniform.value = frame.rotate90;
  material._flipVerticalUniform.value = frame.flipVertical;
  material._flipHorizontalUniform.value = frame.flipHorizontal;
  material._blurUniform.value = frame.blurRadius;
  const layerState = getBackgroundLayerState(ctx);
  material._baseEnabledUniform.value = layerState.baseEnabled ? 1 : 0;
  getBackgroundBaseColor(ctx, material._baseColorUniform.value);
  material._staticTextureEnabledUniform.value =
    includeOverlay && layerState.staticEnabled && material._hasStaticTexture
      ? 1
      : 0;
  material._waterEnabledUniform.value =
    includeOverlay && layerState.waterEnabled ? 1 : 0;
  if (material._waterColorUniform) {
    material._waterColorUniform.value.copy(layerState.waterColor);
  }
  if (material._waterFlowUniform) {
    material._waterFlowUniform.value = layerState.waterFlow;
  }
  material._waterScaleUniform.value = layerState.waterScale;
  material._waterSpeedUniform.value = layerState.waterSpeed;
  material._waterStrengthUniform.value = layerState.waterStrength;
  const overlayState = getBackgroundOverlayState(ctx);
  material._overlayRedUniform.value = overlayState.color.r;
  material._overlayGreenUniform.value = overlayState.color.g;
  material._overlayBlueUniform.value = overlayState.color.b;
  material._overlayOpacityUniform.value =
    includeOverlay && overlayState.enabled ? overlayState.opacity : 0;
  if (material._waterTimingUniform) {
    material._waterTimingUniform.value.set(...getWaterTiming(ctx, renderOptions));
  }
}

async function createProcessedTileBackgroundRuntimeWebGPU(
  ctx,
  initialFrame,
  createMaterial,
  makeSignature,
  options = {},
) {
  const { MeshBasicNodeMaterial } = await import("three/webgpu");
  const tsl = await import("three/tsl");
  const {
    texture: textureNode,
    uniform,
    uv,
    vec2,
    vec3,
    vec4,
    float,
    max,
    pow,
    add,
    div,
    mul,
    mix,
    sin,
    cos,
    Fn,
    Loop,
    int,
    sRGBTransferEOTF,
    sRGBTransferOETF,
  } = tsl;

  const sampleScene = new THREE.Scene();
  const sampleCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sampleGeometry = new THREE.PlaneGeometry(2, 2);
  const sampleQuad = new THREE.Mesh(
    sampleGeometry,
    // Keep procedural/static background layers out of the source material;
    // they are composited by the display material after Gaussian blur.
    createMaterial(initialFrame),
  );
  sampleQuad.frustumCulled = false;
  sampleScene.add(sampleQuad);

  const blurScene = new THREE.Scene();
  const blurCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const blurGeometry = new THREE.PlaneGeometry(2, 2);
  const blurQuad = new THREE.Mesh(blurGeometry, null);
  blurQuad.frustumCulled = false;
  blurScene.add(blurQuad);

  let signature = makeSignature(initialFrame);
  let sampleTarget = null;
  let rtA = null;
  let rtB = null;
  let gaussianMaterials = null;
  let targetWidth = 0;
  let targetHeight = 0;
  let outputTexture = null;
  let displayMaterial = null;
  let plane = null;
  let exportKernelTexture = null;
  let targetProfile = "";
  let paletteFrameKey = null;

  function createDisplayMaterial(inputTexture) {
    const overlayState = getBackgroundOverlayState(ctx);
    const material = new MeshBasicNodeMaterial();
    const overlayRedUniform = uniform(float(overlayState.color.r));
    const overlayGreenUniform = uniform(float(overlayState.color.g));
    const overlayBlueUniform = uniform(float(overlayState.color.b));
    const overlayOpacityUniform = uniform(float(0));
    const waterTimingUniform = uniform(new THREE.Vector3(...getWaterTiming(ctx, {})));
    const layerState = getBackgroundLayerState(ctx);
    const staticTextureEnabledUniform = uniform(
      layerState.staticEnabled && options.textureOverlay ? 1 : 0,
    );
    const waterEnabledUniform = uniform(layerState.waterEnabled ? 1 : 0);
    const waterColorUniform = uniform(layerState.waterColor);
    const waterFlowUniform = uniform(float(layerState.waterFlow));
    const waterScaleUniform = uniform(float(layerState.waterScale));
    const waterSpeedUniform = uniform(float(layerState.waterSpeed));
    const waterStrengthUniform = uniform(float(layerState.waterStrength));
    const gradientInfluence = uniform(normalizeBackgroundGradientInfluence(ctx.app.backgroundGradientInfluence));
    const gradientFalloff = uniform(normalizeBackgroundGradientFalloff(ctx.app.backgroundGradientFalloff));
    const sampledColor = options.gradientCache
      ? createGradientNode(tsl, inputTexture, gradientInfluence, gradientFalloff)
      : sampleWebGPUBackgroundTarget(tsl, inputTexture, uv());
    const linearBlur = uniform(false);
    const colorWithOverlay = mix(
      linearBlur.select(sRGBTransferOETF(sampledColor.rgb), sampledColor.rgb),
      vec3(overlayRedUniform, overlayGreenUniform, overlayBlueUniform),
      overlayOpacityUniform,
    );
    function waterField(coord, time) {
      const angle = waterFlowUniform.mul(Math.PI / 180);
      const flow = vec2(cos(angle), sin(angle));
      let p = coord
        .mul(waterScaleUniform)
        .sub(flow.mul(time.mul(waterSpeedUniform).mul(0.12)));
      let field = float(0);
      let weight = 1.0;
      const directions = [
        [0.943, 0.330],
        [0.951, -0.308],
        [0.856, -0.517],
        [0.796, -0.605],
      ];

      for (let i = 0; i < 4; i += 1) {
        const iteration = i;
        const frequency = 1.0 + iteration * 1.35;
        const directionX = directions[i][0];
        const directionY = directions[i][1];
        const phase = time
          .mul(0.35 + iteration * 0.11)
          .mul(waterSpeedUniform);
        const primary = p.x
          .mul(directionX * frequency)
          .add(p.y.mul(directionY * frequency))
          .add(phase)
          .sin();
        const cross = p.x
          .mul(-directionY * frequency * 1.7)
          .add(p.y.mul(directionX * frequency * 1.7))
          .sub(phase.mul(0.63))
          .sin();
        field = field.add(primary.mul(0.72).add(cross.mul(0.28)).mul(weight));
        p = p.add(vec2(directionX, directionY).mul(primary.mul(weight * 0.12)));
        weight *= 0.58;
      }

      return field.div(2.085);
    }

    function proceduralWater(coord, time) {
      const broadField = waterField(coord, time);
      const detailField = waterField(
        coord.mul(1.77).add(vec2(3.1, -1.7)),
        time.mul(0.67),
      );
      const waterValue = broadField
        .mul(waterStrengthUniform.mul(0.34).add(0.2))
        .add(detailField.mul(0.14))
        .add(0.5)
        .max(0.05)
        .min(0.95);
      const glint = pow(
        max(waterValue.sub(0.54).mul(2.4), float(0)),
        float(3),
      );
      const tint = mix(vec3(0.92, 0.97, 1.0), waterColorUniform, 0.72);
      return tint
        .mul(waterValue.mul(0.34).add(0.78))
        .add(vec3(0.32, 0.78, 0.96).mul(glint.mul(waterStrengthUniform.mul(0.34).add(0.08))));
    }

    function softLightBlend(base, blend) {
      const low = base.sub(
        float(1)
          .sub(blend.mul(2))
          .mul(base)
          .mul(float(1).sub(base)),
      );
      const high = base.add(
        blend.mul(2).sub(1).mul(base.sqrt().sub(base)),
      );
      return blend.lessThan(float(0.5)).select(low, high);
    }

    const staticTextureColor = options.textureOverlay
      ? options.textureAdjustments.compositeNode(tsl, uv(), material, colorWithOverlay)
      : null;
    const withStaticTexture = staticTextureColor
      ? staticTextureEnabledUniform
          .equal(1)
          .select(
            staticTextureColor,
            colorWithOverlay,
          )
      : colorWithOverlay;
    const waterColor = layerState.waterEnabled
      ? mix(
          proceduralWater(uv(), waterTimingUniform.x),
          proceduralWater(uv(), waterTimingUniform.y),
          waterTimingUniform.z,
        )
      : vec3(0.5);
    const texturedColor = waterEnabledUniform
      .equal(1)
      .select(softLightBlend(withStaticTexture, waterColor), withStaticTexture);

    material.colorNode = vec4(sRGBTransferEOTF(texturedColor.max(0)), sampledColor.a);
    material._linearBlurUniform = linearBlur;
    material.blending = THREE.NoBlending;
    material.toneMapped = false;
    material.transparent = false;
    material.depthTest = false;
    material.depthWrite = false;
    material.side = THREE.DoubleSide;
    material._overlayRedUniform = overlayRedUniform;
    material._overlayGreenUniform = overlayGreenUniform;
    material._overlayBlueUniform = overlayBlueUniform;
    material._overlayOpacityUniform = overlayOpacityUniform;
    material._waterTimingUniform = waterTimingUniform;
    material._staticTextureEnabledUniform = staticTextureEnabledUniform;
    material._waterEnabledUniform = waterEnabledUniform;
    material._waterColorUniform = waterColorUniform;
    material._waterFlowUniform = waterFlowUniform;
    material._waterScaleUniform = waterScaleUniform;
    material._waterSpeedUniform = waterSpeedUniform;
    material._waterStrengthUniform = waterStrengthUniform;
    material._hasStaticTexture = !!options.textureOverlay;
    material._gradientInfluenceUniform = gradientInfluence;
    material._gradientFalloffUniform = gradientFalloff;
    return material;
  }

  function installDisplayMaterial(texture) {
    const nextMaterial = createDisplayMaterial(texture);
    if (!plane) {
      plane = attachCameraBackgroundPlane(ctx, nextMaterial);
    } else {
      plane.mesh.material?.dispose?.();
      plane.mesh.material = nextMaterial;
    }
    displayMaterial = nextMaterial;
  }

  function syncDisplayMaterial(renderOptions = {}) {
    if (!displayMaterial) {
      return;
    }

    displayMaterial._linearBlurUniform.value = !options.gradientCache && renderOptions.blurMode === "export";
    const overlayState = getBackgroundOverlayState(ctx);
    displayMaterial._overlayRedUniform.value = overlayState.color.r;
    displayMaterial._gradientInfluenceUniform.value = normalizeBackgroundGradientInfluence(ctx.app.backgroundGradientInfluence);
    displayMaterial._gradientFalloffUniform.value = normalizeBackgroundGradientFalloff(ctx.app.backgroundGradientFalloff);
    displayMaterial._overlayGreenUniform.value = overlayState.color.g;
    displayMaterial._overlayBlueUniform.value = overlayState.color.b;
    displayMaterial._overlayOpacityUniform.value = overlayState.enabled
      ? overlayState.opacity
      : 0;
    const layerState = getBackgroundLayerState(ctx);
    displayMaterial._staticTextureEnabledUniform.value =
      layerState.staticEnabled && displayMaterial._hasStaticTexture ? 1 : 0;
    displayMaterial._waterEnabledUniform.value = layerState.waterEnabled ? 1 : 0;
    displayMaterial._waterColorUniform.value.copy(layerState.waterColor);
    displayMaterial._waterFlowUniform.value = layerState.waterFlow;
    displayMaterial._waterScaleUniform.value = layerState.waterScale;
    displayMaterial._waterSpeedUniform.value = layerState.waterSpeed;
    displayMaterial._waterStrengthUniform.value = layerState.waterStrength;
    displayMaterial._waterTimingUniform.value.set(...getWaterTiming(ctx, renderOptions));
  }

  function createGaussianBlurMaterial(inputTexture, width, height, direction) {
    const material = new MeshBasicNodeMaterial();
    const coord = uv();
    const radiusUniform = uniform(float(1));
    const resolutionUniform = uniform(vec2(width, height));
    const texelStep = div(radiusUniform, resolutionUniform);
    const axisStep = direction[0] === 1 ? texelStep.x : texelStep.y;
    const sample = coord => sampleWebGPUBackgroundTarget(tsl, inputTexture, coord);

    function sampleAt(distance) {
      const offset = axisStep.mul(float(distance));
      const offsetUv =
        direction[0] === 1
          ? vec2(offset, float(0))
          : vec2(float(0), offset);
      return sample(add(coord, offsetUv));
    }

    if (exportKernelTexture) {
      const kernelTexture = exportKernelTexture;
      const tapCount = uniform(kernelTexture.image.width, "int");
      const kernelWidth = float(tapCount);
      const axis = vec2(direction[0] / width, direction[1] / height);
      material.colorNode = Fn(() => {
        const center = textureNode(kernelTexture, vec2(float(0.5).div(kernelWidth), 0.5)).rg;
        const color = sample(coord).mul(center.y).toVar();
        Loop({ start: int(1), end: tapCount, type: "int", condition: "<" }, ({ i }) => {
          const tap = textureNode(kernelTexture, vec2(float(i).add(0.5).div(kernelWidth), 0.5)).rg;
          const offset = axis.mul(tap.x);
          color.addAssign(sample(coord.add(offset)).add(sample(coord.sub(offset))).mul(tap.y));
        });
        return color;
      })();
    } else {
      material.colorNode = sample(coord)
        .mul(0.1032)
        .add(sampleAt(0.125).mul(0.1000))
        .add(sampleAt(-0.125).mul(0.1000))
        .add(sampleAt(0.250).mul(0.0910))
        .add(sampleAt(-0.250).mul(0.0910))
        .add(sampleAt(0.375).mul(0.0779))
        .add(sampleAt(-0.375).mul(0.0779))
        .add(sampleAt(0.500).mul(0.0626))
        .add(sampleAt(-0.500).mul(0.0626))
        .add(sampleAt(0.625).mul(0.0472))
        .add(sampleAt(-0.625).mul(0.0472))
        .add(sampleAt(0.750).mul(0.0335))
        .add(sampleAt(-0.750).mul(0.0335))
        .add(sampleAt(0.875).mul(0.0223))
        .add(sampleAt(-0.875).mul(0.0223))
        .add(sampleAt(1.000).mul(0.0140))
        .add(sampleAt(-1.000).mul(0.0140));
    }
    material.depthTest = false;
    material.depthWrite = false;
    material.blending = THREE.NoBlending;
    material.toneMapped = false;
    material._radiusUniform = radiusUniform;
    return material;
  }

  function disposeBlurMaterials() {
    gaussianMaterials?.forEach((material) => material.dispose());
    gaussianMaterials = null;
  }

  function ensureRenderTargets(renderOptions = {}) {
    if (options.gradientCache) {
      sampleTarget ??= new THREE.RenderTarget(GRADIENT_GRID_SIZE, GRADIENT_GRID_SIZE, {
        type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false,
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        generateMipmaps: false,
      });
      return;
    }
    const { width, height } = getBlurTargetSize(ctx, renderOptions);
    const exportMode = renderOptions.blurMode === "export";
    const profile = exportMode ? `export:${getBackgroundBlurAmount(ctx)}` : "preview";
    if (sampleTarget && targetWidth === width && targetHeight === height && targetProfile === profile) {
      return;
    }

    sampleTarget?.dispose?.();
    rtA?.dispose?.();
    rtB?.dispose?.();
    disposeBlurMaterials();
    exportKernelTexture?.dispose();

    sampleTarget = createBackgroundRenderTarget(ctx, width, height, exportMode);
    rtA = createBackgroundRenderTarget(ctx, width, height, exportMode);
    rtB = createBackgroundRenderTarget(ctx, width, height, exportMode);
    const kernel = getExportKernel(ctx, width, height, renderOptions);
    exportKernelTexture = kernel ? createExportGaussianTexture(kernel) : null;
    gaussianMaterials = [
      createGaussianBlurMaterial(sampleTarget.texture, width, height, [1, 0]),
      createGaussianBlurMaterial(rtA.texture, width, height, [0, 1]),
      createGaussianBlurMaterial(rtB.texture, width, height, [1, 0]),
    ];
    targetProfile = profile;
    targetWidth = width;
    targetHeight = height;
    outputTexture = null;
  }

  function update(renderOptions = {}) {
    const frame = resolveBackgroundFrame(ctx, renderOptions);
    if (!frame.currentTexture) {
      return;
    }

    plane?.syncSize?.();
    const nextSignature = makeSignature(frame);
    if (nextSignature !== signature) {
      sampleQuad.material?.dispose?.();
      sampleQuad.material = createMaterial(frame, false);
      signature = nextSignature;
    } else {
      syncWebGPUTileBackgroundMaterial(
        sampleQuad.material,
        frame,
        ctx,
        false,
        renderOptions,
      );
    }

    ensureRenderTargets(renderOptions);
    sampleQuad.material._linearBlurUniform.value = !options.gradientCache && renderOptions.blurMode === "export";
    const renderer = ctx.renderer.value;
    if (
      !renderer ||
      !sampleTarget ||
      (!options.gradientCache && (!rtA || !rtB || !gaussianMaterials))
    ) {
      return;
    }

    const previousTarget = renderer.getRenderTarget();
    let outputTarget = options.gradientCache ? sampleTarget : rtB;
    try {
      const key = options.gradientCache ? gradientFrameKey(frame, ctx) : null;
      if (!options.gradientCache || key !== paletteFrameKey) {
        renderer.setRenderTarget(sampleTarget);
        renderer.render(sampleScene, sampleCamera);
        paletteFrameKey = key;
      }

      const radiusPassCount = getBlurPassCount(ctx);
      const gaussianPassCount = options.gradientCache ? 0 : exportKernelTexture ? 1 : getGaussianPassCount(ctx);
      const radius =
        (getBlurPassOffset(radiusPassCount - 1, radiusPassCount) *
          getBlurPassScale(targetWidth, targetHeight, renderOptions)) /
        Math.sqrt(Math.max(1, gaussianPassCount));

      for (let i = 0; i < gaussianPassCount; i++) {
        const horizontalMaterial = gaussianMaterials[i === 0 ? 0 : 2];
        horizontalMaterial._radiusUniform.value = radius;
        blurQuad.material = horizontalMaterial;
        renderer.setRenderTarget(rtA);
        renderer.render(blurScene, blurCamera);

        gaussianMaterials[1]._radiusUniform.value = radius;
        blurQuad.material = gaussianMaterials[1];
        renderer.setRenderTarget(rtB);
        renderer.render(blurScene, blurCamera);
        outputTarget = rtB;
      }

    } finally {
      renderer.setRenderTarget(previousTarget);
    }

    if (outputTexture !== outputTarget.texture) {
      outputTexture = outputTarget.texture;
      installDisplayMaterial(outputTexture);
      ctx.backgroundTexture.value = outputTexture;
    }

    plane?.syncSize?.();
    syncDisplayMaterial(renderOptions);
  }

  function dispose() {
    plane?.dispose?.();
    sampleTarget?.dispose?.();
    rtA?.dispose?.();
    rtB?.dispose?.();
    disposeBlurMaterials();
    exportKernelTexture?.dispose();
    sampleQuad.material?.dispose?.();
    sampleGeometry.dispose();
    blurGeometry.dispose();
  }

  return {
    update,
    dispose,
  };
}

async function createUrlBackgroundRuntime(ctx, imageUrl, options = {}) {
  const loader = new THREE.TextureLoader();
  loader.crossOrigin = "anonymous";

  const texture = await new Promise((resolve, reject) => {
    loader.load(imageUrl, resolve, undefined, () =>
      reject(new Error("Failed to load background image")),
    );
  });
  texture.colorSpace = THREE.SRGBColorSpace;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plane = attachCameraBackgroundPlane(ctx, material);

  return {
    update: plane.syncSize,
    dispose: () => {
      plane.dispose();
      texture.dispose();
    },
  };
}
