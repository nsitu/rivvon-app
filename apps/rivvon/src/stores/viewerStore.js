import { normalizeBlendMode, normalizeBlendStrength } from '../../../../packages/shared-types/src/blendModes.js';
import { normalizeBackgroundSource } from '../../../../packages/shared-types/src/backgroundMediaSource.js';
import { normalizeBackgroundImageMotion } from '../../../../packages/shared-types/src/backgroundImageMotion.js';
// src/stores/viewerStore.js
// Pinia store for rivvon viewer state

import { defineStore } from "pinia";
import {
  DEFAULT_BACKGROUND_MODE, DEFAULT_BACKGROUND_GRADIENT_INFLUENCE, DEFAULT_BACKGROUND_GRADIENT_FALLOFF,
  normalizeBackgroundMode, normalizeBackgroundGradientInfluence, normalizeBackgroundGradientFalloff,
} from '../../../../packages/shared-types/src/backgroundGradient.js';
import {
  ARTWORK_DEFAULTS,
  MIN_TUBE_JOIN_OFFSET_SPEED,
  MAX_TUBE_JOIN_OFFSET_SPEED,
  normalizeArtworkSettings,
} from '../../../../packages/shared-types/src/scenePreset.js';
import { GRID_REPEAT_DEFAULTS, normalizeGridRepeatCount, normalizeGridRepeatSpacing, normalizeGridRepeatSettings } from '../../../../packages/shared-types/src/gridRepeat.js';
import { normalizeTubeEndStyle } from '../../../../packages/shared-types/src/tubeEndStyle.js';
import {
  DEFAULT_FILMSTRIP_STYLE_ENABLED,
  DEFAULT_FILMSTRIP_MOTION_ENABLED,
  DEFAULT_FILMSTRIP_MOTION_SPEED,
  normalizeFilmstripMotionSpeed,
  DEFAULT_FILMSTRIP_GAP_LENGTH,
  MIN_FILMSTRIP_GAP_LENGTH,
  MAX_FILMSTRIP_GAP_LENGTH,
  DEFAULT_FILMSTRIP_HOLE_LENGTH,
  MIN_FILMSTRIP_HOLE_LENGTH,
  MAX_FILMSTRIP_HOLE_LENGTH,
  DEFAULT_FILMSTRIP_APERTURE,
  MIN_FILMSTRIP_APERTURE,
  MAX_FILMSTRIP_APERTURE,
  DEFAULT_FILMSTRIP_HOLE_ROUNDEDNESS,
  MIN_FILMSTRIP_HOLE_ROUNDEDNESS,
  MAX_FILMSTRIP_HOLE_ROUNDEDNESS,
} from "../modules/viewer/filmstripStyle.js";
import {
  CAP_STYLE_ROUNDED,
  normalizeCapStyle,
} from "../modules/viewer/capStyle.js";
import { normalizeExportDimensionSettings } from "../modules/viewer/exportVideoDimensions.js";
import {
  getDefaultSceneProjectionPreviewResolution,
  normalizeSceneProjectionPreviewResolution,
} from "../modules/viewer/sceneProjectionResolution.js";
import {
  EXPORT_LOGO_DEFAULT_CORNER,
  normalizeExportLogoCorner,
} from "../modules/viewer/exportLogoOverlay.js";
import {
  DEFAULT_CLOCK_SETTINGS,
  DEFAULT_MOBIUS_SETTINGS,
  normalizeMobiusSettings,
  DEFAULT_SINE_WAVE_SETTINGS,
  normalizeClockSettings,
  normalizeProceduralSourceType,
  normalizeSineWaveSettings,
} from "../modules/viewer/proceduralPaths.js";
import { normalizeTextureOverviewLayoutStrategy } from "../modules/viewer/textureOverviewLayout.js";
import {
  DEFAULT_SPHERICAL_WRAP_DEGREES,
  deriveSphericalProjectionLatitudeBounds,
  normalizeSphericalProjectionLatitudeBounds,
  normalizeSphericalProjectionWrapDegrees,
} from "../modules/viewer/sphericalProjection.js";
import { normalizeArtworkMotionMode } from "../modules/viewer/viewerMotion.js";
import { DEFAULT_CAPTION_APPEARANCE, normalizeCaptionAppearance } from "../modules/viewer/captionAppearance.js";
import {
  DEFAULT_ARTWORK_TILT_HORIZONTAL_DEGREES,
  DEFAULT_ARTWORK_TILT_VERTICAL_DEGREES,
  normalizeArtworkTiltDegrees,
} from '../../../../packages/shared-types/src/artworkTilt.js';
import {
  DEFAULT_BACKGROUND_CYCLE_DURATION,
  normalizeBackgroundCycleDuration,
  normalizeBackgroundLayerTargetFps,
} from "../modules/viewer/backgroundAnimation.js";
import {
  DEFAULT_BACKGROUND_TEXTURE,
  normalizeBackgroundImageZoom,
  normalizeBackgroundTexture,
  DEFAULT_BACKGROUND_TEXTURE_VERTICAL_ALIGNMENT,
  normalizeBackgroundTextureVerticalAlignment,
} from "../modules/viewer/backgroundTextures.js";
import {
  DEFAULT_BACKGROUND_CURVATURE,
  normalizeBackgroundCurvature,
} from "../modules/viewer/backgroundCurvature.js";
import {
  DEFAULT_MOTION_LOOP_DURATION_MULTIPLIER,
  normalizeMotionLoopDurationMultiplier,
} from "../modules/viewer/seamlessLoop.js";
import {
  createViewerPanelVisibilityState,
  VIEWER_PANEL_KEYS,
} from "../modules/viewer/viewerPanels.js";
import {
  createLegacyDuotoneStops,
  DEFAULT_GRADIENT_MAP_STOPS,
  DEFAULT_GRADIENT_MAP_MIX,
  normalizeGradientMapMix,
  normalizeGradientMapColor,
  normalizeGradientMapStops,
  serializeGradientMapStops,
} from "../modules/viewer/gradientMap.js";

function readBackgroundSourcePreference() {
  const prefs = readViewerPreferences();
  try { return normalizeBackgroundSource(prefs.backgroundTextureSource, prefs.backgroundTexture); }
  catch { return normalizeBackgroundSource(null, prefs.backgroundTexture); }
}

function readAlternateBackgroundPreference() {
  const selection = readViewerPreferences().alternateBackground;
  if (!selection?.source) return null;
  try {
    return {
      source: normalizeBackgroundSource(selection.source),
      presetId: selection.presetId || '',
      blend: normalizeBlendMode(selection.blend, 'normal'),
    };
  } catch {
    return null;
  }
}

const VIEWER_PREFERENCES_STORAGE_KEY = "rivvon.viewer.preferences";
const PREFERRED_TEXTURE_RESOLUTION_VALUES = [256, 512, 1024];
const VIEWER_FILTER_MODES = ["none", "gradientMap"];
const TRANSPARENCY_METHODS = ["brightness", "color", "saturation"];
const DEFAULT_TRANSPARENCY_METHOD = "brightness";
const TRANSPARENCY_MODES = ["shadows", "highlights"];
const DEFAULT_TRANSPARENCY_MODE = "shadows";
const DEFAULT_OVERLAP_ONLY_TRANSPARENCY_ENABLED = false;
const DEFAULT_TRANSPARENCY_REFERENCE_COLOR = "#ffffff";
const DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MIN = 0.2;
const DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MAX = 0.5;
const MIN_TRANSPARENT_SHADOWS_THRESHOLD_GAP = 0.01;
const DEFAULT_PEAK_TROUGH_GRADIENT_START = 0.65;
const DEFAULT_PEAK_TROUGH_GRADIENT_END = 1.0;
const MIN_PEAK_TROUGH_GRADIENT_GAP = 0.01;
const PEAK_TROUGH_EFFECT_TYPES = ["transparency", "blur"];
const DEFAULT_PEAK_TROUGH_EFFECT_TYPE = "transparency";
const DEFAULT_PEAK_TROUGH_BLUR_AMOUNT = 4.0;
const MIN_PEAK_TROUGH_BLUR_AMOUNT = 1.0;
const MAX_PEAK_TROUGH_BLUR_AMOUNT = 16.0;
const MIN_RIBBON_WIDTH_SCALE = 0.1;
const MAX_RIBBON_WIDTH_SCALE = 2.5;
const DEFAULT_EDGE_NOISE_TRANSPARENCY_MAX = 0.5;
const MAX_EDGE_NOISE_TRANSPARENCY = 0.5;
const DEFAULT_EDGE_DRIFT_ENABLED = false;
const DEFAULT_EDGE_NOISE_PATTERN_LENGTH = 0.5;
const MIN_EDGE_NOISE_PATTERN_LENGTH = 0.1;
const MAX_EDGE_NOISE_PATTERN_LENGTH = 2;
const DEFAULT_CONTRAST = 1.0;
const MIN_CONTRAST = 0.0;
const MAX_CONTRAST = 2.0;
const DEFAULT_SATURATION = 1.0;
const MIN_SATURATION = 0.0;
const MAX_SATURATION = 2.0;
const DEFAULT_BACKGROUND_BLUR_AMOUNT = 150.0;
const MIN_BACKGROUND_BLUR_AMOUNT = 1.0;
const MAX_BACKGROUND_BLUR_AMOUNT = 200.0;
const DEFAULT_BACKGROUND_FLOW_SPEED = 0.25;
const MIN_BACKGROUND_FLOW_SPEED = 0.05;
const MAX_BACKGROUND_FLOW_SPEED = 2.0;
const DEFAULT_BACKGROUND_OVERLAY_COLOR = "#ffffff";
const DEFAULT_VIEWER_PANEL_BACKGROUND_COLOR = "#1a1a1aff";
const DEFAULT_BACKGROUND_OVERLAY_OPACITY = 0.35;
const DEFAULT_BACKGROUND_LAYER_INDEX = 0;
const DEFAULT_BACKGROUND_BASE_ENABLED = true;
const DEFAULT_BACKGROUND_SPHERICAL_LAYERS_ENABLED = false;
const DEFAULT_BACKGROUND_WATER_ENABLED = false;
const DEFAULT_BACKGROUND_WATER_COLOR = "#66c7d8";
const DEFAULT_BACKGROUND_WATER_FLOW = 35;
const MIN_BACKGROUND_WATER_FLOW = 0;
const MAX_BACKGROUND_WATER_FLOW = 360;
const DEFAULT_BACKGROUND_WATER_SCALE = 8.0;
const MIN_BACKGROUND_WATER_SCALE = 2.0;
const MAX_BACKGROUND_WATER_SCALE = 24.0;
const DEFAULT_BACKGROUND_WATER_SPEED = 1.0;
const MIN_BACKGROUND_WATER_SPEED = 0.0;
const MAX_BACKGROUND_WATER_SPEED = 3.0;
const DEFAULT_BACKGROUND_WATER_STRENGTH = 0.28;
const DEFAULT_SCENE_LIGHTING_ENABLED = false;
const DEFAULT_SCENE_LIGHTING_INTENSITY = 1.0;
const MIN_SCENE_LIGHTING_INTENSITY = 0.1;
const MAX_SCENE_LIGHTING_INTENSITY = 2.0;
const DEFAULT_SCENE_LIGHT_DISTANCE = 10;
const MIN_SCENE_LIGHT_DISTANCE = 2;
const MAX_SCENE_LIGHT_DISTANCE = 30;
const DEFAULT_SCENE_SHADOW_PLANE_DISTANCE = 90;
const MIN_SCENE_SHADOW_PLANE_DISTANCE = 2;
const MAX_SCENE_SHADOW_PLANE_DISTANCE = 120;
const DEFAULT_SCENE_COLORED_SHADOWS_ENABLED = false;
const DEFAULT_SCENE_SHADOW_OPACITY = 0.25;
const MIN_SCENE_SHADOW_OPACITY = 0.05;
const MAX_SCENE_SHADOW_OPACITY = 0.6;
const MIN_BACKGROUND_WATER_STRENGTH = 0.05;
const MAX_BACKGROUND_WATER_STRENGTH = 0.6;
const RIBBON_PATH_ALIGNMENT_MODES = ["inside", "center", "outside"];
const SURFACE_MODES = ["ribbon", "tube"];
const DEFAULT_TUBE_RADIUS_SCALE = 0.5;
const DEFAULT_TUBE_RADIAL_SEGMENTS = 8;
const DEFAULT_TUBE_TEXTURE_JOIN_OFFSET_DEGREES = 0;
function getDefaultPreferredTextureMaxResolution() {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function"
  ) {
    return window.matchMedia("(pointer: coarse)").matches ? 256 : 512;
  }

  return 512;
}

function normalizePreferredTextureMaxResolution(value) {
  const parsed = Number(value);
  return PREFERRED_TEXTURE_RESOLUTION_VALUES.includes(parsed)
    ? parsed
    : getDefaultPreferredTextureMaxResolution();
}

function normalizeViewerFilterMode(value) {
  if (value === "duotone") return "gradientMap";
  return VIEWER_FILTER_MODES.includes(value) ? value : "none";
}

function normalizeDuotoneColor(value) {
  return normalizeGradientMapColor(value);
}

function normalizeTransparencyMode(value) {
  return TRANSPARENCY_MODES.includes(value) ? value : DEFAULT_TRANSPARENCY_MODE;
}

function normalizeTransparencyMethod(value) {
  return TRANSPARENCY_METHODS.includes(value)
    ? value
    : DEFAULT_TRANSPARENCY_METHOD;
}

function normalizeTransparencyReferenceColor(value) {
  return normalizeGradientMapColor(
    value,
    DEFAULT_TRANSPARENCY_REFERENCE_COLOR,
  );
}

function normalizeContrast(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_CONTRAST;
  return Math.min(MAX_CONTRAST, Math.max(MIN_CONTRAST, parsed));
}

function normalizeSaturation(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SATURATION;
  return Math.min(MAX_SATURATION, Math.max(MIN_SATURATION, parsed));
}

function normalizeBackgroundBlurAmount(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_BLUR_AMOUNT;
  return Math.min(
    MAX_BACKGROUND_BLUR_AMOUNT,
    Math.max(MIN_BACKGROUND_BLUR_AMOUNT, parsed),
  );
}

function normalizeBackgroundFlowSpeed(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_FLOW_SPEED;
  return Math.min(
    MAX_BACKGROUND_FLOW_SPEED,
    Math.max(MIN_BACKGROUND_FLOW_SPEED, parsed),
  );
}

function normalizeBackgroundOverlayOpacity(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_OVERLAY_OPACITY;
  return Math.min(1, Math.max(0, parsed));
}

function normalizeBackgroundOverlayColor(value) {
  return normalizeBackgroundRgbColor(value, DEFAULT_BACKGROUND_OVERLAY_COLOR);
}

function normalizeBackgroundRgbColor(value, fallback) {
  if (typeof value !== "string") {
    return fallback;
  }

  const normalized = value.trim().replace(/^#/, "").toLowerCase();

  if (/^[0-9a-f]{3}$/.test(normalized)) {
    return `#${normalized
      .split("")
      .map((char) => `${char}${char}`)
      .join("")}`;
  }

  return /^[0-9a-f]{6}$/.test(normalized)
    ? `#${normalized}`
    : fallback;
}

function normalizeViewerPanelBackgroundColor(value) {
  if (typeof value !== "string") {
    return DEFAULT_VIEWER_PANEL_BACKGROUND_COLOR;
  }

  const normalized = value.trim().replace(/^#/, "").toLowerCase();

  if (/^[0-9a-f]{3,4}$/.test(normalized)) {
    return `#${normalized
      .split("")
      .map((char) => `${char}${char}`)
      .join("")}`;
  }

  return /^[0-9a-f]{6}([0-9a-f]{2})?$/.test(normalized)
    ? `#${normalized}`
    : DEFAULT_VIEWER_PANEL_BACKGROUND_COLOR;
}

function normalizeTransparentShadowsThresholdValue(value, fallback) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.min(1, Math.max(0, parsed));
}

function normalizeTransparentShadowsThresholdRange(minValue, maxValue) {
  let minThreshold = normalizeTransparentShadowsThresholdValue(
    minValue,
    DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MIN,
  );
  let maxThreshold = normalizeTransparentShadowsThresholdValue(
    maxValue,
    DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MAX,
  );

  if (maxThreshold < minThreshold) {
    [minThreshold, maxThreshold] = [maxThreshold, minThreshold];
  }

  if (maxThreshold - minThreshold < MIN_TRANSPARENT_SHADOWS_THRESHOLD_GAP) {
    if (minThreshold + MIN_TRANSPARENT_SHADOWS_THRESHOLD_GAP <= 1) {
      maxThreshold = minThreshold + MIN_TRANSPARENT_SHADOWS_THRESHOLD_GAP;
    } else {
      minThreshold = Math.max(
        0,
        maxThreshold - MIN_TRANSPARENT_SHADOWS_THRESHOLD_GAP,
      );
    }
  }

  return {
    min: minThreshold,
    max: maxThreshold,
  };
}

function normalizePeakTroughGradientRange(startValue, endValue) {
  let start = normalizeTransparentShadowsThresholdValue(
    startValue,
    DEFAULT_PEAK_TROUGH_GRADIENT_START,
  );
  let end = normalizeTransparentShadowsThresholdValue(
    endValue,
    DEFAULT_PEAK_TROUGH_GRADIENT_END,
  );

  if (end < start) {
    [start, end] = [end, start];
  }

  if (end - start < MIN_PEAK_TROUGH_GRADIENT_GAP) {
    if (start + MIN_PEAK_TROUGH_GRADIENT_GAP <= 1) {
      end = start + MIN_PEAK_TROUGH_GRADIENT_GAP;
    } else {
      start = Math.max(0, end - MIN_PEAK_TROUGH_GRADIENT_GAP);
    }
  }

  return { start, end };
}

function normalizePeakTroughBlurAmount(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_PEAK_TROUGH_BLUR_AMOUNT;
  }

  return Math.min(
    MAX_PEAK_TROUGH_BLUR_AMOUNT,
    Math.max(MIN_PEAK_TROUGH_BLUR_AMOUNT, parsed),
  );
}

function normalizePeakTroughEffectType(value) {
  return PEAK_TROUGH_EFFECT_TYPES.includes(value)
    ? value
    : DEFAULT_PEAK_TROUGH_EFFECT_TYPE;
}

function normalizeRibbonWidthScale(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return 1;
  }

  return Math.min(
    MAX_RIBBON_WIDTH_SCALE,
    Math.max(MIN_RIBBON_WIDTH_SCALE, parsed),
  );
}

function normalizeEdgeNoiseTransparencyMax(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_EDGE_NOISE_TRANSPARENCY_MAX;
  }

  return Math.min(MAX_EDGE_NOISE_TRANSPARENCY, Math.max(0, parsed));
}

function normalizeEdgeNoisePatternLength(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_EDGE_NOISE_PATTERN_LENGTH;
  }

  return Math.min(
    MAX_EDGE_NOISE_PATTERN_LENGTH,
    Math.max(MIN_EDGE_NOISE_PATTERN_LENGTH, parsed),
  );
}

function normalizeFilmstripGapLength(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_FILMSTRIP_GAP_LENGTH;
  }

  return Math.min(
    MAX_FILMSTRIP_GAP_LENGTH,
    Math.max(MIN_FILMSTRIP_GAP_LENGTH, parsed),
  );
}

function normalizeFilmstripHoleLength(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_FILMSTRIP_HOLE_LENGTH;
  }

  return Math.min(
    MAX_FILMSTRIP_HOLE_LENGTH,
    Math.max(MIN_FILMSTRIP_HOLE_LENGTH, parsed),
  );
}

function normalizeFilmstripAperture(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_FILMSTRIP_APERTURE;
  }

  return Math.min(
    MAX_FILMSTRIP_APERTURE,
    Math.max(MIN_FILMSTRIP_APERTURE, parsed),
  );
}

function normalizeFilmstripHoleRoundedness(value) {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return DEFAULT_FILMSTRIP_HOLE_ROUNDEDNESS;
  }

  return Math.min(
    MAX_FILMSTRIP_HOLE_ROUNDEDNESS,
    Math.max(MIN_FILMSTRIP_HOLE_ROUNDEDNESS, parsed),
  );
}

function normalizeRibbonPathAlignmentMode(value) {
  return RIBBON_PATH_ALIGNMENT_MODES.includes(value) ? value : "center";
}

function normalizeSurfaceMode(value) {
  return SURFACE_MODES.includes(value) ? value : "ribbon";
}

function normalizeTubeRadiusScale(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? Math.max(0.1, Math.min(1, parsed))
    : DEFAULT_TUBE_RADIUS_SCALE;
}

function normalizeTubeRadialSegments(value) {
  const parsed = Math.round(Number(value));
  const clamped = Number.isFinite(parsed)
    ? Math.max(4, Math.min(24, parsed))
    : DEFAULT_TUBE_RADIAL_SEGMENTS;
  return clamped % 2 === 0 ? clamped : Math.min(24, clamped + 1);
}

function normalizeTubeTextureJoinOffsetDegrees(value) {
  const parsed = Math.round(Number(value));

  if (!Number.isFinite(parsed)) {
    return DEFAULT_TUBE_TEXTURE_JOIN_OFFSET_DEGREES;
  }

  return Math.max(0, Math.min(359, parsed));
}

function normalizeViewerBooleanPreference(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeTubeJoinOffsetSpeed(value) {
  const speed = Number(value ?? ARTWORK_DEFAULTS.tubeJoinOffsetSpeed);
  return Number.isFinite(speed)
    ? Math.max(MIN_TUBE_JOIN_OFFSET_SPEED, Math.min(MAX_TUBE_JOIN_OFFSET_SPEED, speed))
    : ARTWORK_DEFAULTS.tubeJoinOffsetSpeed;
}

function normalizeBackgroundLayerIndex(value) {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed)
    ? Math.max(0, parsed)
    : DEFAULT_BACKGROUND_LAYER_INDEX;
}

function normalizeBackgroundWaterScale(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_WATER_SCALE;
  return Math.min(
    MAX_BACKGROUND_WATER_SCALE,
    Math.max(MIN_BACKGROUND_WATER_SCALE, parsed),
  );
}

function normalizeBackgroundWaterColor(value) {
  if (typeof value !== "string") {
    return DEFAULT_BACKGROUND_WATER_COLOR;
  }

  const normalized = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(normalized)) {
    return `#${normalized
      .split("")
      .map((char) => `${char}${char}`)
      .join("")}`;
  }

  return /^[0-9a-f]{6}$/.test(normalized)
    ? `#${normalized}`
    : DEFAULT_BACKGROUND_WATER_COLOR;
}

function normalizeBackgroundWaterFlow(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_WATER_FLOW;
  return Math.min(
    MAX_BACKGROUND_WATER_FLOW,
    Math.max(MIN_BACKGROUND_WATER_FLOW, parsed),
  );
}

function normalizeBackgroundWaterSpeed(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_WATER_SPEED;
  return Math.min(
    MAX_BACKGROUND_WATER_SPEED,
    Math.max(MIN_BACKGROUND_WATER_SPEED, parsed),
  );
}

function normalizeBackgroundWaterStrength(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_BACKGROUND_WATER_STRENGTH;
  return Math.min(
    MAX_BACKGROUND_WATER_STRENGTH,
    Math.max(MIN_BACKGROUND_WATER_STRENGTH, parsed),
  );
}

function normalizeSceneLightingIntensity(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SCENE_LIGHTING_INTENSITY;
  return Math.min(
    MAX_SCENE_LIGHTING_INTENSITY,
    Math.max(MIN_SCENE_LIGHTING_INTENSITY, parsed),
  );
}

function normalizeSceneLightDistance(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SCENE_LIGHT_DISTANCE;
  return Math.min(
    MAX_SCENE_LIGHT_DISTANCE,
    Math.max(MIN_SCENE_LIGHT_DISTANCE, parsed),
  );
}

function normalizeSceneShadowPlaneDistance(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SCENE_SHADOW_PLANE_DISTANCE;
  return Math.min(
    MAX_SCENE_SHADOW_PLANE_DISTANCE,
    Math.max(MIN_SCENE_SHADOW_PLANE_DISTANCE, parsed),
  );
}

function normalizeSceneShadowOpacity(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SCENE_SHADOW_OPACITY;
  return Math.min(
    MAX_SCENE_SHADOW_OPACITY,
    Math.max(MIN_SCENE_SHADOW_OPACITY, parsed),
  );
}

function normalizeRenderPixelRatio(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  }
  return Math.max(0.5, Math.min(2, parsed));
}

function setViewerFlag(store, key, value) {
  store[key] = value;
}

function showViewerFlag(store, key) {
  setViewerFlag(store, key, true);
}

function hideViewerFlag(store, key) {
  setViewerFlag(store, key, false);
}

function toggleViewerFlag(store, key) {
  setViewerFlag(store, key, !store[key]);
}

function readViewerPreferences() {
  if (typeof window === "undefined" || !window.localStorage) {
    return {};
  }

  try {
    const raw = window.localStorage.getItem(VIEWER_PREFERENCES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (error) {
    console.warn("[ViewerStore] Failed to read viewer preferences:", error);
    return {};
  }
}

function getStoredArtworkMotionMode() {
  const preferences = readViewerPreferences();
  return preferences.artworkMotionMode ?? preferences.viewerMotionMode;
}

function writeViewerPreferences(patch) {
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }

  try {
    const current = readViewerPreferences();
    window.localStorage.setItem(
      VIEWER_PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        ...current,
        ...patch,
      }),
    );
  } catch (error) {
    console.warn("[ViewerStore] Failed to persist viewer preferences:", error);
  }
}

function getStoredExportDimensionSettings() {
  return normalizeExportDimensionSettings(readViewerPreferences());
}

function getStoredExportLogoSettings() {
  const preferences = readViewerPreferences();

  return {
    exportLogoOverlayEnabled: normalizeViewerBooleanPreference(
      preferences.exportLogoOverlayEnabled,
      true,
    ),
    exportLogoOverlayCorner: normalizeExportLogoCorner(
      preferences.exportLogoOverlayCorner,
      EXPORT_LOGO_DEFAULT_CORNER,
    ),
  };
}

function getStoredFilterSettings() {
  const preferences = readViewerPreferences();
  const legacyDuotoneColor = normalizeDuotoneColor(preferences.duotoneColor);
  const gradientMapStops = Array.isArray(preferences.gradientMapStops)
    ? normalizeGradientMapStops(preferences.gradientMapStops)
    : (preferences.duotoneColor
      ? createLegacyDuotoneStops(legacyDuotoneColor)
      : normalizeGradientMapStops(DEFAULT_GRADIENT_MAP_STOPS));
  const transparentShadowsThresholds =
    normalizeTransparentShadowsThresholdRange(
      preferences.transparentShadowsThresholdMin,
      preferences.transparentShadowsThresholdMax,
    );

  return {
    renderFilterMode: normalizeViewerFilterMode(preferences.renderFilterMode),
    transparentShadowsEnabled: normalizeViewerBooleanPreference(
      preferences.transparentShadowsEnabled,
      preferences.renderFilterMode === "transparentShadows",
    ),
    overlapOnlyTransparencyEnabled: normalizeViewerBooleanPreference(
      preferences.overlapOnlyTransparencyEnabled,
      DEFAULT_OVERLAP_ONLY_TRANSPARENCY_ENABLED,
    ),
    transparencyMethod: normalizeTransparencyMethod(
      preferences.transparencyMethod,
    ),
    transparencyMode: normalizeTransparencyMode(preferences.transparencyMode),
    transparencyReferenceColor: normalizeTransparencyReferenceColor(
      preferences.transparencyReferenceColor,
    ),
    transparentShadowsThresholdMin: transparentShadowsThresholds.min,
    transparentShadowsThresholdMax: transparentShadowsThresholds.max,
    gradientMapStops,
    gradientMapMix: normalizeGradientMapMix(preferences.gradientMapMix),
    contrast: normalizeContrast(preferences.contrast),
    saturation: normalizeSaturation(preferences.saturation),
  };
}

// Keep each setting in its owning panel so a scoped reset can share the Reset All defaults.
function getToolbarSettingsDefaults() {
  const defaultExportDimensions = normalizeExportDimensionSettings({});
  return {
    Viewer: {
      // Backend and antialiasing changes rebuild the live scene.
      preferences: {
        scrollDrivenTiltEnabled: true,
        scrollDrivenLayerCycleEnabled: true,
        scrollDrivenFlowEnabled: false,
        showTextureMetadataOverlay: false,
        screenWakeLockEnabled: true,
        viewerPanelBackgroundColor: DEFAULT_VIEWER_PANEL_BACKGROUND_COLOR,
        renderPixelRatio: normalizeRenderPixelRatio(globalThis.window?.devicePixelRatio || 1),
      },
      state: {
        viewerControlMode: "orbit",
      },
    },
    Animation: {
      preferences: {
        artworkMotionMode: "none",
        artworkTiltHorizontalDegrees: DEFAULT_ARTWORK_TILT_HORIZONTAL_DEGREES,
        artworkTiltVerticalDegrees: DEFAULT_ARTWORK_TILT_VERTICAL_DEGREES,
        viewerMotionLoopCount: DEFAULT_MOTION_LOOP_DURATION_MULTIPLIER,
        undulationEnabled: true,
        flowCycleAlignmentEnabled: true,
        textureAnimationEnabled: true,
        textureAnimationReversed: false,
      },
      state: {
        flowState: "off",
        isFlowTransitioning: false,
        flowSpeed: 0.25,
        lastFlowDirection: "forward",
      },
    },
    Background: {
      preferences: {
        animatedBackgroundEnabled: false,
        backgroundCycleDurationMode: ARTWORK_DEFAULTS.backgroundCycleDurationMode,
        backgroundAnimationSyncEnabled: true,
        backgroundCycleDuration: DEFAULT_BACKGROUND_CYCLE_DURATION,
        backgroundLayerTargetFps: ARTWORK_DEFAULTS.backgroundLayerTargetFps,
        backgroundLayerIndex: DEFAULT_BACKGROUND_LAYER_INDEX,
        backgroundFlipVertical: false,
        backgroundFlipHorizontal: false,
        backgroundFlowEnabled: false,
        backgroundFlowReversed: ARTWORK_DEFAULTS.backgroundFlowReversed,
        backgroundFlowSpeed: DEFAULT_BACKGROUND_FLOW_SPEED,
        backgroundBlurEnabled: true,
        backgroundMode: DEFAULT_BACKGROUND_MODE,
        backgroundBaseColor: ARTWORK_DEFAULTS.backgroundBaseColor,
        backgroundGradientInfluence: DEFAULT_BACKGROUND_GRADIENT_INFLUENCE,
        backgroundGradientFalloff: DEFAULT_BACKGROUND_GRADIENT_FALLOFF,
        backgroundBlurAmount: DEFAULT_BACKGROUND_BLUR_AMOUNT,
        backgroundOverlayEnabled: false,
        backgroundOverlayColor: DEFAULT_BACKGROUND_OVERLAY_COLOR,
        backgroundOverlayOpacity: DEFAULT_BACKGROUND_OVERLAY_OPACITY,
        backgroundTextureEnabled: false,
        backgroundTexture: DEFAULT_BACKGROUND_TEXTURE,
        backgroundTextureSource: { kind: 'builtin', id: DEFAULT_BACKGROUND_TEXTURE },
        alternateBackground: null,
        backgroundTextureBlendMode: 'softLight',
        backgroundTextureBlendStrength: 1,
        backgroundClipPlaybackMode: 'native',
        backgroundImagePresetId: '',
        backgroundTextureGradientMapEnabled: false,
        backgroundTextureGradientMapStops: normalizeGradientMapStops(DEFAULT_GRADIENT_MAP_STOPS),
        backgroundTextureGradientMapMix: DEFAULT_GRADIENT_MAP_MIX,
        backgroundTextureContrast: DEFAULT_CONTRAST,
        backgroundTextureSaturation: DEFAULT_SATURATION,
        backgroundTextureVerticalAlignment: DEFAULT_BACKGROUND_TEXTURE_VERTICAL_ALIGNMENT,
        backgroundImageZoom: 0,
        backgroundImageMotion: normalizeBackgroundImageMotion(),
        backgroundBaseEnabled: DEFAULT_BACKGROUND_BASE_ENABLED,
        backgroundSphericalLayersEnabled: DEFAULT_BACKGROUND_SPHERICAL_LAYERS_ENABLED,
        backgroundCurvature: DEFAULT_BACKGROUND_CURVATURE,
        backgroundWaterEnabled: DEFAULT_BACKGROUND_WATER_ENABLED,
        backgroundWaterColor: DEFAULT_BACKGROUND_WATER_COLOR,
        backgroundWaterFlow: DEFAULT_BACKGROUND_WATER_FLOW,
        backgroundWaterScale: DEFAULT_BACKGROUND_WATER_SCALE,
        backgroundWaterSpeed: DEFAULT_BACKGROUND_WATER_SPEED,
        backgroundWaterStrength: DEFAULT_BACKGROUND_WATER_STRENGTH,
      },
      state: {
        backgroundClipPlaybackError: '',
        backgroundClipPaused: false,
      },
    },
    Texture: {
      preferences: {
        normalizeTextureOrientation: true,
        textureFlipVertical: false,
        preferredTextureMaxResolution: getDefaultPreferredTextureMaxResolution(),
      },
      state: {
        textureRepeatMode: "mirrorTile",
      },
    },
    Scene: {
      preferences: {
        renderFilterMode: "none",
        gradientMapStops: normalizeGradientMapStops(DEFAULT_GRADIENT_MAP_STOPS),
        gradientMapMix: DEFAULT_GRADIENT_MAP_MIX,
        artworkBlendMode: 'normal',
        artworkBlendStrength: 1,
        contrast: DEFAULT_CONTRAST,
        saturation: DEFAULT_SATURATION,
      },
    },
    Transparency: {
      preferences: {
        peakTroughTransparencyEnabled: false,
        peakTroughBlurEnabled: false,
        peakTroughEffectType: DEFAULT_PEAK_TROUGH_EFFECT_TYPE,
        peakTroughBlurAmount: DEFAULT_PEAK_TROUGH_BLUR_AMOUNT,
        peakTroughGradientStart: DEFAULT_PEAK_TROUGH_GRADIENT_START,
        peakTroughGradientEnd: DEFAULT_PEAK_TROUGH_GRADIENT_END,
        transparentShadowsEnabled: false,
        overlapOnlyTransparencyEnabled: DEFAULT_OVERLAP_ONLY_TRANSPARENCY_ENABLED,
        transparencyMethod: DEFAULT_TRANSPARENCY_METHOD,
        transparencyMode: DEFAULT_TRANSPARENCY_MODE,
        transparencyReferenceColor: DEFAULT_TRANSPARENCY_REFERENCE_COLOR,
        transparentShadowsThresholdMin: DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MIN,
        transparentShadowsThresholdMax: DEFAULT_TRANSPARENT_SHADOWS_THRESHOLD_MAX,
        edgeDriftEnabled: DEFAULT_EDGE_DRIFT_ENABLED,
        edgeNoiseTransparencyMax: DEFAULT_EDGE_NOISE_TRANSPARENCY_MAX,
        edgeNoisePatternLength: DEFAULT_EDGE_NOISE_PATTERN_LENGTH,
        edgeNoiseMirrored: false,
        filmstripStyleEnabled: DEFAULT_FILMSTRIP_STYLE_ENABLED,
        filmstripMotionEnabled: DEFAULT_FILMSTRIP_MOTION_ENABLED,
        filmstripMotionSpeed: DEFAULT_FILMSTRIP_MOTION_SPEED,
        filmstripGapLength: DEFAULT_FILMSTRIP_GAP_LENGTH,
        filmstripHoleLength: DEFAULT_FILMSTRIP_HOLE_LENGTH,
        filmstripAperture: DEFAULT_FILMSTRIP_APERTURE,
        filmstripHoleRoundedness: DEFAULT_FILMSTRIP_HOLE_ROUNDEDNESS,
      },
      state: {
        overlapMaskDebugEnabled: false,
        capStyle: CAP_STYLE_ROUNDED,
        roundedCaps: true,
      },
    },
    Geometry: {
      preferences: {
        ribbonWidthScale: 1,
        ribbonPathAlignmentMode: "center",
        surfaceMode: "ribbon",
        tubeRadiusScale: DEFAULT_TUBE_RADIUS_SCALE,
        tubeRadialSegments: DEFAULT_TUBE_RADIAL_SEGMENTS,
        tubeEndStyle: ARTWORK_DEFAULTS.tubeEndStyle,
        tubeTextureJoinOffsetDegrees: DEFAULT_TUBE_TEXTURE_JOIN_OFFSET_DEGREES,
        tubeJoinOffsetAnimationEnabled: ARTWORK_DEFAULTS.tubeJoinOffsetAnimationEnabled,
        tubeJoinOffsetSpeed: ARTWORK_DEFAULTS.tubeJoinOffsetSpeed,
        sphericalProjectionEnabled: false,
        sphericalProjectionWrapDegrees: DEFAULT_SPHERICAL_WRAP_DEGREES,
      },
      state: {
        svgSmoothNodesEnabled: false,
        pathSmoothingAmount: ARTWORK_DEFAULTS.pathSmoothingAmount,
        cuspSplittingEnabled: ARTWORK_DEFAULTS.cuspSplittingEnabled,
        cuspFoldEnabled: ARTWORK_DEFAULTS.cuspFoldEnabled,
        cuspJointEnabled: ARTWORK_DEFAULTS.cuspJointEnabled,
        cuspFoldRadius: ARTWORK_DEFAULTS.cuspFoldRadius,
        cuspAdaptiveEnabled: ARTWORK_DEFAULTS.cuspAdaptiveEnabled,
        cuspAdaptiveFoldAngle: ARTWORK_DEFAULTS.cuspAdaptiveFoldAngle,
        cuspAdaptiveSplitAngle: ARTWORK_DEFAULTS.cuspAdaptiveSplitAngle,
        cuspSplitAngle: ARTWORK_DEFAULTS.cuspSplitAngle,
        gridRepeatError: '',
        ...GRID_REPEAT_DEFAULTS,
        helixMode: false,
        helixRadius: 0.2,
        helixPitch: 9.0,
        helixStrandWidth: 0.5,
        faceOnRibbonEnabled: false,
        adaptiveCornerTwistEnabled: false,
        adaptiveCornerTwistStrength: ARTWORK_DEFAULTS.adaptiveCornerTwistStrength,
        adaptiveCornerTwistThreshold: ARTWORK_DEFAULTS.adaptiveCornerTwistThreshold,
        adaptiveCornerTwistTransitionLength: ARTWORK_DEFAULTS.adaptiveCornerTwistTransitionLength,
        adaptiveCornerTwistAtCusps: ARTWORK_DEFAULTS.adaptiveCornerTwistAtCusps,
        ribbonWeavingEnabled: ARTWORK_DEFAULTS.ribbonWeavingEnabled,
        ribbonWeavingHeight: ARTWORK_DEFAULTS.ribbonWeavingHeight,
        ribbonWeavingTransitionLength: ARTWORK_DEFAULTS.ribbonWeavingTransitionLength,
        ribbonWeavingAtCusps: ARTWORK_DEFAULTS.ribbonWeavingAtCusps,
        ribbonWeavingMeetAtCusps: ARTWORK_DEFAULTS.ribbonWeavingMeetAtCusps,
        cornerNarrowingEnabled: false,
        sphericalProjectionLowerLatitudeDegrees: -DEFAULT_SPHERICAL_WRAP_DEGREES / 2,
        sphericalProjectionUpperLatitudeDegrees: DEFAULT_SPHERICAL_WRAP_DEGREES / 2,
        sphericalProjectionVerticalWrapAuto: true,
        sphericalProjectionArtworkAspectRatio: 1,
      },
    },
    Lighting: {
      preferences: {
        sceneLightingEnabled: DEFAULT_SCENE_LIGHTING_ENABLED,
        sceneLightingIntensity: DEFAULT_SCENE_LIGHTING_INTENSITY,
        sceneLightDistance: DEFAULT_SCENE_LIGHT_DISTANCE,
        sceneShadowPlaneDistance: DEFAULT_SCENE_SHADOW_PLANE_DISTANCE,
        sceneColoredShadowsEnabled: DEFAULT_SCENE_COLORED_SHADOWS_ENABLED,
        sceneProjectionPreviewResolution: getDefaultSceneProjectionPreviewResolution(),
        sceneShadowOpacity: DEFAULT_SCENE_SHADOW_OPACITY,
      },
    },
    Audio: {
      preferences: {
        captionAppearance: { ...DEFAULT_CAPTION_APPEARANCE },
      },
    },
    Export: {
      preferences: {
        exportAspectRatioPreset: defaultExportDimensions.aspectRatioPreset,
        exportResolutionPreset: defaultExportDimensions.resolutionPreset,
        exportCustomWidth: defaultExportDimensions.customWidth,
        exportCustomHeight: defaultExportDimensions.customHeight,
        exportLogoOverlayEnabled: true,
        exportLogoOverlayCorner: EXPORT_LOGO_DEFAULT_CORNER,
      },
    },
  };
}

export const useViewerStore = defineStore("viewer", {
  state: () => {
    const exportDimensionSettings = getStoredExportDimensionSettings();
    const storedExportLogoSettings = getStoredExportLogoSettings();
    const storedFilterSettings = getStoredFilterSettings();
    const storedPreferences = readViewerPreferences();
    const storedPeakTroughGradient = normalizePeakTroughGradientRange(
      storedPreferences.peakTroughGradientStart,
      storedPreferences.peakTroughGradientEnd,
    );
    const storedPeakTroughTransparencyEnabled =
      normalizeViewerBooleanPreference(
        storedPreferences.peakTroughTransparencyEnabled,
        false,
      );
    const storedPeakTroughBlurEnabled =
      !storedPeakTroughTransparencyEnabled &&
      normalizeViewerBooleanPreference(
        storedPreferences.peakTroughBlurEnabled,
        false,
      );
    const storedPeakTroughEffectType = normalizePeakTroughEffectType(
      storedPeakTroughBlurEnabled
        ? "blur"
        : storedPeakTroughTransparencyEnabled
          ? "transparency"
          : storedPreferences.peakTroughEffectType,
    );
    const panelVisibilityState = createViewerPanelVisibilityState();

    return {
      captionAppearance: normalizeCaptionAppearance(storedPreferences.captionAppearance),
      // Renderer state
      isRestoringPreset: false,
      rendererType:
        readViewerPreferences().rendererType === "webgpu" ? "webgpu" : "webgl",
      renderAntialiasEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().renderAntialiasEnabled,
        true,
      ),
      renderPixelRatio: normalizeRenderPixelRatio(
        readViewerPreferences().renderPixelRatio,
      ),
      sceneLightingEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().sceneLightingEnabled,
        DEFAULT_SCENE_LIGHTING_ENABLED,
      ),
      sceneLightingIntensity: normalizeSceneLightingIntensity(
        readViewerPreferences().sceneLightingIntensity,
      ),
      sceneLightDistance: normalizeSceneLightDistance(
        readViewerPreferences().sceneLightDistance,
      ),
      sceneShadowPlaneDistance: normalizeSceneShadowPlaneDistance(
        readViewerPreferences().sceneShadowPlaneDistance,
      ),
      sceneColoredShadowsEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().sceneColoredShadowsEnabled,
        DEFAULT_SCENE_COLORED_SHADOWS_ENABLED,
      ),
      sceneShadowOpacity: normalizeSceneShadowOpacity(
        readViewerPreferences().sceneShadowOpacity,
      ),
      sceneProjectionPreviewResolution: normalizeSceneProjectionPreviewResolution(
        readViewerPreferences().sceneProjectionPreviewResolution,
      ),

      // Drawing state
      isDrawingMode: false,
      strokeCount: 0,
      countdownSeconds: null,
      countdownProgress: 0,
      inFinalCountdown: false,
      proceduralPathMode: null,
      proceduralSourceType: "sineWave",
      sineWaveSettings: { ...DEFAULT_SINE_WAVE_SETTINGS },
      clockSettings: { ...DEFAULT_CLOCK_SETTINGS },
      mobiusSettings: { ...DEFAULT_MOBIUS_SETTINGS },

      // Walk capture state
      isWalkMode: false,
      walkPointCount: 0,

      // Viewer control mode
      viewerControlMode: "orbit", // 'orbit' | 'headTracking' | 'mouseTilt' | 'scrollTilt'
      artworkMotionMode: normalizeArtworkMotionMode(
        getStoredArtworkMotionMode(),
      ),
      artworkTiltHorizontalDegrees: normalizeArtworkTiltDegrees(
        readViewerPreferences().artworkTiltHorizontalDegrees, DEFAULT_ARTWORK_TILT_HORIZONTAL_DEGREES,
      ),
      artworkTiltVerticalDegrees: normalizeArtworkTiltDegrees(
        readViewerPreferences().artworkTiltVerticalDegrees, DEFAULT_ARTWORK_TILT_VERTICAL_DEGREES,
      ),
      viewerMotionLoopCount: normalizeMotionLoopDurationMultiplier(
        readViewerPreferences().viewerMotionLoopCount,
      ),
      scrollDrivenTiltEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().scrollDrivenTiltEnabled,
        true,
      ),
      scrollDrivenLayerCycleEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().scrollDrivenLayerCycleEnabled,
        true,
      ),
      scrollDrivenFlowEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().scrollDrivenFlowEnabled,
        false,
      ),
      headTrackingSupported: null,
      headTrackingActive: false,
      headTrackingCalibrating: false,
      headTrackingStatusMessage: "",
      headTrackingErrorMessage: "",
      headTrackingSuspendedReason: null,
      headTrackingRecenterToken: 0,
      screenWakeLockEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().screenWakeLockEnabled,
        true,
      ),
      screenWakeLockSupported: null,
      screenWakeLockActive: false,
      screenWakeLockErrorMessage: "",
      viewerPanelBackgroundColor: normalizeViewerPanelBackgroundColor(
        readViewerPreferences().viewerPanelBackgroundColor,
      ),

      // Ribbon/3D state
      flowState: "off", // 'off' | 'forward' | 'backward'
      lastFlowDirection: "forward",
      isFlowTransitioning: false,
      flowSpeed: 0.25, // Base flow speed (positive value)
      flowCycleAlignmentEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().flowCycleAlignmentEnabled,
        true,
      ),
      textureAnimationEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().textureAnimationEnabled,
        true,
      ),
      animatedBackgroundEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().animatedBackgroundEnabled,
        false,
      ),
      backgroundLayerIndex: normalizeBackgroundLayerIndex(
        readViewerPreferences().backgroundLayerIndex,
      ),
      backgroundCycleDurationMode: readViewerPreferences().backgroundCycleDurationMode === 'natural'
        ? 'natural'
        : ARTWORK_DEFAULTS.backgroundCycleDurationMode,
      backgroundAnimationSyncEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundAnimationSyncEnabled,
        true,
      ),
      backgroundCycleDuration: normalizeBackgroundCycleDuration(
        readViewerPreferences().backgroundCycleDuration ?? DEFAULT_BACKGROUND_CYCLE_DURATION,
      ),
      backgroundLayerTargetFps: normalizeBackgroundLayerTargetFps(readViewerPreferences().backgroundLayerTargetFps),
      // Runtime metadata for the currently loaded background and scene.
      backgroundNaturalCycleDuration: 0,
      backgroundLayerSourceFps: 30,
      backgroundLayerCount: 1,
      backgroundFlipVertical: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundFlipVertical,
        false,
      ),
      backgroundFlipHorizontal: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundFlipHorizontal,
        false,
      ),
      backgroundFlowEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundFlowEnabled,
        false,
      ),
      backgroundFlowReversed: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundFlowReversed,
        ARTWORK_DEFAULTS.backgroundFlowReversed,
      ),
      backgroundFlowSpeed: normalizeBackgroundFlowSpeed(
        readViewerPreferences().backgroundFlowSpeed,
      ),
      backgroundBlurEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundBlurEnabled,
        true,
      ),
      backgroundMode: normalizeBackgroundMode(readViewerPreferences().backgroundMode),
      backgroundBaseColor: normalizeBackgroundRgbColor(
        readViewerPreferences().backgroundBaseColor, ARTWORK_DEFAULTS.backgroundBaseColor,
      ),
      backgroundGradientInfluence: normalizeBackgroundGradientInfluence(readViewerPreferences().backgroundGradientInfluence),
      backgroundGradientFalloff: normalizeBackgroundGradientFalloff(readViewerPreferences().backgroundGradientFalloff),
      backgroundBlurAmount: normalizeBackgroundBlurAmount(
        readViewerPreferences().backgroundBlurAmount,
      ),
      backgroundOverlayEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundOverlayEnabled,
        false,
      ),
      backgroundOverlayColor: normalizeBackgroundOverlayColor(
        readViewerPreferences().backgroundOverlayColor,
      ),
      backgroundOverlayOpacity: normalizeBackgroundOverlayOpacity(
        readViewerPreferences().backgroundOverlayOpacity,
      ),
      backgroundTextureEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundTextureEnabled,
        false,
      ),
      backgroundTexture: normalizeBackgroundTexture(
        readViewerPreferences().backgroundTexture,
      ),
      backgroundClipPlaybackMode: readViewerPreferences().backgroundClipPlaybackMode === 'alignLoop' ? 'alignLoop' : 'native',
      backgroundClipDuration: 0,
      backgroundClipPaused: false,
      backgroundClipLiveDuration: 0,
      backgroundClipPlaybackError: '',
      isApplyingBackgroundImage: false,
      backgroundImageError: '',
      backgroundTextureSource: readBackgroundSourcePreference(),
      alternateBackground: readAlternateBackgroundPreference(),
      backgroundTextureBlendMode: normalizeBlendMode(readViewerPreferences().backgroundTextureBlendMode, 'softLight'),
      backgroundTextureBlendStrength: normalizeBlendStrength(readViewerPreferences().backgroundTextureBlendStrength),
      backgroundImagePresetId: readViewerPreferences().backgroundImagePresetId || '',
      backgroundTextureGradientMapEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundTextureGradientMapEnabled, false,
      ),
      backgroundTextureGradientMapStops: normalizeGradientMapStops(
        readViewerPreferences().backgroundTextureGradientMapStops,
      ),
      backgroundTextureGradientMapMix: normalizeGradientMapMix(readViewerPreferences().backgroundTextureGradientMapMix),
      backgroundTextureContrast: normalizeContrast(readViewerPreferences().backgroundTextureContrast),
      backgroundTextureSaturation: normalizeSaturation(readViewerPreferences().backgroundTextureSaturation),
      backgroundTextureVerticalAlignment: normalizeBackgroundTextureVerticalAlignment(readViewerPreferences().backgroundTextureVerticalAlignment),
      backgroundImageZoom: normalizeBackgroundImageZoom(readViewerPreferences().backgroundImageZoom),
      backgroundImageMotion: normalizeBackgroundImageMotion(readViewerPreferences().backgroundImageMotion),
      backgroundImageCoverZoom: null,
      backgroundBaseEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundBaseEnabled,
        DEFAULT_BACKGROUND_BASE_ENABLED,
      ),
      backgroundSphericalLayersEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundSphericalLayersEnabled,
        DEFAULT_BACKGROUND_SPHERICAL_LAYERS_ENABLED,
      ),
      backgroundCurvature: normalizeBackgroundCurvature(
        readViewerPreferences().backgroundCurvature,
      ),
      backgroundWaterEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().backgroundWaterEnabled,
        DEFAULT_BACKGROUND_WATER_ENABLED,
      ),
      backgroundWaterColor: normalizeBackgroundWaterColor(
        readViewerPreferences().backgroundWaterColor,
      ),
      backgroundWaterFlow: normalizeBackgroundWaterFlow(
        readViewerPreferences().backgroundWaterFlow,
      ),
      backgroundWaterScale: normalizeBackgroundWaterScale(
        readViewerPreferences().backgroundWaterScale,
      ),
      backgroundWaterSpeed: normalizeBackgroundWaterSpeed(
        readViewerPreferences().backgroundWaterSpeed,
      ),
      backgroundWaterStrength: normalizeBackgroundWaterStrength(
        readViewerPreferences().backgroundWaterStrength,
      ),
      textureAnimationReversed: normalizeViewerBooleanPreference(
        readViewerPreferences().textureAnimationReversed,
        false,
      ),
      peakTroughTransparencyEnabled: storedPeakTroughTransparencyEnabled,
      peakTroughBlurEnabled: storedPeakTroughBlurEnabled,
      peakTroughEffectType: storedPeakTroughEffectType,
      peakTroughBlurAmount: normalizePeakTroughBlurAmount(
        storedPreferences.peakTroughBlurAmount,
      ),
      peakTroughGradientStart: storedPeakTroughGradient.start,
      peakTroughGradientEnd: storedPeakTroughGradient.end,
      undulationEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().undulationEnabled,
        true,
      ),

      // Helix mode
      helixMode: false,
      helixRadius: 0.2, // Distance each strand sits from the spine
      helixPitch: 9.0, // Number of full turns along the ribbon length
      helixStrandWidth: 0.5, // Width of each helical ribbon strip (fraction of original width)
      ribbonWidthScale: normalizeRibbonWidthScale(
        readViewerPreferences().ribbonWidthScale,
      ),
      ribbonPathAlignmentMode: normalizeRibbonPathAlignmentMode(
        readViewerPreferences().ribbonPathAlignmentMode,
      ),
      surfaceMode: normalizeSurfaceMode(readViewerPreferences().surfaceMode),
      faceOnRibbonEnabled: false,
      adaptiveCornerTwistEnabled: false,
      adaptiveCornerTwistStrength: ARTWORK_DEFAULTS.adaptiveCornerTwistStrength,
      adaptiveCornerTwistThreshold: ARTWORK_DEFAULTS.adaptiveCornerTwistThreshold,
      adaptiveCornerTwistTransitionLength: ARTWORK_DEFAULTS.adaptiveCornerTwistTransitionLength,
      adaptiveCornerTwistAtCusps: ARTWORK_DEFAULTS.adaptiveCornerTwistAtCusps,
      ribbonWeavingEnabled: ARTWORK_DEFAULTS.ribbonWeavingEnabled,
      ribbonWeavingHeight: ARTWORK_DEFAULTS.ribbonWeavingHeight,
      ribbonWeavingTransitionLength: ARTWORK_DEFAULTS.ribbonWeavingTransitionLength,
      ribbonWeavingAtCusps: ARTWORK_DEFAULTS.ribbonWeavingAtCusps,
      ribbonWeavingMeetAtCusps: ARTWORK_DEFAULTS.ribbonWeavingMeetAtCusps,
      tubeRadiusScale: normalizeTubeRadiusScale(
        readViewerPreferences().tubeRadiusScale,
      ),
      tubeRadialSegments: normalizeTubeRadialSegments(
        readViewerPreferences().tubeRadialSegments,
      ),
      tubeEndStyle: normalizeTubeEndStyle(readViewerPreferences().tubeEndStyle),
      tubeEndsAvailable: true,
      tubeTextureJoinOffsetDegrees: normalizeTubeTextureJoinOffsetDegrees(
        readViewerPreferences().tubeTextureJoinOffsetDegrees,
      ),
      tubeJoinOffsetAnimationEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().tubeJoinOffsetAnimationEnabled,
      ),
      tubeJoinOffsetSpeed: normalizeTubeJoinOffsetSpeed(readViewerPreferences().tubeJoinOffsetSpeed),

      // Geometry options
      ...GRID_REPEAT_DEFAULTS,
      gridRepeatError: '',
      isGeometryRebuilding: false,
      svgSmoothNodesEnabled: false,
      pathSmoothingAmount: ARTWORK_DEFAULTS.pathSmoothingAmount,
      svgNodesAvailable: false,
      cuspSplittingEnabled: ARTWORK_DEFAULTS.cuspSplittingEnabled,
      cuspFoldEnabled: ARTWORK_DEFAULTS.cuspFoldEnabled,
      cuspJointEnabled: ARTWORK_DEFAULTS.cuspJointEnabled,
      cuspFoldRadius: ARTWORK_DEFAULTS.cuspFoldRadius,
      cuspAdaptiveEnabled: ARTWORK_DEFAULTS.cuspAdaptiveEnabled,
      cuspAdaptiveFoldAngle: ARTWORK_DEFAULTS.cuspAdaptiveFoldAngle,
      cuspAdaptiveSplitAngle: ARTWORK_DEFAULTS.cuspAdaptiveSplitAngle,
      cuspSplitAngle: ARTWORK_DEFAULTS.cuspSplitAngle,
      capStyle: CAP_STYLE_ROUNDED,
      roundedCaps: true, // Legacy alias for capStyle === 'rounded'
      cornerNarrowingEnabled: false,
      sphericalProjectionEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().sphericalProjectionEnabled,
        false,
      ),
      sphericalProjectionWrapDegrees: normalizeSphericalProjectionWrapDegrees(
        readViewerPreferences().sphericalProjectionWrapDegrees,
      ),
      sphericalProjectionLowerLatitudeDegrees:
        -DEFAULT_SPHERICAL_WRAP_DEGREES / 2,
      sphericalProjectionUpperLatitudeDegrees:
        DEFAULT_SPHERICAL_WRAP_DEGREES / 2,
      sphericalProjectionVerticalWrapAuto: true,
      sphericalProjectionArtworkAspectRatio: 1,

      // Texture state
      textureRepeatMode: "mirrorTile", // 'wrap' | 'mirrorTile'
      normalizeTextureOrientation: normalizeViewerBooleanPreference(
        readViewerPreferences().normalizeTextureOrientation,
        true,
      ),
      textureFlipVertical: normalizeViewerBooleanPreference(
        readViewerPreferences().textureFlipVertical,
        normalizeViewerBooleanPreference(
          readViewerPreferences().textureOverviewFlipVertical,
          false,
        ),
      ),
      textureOverviewLayoutStrategy: normalizeTextureOverviewLayoutStrategy(
        readViewerPreferences().textureOverviewLayoutStrategy,
      ),
      exportAspectRatioPreset: exportDimensionSettings.aspectRatioPreset,
      exportResolutionPreset: exportDimensionSettings.resolutionPreset,
      exportCustomWidth: exportDimensionSettings.customWidth,
      exportCustomHeight: exportDimensionSettings.customHeight,
      exportLogoOverlayEnabled:
        storedExportLogoSettings.exportLogoOverlayEnabled,
      exportLogoOverlayCorner: storedExportLogoSettings.exportLogoOverlayCorner,
      preferredTextureMaxResolution: normalizePreferredTextureMaxResolution(
        readViewerPreferences().preferredTextureMaxResolution,
      ),
      renderFilterMode: storedFilterSettings.renderFilterMode,
      transparentShadowsEnabled: storedFilterSettings.transparentShadowsEnabled,
      overlapOnlyTransparencyEnabled:
        storedFilterSettings.overlapOnlyTransparencyEnabled,
      // Temporary diagnostic view; intentionally not persisted.
      overlapMaskDebugEnabled: false,
      transparencyMethod: storedFilterSettings.transparencyMethod,
      transparencyMode: storedFilterSettings.transparencyMode,
      transparencyReferenceColor: storedFilterSettings.transparencyReferenceColor,
      transparentShadowsThresholdMin:
        storedFilterSettings.transparentShadowsThresholdMin,
      transparentShadowsThresholdMax:
        storedFilterSettings.transparentShadowsThresholdMax,
      edgeDriftEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().edgeDriftEnabled,
        DEFAULT_EDGE_DRIFT_ENABLED,
      ),
      edgeNoiseTransparencyMax: normalizeEdgeNoiseTransparencyMax(
        readViewerPreferences().edgeNoiseTransparencyMax,
      ),
      edgeNoisePatternLength: normalizeEdgeNoisePatternLength(
        readViewerPreferences().edgeNoisePatternLength,
      ),
      edgeNoiseMirrored: normalizeViewerBooleanPreference(
        readViewerPreferences().edgeNoiseMirrored,
        false,
      ),
      filmstripStyleEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().filmstripStyleEnabled,
        DEFAULT_FILMSTRIP_STYLE_ENABLED,
      ),
      filmstripMotionEnabled: normalizeViewerBooleanPreference(
        readViewerPreferences().filmstripMotionEnabled,
        DEFAULT_FILMSTRIP_MOTION_ENABLED,
      ),
      filmstripMotionSpeed: normalizeFilmstripMotionSpeed(
        readViewerPreferences().filmstripMotionSpeed,
      ),
      filmstripGapLength: normalizeFilmstripGapLength(
        readViewerPreferences().filmstripGapLength ??
          readViewerPreferences().filmstripHoleSpacing,
      ),
      filmstripHoleLength: normalizeFilmstripHoleLength(
        readViewerPreferences().filmstripHoleLength ??
          readViewerPreferences().filmstripHoleSpacing,
      ),
      filmstripAperture: normalizeFilmstripAperture(
        readViewerPreferences().filmstripAperture ??
          readViewerPreferences().filmstripHoleSize,
      ),
      filmstripHoleRoundedness: normalizeFilmstripHoleRoundedness(
        readViewerPreferences().filmstripHoleRoundedness,
      ),
      gradientMapStops: storedFilterSettings.gradientMapStops,
      gradientMapMix: storedFilterSettings.gradientMapMix,
      artworkBlendMode: normalizeBlendMode(readViewerPreferences().artworkBlendMode),
      artworkBlendStrength: normalizeBlendStrength(readViewerPreferences().artworkBlendStrength),
      contrast: storedFilterSettings.contrast,
      saturation: storedFilterSettings.saturation,
      currentTextureId: null,
      currentTextureName: "",
      currentTextureDescription: "",
      activeTextureCrossSectionType: null,
      thumbnailUrl: null,
      activeTextureIds: [], // Array of texture IDs when multi-texture is active
      multiTextureActive: false, // True when multiple textures are loaded simultaneously
      showPlaybackControls: normalizeViewerBooleanPreference(
        readViewerPreferences().showPlaybackControls,
        false,
      ),
      showTextureMetadataOverlay: normalizeViewerBooleanPreference(
        readViewerPreferences().showTextureMetadataOverlay,
        false,
      ),

      // Viewer panel visibility state
      ...panelVisibilityState,

      // Text to SVG
      selectedFont: null,

      // Tools panel
      toolsPanelOriginalState: null, // Captured state snapshot when tools panel opens

      // UI state
      betaModalVisible: false,
      betaModalReason: null, // 'default' | 'texture-auth' | 'access-denied'
      debugMode: false,
      isFullscreen: false,

      // Three.js references (set by composable)
      threeContext: null,

      // Suspension state — true when viewer is paused to free resources for texture processing
      isSuspended: false,

      // Full resource release state (interventions 5+6)
      resourcesReleased: false,
      isReinitializing: false,
      reinitCallback: null,
    };
  },

  actions: {
    setDrawingMode(enabled) {
      this.isDrawingMode = enabled;

      if (enabled) {
        this.isWalkMode = false;
        this.walkPointCount = 0;
      } else {
        this.strokeCount = 0;
        this.countdownSeconds = null;
        this.countdownProgress = 0;
        this.inFinalCountdown = false;
      }
    },

    setWalkMode(enabled) {
      this.isWalkMode = enabled;

      if (enabled) {
        this.isDrawingMode = false;
        this.strokeCount = 0;
        this.countdownSeconds = null;
        this.countdownProgress = 0;
        this.inFinalCountdown = false;
      } else {
        this.walkPointCount = 0;
      }
    },

    setProceduralPathMode(mode) {
      if (mode == null) {
        this.proceduralPathMode = null;
        return;
      }

      const nextType = normalizeProceduralSourceType(mode);
      this.proceduralPathMode = nextType;
      this.proceduralSourceType = nextType;
    },

    setProceduralSourceType(type) {
      this.proceduralSourceType = normalizeProceduralSourceType(type);
    },

    setSineWaveSettings(settings = {}) {
      this.sineWaveSettings = normalizeSineWaveSettings({
        ...this.sineWaveSettings,
        ...settings,
      });
    },

    setMobiusSettings(settings = {}) {
      this.mobiusSettings = normalizeMobiusSettings({ ...this.mobiusSettings, ...settings });
    },

    resetMobiusSettings() {
      this.mobiusSettings = { ...DEFAULT_MOBIUS_SETTINGS };
    },

    setClockSettings(settings = {}) {
      this.clockSettings = normalizeClockSettings({
        ...this.clockSettings,
        ...settings,
      });
    },

    resetSineWaveSettings() {
      this.sineWaveSettings = { ...DEFAULT_SINE_WAVE_SETTINGS };
    },

    resetClockSettings() {
      this.clockSettings = { ...DEFAULT_CLOCK_SETTINGS };
    },

    setViewerControlMode(mode) {
      if (
        mode === "headTracking" ||
        mode === "mouseTilt" ||
        mode === "scrollTilt"
      ) {
        this.viewerControlMode = mode;
      } else {
        this.viewerControlMode = "orbit";
      }
    },

    setArtworkMotionMode(mode) {
      const nextMode = normalizeArtworkMotionMode(mode);
      this.artworkMotionMode = nextMode;
      writeViewerPreferences({ artworkMotionMode: nextMode });
    },

    setArtworkTiltHorizontalDegrees(value) {
      this.artworkTiltHorizontalDegrees = normalizeArtworkTiltDegrees(value, DEFAULT_ARTWORK_TILT_HORIZONTAL_DEGREES);
      writeViewerPreferences({ artworkTiltHorizontalDegrees: this.artworkTiltHorizontalDegrees });
    },

    setArtworkTiltVerticalDegrees(value) {
      this.artworkTiltVerticalDegrees = normalizeArtworkTiltDegrees(value, DEFAULT_ARTWORK_TILT_VERTICAL_DEGREES);
      writeViewerPreferences({ artworkTiltVerticalDegrees: this.artworkTiltVerticalDegrees });
    },

    setViewerMotionLoopCount(value) {
      const nextCount = normalizeMotionLoopDurationMultiplier(value);
      this.viewerMotionLoopCount = nextCount;
      writeViewerPreferences({ viewerMotionLoopCount: nextCount });
    },

    resetToolbarSettingsToDefaults(section) {
      const defaults = getToolbarSettingsDefaults();
      if (section && !Object.hasOwn(defaults, section)) return;

      const patches = section ? [defaults[section]] : Object.values(defaults);
      const preferences = Object.assign({}, ...patches.map((patch) => patch.preferences));
      const state = Object.assign({}, ...patches.map((patch) => patch.state));

      if (!section) {
        preferences.textureOverviewLayoutStrategy = normalizeTextureOverviewLayoutStrategy(undefined);
      } else if (section === "Geometry") {
        // Keep the automatic latitude bounds matched to the current artwork.
        const bounds = deriveSphericalProjectionLatitudeBounds(
          preferences.sphericalProjectionWrapDegrees, this.sphericalProjectionArtworkAspectRatio,
        );
        state.sphericalProjectionArtworkAspectRatio = this.sphericalProjectionArtworkAspectRatio;
        state.sphericalProjectionLowerLatitudeDegrees = bounds.lower;
        state.sphericalProjectionUpperLatitudeDegrees = bounds.upper;
      }

      Object.assign(this, preferences, state);
      if (!section || section === "Viewer") this.clearHeadTrackingFeedback();

      // Older clients read these compatibility aliases from preferences.
      if (Object.hasOwn(preferences, "textureFlipVertical")) {
        preferences.textureOverviewFlipVertical = preferences.textureFlipVertical;
      }
      if (Object.hasOwn(preferences, "filmstripGapLength")) {
        preferences.filmstripHoleSpacing = preferences.filmstripGapLength;
        preferences.filmstripHoleSize = preferences.filmstripAperture;
      }
      writeViewerPreferences(preferences);
    },

    setCaptionAppearance(patch) {
      this.captionAppearance = normalizeCaptionAppearance(patch, this.captionAppearance);
      writeViewerPreferences({ captionAppearance: this.captionAppearance });
    },

    setScrollDrivenTiltEnabled(enabled) {
      const nextValue = !!enabled;
      this.scrollDrivenTiltEnabled = nextValue;
      writeViewerPreferences({ scrollDrivenTiltEnabled: nextValue });
    },

    setScrollDrivenLayerCycleEnabled(enabled) {
      const nextValue = !!enabled;
      this.scrollDrivenLayerCycleEnabled = nextValue;
      writeViewerPreferences({ scrollDrivenLayerCycleEnabled: nextValue });
    },

    setScrollDrivenFlowEnabled(enabled) {
      const nextValue = !!enabled;
      this.scrollDrivenFlowEnabled = nextValue;
      writeViewerPreferences({ scrollDrivenFlowEnabled: nextValue });
    },

    setHeadTrackingSupported(supported) {
      this.headTrackingSupported = supported == null ? null : !!supported;
    },

    setHeadTrackingRuntimeState(payload = {}) {
      if ("supported" in payload) {
        this.headTrackingSupported =
          payload.supported == null ? null : !!payload.supported;
      }
      if ("active" in payload) {
        this.headTrackingActive = !!payload.active;
      }
      if ("calibrating" in payload) {
        this.headTrackingCalibrating = !!payload.calibrating;
      }
      if ("statusMessage" in payload) {
        this.headTrackingStatusMessage = payload.statusMessage ?? "";
      }
      if ("errorMessage" in payload) {
        this.headTrackingErrorMessage = payload.errorMessage ?? "";
      }
      if ("suspendedReason" in payload) {
        this.headTrackingSuspendedReason = payload.suspendedReason ?? null;
      }
    },

    clearHeadTrackingFeedback() {
      this.headTrackingStatusMessage = "";
      this.headTrackingErrorMessage = "";
      this.headTrackingSuspendedReason = null;
    },

    requestHeadTrackingRecenter() {
      this.headTrackingRecenterToken += 1;
    },

    setScreenWakeLockEnabled(enabled) {
      const nextValue = !!enabled;
      this.screenWakeLockEnabled = nextValue;
      this.screenWakeLockErrorMessage = "";
      writeViewerPreferences({ screenWakeLockEnabled: nextValue });
    },

    setScreenWakeLockSupported(supported) {
      this.screenWakeLockSupported = supported == null ? null : !!supported;

      if (supported === false) {
        this.screenWakeLockActive = false;
      }
    },

    setScreenWakeLockRuntimeState(payload = {}) {
      if ("active" in payload) {
        this.screenWakeLockActive = !!payload.active;
      }

      if ("errorMessage" in payload) {
        this.screenWakeLockErrorMessage = payload.errorMessage ?? "";
      }
    },

    cycleFlowState() {
      // Cycle: off -> forward -> backward -> off
      if (this.flowState === "off") {
        this.setFlowState("forward");
      } else if (this.flowState === "forward") {
        this.setFlowState("backward");
      } else {
        this.setFlowState("off");
      }
    },

    setViewerPanelBackgroundColor(color) {
      const nextValue = normalizeViewerPanelBackgroundColor(color);
      this.viewerPanelBackgroundColor = nextValue;
      writeViewerPreferences({ viewerPanelBackgroundColor: nextValue });
    },

    setFlowState(state) {
      if (this.flowState === state) {
        return;
      }

      this.flowState = state;
      if (state === "forward" || state === "backward") this.lastFlowDirection = state;
      this.isFlowTransitioning = true;
    },

    finishFlowTransition() {
      this.isFlowTransitioning = false;
    },

    setFlowSpeed(speed) {
      const parsed = Number(speed);
      if (!Number.isFinite(parsed)) {
        return;
      }

      this.flowSpeed = Math.max(0.05, Math.min(2, parsed));
    },

    setFlowCycleAlignmentEnabled(enabled) {
      const nextValue = !!enabled;
      this.flowCycleAlignmentEnabled = nextValue;
      writeViewerPreferences({ flowCycleAlignmentEnabled: nextValue });
    },

    setTextureAnimationEnabled(enabled) {
      const nextValue = !!enabled;
      this.textureAnimationEnabled = nextValue;
      writeViewerPreferences({ textureAnimationEnabled: nextValue });
    },

    setAnimatedBackgroundEnabled(enabled) {
      const nextValue = !!enabled;
      this.animatedBackgroundEnabled = nextValue;
      writeViewerPreferences({ animatedBackgroundEnabled: nextValue });
    },

    setBackgroundLayerIndex(index) {
      const nextValue = normalizeBackgroundLayerIndex(index);
      this.backgroundLayerIndex = nextValue;
      writeViewerPreferences({ backgroundLayerIndex: nextValue });
    },

    setBackgroundCycleDurationMode(mode) {
      this.backgroundCycleDurationMode = mode === 'natural' ? 'natural' : ARTWORK_DEFAULTS.backgroundCycleDurationMode;
      writeViewerPreferences({ backgroundCycleDurationMode: this.backgroundCycleDurationMode });
    },

    setBackgroundAnimationSyncEnabled(enabled) {
      this.backgroundAnimationSyncEnabled = !!enabled;
      writeViewerPreferences({ backgroundAnimationSyncEnabled: this.backgroundAnimationSyncEnabled });
    },

    setBackgroundCycleDuration(duration) {
      this.backgroundCycleDuration = normalizeBackgroundCycleDuration(duration);
      writeViewerPreferences({ backgroundCycleDuration: this.backgroundCycleDuration });
      return this.backgroundCycleDuration;
    },

    setBackgroundLayerTargetFps(fps) {
      this.backgroundLayerTargetFps = normalizeBackgroundLayerTargetFps(fps);
      writeViewerPreferences({ backgroundLayerTargetFps: this.backgroundLayerTargetFps });
    },

    setBackgroundLayerCount(count) {
      const parsed = Math.floor(Number(count));
      this.backgroundLayerCount = Number.isFinite(parsed)
        ? Math.max(1, parsed)
        : 1;
    },

    setBackgroundFlipVertical(enabled) {
      const nextValue = !!enabled;
      this.backgroundFlipVertical = nextValue;
      writeViewerPreferences({ backgroundFlipVertical: nextValue });
    },

    setBackgroundFlipHorizontal(enabled) {
      const nextValue = !!enabled;
      this.backgroundFlipHorizontal = nextValue;
      writeViewerPreferences({ backgroundFlipHorizontal: nextValue });
    },

    setBackgroundFlowEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundFlowEnabled = nextValue;
      writeViewerPreferences({ backgroundFlowEnabled: nextValue });
    },

    setBackgroundFlowReversed(reversed) {
      this.backgroundFlowReversed = !!reversed;
      writeViewerPreferences({ backgroundFlowReversed: this.backgroundFlowReversed });
    },

    setBackgroundFlowSpeed(speed) {
      const nextValue = normalizeBackgroundFlowSpeed(speed);
      this.backgroundFlowSpeed = nextValue;
      writeViewerPreferences({ backgroundFlowSpeed: nextValue });
    },

    setBackgroundMode(mode) {
      this.backgroundMode = normalizeBackgroundMode(mode);
      writeViewerPreferences({ backgroundMode: this.backgroundMode });
    },

    setBackgroundGradientInfluence(value) {
      this.backgroundGradientInfluence = normalizeBackgroundGradientInfluence(value);
      writeViewerPreferences({ backgroundGradientInfluence: this.backgroundGradientInfluence });
    },

    setBackgroundGradientFalloff(value) {
      this.backgroundGradientFalloff = normalizeBackgroundGradientFalloff(value);
      writeViewerPreferences({ backgroundGradientFalloff: this.backgroundGradientFalloff });
    },

    setBackgroundBlurEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundBlurEnabled = nextValue;
      writeViewerPreferences({ backgroundBlurEnabled: nextValue });
    },

    setBackgroundBlurAmount(amount) {
      const nextValue = normalizeBackgroundBlurAmount(amount);
      this.backgroundBlurAmount = nextValue;
      writeViewerPreferences({ backgroundBlurAmount: nextValue });
    },

    setBackgroundOverlayEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundOverlayEnabled = nextValue;
      writeViewerPreferences({ backgroundOverlayEnabled: nextValue });
    },

    setBackgroundBaseColor(color) {
      this.backgroundBaseColor = normalizeBackgroundRgbColor(color, ARTWORK_DEFAULTS.backgroundBaseColor);
      writeViewerPreferences({ backgroundBaseColor: this.backgroundBaseColor });
    },

    setBackgroundOverlayColor(color) {
      const nextValue = normalizeBackgroundOverlayColor(color);
      this.backgroundOverlayColor = nextValue;
      writeViewerPreferences({ backgroundOverlayColor: nextValue });
    },

    setBackgroundOverlayOpacity(opacity) {
      const nextValue = normalizeBackgroundOverlayOpacity(opacity);
      this.backgroundOverlayOpacity = nextValue;
      writeViewerPreferences({ backgroundOverlayOpacity: nextValue });
    },

    setBackgroundTextureEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundTextureEnabled = nextValue;
      writeViewerPreferences({ backgroundTextureEnabled: nextValue });
    },

    setAlternateBackground(selection) {
      this.alternateBackground = selection;
      writeViewerPreferences({ alternateBackground: selection });
    },

    setBackgroundMediaEnabled(kind, enabled) {
      const current = this.backgroundTextureSource;
      const isVideo = kind === 'clip';
      if ((current.kind === 'clip') === isVideo) {
        this.setBackgroundTextureEnabled(enabled);
        return true;
      }
      if (!enabled) return true;

      const alternate = this.alternateBackground;
      const selection = alternate && (alternate.source.kind === 'clip') === isVideo ? alternate : null;
      if (isVideo && !selection) return false;

      const previous = {
        source: current,
        presetId: this.backgroundImagePresetId,
        blend: this.backgroundTextureBlendMode,
      };
      this.setBackgroundTextureSource(selection?.source ?? { kind: 'builtin', id: this.backgroundTexture }, {
        presetId: selection?.presetId,
      });
      this.setBackgroundTextureBlendMode(selection?.blend ?? 'softLight');
      this.setAlternateBackground(previous);
      this.setBackgroundTextureEnabled(true);
      return true;
    },

    setBackgroundTexture(texture) {
      const nextValue = normalizeBackgroundTexture(texture);
      this.backgroundTexture = nextValue;
      this.backgroundTextureSource = { kind: 'builtin', id: nextValue };
      this.backgroundImagePresetId = '';
      writeViewerPreferences({ backgroundTexture: nextValue, backgroundTextureSource: this.backgroundTextureSource, backgroundImagePresetId: '' });
    },

    setBackgroundTextureSource(source, { presetId = '', persist = true } = {}) {
      if (source.kind !== this.backgroundTextureSource?.kind || source.id !== this.backgroundTextureSource?.id) {
        this.backgroundClipPaused = false; this.backgroundClipPlaybackError = '';
      }
      this.backgroundTextureSource = normalizeBackgroundSource(source);
      this.backgroundImagePresetId = presetId;
      if (source.kind === 'builtin') this.backgroundTexture = source.id;
      if (persist) writeViewerPreferences({ backgroundTextureSource: this.backgroundTextureSource, backgroundImagePresetId: presetId, backgroundTexture: this.backgroundTexture });
    },
    setBackgroundClipPlaybackMode(value) {
      this.backgroundClipPlaybackMode = value === 'alignLoop' ? 'alignLoop' : 'native';
      writeViewerPreferences({ backgroundClipPlaybackMode: this.backgroundClipPlaybackMode });
    },
    setBackgroundTextureBlendStrength(value) {
      this.backgroundTextureBlendStrength = normalizeBlendStrength(value);
      writeViewerPreferences({ backgroundTextureBlendStrength: this.backgroundTextureBlendStrength });
    },

    setBackgroundTextureBlendMode(value) {
      this.backgroundTextureBlendMode = normalizeBlendMode(value, 'softLight');
      writeViewerPreferences({ backgroundTextureBlendMode: this.backgroundTextureBlendMode });
    },

    setBackgroundTextureGradientMapEnabled(enabled) {
      this.backgroundTextureGradientMapEnabled = !!enabled;
      writeViewerPreferences({ backgroundTextureGradientMapEnabled: this.backgroundTextureGradientMapEnabled });
    },

    setBackgroundTextureGradientMapStops(stops, { persist = true } = {}) {
      this.backgroundTextureGradientMapStops = normalizeGradientMapStops(stops, this.backgroundTextureGradientMapStops);
      if (persist) writeViewerPreferences({ backgroundTextureGradientMapStops: this.backgroundTextureGradientMapStops });
    },

    setBackgroundTextureGradientMapMix(value) {
      this.backgroundTextureGradientMapMix = normalizeGradientMapMix(value);
      writeViewerPreferences({ backgroundTextureGradientMapMix: this.backgroundTextureGradientMapMix });
    },

    setBackgroundTextureContrast(value) {
      this.backgroundTextureContrast = normalizeContrast(value);
      writeViewerPreferences({ backgroundTextureContrast: this.backgroundTextureContrast });
    },

    setBackgroundTextureSaturation(value) {
      this.backgroundTextureSaturation = normalizeSaturation(value);
      writeViewerPreferences({ backgroundTextureSaturation: this.backgroundTextureSaturation });
    },

    setBackgroundTextureVerticalAlignment(value) {
      this.backgroundTextureVerticalAlignment = normalizeBackgroundTextureVerticalAlignment(value);
      writeViewerPreferences({ backgroundTextureVerticalAlignment: this.backgroundTextureVerticalAlignment });
    },

    setBackgroundImageZoom(value) {
      this.backgroundImageZoom = normalizeBackgroundImageZoom(value);
      writeViewerPreferences({ backgroundImageZoom: this.backgroundImageZoom });
    },

    setBackgroundImageMotion(patch) {
      this.backgroundImageMotion = normalizeBackgroundImageMotion({ ...this.backgroundImageMotion, ...patch });
      writeViewerPreferences({ backgroundImageMotion: this.backgroundImageMotion });
    },

    setBackgroundBaseEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundBaseEnabled = nextValue;
      writeViewerPreferences({ backgroundBaseEnabled: nextValue });
    },

    setBackgroundSphericalLayersEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundSphericalLayersEnabled = nextValue;
      writeViewerPreferences({ backgroundSphericalLayersEnabled: nextValue });
    },

    setBackgroundCurvature(value) {
      const nextValue = normalizeBackgroundCurvature(value);
      this.backgroundCurvature = nextValue;
      writeViewerPreferences({ backgroundCurvature: nextValue });
      return nextValue;
    },

    setBackgroundWaterEnabled(enabled) {
      const nextValue = !!enabled;
      this.backgroundWaterEnabled = nextValue;
      writeViewerPreferences({ backgroundWaterEnabled: nextValue });
    },

    setBackgroundWaterColor(color) {
      const nextValue = normalizeBackgroundWaterColor(color);
      this.backgroundWaterColor = nextValue;
      writeViewerPreferences({ backgroundWaterColor: nextValue });
    },

    setBackgroundWaterFlow(value) {
      const nextValue = normalizeBackgroundWaterFlow(value);
      this.backgroundWaterFlow = nextValue;
      writeViewerPreferences({ backgroundWaterFlow: nextValue });
    },

    setBackgroundWaterScale(value) {
      const nextValue = normalizeBackgroundWaterScale(value);
      this.backgroundWaterScale = nextValue;
      writeViewerPreferences({ backgroundWaterScale: nextValue });
    },

    setBackgroundWaterSpeed(value) {
      const nextValue = normalizeBackgroundWaterSpeed(value);
      this.backgroundWaterSpeed = nextValue;
      writeViewerPreferences({ backgroundWaterSpeed: nextValue });
    },

    setBackgroundWaterStrength(value) {
      const nextValue = normalizeBackgroundWaterStrength(value);
      this.backgroundWaterStrength = nextValue;
      writeViewerPreferences({ backgroundWaterStrength: nextValue });
    },

    setTextureAnimationReversed(reversed) {
      const nextValue = !!reversed;
      this.textureAnimationReversed = nextValue;
      writeViewerPreferences({ textureAnimationReversed: nextValue });
    },

    setPeakTroughTransparencyEnabled(enabled) {
      const nextValue =
        !!enabled && this.activeTextureCrossSectionType === "waves";
      this.peakTroughTransparencyEnabled = nextValue;
      if (nextValue) {
        this.peakTroughBlurEnabled = false;
        this.peakTroughEffectType = "transparency";
      }
      writeViewerPreferences({
        peakTroughTransparencyEnabled: nextValue,
        peakTroughBlurEnabled: this.peakTroughBlurEnabled,
        peakTroughEffectType: this.peakTroughEffectType,
      });
    },

    setPeakTroughBlurEnabled(enabled) {
      const nextValue =
        !!enabled && this.activeTextureCrossSectionType === "waves";
      this.peakTroughBlurEnabled = nextValue;
      if (nextValue) {
        this.peakTroughTransparencyEnabled = false;
        this.peakTroughEffectType = "blur";
      }
      writeViewerPreferences({
        peakTroughBlurEnabled: nextValue,
        peakTroughTransparencyEnabled: this.peakTroughTransparencyEnabled,
        peakTroughEffectType: this.peakTroughEffectType,
      });
    },

    setPeakTroughEffectEnabled(enabled) {
      const nextEnabled =
        !!enabled && this.activeTextureCrossSectionType === "waves";
      this.peakTroughTransparencyEnabled =
        nextEnabled && this.peakTroughEffectType === "transparency";
      this.peakTroughBlurEnabled =
        nextEnabled && this.peakTroughEffectType === "blur";
      writeViewerPreferences({
        peakTroughTransparencyEnabled: this.peakTroughTransparencyEnabled,
        peakTroughBlurEnabled: this.peakTroughBlurEnabled,
        peakTroughEffectType: this.peakTroughEffectType,
      });
    },

    setPeakTroughEffectType(type) {
      const nextType = normalizePeakTroughEffectType(type);
      const effectEnabled =
        this.peakTroughTransparencyEnabled || this.peakTroughBlurEnabled;
      this.peakTroughEffectType = nextType;
      if (effectEnabled) {
        this.peakTroughTransparencyEnabled = nextType === "transparency";
        this.peakTroughBlurEnabled = nextType === "blur";
      }
      writeViewerPreferences({
        peakTroughEffectType: nextType,
        peakTroughTransparencyEnabled: this.peakTroughTransparencyEnabled,
        peakTroughBlurEnabled: this.peakTroughBlurEnabled,
      });
    },

    setPeakTroughBlurAmount(amount) {
      const nextValue = normalizePeakTroughBlurAmount(amount);
      this.peakTroughBlurAmount = nextValue;
      writeViewerPreferences({ peakTroughBlurAmount: nextValue });
    },

    setPeakTroughGradientRange(range) {
      const [startValue, endValue] = Array.isArray(range) ? range : [];
      const normalized = normalizePeakTroughGradientRange(startValue, endValue);
      this.peakTroughGradientStart = normalized.start;
      this.peakTroughGradientEnd = normalized.end;
      writeViewerPreferences({
        peakTroughGradientStart: normalized.start,
        peakTroughGradientEnd: normalized.end,
      });
      return normalized;
    },

    setActiveTextureCrossSectionType(type) {
      const nextType = type === "waves" || type === "planes" ? type : null;
      this.activeTextureCrossSectionType = nextType;
      if (nextType !== "waves" && this.peakTroughTransparencyEnabled) {
        this.setPeakTroughTransparencyEnabled(false);
      }
      if (nextType !== "waves" && this.peakTroughBlurEnabled) {
        this.setPeakTroughBlurEnabled(false);
      }
    },

    showBetaModal(reason = "default") {
      this.betaModalReason = reason;
      this.betaModalVisible = true;
    },

    hideBetaModal() {
      this.betaModalVisible = false;
      this.betaModalReason = null;
    },

    showTextPanel() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.text);
    },

    hideTextPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.text);
    },

    showTextureBrowser() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.textureBrowser);
    },

    hideTextureBrowser() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.textureBrowser);
      hideViewerFlag(this, VIEWER_PANEL_KEYS.texturePreview);
    },

    showDrawingBrowser() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.drawings);
    },

    showPresetBrowser() { showViewerFlag(this, VIEWER_PANEL_KEYS.presets); },
    hidePresetBrowser() { hideViewerFlag(this, VIEWER_PANEL_KEYS.presets); },

    hideDrawingBrowser() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.drawings);
    },

    showTexturePreview() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.texturePreview);
    },

    hideTexturePreview() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.texturePreview);
    },

    showAudioCreator() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.audioCreator);
    },

    hideAudioCreator() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.audioCreator);
    },

    showToolsPanel() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.tools);
      this.captureToolsPanelOriginalState();
    },

    hideToolsPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.tools);
      this.toolsPanelOriginalState = null;
    },

    /**
     * Capture the current settings state as the "original" for tools panel change tracking.
     * Called when the tools panel opens.
     */
    captureToolsPanelOriginalState({ store = true } = {}) {
      const snapshot = {
        viewerControlMode: this.viewerControlMode,
        artworkMotionMode: this.artworkMotionMode,
        artworkTiltHorizontalDegrees: this.artworkTiltHorizontalDegrees,
        artworkTiltVerticalDegrees: this.artworkTiltVerticalDegrees,
        viewerMotionLoopCount: this.viewerMotionLoopCount,
        scrollDrivenTiltEnabled: this.scrollDrivenTiltEnabled,
        scrollDrivenLayerCycleEnabled: this.scrollDrivenLayerCycleEnabled,
        scrollDrivenFlowEnabled: this.scrollDrivenFlowEnabled,
        flowState: this.flowState,
        flowSpeed: this.flowSpeed,
        undulationEnabled: this.undulationEnabled,
        flowCycleAlignmentEnabled: this.flowCycleAlignmentEnabled,
        textureAnimationEnabled: this.textureAnimationEnabled,
        animatedBackgroundEnabled: this.animatedBackgroundEnabled,
        backgroundCycleDurationMode: this.backgroundCycleDurationMode,
        backgroundAnimationSyncEnabled: this.backgroundAnimationSyncEnabled,
        backgroundCycleDuration: this.backgroundCycleDuration,
        backgroundLayerTargetFps: this.backgroundLayerTargetFps,
        backgroundLayerIndex: this.backgroundLayerIndex,
        backgroundFlipVertical: this.backgroundFlipVertical,
        backgroundFlipHorizontal: this.backgroundFlipHorizontal,
        backgroundFlowEnabled: this.backgroundFlowEnabled,
        backgroundFlowReversed: this.backgroundFlowReversed,
        backgroundFlowSpeed: this.backgroundFlowSpeed,
        backgroundBlurEnabled: this.backgroundBlurEnabled,
        backgroundMode: this.backgroundMode,
        backgroundBaseColor: this.backgroundBaseColor,
        backgroundGradientInfluence: this.backgroundGradientInfluence,
        backgroundGradientFalloff: this.backgroundGradientFalloff,
        backgroundBlurAmount: this.backgroundBlurAmount,
        backgroundOverlayEnabled: this.backgroundOverlayEnabled,
        backgroundOverlayColor: this.backgroundOverlayColor,
        backgroundOverlayOpacity: this.backgroundOverlayOpacity,
        backgroundTextureEnabled: this.backgroundTextureEnabled,
        backgroundTexture: this.backgroundTexture,
        backgroundTextureSource: { ...this.backgroundTextureSource },
        backgroundTextureBlendMode: this.backgroundTextureBlendMode,
        backgroundTextureBlendStrength: this.backgroundTextureBlendStrength,
        backgroundClipPlaybackMode: this.backgroundClipPlaybackMode,
        backgroundImagePresetId: this.backgroundImagePresetId,
        backgroundTextureGradientMapEnabled: this.backgroundTextureGradientMapEnabled,
        backgroundTextureGradientMapStops: this.backgroundTextureGradientMapStops.map(stop => ({ ...stop })),
        backgroundTextureGradientMapMix: this.backgroundTextureGradientMapMix,
        backgroundTextureContrast: this.backgroundTextureContrast,
        backgroundTextureSaturation: this.backgroundTextureSaturation,
        backgroundTextureVerticalAlignment: this.backgroundTextureVerticalAlignment,
        backgroundImageZoom: this.backgroundImageZoom,
        backgroundImageMotion: { ...this.backgroundImageMotion },
        backgroundBaseEnabled: this.backgroundBaseEnabled,
        backgroundSphericalLayersEnabled:
          this.backgroundSphericalLayersEnabled,
        backgroundCurvature: this.backgroundCurvature,
        backgroundWaterEnabled: this.backgroundWaterEnabled,
        backgroundWaterColor: this.backgroundWaterColor,
        backgroundWaterFlow: this.backgroundWaterFlow,
        backgroundWaterScale: this.backgroundWaterScale,
        backgroundWaterSpeed: this.backgroundWaterSpeed,
        backgroundWaterStrength: this.backgroundWaterStrength,
        textureAnimationReversed: this.textureAnimationReversed,
        peakTroughTransparencyEnabled: this.peakTroughTransparencyEnabled,
        peakTroughBlurEnabled: this.peakTroughBlurEnabled,
        peakTroughEffectType: this.peakTroughEffectType,
        peakTroughBlurAmount: this.peakTroughBlurAmount,
        peakTroughGradientStart: this.peakTroughGradientStart,
        peakTroughGradientEnd: this.peakTroughGradientEnd,
        textureRepeatMode: this.textureRepeatMode,
        normalizeTextureOrientation: this.normalizeTextureOrientation,
        textureFlipVertical: this.textureFlipVertical,
        textureOverviewLayoutStrategy: this.textureOverviewLayoutStrategy,
        exportAspectRatioPreset: this.exportAspectRatioPreset,
        exportResolutionPreset: this.exportResolutionPreset,
        exportCustomWidth: this.exportCustomWidth,
        exportCustomHeight: this.exportCustomHeight,
        exportLogoOverlayEnabled: this.exportLogoOverlayEnabled,
        exportLogoOverlayCorner: this.exportLogoOverlayCorner,
        preferredTextureMaxResolution: this.preferredTextureMaxResolution,
        renderFilterMode: this.renderFilterMode,
        transparentShadowsEnabled: this.transparentShadowsEnabled,
        overlapOnlyTransparencyEnabled: this.overlapOnlyTransparencyEnabled,
        transparencyMethod: this.transparencyMethod,
        transparencyMode: this.transparencyMode,
        transparencyReferenceColor: this.transparencyReferenceColor,
        transparentShadowsThresholdMin: this.transparentShadowsThresholdMin,
        transparentShadowsThresholdMax: this.transparentShadowsThresholdMax,
        edgeDriftEnabled: this.edgeDriftEnabled,
        edgeNoiseTransparencyMax: this.edgeNoiseTransparencyMax,
        edgeNoisePatternLength: this.edgeNoisePatternLength,
        edgeNoiseMirrored: this.edgeNoiseMirrored,
        filmstripStyleEnabled: this.filmstripStyleEnabled,
        filmstripMotionEnabled: this.filmstripMotionEnabled,
        filmstripMotionSpeed: this.filmstripMotionSpeed,
        filmstripGapLength: this.filmstripGapLength,
        filmstripHoleLength: this.filmstripHoleLength,
        filmstripAperture: this.filmstripAperture,
        filmstripHoleRoundedness: this.filmstripHoleRoundedness,
        gradientMapStops: this.gradientMapStops,
        gradientMapMix: this.gradientMapMix,
        artworkBlendMode: this.artworkBlendMode,
        artworkBlendStrength: this.artworkBlendStrength,
        contrast: this.contrast,
        saturation: this.saturation,
        ribbonWidthScale: this.ribbonWidthScale,
        ribbonPathAlignmentMode: this.ribbonPathAlignmentMode,
        surfaceMode: this.surfaceMode,
        faceOnRibbonEnabled: this.faceOnRibbonEnabled,
        adaptiveCornerTwistEnabled: this.adaptiveCornerTwistEnabled,
        adaptiveCornerTwistStrength: this.adaptiveCornerTwistStrength,
        adaptiveCornerTwistThreshold: this.adaptiveCornerTwistThreshold,
        adaptiveCornerTwistTransitionLength: this.adaptiveCornerTwistTransitionLength,
        adaptiveCornerTwistAtCusps: this.adaptiveCornerTwistAtCusps,
        ribbonWeavingEnabled: this.ribbonWeavingEnabled,
        ribbonWeavingHeight: this.ribbonWeavingHeight,
        ribbonWeavingTransitionLength: this.ribbonWeavingTransitionLength,
        ribbonWeavingAtCusps: this.ribbonWeavingAtCusps,
        ribbonWeavingMeetAtCusps: this.ribbonWeavingMeetAtCusps,
        tubeRadiusScale: this.tubeRadiusScale,
        tubeRadialSegments: this.tubeRadialSegments,
        tubeEndStyle: this.tubeEndStyle,
        tubeTextureJoinOffsetDegrees: this.tubeTextureJoinOffsetDegrees,
        tubeJoinOffsetAnimationEnabled: this.tubeJoinOffsetAnimationEnabled,
        tubeJoinOffsetSpeed: this.tubeJoinOffsetSpeed,
        helixMode: this.helixMode,
        helixRadius: this.helixRadius,
        helixPitch: this.helixPitch,
        helixStrandWidth: this.helixStrandWidth,
        capStyle: this.capStyle,
        cornerNarrowingEnabled: this.cornerNarrowingEnabled,
        svgSmoothNodesEnabled: this.svgSmoothNodesEnabled,
        pathSmoothingAmount: this.pathSmoothingAmount,
        cuspSplittingEnabled: this.cuspSplittingEnabled,
        cuspFoldEnabled: this.cuspFoldEnabled,
        cuspJointEnabled: this.cuspJointEnabled,
        cuspFoldRadius: this.cuspFoldRadius,
        cuspAdaptiveEnabled: this.cuspAdaptiveEnabled,
        cuspAdaptiveFoldAngle: this.cuspAdaptiveFoldAngle,
        cuspAdaptiveSplitAngle: this.cuspAdaptiveSplitAngle,
        cuspSplitAngle: this.cuspSplitAngle,
        ...normalizeGridRepeatSettings(this),
        sphericalProjectionEnabled: this.sphericalProjectionEnabled,
        sphericalProjectionWrapDegrees: this.sphericalProjectionWrapDegrees,
        sphericalProjectionLowerLatitudeDegrees:
          this.sphericalProjectionLowerLatitudeDegrees,
        sphericalProjectionUpperLatitudeDegrees:
          this.sphericalProjectionUpperLatitudeDegrees,
sphericalProjectionVerticalWrapAuto:
          this.sphericalProjectionVerticalWrapAuto,
        sceneLightingEnabled: this.sceneLightingEnabled,
        sceneLightingIntensity: this.sceneLightingIntensity,
        sceneLightDistance: this.sceneLightDistance,
        sceneShadowPlaneDistance: this.sceneShadowPlaneDistance,
        sceneShadowOpacity: this.sceneShadowOpacity,
        sceneProjectionPreviewResolution: this.sceneProjectionPreviewResolution,
        showTextureMetadataOverlay: this.showTextureMetadataOverlay,
        screenWakeLockEnabled: this.screenWakeLockEnabled,
        viewerPanelBackgroundColor: this.viewerPanelBackgroundColor,
      };

      if (store) {
        this.toolsPanelOriginalState = snapshot;
      }

      return snapshot;
    },

    /**
     * Return the render-affecting settings without changing tools-panel
     * change tracking state.
     */
    getViewerSettingsSnapshot() {
      return this.captureToolsPanelOriginalState({ store: false });
    },

    getArtworkSettingsSnapshot() {
      return normalizeArtworkSettings(this.$state);
    },

    applyArtworkSettingsSnapshot(settings) {
      // A preset changes this scene, never localStorage or device preferences.
      this.$patch(normalizeArtworkSettings(settings));
      if (this.flowState !== "off") this.lastFlowDirection = this.flowState;
      this.roundedCaps = this.capStyle === 'rounded';
    },

    /**
     * Check if any settings in the tools panel have changed since it was opened.
     * @returns {boolean} true if any settings have changed from their original values
     */
    hasToolsPanelChanges() {
      if (!this.toolsPanelOriginalState) {
        return false;
      }

      const original = this.toolsPanelOriginalState;
      return (
        this.viewerControlMode !== original.viewerControlMode ||
        this.artworkMotionMode !== original.artworkMotionMode ||
        this.artworkTiltHorizontalDegrees !== original.artworkTiltHorizontalDegrees ||
        this.artworkTiltVerticalDegrees !== original.artworkTiltVerticalDegrees ||
        this.viewerMotionLoopCount !== original.viewerMotionLoopCount ||
        this.scrollDrivenTiltEnabled !== original.scrollDrivenTiltEnabled ||
        this.scrollDrivenLayerCycleEnabled !==
          original.scrollDrivenLayerCycleEnabled ||
        this.scrollDrivenFlowEnabled !== original.scrollDrivenFlowEnabled ||
        this.flowState !== original.flowState ||
        this.flowSpeed !== original.flowSpeed ||
        this.undulationEnabled !== original.undulationEnabled ||
        this.flowCycleAlignmentEnabled !== original.flowCycleAlignmentEnabled ||
        this.textureAnimationEnabled !== original.textureAnimationEnabled ||
        this.animatedBackgroundEnabled !== original.animatedBackgroundEnabled ||
        this.backgroundCycleDurationMode !== original.backgroundCycleDurationMode ||
        this.backgroundAnimationSyncEnabled !== original.backgroundAnimationSyncEnabled ||
        this.backgroundCycleDuration !== original.backgroundCycleDuration ||
        this.backgroundLayerTargetFps !== original.backgroundLayerTargetFps ||
        this.backgroundLayerIndex !== original.backgroundLayerIndex ||
        this.backgroundFlipVertical !== original.backgroundFlipVertical ||
        this.backgroundFlipHorizontal !== original.backgroundFlipHorizontal ||
        this.backgroundFlowEnabled !== original.backgroundFlowEnabled ||
        this.backgroundFlowReversed !== original.backgroundFlowReversed ||
        this.backgroundFlowSpeed !== original.backgroundFlowSpeed ||
        this.backgroundBlurEnabled !== original.backgroundBlurEnabled ||
        this.backgroundMode !== original.backgroundMode ||
        this.backgroundBaseColor !== original.backgroundBaseColor ||
        this.backgroundGradientInfluence !== original.backgroundGradientInfluence ||
        this.backgroundGradientFalloff !== original.backgroundGradientFalloff ||
        this.backgroundBlurAmount !== original.backgroundBlurAmount ||
        this.backgroundOverlayEnabled !== original.backgroundOverlayEnabled ||
        this.backgroundOverlayColor !== original.backgroundOverlayColor ||
        this.backgroundOverlayOpacity !== original.backgroundOverlayOpacity ||
        this.backgroundTextureEnabled !== original.backgroundTextureEnabled ||
        this.backgroundTexture !== original.backgroundTexture ||
        JSON.stringify(this.backgroundTextureSource) !== JSON.stringify(original.backgroundTextureSource) ||
        this.backgroundTextureBlendMode !== original.backgroundTextureBlendMode ||
        this.backgroundTextureBlendStrength !== original.backgroundTextureBlendStrength ||
        this.backgroundClipPlaybackMode !== original.backgroundClipPlaybackMode ||
        this.backgroundTextureGradientMapEnabled !== original.backgroundTextureGradientMapEnabled ||
        this.backgroundTextureGradientMapMix !== original.backgroundTextureGradientMapMix ||
        serializeGradientMapStops(this.backgroundTextureGradientMapStops) !== serializeGradientMapStops(original.backgroundTextureGradientMapStops) ||
        this.backgroundTextureContrast !== original.backgroundTextureContrast ||
        this.backgroundTextureSaturation !== original.backgroundTextureSaturation ||
        this.backgroundTextureVerticalAlignment !== original.backgroundTextureVerticalAlignment ||
        this.backgroundImageZoom !== original.backgroundImageZoom ||
        JSON.stringify(this.backgroundImageMotion) !== JSON.stringify(original.backgroundImageMotion) ||
        this.backgroundBaseEnabled !== original.backgroundBaseEnabled ||
        this.backgroundSphericalLayersEnabled !==
          original.backgroundSphericalLayersEnabled ||
        this.backgroundCurvature !== original.backgroundCurvature ||
        this.backgroundWaterEnabled !== original.backgroundWaterEnabled ||
        this.backgroundWaterColor !== original.backgroundWaterColor ||
        this.backgroundWaterFlow !== original.backgroundWaterFlow ||
        this.backgroundWaterScale !== original.backgroundWaterScale ||
        this.backgroundWaterSpeed !== original.backgroundWaterSpeed ||
        this.backgroundWaterStrength !== original.backgroundWaterStrength ||
        this.textureAnimationReversed !== original.textureAnimationReversed ||
        this.peakTroughTransparencyEnabled !==
          original.peakTroughTransparencyEnabled ||
        this.peakTroughBlurEnabled !== original.peakTroughBlurEnabled ||
        this.peakTroughEffectType !== original.peakTroughEffectType ||
        this.peakTroughBlurAmount !== original.peakTroughBlurAmount ||
        this.peakTroughGradientStart !== original.peakTroughGradientStart ||
        this.peakTroughGradientEnd !== original.peakTroughGradientEnd ||
        this.textureRepeatMode !== original.textureRepeatMode ||
        this.normalizeTextureOrientation !==
          original.normalizeTextureOrientation ||
        this.textureFlipVertical !== original.textureFlipVertical ||
        this.textureOverviewLayoutStrategy !==
          original.textureOverviewLayoutStrategy ||
        this.exportAspectRatioPreset !== original.exportAspectRatioPreset ||
        this.exportResolutionPreset !== original.exportResolutionPreset ||
        this.exportCustomWidth !== original.exportCustomWidth ||
        this.exportCustomHeight !== original.exportCustomHeight ||
        this.exportLogoOverlayEnabled !== original.exportLogoOverlayEnabled ||
        this.exportLogoOverlayCorner !== original.exportLogoOverlayCorner ||
        this.preferredTextureMaxResolution !==
          original.preferredTextureMaxResolution ||
        this.renderFilterMode !== original.renderFilterMode ||
        this.transparentShadowsEnabled !== original.transparentShadowsEnabled ||
        this.overlapOnlyTransparencyEnabled !==
          original.overlapOnlyTransparencyEnabled ||
        this.transparencyMethod !== original.transparencyMethod ||
        this.transparencyMode !== original.transparencyMode ||
        this.transparencyReferenceColor !== original.transparencyReferenceColor ||
        this.transparentShadowsThresholdMin !==
          original.transparentShadowsThresholdMin ||
        this.transparentShadowsThresholdMax !==
          original.transparentShadowsThresholdMax ||
        this.edgeDriftEnabled !== original.edgeDriftEnabled ||
        this.edgeNoiseTransparencyMax !== original.edgeNoiseTransparencyMax ||
        this.edgeNoisePatternLength !== original.edgeNoisePatternLength ||
        this.edgeNoiseMirrored !== original.edgeNoiseMirrored ||
        this.filmstripStyleEnabled !== original.filmstripStyleEnabled ||
        this.filmstripMotionEnabled !== original.filmstripMotionEnabled ||
        this.filmstripMotionSpeed !== original.filmstripMotionSpeed ||
        this.filmstripGapLength !== original.filmstripGapLength ||
        this.filmstripHoleLength !== original.filmstripHoleLength ||
        this.filmstripAperture !== original.filmstripAperture ||
        this.filmstripHoleRoundedness !== original.filmstripHoleRoundedness ||
        serializeGradientMapStops(this.gradientMapStops) !==
          serializeGradientMapStops(original.gradientMapStops) ||
        this.gradientMapMix !== original.gradientMapMix ||
        this.artworkBlendMode !== original.artworkBlendMode ||
        this.artworkBlendStrength !== original.artworkBlendStrength ||
        this.contrast !== original.contrast ||
        this.saturation !== original.saturation ||
        this.ribbonWidthScale !== original.ribbonWidthScale ||
        this.ribbonPathAlignmentMode !== original.ribbonPathAlignmentMode ||
        this.surfaceMode !== original.surfaceMode ||
        this.faceOnRibbonEnabled !== original.faceOnRibbonEnabled ||
        this.adaptiveCornerTwistEnabled !== original.adaptiveCornerTwistEnabled ||
        this.adaptiveCornerTwistStrength !== original.adaptiveCornerTwistStrength ||
        this.adaptiveCornerTwistThreshold !== original.adaptiveCornerTwistThreshold ||
        this.adaptiveCornerTwistTransitionLength !== original.adaptiveCornerTwistTransitionLength ||
        this.adaptiveCornerTwistAtCusps !== original.adaptiveCornerTwistAtCusps ||
        this.ribbonWeavingEnabled !== original.ribbonWeavingEnabled ||
        this.ribbonWeavingHeight !== original.ribbonWeavingHeight ||
        this.ribbonWeavingTransitionLength !== original.ribbonWeavingTransitionLength ||
        this.ribbonWeavingAtCusps !== original.ribbonWeavingAtCusps ||
        this.ribbonWeavingMeetAtCusps !== original.ribbonWeavingMeetAtCusps ||
        this.tubeRadiusScale !== original.tubeRadiusScale ||
        this.tubeRadialSegments !== original.tubeRadialSegments ||
        this.tubeEndStyle !== original.tubeEndStyle ||
        this.tubeTextureJoinOffsetDegrees !==
          original.tubeTextureJoinOffsetDegrees ||
        this.tubeJoinOffsetAnimationEnabled !== original.tubeJoinOffsetAnimationEnabled ||
        this.tubeJoinOffsetSpeed !== original.tubeJoinOffsetSpeed ||
        this.helixMode !== original.helixMode ||
        this.helixRadius !== original.helixRadius ||
        this.helixPitch !== original.helixPitch ||
        this.helixStrandWidth !== original.helixStrandWidth ||
        this.capStyle !== original.capStyle ||
        this.cornerNarrowingEnabled !== original.cornerNarrowingEnabled ||
        this.svgSmoothNodesEnabled !== original.svgSmoothNodesEnabled ||
        this.pathSmoothingAmount !== original.pathSmoothingAmount ||
        this.cuspSplittingEnabled !== original.cuspSplittingEnabled ||
        this.cuspFoldEnabled !== original.cuspFoldEnabled ||
        this.cuspJointEnabled !== original.cuspJointEnabled ||
        this.cuspFoldRadius !== original.cuspFoldRadius ||
        this.cuspAdaptiveEnabled !== original.cuspAdaptiveEnabled ||
        this.cuspAdaptiveFoldAngle !== original.cuspAdaptiveFoldAngle ||
        this.cuspAdaptiveSplitAngle !== original.cuspAdaptiveSplitAngle ||
        this.cuspSplitAngle !== original.cuspSplitAngle ||
        this.gridRepeatEnabled !== original.gridRepeatEnabled ||
        this.gridRepeatColumns !== original.gridRepeatColumns ||
        this.gridRepeatRows !== original.gridRepeatRows ||
        this.gridRepeatColumnSpacing !== original.gridRepeatColumnSpacing ||
        this.gridRepeatRowSpacing !== original.gridRepeatRowSpacing ||
        this.gridRepeatCheckerboard !== original.gridRepeatCheckerboard ||
        this.sphericalProjectionEnabled !==
          original.sphericalProjectionEnabled ||
        this.sphericalProjectionWrapDegrees !==
          original.sphericalProjectionWrapDegrees ||
        this.sphericalProjectionLowerLatitudeDegrees !==
          original.sphericalProjectionLowerLatitudeDegrees ||
        this.sphericalProjectionUpperLatitudeDegrees !==
          original.sphericalProjectionUpperLatitudeDegrees ||
this.sphericalProjectionVerticalWrapAuto !==
          original.sphericalProjectionVerticalWrapAuto ||
        this.sceneLightingEnabled !== original.sceneLightingEnabled ||
        this.sceneLightingIntensity !== original.sceneLightingIntensity ||
        this.sceneLightDistance !== original.sceneLightDistance ||
        this.sceneShadowPlaneDistance !==
          original.sceneShadowPlaneDistance ||
        this.sceneShadowOpacity !== original.sceneShadowOpacity ||
        this.sceneProjectionPreviewResolution !== original.sceneProjectionPreviewResolution ||
        this.showTextureMetadataOverlay !==
          original.showTextureMetadataOverlay ||
        this.screenWakeLockEnabled !== original.screenWakeLockEnabled ||
        this.viewerPanelBackgroundColor !== original.viewerPanelBackgroundColor
      );
    },

    showEmojiPicker() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.emoji);
    },

    hideEmojiPicker() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.emoji);
    },

    showLogoPicker() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.logo);
    },

    hideLogoPicker() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.logo);
    },

    showContourPanel() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.contour);
    },

    hideContourPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.contour);
    },

    showSineWavePanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.mobius);
      hideViewerFlag(this, VIEWER_PANEL_KEYS.clock);
      showViewerFlag(this, VIEWER_PANEL_KEYS.sineWave);
    },

    hideSineWavePanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.sineWave);
    },

    showClockPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.mobius);
      hideViewerFlag(this, VIEWER_PANEL_KEYS.sineWave);
      showViewerFlag(this, VIEWER_PANEL_KEYS.clock);
    },

    hideClockPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.clock);
    },

    showMobiusPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.sineWave);
      hideViewerFlag(this, VIEWER_PANEL_KEYS.clock);
      showViewerFlag(this, VIEWER_PANEL_KEYS.mobius);
    },

    hideMobiusPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.mobius);
    },

    showAboutPanel() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.about);
    },

    hideAboutPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.about);
    },

    showHowItWorksPanel() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.howItWorks);
    },

    hideHowItWorksPanel() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.howItWorks);
    },

    showTextureCreator() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.textureCreator);
    },

    hideTextureCreator() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.textureCreator);
    },

    toggleTextureCreator() {
      toggleViewerFlag(this, VIEWER_PANEL_KEYS.textureCreator);
    },

    // Compatibility aliases for integrations that still call the legacy API.
    showSlyce() {
      return this.showTextureCreator();
    },

    hideSlyce() {
      return this.hideTextureCreator();
    },

    toggleSlyce() {
      return this.toggleTextureCreator();
    },

    showRealtimeSampler() {
      showViewerFlag(this, VIEWER_PANEL_KEYS.realtimeSampler);
    },

    hideRealtimeSampler() {
      hideViewerFlag(this, VIEWER_PANEL_KEYS.realtimeSampler);
    },

    setThumbnailUrl(url) {
      this.thumbnailUrl = url;
    },

    setCurrentTextureMetadata({ id = null, name = "", description = "" } = {}) {
      this.currentTextureId = id;
      this.currentTextureName = typeof name === "string" ? name : "";
      this.currentTextureDescription =
        typeof description === "string" ? description : "";
    },

    clearCurrentTextureMetadata() {
      this.currentTextureId = null;
      this.currentTextureName = "";
      this.currentTextureDescription = "";
    },

    setTextureRepeatMode(mode) {
      this.textureRepeatMode = mode === "mirrorTile" ? "mirrorTile" : "wrap";
    },

    setNormalizeTextureOrientation(enabled) {
      const nextValue = !!enabled;
      this.normalizeTextureOrientation = nextValue;
      writeViewerPreferences({ normalizeTextureOrientation: nextValue });
    },

    setTextureFlipVertical(enabled) {
      const nextValue = !!enabled;
      this.textureFlipVertical = nextValue;
      writeViewerPreferences({
        textureFlipVertical: nextValue,
        textureOverviewFlipVertical: nextValue,
      });
    },

    setTextureOverviewLayoutStrategy(strategy) {
      const nextStrategy = normalizeTextureOverviewLayoutStrategy(strategy);
      this.textureOverviewLayoutStrategy = nextStrategy;
      writeViewerPreferences({ textureOverviewLayoutStrategy: nextStrategy });
      return nextStrategy;
    },

    setExportDimensionSettings(settings = {}) {
      const normalized = normalizeExportDimensionSettings({
        aspectRatioPreset: this.exportAspectRatioPreset,
        resolutionPreset: this.exportResolutionPreset,
        customWidth: this.exportCustomWidth,
        customHeight: this.exportCustomHeight,
        ...settings,
      });

      this.exportAspectRatioPreset = normalized.aspectRatioPreset;
      this.exportResolutionPreset = normalized.resolutionPreset;
      this.exportCustomWidth = normalized.customWidth;
      this.exportCustomHeight = normalized.customHeight;

      writeViewerPreferences({
        exportAspectRatioPreset: normalized.aspectRatioPreset,
        exportResolutionPreset: normalized.resolutionPreset,
        exportCustomWidth: normalized.customWidth,
        exportCustomHeight: normalized.customHeight,
      });

      return normalized;
    },

    setExportAspectRatioPreset(aspectRatioPreset) {
      return this.setExportDimensionSettings({ aspectRatioPreset });
    },

    setExportResolutionPreset(resolutionPreset) {
      return this.setExportDimensionSettings({ resolutionPreset });
    },

    setExportCustomWidth(customWidth) {
      return this.setExportDimensionSettings({ customWidth });
    },

    setExportCustomHeight(customHeight) {
      return this.setExportDimensionSettings({ customHeight });
    },

    setExportLogoOverlayEnabled(enabled) {
      const nextValue = !!enabled;
      this.exportLogoOverlayEnabled = nextValue;
      writeViewerPreferences({ exportLogoOverlayEnabled: nextValue });
    },

    setExportLogoOverlayCorner(corner) {
      const nextCorner = normalizeExportLogoCorner(
        corner,
        EXPORT_LOGO_DEFAULT_CORNER,
      );
      this.exportLogoOverlayCorner = nextCorner;
      writeViewerPreferences({ exportLogoOverlayCorner: nextCorner });
      return nextCorner;
    },

    setUndulationEnabled(enabled) {
      const nextValue = !!enabled;
      this.undulationEnabled = nextValue;
      writeViewerPreferences({ undulationEnabled: nextValue });
    },

    setPreferredTextureMaxResolution(resolution) {
      const nextResolution = normalizePreferredTextureMaxResolution(resolution);
      this.preferredTextureMaxResolution = nextResolution;
      writeViewerPreferences({ preferredTextureMaxResolution: nextResolution });
    },

    setRenderFilterMode(mode) {
      const nextMode = normalizeViewerFilterMode(mode);
      this.renderFilterMode = nextMode;
      writeViewerPreferences({ renderFilterMode: nextMode });
    },

    setTransparentShadowsEnabled(enabled) {
      const nextValue = !!enabled;
      this.transparentShadowsEnabled = nextValue;
      writeViewerPreferences({ transparentShadowsEnabled: nextValue });
    },

    setOverlapOnlyTransparencyEnabled(enabled) {
      const nextValue = !!enabled;
      this.overlapOnlyTransparencyEnabled = nextValue;
      writeViewerPreferences({ overlapOnlyTransparencyEnabled: nextValue });
    },

    setOverlapMaskDebugEnabled(enabled) {
      this.overlapMaskDebugEnabled = !!enabled;
    },

    setTransparencyMethod(method) {
      const nextMethod = normalizeTransparencyMethod(method);
      this.transparencyMethod = nextMethod;
      writeViewerPreferences({ transparencyMethod: nextMethod });
    },

    setTransparencyMode(mode) {
      const nextMode = normalizeTransparencyMode(mode);
      this.transparencyMode = nextMode;
      writeViewerPreferences({ transparencyMode: nextMode });
    },

    setTransparencyReferenceColor(color) {
      const nextColor = normalizeTransparencyReferenceColor(color);
      this.transparencyReferenceColor = nextColor;
      writeViewerPreferences({ transparencyReferenceColor: nextColor });
      return nextColor;
    },

    setTransparentShadowsThresholdRange(range) {
      const [minValue, maxValue] = Array.isArray(range) ? range : [];
      const normalized = normalizeTransparentShadowsThresholdRange(
        minValue,
        maxValue,
      );

      this.transparentShadowsThresholdMin = normalized.min;
      this.transparentShadowsThresholdMax = normalized.max;
      writeViewerPreferences({
        transparentShadowsThresholdMin: normalized.min,
        transparentShadowsThresholdMax: normalized.max,
      });

      return normalized;
    },

    setEdgeNoiseTransparencyMax(value) {
      const nextValue = normalizeEdgeNoiseTransparencyMax(value);
      this.edgeNoiseTransparencyMax = nextValue;
      writeViewerPreferences({ edgeNoiseTransparencyMax: nextValue });
      return nextValue;
    },

    setEdgeDriftEnabled(enabled) {
      const nextValue = !!enabled;
      this.edgeDriftEnabled = nextValue;
      writeViewerPreferences({ edgeDriftEnabled: nextValue });
      return nextValue;
    },

    setEdgeNoisePatternLength(value) {
      const nextValue = normalizeEdgeNoisePatternLength(value);
      this.edgeNoisePatternLength = nextValue;
      writeViewerPreferences({ edgeNoisePatternLength: nextValue });
      return nextValue;
    },

    setEdgeNoiseMirrored(enabled) {
      const nextValue = !!enabled;
      this.edgeNoiseMirrored = nextValue;
      writeViewerPreferences({ edgeNoiseMirrored: nextValue });
      return nextValue;
    },

    setFilmstripStyleEnabled(enabled) {
      const nextValue = !!enabled;
      this.filmstripStyleEnabled = nextValue;
      writeViewerPreferences({ filmstripStyleEnabled: nextValue });
      return nextValue;
    },

    setFilmstripMotionEnabled(enabled) {
      const nextValue = !!enabled;
      this.filmstripMotionEnabled = nextValue;
      writeViewerPreferences({ filmstripMotionEnabled: nextValue });
      return nextValue;
    },

    setFilmstripMotionSpeed(value) {
      const nextValue = normalizeFilmstripMotionSpeed(value);
      this.filmstripMotionSpeed = nextValue;
      writeViewerPreferences({ filmstripMotionSpeed: nextValue });
      return nextValue;
    },

    setFilmstripGapLength(value) {
      const nextValue = normalizeFilmstripGapLength(value);
      this.filmstripGapLength = nextValue;
      writeViewerPreferences({ filmstripGapLength: nextValue });
      return nextValue;
    },

    setFilmstripHoleLength(value) {
      const nextValue = normalizeFilmstripHoleLength(value);
      this.filmstripHoleLength = nextValue;
      writeViewerPreferences({ filmstripHoleLength: nextValue });
      return nextValue;
    },

    setFilmstripAperture(value) {
      const nextValue = normalizeFilmstripAperture(value);
      this.filmstripAperture = nextValue;
      writeViewerPreferences({ filmstripAperture: nextValue });
      return nextValue;
    },

    setFilmstripHoleRoundedness(value) {
      const nextValue = normalizeFilmstripHoleRoundedness(value);
      this.filmstripHoleRoundedness = nextValue;
      writeViewerPreferences({ filmstripHoleRoundedness: nextValue });
      return nextValue;
    },

    // Backward-compatible aliases for older callsites/preferences migration.
    setFilmstripHoleSpacing(value) {
      return this.setFilmstripGapLength(value);
    },

    setFilmstripHoleSize(value) {
      return this.setFilmstripAperture(value);
    },

    setDuotoneColor(color) {
      const nextColor = normalizeDuotoneColor(color);
      this.gradientMapStops = createLegacyDuotoneStops(nextColor);
      writeViewerPreferences({
        duotoneColor: nextColor,
        gradientMapStops: this.gradientMapStops,
      });
    },

    setGradientMapMix(value) {
      this.gradientMapMix = normalizeGradientMapMix(value);
      writeViewerPreferences({ gradientMapMix: this.gradientMapMix });
    },

    setGradientMapStops(stops, { persist = true } = {}) {
      const normalized = normalizeGradientMapStops(
        stops,
        this.gradientMapStops,
      );
      this.gradientMapStops = normalized;
      if (persist) {
        writeViewerPreferences({ gradientMapStops: normalized });
      }
      return normalized;
    },

    setArtworkBlendStrength(value) {
      this.artworkBlendStrength = normalizeBlendStrength(value);
      writeViewerPreferences({ artworkBlendStrength: this.artworkBlendStrength });
    },

    setArtworkBlendMode(value) {
      this.artworkBlendMode = normalizeBlendMode(value);
      writeViewerPreferences({ artworkBlendMode: this.artworkBlendMode });
    },

    setContrast(value) {
      const nextValue = normalizeContrast(value);
      this.contrast = nextValue;
      writeViewerPreferences({ contrast: nextValue });
    },

    setSaturation(value) {
      const nextValue = normalizeSaturation(value);
      this.saturation = nextValue;
      writeViewerPreferences({ saturation: nextValue });
    },

    setShowPlaybackControls(enabled) {
      this.showPlaybackControls = !!enabled;
      writeViewerPreferences({ showPlaybackControls: this.showPlaybackControls });
    },

    setShowTextureMetadataOverlay(enabled) {
      const nextValue = !!enabled;
      this.showTextureMetadataOverlay = nextValue;
      writeViewerPreferences({ showTextureMetadataOverlay: nextValue });
    },

    setActiveTextures(ids) {
      this.activeTextureIds = ids;
      this.multiTextureActive = ids.length > 1;
    },

    clearActiveTextures() {
      this.activeTextureIds = [];
      this.multiTextureActive = false;
    },

    setStrokeCount(count) {
      this.strokeCount = count;
    },

    setWalkPointCount(count) {
      this.walkPointCount = count;
    },

    setCountdownSeconds(seconds) {
      this.countdownSeconds = seconds;
    },

    setCountdownProgress(progress, inFinal = false) {
      this.countdownProgress = progress;
      this.inFinalCountdown = inFinal;
    },

    setThreeContext(context) {
      this.threeContext = context;
    },

    setRenderAntialiasEnabled(enabled) {
      const nextValue = !!enabled;
      this.renderAntialiasEnabled = nextValue;
      writeViewerPreferences({ renderAntialiasEnabled: nextValue });
    },

    setRendererType(rendererType) {
      const nextType = rendererType === "webgpu" ? "webgpu" : "webgl";
      this.rendererType = nextType;
      writeViewerPreferences({ rendererType: nextType });
      return nextType;
    },

    setRenderPixelRatio(value) {
      const nextValue = normalizeRenderPixelRatio(value);
      this.renderPixelRatio = nextValue;
      writeViewerPreferences({ renderPixelRatio: nextValue });
      return nextValue;
    },

    setSceneLightingEnabled(enabled) {
      const nextValue = !!enabled;
      this.sceneLightingEnabled = nextValue;
      writeViewerPreferences({ sceneLightingEnabled: nextValue });
    },

    setSceneLightingIntensity(value) {
      const nextValue = normalizeSceneLightingIntensity(value);
      this.sceneLightingIntensity = nextValue;
      writeViewerPreferences({ sceneLightingIntensity: nextValue });
      return nextValue;
    },

    setSceneLightDistance(value) {
      const nextValue = normalizeSceneLightDistance(value);
      this.sceneLightDistance = nextValue;
      writeViewerPreferences({ sceneLightDistance: nextValue });
      return nextValue;
    },

    setSceneShadowPlaneDistance(value) {
      const nextValue = normalizeSceneShadowPlaneDistance(value);
      this.sceneShadowPlaneDistance = nextValue;
      writeViewerPreferences({ sceneShadowPlaneDistance: nextValue });
      return nextValue;
    },

    setSceneColoredShadowsEnabled(enabled) {
      const nextValue = !!enabled;
      this.sceneColoredShadowsEnabled = nextValue;
      writeViewerPreferences({ sceneColoredShadowsEnabled: nextValue });
    },

    setSceneShadowOpacity(value) {
      const nextValue = normalizeSceneShadowOpacity(value);
      this.sceneShadowOpacity = nextValue;
      writeViewerPreferences({ sceneShadowOpacity: nextValue });
      return nextValue;
    },

    setSceneProjectionPreviewResolution(value) {
      const nextValue = normalizeSceneProjectionPreviewResolution(value);
      this.sceneProjectionPreviewResolution = nextValue;
      writeViewerPreferences({ sceneProjectionPreviewResolution: nextValue });
      return nextValue;
    },

    /**
     * Register the ThreeCanvas reinitialize callback.
     * This persists across teardown since it's stored on the store, not threeContext.
     */
    setReinitCallback(callback) {
      this.reinitCallback = callback;
    },

    /**
     * Suspend the viewer to free GPU/CPU resources for texture processing.
     * @param {boolean} releaseResources — if true, fully dispose renderer + textures (interventions 5+6)
     */
    suspendViewer(releaseResources = false) {
      if (this.isSuspended) return;
      this.isSuspended = true;

      if (releaseResources && this.threeContext?.teardownViewer) {
        this.threeContext.teardownViewer();
        this.resourcesReleased = true;
        console.log(
          "[ViewerStore] Viewer suspended with full GPU resource release",
        );
      } else {
        if (this.threeContext?.pauseRenderLoop) {
          this.threeContext.pauseRenderLoop();
        }
        console.log("[ViewerStore] Viewer suspended (render loop paused)");
      }
    },

    /**
     * Resume the viewer after texture processing completes.
     * If resources were released, performs full reinitialization.
     */
    async resumeViewer() {
      if (!this.isSuspended) return;
      this.isSuspended = false;

      if (this.resourcesReleased) {
        this.resourcesReleased = false;
        if (this.reinitCallback) {
          this.isReinitializing = true;
          console.log("[ViewerStore] Reinitializing viewer...");
          try {
            await this.reinitCallback();
          } catch (e) {
            console.error("[ViewerStore] Reinitialization failed:", e);
          } finally {
            this.isReinitializing = false;
          }
        }
        console.log("[ViewerStore] Viewer resumed after full reinit");
      } else {
        if (this.threeContext?.resumeRenderLoop) {
          this.threeContext.resumeRenderLoop();
        }
        console.log("[ViewerStore] Viewer resumed");
      }
    },

    setFullscreen(enabled) {
      this.isFullscreen = enabled;
    },

    setHelixMode(enabled) {
      this.helixMode = enabled;
    },

    setHelixOption(key, value) {
      if (
        key in this &&
        ["helixRadius", "helixPitch", "helixStrandWidth"].includes(key)
      ) {
        this[key] = value;
      }
    },

    setRibbonWidthScale(scale) {
      const nextScale = normalizeRibbonWidthScale(scale);
      this.ribbonWidthScale = nextScale;
      writeViewerPreferences({ ribbonWidthScale: nextScale });
    },

    setRibbonPathAlignmentMode(mode) {
      const nextMode = normalizeRibbonPathAlignmentMode(mode);
      this.ribbonPathAlignmentMode = nextMode;
      writeViewerPreferences({ ribbonPathAlignmentMode: nextMode });
    },

    setSurfaceMode(mode) {
      const nextMode = normalizeSurfaceMode(mode);
      this.surfaceMode = nextMode;
      writeViewerPreferences({ surfaceMode: nextMode });
    },

    setTubeRadiusScale(value) {
      const nextValue = normalizeTubeRadiusScale(value);
      this.tubeRadiusScale = nextValue;
      writeViewerPreferences({ tubeRadiusScale: nextValue });
    },

    setTubeRadialSegments(value) {
      const nextValue = normalizeTubeRadialSegments(value);
      this.tubeRadialSegments = nextValue;
      writeViewerPreferences({ tubeRadialSegments: nextValue });
    },

    setTubeEndStyle(value) {
      const tubeEndStyle = normalizeTubeEndStyle(value);
      this.tubeEndStyle = tubeEndStyle;
      writeViewerPreferences({ tubeEndStyle });
    },

    setTubeTextureJoinOffsetDegrees(value) {
      const nextValue = normalizeTubeTextureJoinOffsetDegrees(value);
      this.tubeTextureJoinOffsetDegrees = nextValue;
      writeViewerPreferences({ tubeTextureJoinOffsetDegrees: nextValue });
    },

    setTubeJoinOffsetAnimationEnabled(enabled) {
      this.tubeJoinOffsetAnimationEnabled = normalizeViewerBooleanPreference(enabled);
      writeViewerPreferences({ tubeJoinOffsetAnimationEnabled: this.tubeJoinOffsetAnimationEnabled });
    },

    setTubeJoinOffsetSpeed(value) {
      this.tubeJoinOffsetSpeed = normalizeTubeJoinOffsetSpeed(value);
      writeViewerPreferences({ tubeJoinOffsetSpeed: this.tubeJoinOffsetSpeed });
    },

    setCapStyle(style) {
      const nextStyle = normalizeCapStyle(style, this.roundedCaps);
      this.capStyle = nextStyle;
      this.roundedCaps = nextStyle === CAP_STYLE_ROUNDED;
    },

    setRoundedCaps(enabled) {
      this.setCapStyle(enabled ? CAP_STYLE_ROUNDED : "square");
    },

    setCornerNarrowingEnabled(enabled) {
      this.cornerNarrowingEnabled = !!enabled;
    },

    setGridRepeatEnabled(enabled) {
      this.gridRepeatEnabled = !!enabled;
      this.gridRepeatError = '';
    },

    setGridRepeatCount(axis, value) {
      if (!['gridRepeatRows', 'gridRepeatColumns'].includes(axis)) return;
      this[axis] = normalizeGridRepeatCount(value);
      this.gridRepeatError = '';
    },

    setGridRepeatCheckerboard(enabled) {
      this.gridRepeatCheckerboard = !!enabled;
      this.gridRepeatError = '';
    },

    setGridRepeatSpacing(axis, value) {
      if (!['gridRepeatRowSpacing', 'gridRepeatColumnSpacing'].includes(axis)) return;
      this[axis] = normalizeGridRepeatSpacing(value);
      this.gridRepeatError = '';
    },

    updateSphericalProjectionArtworkAspectRatio(aspectRatio) {
      const parsed = Number(aspectRatio);
      this.sphericalProjectionArtworkAspectRatio = Number.isFinite(parsed) && parsed >= 0 ? Math.min(1000, parsed) : 1;
      if (this.sphericalProjectionVerticalWrapAuto) {
        const bounds = deriveSphericalProjectionLatitudeBounds(this.sphericalProjectionWrapDegrees, this.sphericalProjectionArtworkAspectRatio);
        this.sphericalProjectionLowerLatitudeDegrees = bounds.lower;
        this.sphericalProjectionUpperLatitudeDegrees = bounds.upper;
      }
    },

    setSphericalProjectionEnabled(enabled) {
      const nextValue = !!enabled;
      this.sphericalProjectionEnabled = nextValue;
      writeViewerPreferences({ sphericalProjectionEnabled: nextValue });
    },

    setSphericalProjectionWrapDegrees(value) {
      const nextValue = normalizeSphericalProjectionWrapDegrees(value);
      this.sphericalProjectionWrapDegrees = nextValue;

      if (this.sphericalProjectionVerticalWrapAuto) {
        const bounds = deriveSphericalProjectionLatitudeBounds(
          nextValue,
          this.sphericalProjectionArtworkAspectRatio,
        );
        this.sphericalProjectionLowerLatitudeDegrees = bounds.lower;
        this.sphericalProjectionUpperLatitudeDegrees = bounds.upper;
      }

      writeViewerPreferences({ sphericalProjectionWrapDegrees: nextValue });
    },

    setSphericalProjectionLatitudeBounds(range) {
      const [lowerValue, upperValue] = Array.isArray(range) ? range : [];
      const bounds = normalizeSphericalProjectionLatitudeBounds(
        lowerValue,
        upperValue,
        {
          lower: this.sphericalProjectionLowerLatitudeDegrees,
          upper: this.sphericalProjectionUpperLatitudeDegrees,
        },
      );

      this.sphericalProjectionLowerLatitudeDegrees = bounds.lower;
      this.sphericalProjectionUpperLatitudeDegrees = bounds.upper;
      this.sphericalProjectionVerticalWrapAuto = false;
    },

    resetSphericalProjectionVerticalWrapForArtwork(aspectRatio) {
      const parsed = Number(aspectRatio);
      this.sphericalProjectionArtworkAspectRatio =
        Number.isFinite(parsed) && parsed >= 0 ? parsed : 1;
      this.sphericalProjectionVerticalWrapAuto = true;
      const bounds = deriveSphericalProjectionLatitudeBounds(
        this.sphericalProjectionWrapDegrees,
        this.sphericalProjectionArtworkAspectRatio,
      );
      this.sphericalProjectionLowerLatitudeDegrees = bounds.lower;
      this.sphericalProjectionUpperLatitudeDegrees = bounds.upper;
    },
  },

  getters: {
    hasActiveStrokes: (state) => state.strokeCount > 0,
    hasActiveWalkPath: (state) => state.walkPointCount > 1,
    flowEnabled: (state) => state.flowState !== "off",
    helixEnabled: (state) => state.helixMode,
    isTubeJoinOffsetAnimating: (state) => state.surfaceMode === 'tube'
      && state.proceduralPathMode !== 'mobius' && state.tubeJoinOffsetAnimationEnabled,
    headTrackingSelected: (state) => state.viewerControlMode === "headTracking",
    headTrackingMessage: (state) =>
      state.headTrackingErrorMessage || state.headTrackingStatusMessage,
    helixOptions: (state) => ({
      helixMode: state.helixMode,
      helixRadius: state.helixRadius,
      helixPitch: state.helixPitch,
      helixStrandWidth: state.helixStrandWidth,
      ribbonWidthScale: state.ribbonWidthScale,
      ribbonPathAlignmentMode: normalizeRibbonPathAlignmentMode(
        state.ribbonPathAlignmentMode,
      ),
      surfaceMode: normalizeSurfaceMode(state.surfaceMode),
      faceOnRibbonEnabled: state.faceOnRibbonEnabled,
      adaptiveCornerTwistEnabled: state.adaptiveCornerTwistEnabled,
      adaptiveCornerTwistStrength: state.adaptiveCornerTwistStrength,
      adaptiveCornerTwistThreshold: state.adaptiveCornerTwistThreshold,
      adaptiveCornerTwistTransitionLength: state.adaptiveCornerTwistTransitionLength,
      adaptiveCornerTwistAtCusps: state.adaptiveCornerTwistAtCusps,
      ribbonWeavingEnabled: state.ribbonWeavingEnabled,
      ribbonWeavingHeight: state.ribbonWeavingHeight,
      ribbonWeavingTransitionLength: state.ribbonWeavingTransitionLength,
      ribbonWeavingAtCusps: state.ribbonWeavingAtCusps,
      ribbonWeavingMeetAtCusps: state.ribbonWeavingMeetAtCusps,
      tubeRadiusScale: normalizeTubeRadiusScale(state.tubeRadiusScale),
      tubeRadialSegments: normalizeTubeRadialSegments(state.tubeRadialSegments),
      tubeEndStyle: state.surfaceMode === 'tube' ? state.tubeEndStyle : ARTWORK_DEFAULTS.tubeEndStyle,
      tubeTextureJoinOffsetDegrees: normalizeTubeTextureJoinOffsetDegrees(
        state.tubeTextureJoinOffsetDegrees,
      ),
      undulationEnabled: state.undulationEnabled,
      capStyle: normalizeCapStyle(state.capStyle, state.roundedCaps),
      roundedCaps:
        normalizeCapStyle(state.capStyle, state.roundedCaps) ===
        CAP_STYLE_ROUNDED,
      cornerNarrowingEnabled: state.cornerNarrowingEnabled,
      svgSmoothNodesEnabled: state.svgSmoothNodesEnabled,
      pathSmoothingAmount: state.pathSmoothingAmount,
      cuspSplittingEnabled: state.cuspSplittingEnabled,
      cuspFoldEnabled: state.cuspFoldEnabled,
      cuspJointEnabled: state.cuspJointEnabled,
      cuspFoldRadius: state.cuspFoldRadius,
      cuspAdaptiveEnabled: state.cuspAdaptiveEnabled,
      cuspAdaptiveFoldAngle: state.cuspAdaptiveFoldAngle,
      cuspAdaptiveSplitAngle: state.cuspAdaptiveSplitAngle,
      cuspSplitAngle: state.cuspSplitAngle,
      // Dormant settings do not trigger geometry changes, and procedural
      // sources use their own build path. Preserve the stored recipe for later.
      ...(!state.proceduralPathMode && state.gridRepeatEnabled
        ? normalizeGridRepeatSettings(state) : GRID_REPEAT_DEFAULTS),
      sphericalProjectionEnabled: state.sphericalProjectionEnabled,
      sphericalProjectionWrapDegrees:
        state.sphericalProjectionWrapDegrees || DEFAULT_SPHERICAL_WRAP_DEGREES,
      sphericalProjectionLowerLatitudeDegrees:
        state.sphericalProjectionVerticalWrapAuto ? null : state.sphericalProjectionLowerLatitudeDegrees,
      sphericalProjectionUpperLatitudeDegrees:
        state.sphericalProjectionVerticalWrapAuto ? null : state.sphericalProjectionUpperLatitudeDegrees,
      sphericalProjectionVerticalWrapAuto: state.sphericalProjectionVerticalWrapAuto,
    }),
    toolsPanelHasChanges: (state) => state.hasToolsPanelChanges(),
  },
});
