import * as THREE from "three";
import { CatmullRomCurve3 } from "three";
import { normalizeTubeEndStyle } from "../../../../../packages/shared-types/src/tubeEndStyle.js";
import {
  CAP_STYLE_POINTED,
  DEFAULT_CAP_STYLE,
  CAP_STYLE_ROUNDED,
  CAP_STYLE_SQUARE,
  CAP_STYLE_SWALLOWTAIL,
  normalizeCapStyle,
} from "./capStyle.js";
import { reprojectPointToSphere } from "./sphericalProjection.js";
import { sampleRibbonWeave } from "./ribbonWeaving.js";
import { FOLD_ACROSS_SEGMENTS, FOLD_LONGITUDINAL_SAMPLES, sampleFoldFrame, setFoldedRibbonVertex } from "./ribbonFoldGeometry.js";
import { createJointTileGeometry } from "./ribbonJointGeometry.js";
import {
  buildRibbonTileIntervals,
  summarizeRibbonTileIntervals,
} from "./ribbonTileLayout.js";

const CURVATURE_LOOKAHEAD_SAMPLES = 4;
const CURVATURE_SMOOTHING_RADIUS = 4;
const CURVATURE_NARROWING_START_ANGLE = 0.2;
const CURVATURE_NARROWING_FULL_ANGLE = 0.95;
const CURVATURE_NARROWING_MIN_WIDTH = 0.45;
// The width of the curvature-ratio interval from first twist to perpendicular.
const CORNER_TWIST_RATIO_RANGE = 1.15;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const WORLD_RIGHT = new THREE.Vector3(1, 0, 0);
const MIN_TUBE_RADIAL_SEGMENTS = 4;
const MAX_TUBE_RADIAL_SEGMENTS = 24;
const TUBE_CAP_PROFILE_SEGMENTS = 8;

export function normalizeTubeRadialSegments(value) {
  const parsed = Math.round(Number(value));
  const clamped = Number.isFinite(parsed)
    ? Math.max(
        MIN_TUBE_RADIAL_SEGMENTS,
        Math.min(MAX_TUBE_RADIAL_SEGMENTS, parsed),
      )
    : 8;

  return clamped % 2 === 0
    ? clamped
    : Math.min(MAX_TUBE_RADIAL_SEGMENTS, clamped + 1);
}

export function getMirroredTubeTextureV(radialIndex, radialSegments) {
  const safeSegments = normalizeTubeRadialSegments(radialSegments);
  const circumferenceT = Math.max(
    0,
    Math.min(1, Number(radialIndex) / safeSegments),
  );
  return circumferenceT <= 0.5 ? circumferenceT * 2 : 2 - circumferenceT * 2;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0, edge1, value) {
  if (edge1 <= edge0) {
    return value >= edge1 ? 1 : 0;
  }

  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function getTubeRingSamples(pointsPerSegment, startT, endT, capFraction, hemisphere) {
  const samples = Array.from({ length: pointsPerSegment + 1 }, (_, i) => i / pointsPerSegment);
  if (!capFraction) return samples;

  // Retain the body samples and add rings where a short cap would otherwise
  // fall between them. Sample the hemisphere by angle to resolve its tip.
  for (let i = 0; i < TUBE_CAP_PROFILE_SEGMENTS; i++) {
    const progress = i / TUBE_CAP_PROFILE_SEGMENTS;
    const offset = (1 - (hemisphere ? Math.sin(progress * Math.PI / 2) : progress)) * capFraction;
    for (const t of [offset, 1 - offset]) {
      const localT = (t - startT) / (endT - startT);
      const sampleIndex = localT * pointsPerSegment;
      if (localT > 0 && localT < 1 && Math.abs(sampleIndex - Math.round(sampleIndex)) > 1e-6) {
        samples.push(localT);
      }
    }
  }
  return [...new Set(samples)].sort((a, b) => a - b);
}

function angleBetweenVectors(a, b) {
  return Math.acos(Math.max(-1, Math.min(1, a.dot(b))));
}

function averageSampleWindow(values, index, radius) {
  const start = Math.max(0, index - radius);
  const end = Math.min(values.length - 1, index + radius);
  let total = 0;
  let count = 0;

  for (let i = start; i <= end; i++) {
    total += values[i];
    count += 1;
  }

  return count > 0 ? total / count : 0;
}

let ribbonVariationCounter = 0;

export class Ribbon {
  constructor(scene) {
    this.scene = scene;
    this.meshSegments = [];
    this.tileManager = null;
    this.tileManagerB = null;
    this.lastPoints = [];
    this.lastWidth = 1;
    this.segmentOffset = 0;
    this.pathLength = 0;
    this.foldedPath = null;
    this.jointedPath = null;
    this.layoutMode = "measuringTape";
    this.layoutMetadata = null;
    this.textureOrientationMirrorY = false;
    this.pathGeometry = null;
    this.closedSpline = false;
    this.splineNodes = null;
    this.splitCusps = null;
    this.weaveProfile = [];

    this.waveAmplitude = 0.075;
    this.waveFrequency = 0.25;
    this.waveSpeed = 2;
    this.undulationEnabled = true;

    this.helixMode = false;
    this.helixRadius = 0.2;
    this.helixPitch = 9.0;
    this.helixStrandWidth = 0.5;
    this.helixMeshSegmentsB = [];
    this._segmentCacheB = [];
    this._segmentCache = [];

    this.capStyle = DEFAULT_CAP_STYLE;
    this.roundedCaps = false;
    this.cornerNarrowingEnabled = false;
    this.surfaceMode = "ribbon";
    this.faceOnRibbonEnabled = false;
    this.adaptiveCornerTwistEnabled = false;
    this.adaptiveCornerTwistStrength = 1;
    this.adaptiveCornerTwistThreshold = 0.35;
    this.adaptiveCornerTwistTransitionLength = 0.5;
    this.adaptiveCornerTwistAtCusps = true;
    this.tubeRadiusScale = 0.5;
    this.tubeRadialSegments = 8;
    this.tubeEndStyle = "open";
    this.tubeTextureJoinOffsetDegrees = 0;
    this._animatedTubeJoinOffsetDegrees = null;
    this._lastWaveTime = 0;
    this.ribbonPathAlignmentMode = "center";
    this.sphericalProjectionEnabled = false;
    this.sphericalProjectionRadius = 1;
    this.sphericalProjectionCenter = new THREE.Vector3(0, 0, 0);
    this._variationId = ribbonVariationCounter++;
  }

  setTileManager(tileManager) {
    this.tileManager = tileManager;
    this.syncWaveSpeedToLayerCycle();
    return this;
  }

  setTileManagerB(tileManager) {
    this.tileManagerB = tileManager;
    return this;
  }

  syncWaveSpeedToLayerCycle() {
    if (!this.tileManager) return;

    const undulationPeriod =
      this.tileManager.getOptimalUndulationPeriod?.(3.0) || 3.0;
    this.waveSpeed = (2 * Math.PI) / undulationPeriod;
  }

  getUndulationPeriod() {
    return this.tileManager?.getOptimalUndulationPeriod?.(3.0) || 3.0;
  }

  setUndulationTime(timeSeconds) {
    if (!Number.isFinite(timeSeconds)) {
      return;
    }

    this.updateWaveAnimation(timeSeconds);
  }

  setSegmentOffset(offset) {
    this.segmentOffset = offset;
    return this;
  }

  setTextureOrientationMirrorY(mirrorY) {
    this.textureOrientationMirrorY = !!mirrorY;
    return this;
  }

  setPathGeometry(geometry = null) {
    this.pathGeometry = geometry ? { ...geometry } : null;
    this.setHelixOptions();
    return this;
  }

  setHelixOptions(options = {}) {
    if (options.helixMode !== undefined) this.helixMode = options.helixMode;
    if (options.helixRadius !== undefined)
      this.helixRadius = options.helixRadius;
    if (options.helixPitch !== undefined) this.helixPitch = options.helixPitch;
    if (options.helixStrandWidth !== undefined)
      this.helixStrandWidth = options.helixStrandWidth;
    if (options.cornerNarrowingEnabled !== undefined)
      this.cornerNarrowingEnabled = !!options.cornerNarrowingEnabled;
    if (options.surfaceMode !== undefined)
      this.surfaceMode = options.surfaceMode === "tube" ? "tube" : "ribbon";
    if (options.faceOnRibbonEnabled !== undefined)
      this.faceOnRibbonEnabled = !!options.faceOnRibbonEnabled;
    if (options.adaptiveCornerTwistEnabled !== undefined)
      this.adaptiveCornerTwistEnabled = !!options.adaptiveCornerTwistEnabled;
    if (Number.isFinite(options.adaptiveCornerTwistStrength))
      this.adaptiveCornerTwistStrength = clamp01(options.adaptiveCornerTwistStrength);
    if (Number.isFinite(options.adaptiveCornerTwistThreshold))
      this.adaptiveCornerTwistThreshold = THREE.MathUtils.clamp(options.adaptiveCornerTwistThreshold, 0, 2);
    if (Number.isFinite(options.adaptiveCornerTwistTransitionLength))
      this.adaptiveCornerTwistTransitionLength = THREE.MathUtils.clamp(options.adaptiveCornerTwistTransitionLength, 0, 2);
    if (options.adaptiveCornerTwistAtCusps !== undefined)
      this.adaptiveCornerTwistAtCusps = !!options.adaptiveCornerTwistAtCusps;
    if (
      options.tubeRadiusScale !== undefined &&
      Number.isFinite(options.tubeRadiusScale)
    ) {
      this.tubeRadiusScale = Math.max(
        0.1,
        Math.min(1, options.tubeRadiusScale),
      );
    }
    if (options.tubeRadialSegments !== undefined) {
      this.tubeRadialSegments = normalizeTubeRadialSegments(
        options.tubeRadialSegments,
      );
    }
    if (options.tubeEndStyle !== undefined) {
      this.tubeEndStyle = normalizeTubeEndStyle(options.tubeEndStyle);
    }
    if (
      options.tubeTextureJoinOffsetDegrees !== undefined &&
      Number.isFinite(options.tubeTextureJoinOffsetDegrees)
    ) {
      this.tubeTextureJoinOffsetDegrees = Math.max(
        0,
        Math.min(359, Math.round(options.tubeTextureJoinOffsetDegrees)),
      );
    }
    if (options.undulationEnabled !== undefined)
      this.undulationEnabled = !!options.undulationEnabled;
    if (options.ribbonPathAlignmentMode !== undefined)
      this.ribbonPathAlignmentMode =
        options.ribbonPathAlignmentMode || "center";
    if (options.sphericalProjectionEnabled !== undefined)
      this.sphericalProjectionEnabled = !!options.sphericalProjectionEnabled;
    if (
      options.sphericalProjectionRadius !== undefined &&
      Number.isFinite(options.sphericalProjectionRadius) &&
      options.sphericalProjectionRadius > 0
    ) {
      this.sphericalProjectionRadius = options.sphericalProjectionRadius;
    }
    if (options.capStyle !== undefined || options.roundedCaps !== undefined) {
      this.capStyle = normalizeCapStyle(
        options.capStyle,
        options.roundedCaps !== undefined
          ? options.roundedCaps
          : this.roundedCaps,
      );
      this.roundedCaps = this.capStyle === CAP_STYLE_ROUNDED;
    }
    if (this.pathGeometry?.closed) {
      // Keep ordinary-ribbon preferences in the store, but protect the join.
      this.helixMode = false;
      this.surfaceMode = "ribbon";
      this.undulationEnabled = false;
      this.sphericalProjectionEnabled = false;
      this.cornerNarrowingEnabled = false;
      this.ribbonPathAlignmentMode = "center";
      this.capStyle = CAP_STYLE_SQUARE;
      this.roundedCaps = false;
    }
    return this;
  }

  _getCapStyleCode() {
    if (this.closedSpline) return 0;
    if (this.capStyle === CAP_STYLE_ROUNDED) return 1;
    if (this.capStyle === CAP_STYLE_POINTED) return 2;
    if (this.capStyle === CAP_STYLE_SWALLOWTAIL) return 3;
    return 0;
  }

  _assignCapAttributesToMesh(mesh, options = {}) {
    const geometry = mesh?.geometry;
    const position = geometry?.attributes?.position;
    if (!geometry || !position) {
      return;
    }

    const vertexCount = position.count;
    const startStyle =
      this.surfaceMode !== "tube" && options.start
        ? this._getCapStyleCode()
        : 0;
    const endStyle =
      this.surfaceMode !== "tube" && options.end ? this._getCapStyleCode() : 0;
    const startValues = new Float32Array(vertexCount);
    const endValues = new Float32Array(vertexCount);

    if (startStyle !== 0) startValues.fill(startStyle);
    if (endStyle !== 0) endValues.fill(endStyle);

    geometry.setAttribute(
      "capStartStyle",
      new THREE.BufferAttribute(startValues, 1),
    );
    geometry.setAttribute(
      "capEndStyle",
      new THREE.BufferAttribute(endValues, 1),
    );

    // WebGPU devices commonly expose maxVertexBuffers=8. The lit ribbon
    // material also consumes normals, so pack the four cap scalars into two
    // vec2 buffers to keep the active pipeline below that portable limit.
    const capStartU = geometry.getAttribute("capStartU");
    const capEndU = geometry.getAttribute("capEndU");
    const packedStyles = new Float32Array(vertexCount * 2);
    const packedUs = new Float32Array(vertexCount * 2);
    for (let index = 0; index < vertexCount; index += 1) {
      const offset = index * 2;
      packedStyles[offset] = startValues[index];
      packedStyles[offset + 1] = endValues[index];
      packedUs[offset] = capStartU?.getX(index) ?? 1;
      packedUs[offset + 1] = capEndU?.getX(index) ?? 1;
    }
    geometry.setAttribute(
      "capStyles",
      new THREE.BufferAttribute(packedStyles, 2),
    );
    geometry.setAttribute("capUs", new THREE.BufferAttribute(packedUs, 2));
  }

  _getCapWorldLength(pathLength, width) {
    if (this.closedSpline) return 0;
    const visualCapLength = Math.max(0, width);

    if (!Number.isFinite(pathLength) || pathLength <= 0) {
      return visualCapLength;
    }

    return Math.min(visualCapLength, pathLength * 0.5);
  }

  get hasTubeEnds() {
    if (this.closedSpline || this.pathGeometry?.closed) return false;
    // Raw paths can repeat their first point without marking a closed spline.
    return this.lastPoints.length < 2
      || this.lastPoints[0].distanceToSquared(this.lastPoints.at(-1)) > 1e-12;
  }

  _distanceToGlobalT(distance, pathLength) {
    if (!Number.isFinite(pathLength) || pathLength <= 0) {
      return 0;
    }

    return clamp01(distance / pathLength);
  }

  _assignIntervalMetadata(
    mesh,
    interval,
    pathLength,
    tileWorldLength,
    capWorldLength,
  ) {
    if (!mesh || !interval) return;

    const tapeTileIndex = this.segmentOffset + interval.tileIndex;
    mesh.userData.tapeTileIndex = tapeTileIndex;
    mesh.userData.localTapeTileIndex = interval.tileIndex;
    mesh.userData.tileStartDistance = interval.tileStartDistance;
    mesh.userData.tileEndDistance = interval.tileEndDistance;
    mesh.userData.visibleStartDistance = interval.visibleStartDistance;
    mesh.userData.visibleEndDistance = interval.visibleEndDistance;
    mesh.userData.uStart = interval.uStart;
    mesh.userData.uEnd = interval.uEnd;
    mesh.userData.pathLength = pathLength;
    mesh.userData.tileWorldLength = tileWorldLength;
    mesh.userData.capWorldLength = capWorldLength;
    mesh.userData.layoutMode = this.layoutMode;
  }

  _getIntervalCapOptions(interval, pathLength, capWorldLength) {
    const hasStyledCaps =
      this.capStyle !== CAP_STYLE_SQUARE &&
      capWorldLength > 0 &&
      interval.visible;

    if (!hasStyledCaps) {
      return { start: false, end: false };
    }

    if (this.jointedPath) {
      const sections = this.jointedPath.sections;
      return {
        start: sections.some(section => section.capLength > 0
          && interval.visibleEndDistance > section.visibleStart
          && interval.visibleStartDistance < section.visibleStart + section.capLength),
        end: sections.some(section => section.capLength > 0
          && interval.visibleStartDistance < section.visibleEnd
          && interval.visibleEndDistance > section.visibleEnd - section.capLength),
      };
    }

    return {
      start: interval.visibleStartDistance < capWorldLength,
      end: pathLength - interval.visibleEndDistance < capWorldLength,
    };
  }

  _setLayoutMetadata({
    pathLength,
    tileWorldLength,
    intervals,
    capWorldLength,
  }) {
    const summary = summarizeRibbonTileIntervals(intervals);
    const capSegmentsTouched = intervals.reduce((count, interval) => {
      const capOptions = this._getIntervalCapOptions(
        interval,
        pathLength,
        capWorldLength,
      );
      return count + (capOptions.start || capOptions.end ? 1 : 0);
    }, 0);

    this.layoutMetadata = {
      layoutMode: this.layoutMode,
      pathLength,
      tileWorldLength,
      visibleTileCount: summary.visibleTileCount,
      totalAllocatedSegmentCount: summary.totalAllocatedSegmentCount,
      partialFinalTileU: summary.partialFinalTileU,
      capWorldLength,
      capSegmentsTouched,
    };

    return this.layoutMetadata;
  }

  _buildRibbonSegmentFromInterval({
    curve,
    interval,
    width,
    time,
    frameSamples,
    pointsPerSegment,
    capWorldLength,
    tileWorldLength,
    strandOffset = 0,
    overrideTileManager = null,
    widthScaleFn = null,
    masked = false,
  }) {
    const startT = this._distanceToGlobalT(
      interval.visibleStartDistance,
      this.pathLength,
    );
    const endT = this._distanceToGlobalT(
      interval.visibleEndDistance,
      this.pathLength,
    );
    const segmentIndex = interval.tileIndex;
    const geometryOptions = {
      uStart: interval.uStart,
      uEnd: interval.uEnd,
      capWorldLength,
      pathLength: this.pathLength,
      tileWorldLength,
    };

    const segmentMesh =
      this.jointedPath
        ? this._createJointTileMesh(interval, width)
        : this.surfaceMode === "tube"
        ? this.createTubeRibbonSegmentWithCache(
            curve,
            startT,
            endT,
            width,
            time,
            segmentIndex,
            frameSamples,
            pointsPerSegment,
            strandOffset,
            overrideTileManager,
            geometryOptions,
          )
        : masked
          ? this.createMaskedRibbonSegmentWithCache(
              curve,
              startT,
              endT,
              width,
              time,
              segmentIndex,
              frameSamples,
              pointsPerSegment,
              widthScaleFn,
              strandOffset,
              overrideTileManager,
              geometryOptions,
            )
          : this.createStripRibbonSegmentWithCache(
              curve,
              startT,
              endT,
              width,
              time,
              segmentIndex,
              frameSamples,
              pointsPerSegment,
              strandOffset,
              overrideTileManager,
              widthScaleFn,
              geometryOptions,
            );

    if (segmentMesh) {
      this._assignIntervalMetadata(
        segmentMesh,
        interval,
        this.pathLength,
        tileWorldLength,
        capWorldLength,
      );
      this._assignCapAttributesToMesh(
        segmentMesh,
        this._getIntervalCapOptions(interval, this.pathLength, capWorldLength),
      );
    }

    return segmentMesh;
  }

  _createJointTileMesh(interval, width) {
    const { geometry, cache } = createJointTileGeometry(
      this.jointedPath, interval, width, this.segmentOffset,
      this._getAlignedAcrossValue(0),
    );
    this._segmentCache[interval.tileIndex] = cache;
    return this._createSegmentMesh(geometry, interval.tileIndex);
  }

  _updateRibbonSegmentFromInterval(
    mesh,
    {
      curve,
      interval,
      width,
      time,
      frameSamples,
      pointsPerSegment,
      capWorldLength,
      tileWorldLength,
    },
  ) {
    const geometry =
      this.surfaceMode === "tube"
        ? this.createTubeRibbonSegmentGeometryWithCache(
            curve,
            this._distanceToGlobalT(
              interval.visibleStartDistance,
              this.pathLength,
            ),
            this._distanceToGlobalT(
              interval.visibleEndDistance,
              this.pathLength,
            ),
            width,
            time,
            interval.tileIndex,
            frameSamples,
            pointsPerSegment,
            0,
            null,
            {
              uStart: interval.uStart,
              uEnd: interval.uEnd,
              capWorldLength,
              pathLength: this.pathLength,
              tileWorldLength,
            },
          )
        : this.createStripRibbonSegmentGeometryWithCache(
            curve,
            this._distanceToGlobalT(
              interval.visibleStartDistance,
              this.pathLength,
            ),
            this._distanceToGlobalT(
              interval.visibleEndDistance,
              this.pathLength,
            ),
            width,
            time,
            interval.tileIndex,
            frameSamples,
            pointsPerSegment,
            0,
            null,
            {
              uStart: interval.uStart,
              uEnd: interval.uEnd,
              capWorldLength,
              pathLength: this.pathLength,
              tileWorldLength,
            },
          );

    mesh.geometry?.dispose?.();
    mesh.geometry = geometry;
    mesh.visible = interval.visible;
    this._assignIntervalMetadata(
      mesh,
      interval,
      this.pathLength,
      tileWorldLength,
      capWorldLength,
    );
    this._assignCapAttributesToMesh(
      mesh,
      this._getIntervalCapOptions(interval, this.pathLength, capWorldLength),
    );
  }

  _projectCurvePointOntoSphere(point, target = new THREE.Vector3()) {
    return reprojectPointToSphere(
      point,
      this.sphericalProjectionRadius,
      target,
      this.sphericalProjectionCenter,
    );
  }

  _getFallbackSurfaceTangent(surfaceNormal, target = new THREE.Vector3()) {
    const axis = Math.abs(surfaceNormal.y) < 0.9 ? WORLD_UP : WORLD_RIGHT;
    target.crossVectors(axis, surfaceNormal);

    if (target.lengthSq() < 1e-10) {
      target.set(1, 0, 0);
    }

    return target.normalize();
  }

  _projectDirectionOntoSurface(
    direction,
    surfaceNormal,
    target = new THREE.Vector3(),
  ) {
    target
      .copy(direction)
      .addScaledVector(surfaceNormal, -direction.dot(surfaceNormal));

    if (target.lengthSq() < 1e-10) {
      return this._getFallbackSurfaceTangent(surfaceNormal, target);
    }

    return target.normalize();
  }

  _computeSphericalSideVector(
    surfaceNormal,
    tangent,
    fallbackSideVector = null,
    target = new THREE.Vector3(),
  ) {
    target.crossVectors(surfaceNormal, tangent);

    if (target.lengthSq() < 1e-10 && fallbackSideVector) {
      target
        .copy(fallbackSideVector)
        .addScaledVector(surfaceNormal, -fallbackSideVector.dot(surfaceNormal));
    }

    if (target.lengthSq() < 1e-10) {
      this._getFallbackSurfaceTangent(surfaceNormal, target);
      target.crossVectors(surfaceNormal, target);
    }

    return target.normalize();
  }

  _sampleSphericalTangent(
    curve,
    globalT,
    frameSampleCount,
    surfaceNormal,
    target = new THREE.Vector3(),
  ) {
    const sampleDelta = 1 / Math.max(256, frameSampleCount * 8);
    const prevT = this.closedSpline ? (globalT - sampleDelta + 1) % 1 : Math.max(0, globalT - sampleDelta);
    const nextT = this.closedSpline ? (globalT + sampleDelta) % 1 : Math.min(1, globalT + sampleDelta);
    const prevPoint = this._projectCurvePointOntoSphere(
      curve.getPoint(prevT),
      new THREE.Vector3(),
    );
    const nextPoint = this._projectCurvePointOntoSphere(
      curve.getPoint(nextT),
      new THREE.Vector3(),
    );

    target.copy(nextPoint).sub(prevPoint);

    if (target.lengthSq() < 1e-10) {
      target.copy(curve.getTangent(globalT));
    }

    return this._projectDirectionOntoSurface(target, surfaceNormal, target);
  }

  buildFromPoints(points, width = 1, time = 0) {
    if (points.length < 2) return;

    // console.log('[Ribbon] buildFromPoints called', {
    //     pointCount: points.length,
    //     width: width,
    //     time: time
    // });

    // Store for animation updates
    this.lastPoints = points.map((p) => p.clone());
    this.lastWidth = width;

    const segments = this.buildSegmentedRibbon(points, width, time);

    // After building, automatically log any segments with very small bounds
    // to help diagnose degenerate geometry that may cause rendering issues
    if (segments && segments.length) {
      const tinyThreshold = 0.05;
      const tinySegments = [];

      segments.forEach((mesh, index) => {
        if (!mesh || !mesh.geometry) return;

        const geom = mesh.geometry;

        try {
          geom.computeBoundingSphere();
        } catch (e) {
          return;
        }

        const sphere = geom.boundingSphere;
        if (!sphere) return;

        if (sphere.radius < tinyThreshold) {
          tinySegments.push({
            index,
            radius: sphere.radius,
            center: sphere.center,
          });
        }
      });

      if (tinySegments.length > 0) {
        console.log("[Ribbon] Tiny segments detected after buildFromPoints", {
          tinyThreshold,
          tinySegmentsCount: tinySegments.length,
          tinySegments,
        });
      }
    }
  }

  buildSegmentedRibbon(points, width, time) {
    const totalLength = this.foldedPath?.length ?? this.jointedPath?.length ?? this.calculatePathLength(points);
    this.pathLength = totalLength; // Store for use in wave calculations
    const tileWorldLength = Math.max(0.0001, width);
    const intervals = buildRibbonTileIntervals({
      pathLength: totalLength,
      tileWorldLength,
    });
    const segmentCount = intervals.length;
    const capWorldLength = this._getCapWorldLength(totalLength, width);
    this._setLayoutMetadata({
      pathLength: totalLength,
      tileWorldLength,
      intervals,
      capWorldLength,
    });

    // console.log('[Ribbon] buildSegmentedRibbon starting', {
    //     totalLength: totalLength.toFixed(2),
    //     segmentLength: segmentLength,
    //     segmentCount: segmentCount,
    //     tileManagerAvailable: !!this.tileManager
    // });

    // Clean up old segments
    this.cleanupOldMesh();

    // Create curve for the path
    const curve = this.foldedPath || this.jointedPath ? null : this.createCurveFromPoints(points);
    // console.log('[Ribbon] Curve created from points');

    const pointsPerSegment = this.foldedPath ? FOLD_LONGITUDINAL_SAMPLES : this._getBasePointsPerSegment();
    const frameSamples = this.foldedPath || this.jointedPath ? null : this.createFrameSamples(
      curve,
      Math.max(2, segmentCount * pointsPerSegment + 1),
      width,
    );
    const useCornerNarrowing =
      this.cornerNarrowingEnabled &&
      !this.foldedPath &&
      !this.jointedPath &&
      !this.helixMode &&
      this.surfaceMode !== "tube";
    const cornerIntervalFn = useCornerNarrowing
      ? (localT, globalT, frame) =>
          this._getCurvatureRetainedInterval(frame.curvature, 1)
      : null;

    for (const interval of intervals) {
      if (!interval.visible) continue;

      const segmentMesh = this._buildRibbonSegmentFromInterval({
        curve,
        interval,
        width,
        time,
        frameSamples,
        pointsPerSegment,
        capWorldLength,
        tileWorldLength,
        strandOffset: 0,
        widthScaleFn: cornerIntervalFn,
        masked: useCornerNarrowing,
      });

      if (segmentMesh) {
        this.meshSegments.push(segmentMesh);
        this.scene.add(segmentMesh);
      }

      if (this.helixMode) {
        const strandBTileManager = this.tileManagerB || this.tileManager;
        const segmentMeshB = this._buildRibbonSegmentFromInterval({
          curve,
          interval,
          width,
          time,
          frameSamples,
          pointsPerSegment,
          capWorldLength,
          tileWorldLength,
          strandOffset: Math.PI,
          overrideTileManager: strandBTileManager,
          widthScaleFn: null,
          masked: false,
        });

        if (segmentMeshB) {
          this.helixMeshSegmentsB.push(segmentMeshB);
          this.scene.add(segmentMeshB);
        }
      }
    }

    if (this.jointedPath && this.undulationEnabled) {
      this._updateStrandAnimation(this.meshSegments, this._segmentCache, time, 0, false);
    }

    // console.log('[Ribbon] All segments created and added to scene', {
    //     totalSegments: this.meshSegments.length
    // });

    return this.meshSegments;
  }

  buildPooledSegmentedRibbon(points, width, time, options = {}) {
    const maxSegmentCount = Math.max(
      1,
      Math.ceil(Number(options.maxSegmentCount) || 1),
    );

    this.cleanupOldMesh();
    this.lastPoints = points.map((p) => p.clone());
    this.lastWidth = width;
    this.pathLength = this.calculatePathLength(points);
    const tileWorldLength = Math.max(0.0001, width);
    const intervals = buildRibbonTileIntervals({
      pathLength: this.pathLength,
      tileWorldLength,
      maxSegmentCount,
    });
    const capWorldLength = this._getCapWorldLength(this.pathLength, width);
    this._setLayoutMetadata({
      pathLength: this.pathLength,
      tileWorldLength,
      intervals,
      capWorldLength,
    });

    const curve = this.createCurveFromPoints(points);
    const pointsPerSegment = this._getBasePointsPerSegment();
    const activeSegmentCount = Math.max(
      1,
      intervals.filter((interval) => interval.visible).length,
    );
    const frameSamples = this.createFrameSamples(
      curve,
      Math.max(2, activeSegmentCount * pointsPerSegment + 1),
      width,
    );

    for (const interval of intervals) {
      const geometry =
        this.surfaceMode === "tube"
          ? this.createTubeRibbonSegmentGeometryWithCache(
              curve,
              this._distanceToGlobalT(
                interval.visibleStartDistance,
                this.pathLength,
              ),
              this._distanceToGlobalT(
                interval.visibleEndDistance,
                this.pathLength,
              ),
              width,
              time,
              interval.tileIndex,
              frameSamples,
              pointsPerSegment,
              0,
              null,
              {
                uStart: interval.uStart,
                uEnd: interval.uEnd,
                capWorldLength,
                pathLength: this.pathLength,
                tileWorldLength,
              },
            )
          : this.createStripRibbonSegmentGeometryWithCache(
              curve,
              this._distanceToGlobalT(
                interval.visibleStartDistance,
                this.pathLength,
              ),
              this._distanceToGlobalT(
                interval.visibleEndDistance,
                this.pathLength,
              ),
              width,
              time,
              interval.tileIndex,
              frameSamples,
              pointsPerSegment,
              0,
              null,
              {
                uStart: interval.uStart,
                uEnd: interval.uEnd,
                capWorldLength,
                pathLength: this.pathLength,
                tileWorldLength,
              },
            );
      const segmentMesh = this._createSegmentMesh(
        geometry,
        interval.tileIndex,
        null,
      );

      segmentMesh.visible = interval.visible;
      this._assignIntervalMetadata(
        segmentMesh,
        interval,
        this.pathLength,
        tileWorldLength,
        capWorldLength,
      );
      this._assignCapAttributesToMesh(
        segmentMesh,
        this._getIntervalCapOptions(interval, this.pathLength, capWorldLength),
      );
      this.meshSegments.push(segmentMesh);
      this.scene.add(segmentMesh);
    }

    return this.meshSegments;
  }

  updatePooledSegmentedRibbon(points, width, time, options = {}) {
    const maxSegmentCount = Math.max(
      1,
      Math.ceil(
        Number(options.maxSegmentCount) || this.meshSegments.length || 1,
      ),
    );
    if (this.meshSegments.length !== maxSegmentCount || this.helixMode) {
      return this.buildPooledSegmentedRibbon(points, width, time, {
        maxSegmentCount,
      });
    }

    this.lastPoints = points.map((p) => p.clone());
    this.lastWidth = width;
    this.pathLength = this.calculatePathLength(points);
    const tileWorldLength = Math.max(0.0001, width);
    const intervals = buildRibbonTileIntervals({
      pathLength: this.pathLength,
      tileWorldLength,
      maxSegmentCount,
    });
    const capWorldLength = this._getCapWorldLength(this.pathLength, width);
    this._setLayoutMetadata({
      pathLength: this.pathLength,
      tileWorldLength,
      intervals,
      capWorldLength,
    });

    const curve = this.createCurveFromPoints(points);
    const pointsPerSegment = this._getBasePointsPerSegment();
    const activeSegmentCount = Math.max(
      1,
      intervals.filter((interval) => interval.visible).length,
    );
    const frameSamples = this.createFrameSamples(
      curve,
      Math.max(2, activeSegmentCount * pointsPerSegment + 1),
      width,
    );

    for (const interval of intervals) {
      const mesh = this.meshSegments[interval.tileIndex];
      if (!mesh) continue;

      this._updateRibbonSegmentFromInterval(mesh, {
        curve,
        interval,
        width,
        time,
        frameSamples,
        pointsPerSegment,
        capWorldLength,
        tileWorldLength,
      });
    }

    return this.meshSegments;
  }

  calculatePathLength(points) {
    if (this.pathGeometry?.type === "circle") {
      return 2 * Math.PI * this.pathGeometry.radius;
    }
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += points[i].distanceTo(points[i - 1]);
    }
    return length;
  }

  /**
   * Build a smooth arc-length–parameterized curve from a polyline.
   *
   * Uses CatmullRomCurve3 (centripetal) to produce a smooth spline with
   * continuous tangent vectors.  The built-in getPointAt / getTangentAt
   * methods provide arc-length-uniform sampling, which ensures equal t
   * intervals correspond to equal physical distances along the curve.
   *
   * Previous implementation used piecewise-linear interpolation, which
   * caused discontinuous tangent directions at source-point vertices.
   * In helix mode the normal/binormal frame is derived from the tangent,
   * so tangent jumps produced visible "steps" in the helix orbit plane.
   */
  createCurveFromPoints(points) {
    points = this.splineNodes || points;
    if (this.pathGeometry?.type === "circle") {
      const radius = this.pathGeometry.radius;
      const curve = new THREE.Curve();
      curve.getPoint = (t) => {
        const theta = Math.PI * 2 * t;
        return new THREE.Vector3(radius * Math.cos(theta), radius * Math.sin(theta), 0);
      };
      curve.getTangent = (t) => {
        const theta = Math.PI * 2 * t;
        return new THREE.Vector3(-Math.sin(theta), Math.cos(theta), 0);
      };
      return curve;
    }
    const n = points.length;
    // Drawings are authored in XY. Only use the in-plane frame for ordinary
    // ribbons whose entire centerline lies in that plane (or a parallel one).
    const faceOnRibbon = this.faceOnRibbonEnabled && this.surfaceMode === "ribbon"
      && !this.helixMode && !this.sphericalProjectionEnabled
      && points.every(point => Math.abs(point.z - points[0].z) < 1e-8);

    // For very short paths, fall back to a simple linear curve
    if (n < 3) {
      const curve = new THREE.LineCurve3(
        points[0].clone(),
        points[n - 1].clone(),
      );
      curve.faceOnRibbon = faceOnRibbon;
      // LineCurve3 has getPoint / getTangent but not arc-length remap;
      // for 2 points it doesn't matter since it's a straight line.
      return curve;
    }

    // Build a smooth spline through all points.
    // "centripetal" parameterization prevents cusps and self-intersections
    // that can occur with uniform param on unevenly-spaced control points.
    const splinePoints = this.closedSpline && points[0].distanceToSquared(points.at(-1)) < 1e-12
      ? points.slice(0, -1) : points;
    const spline = new CatmullRomCurve3(splinePoints, !!this.closedSpline, "centripetal");

    // Increase arc-length resolution for complex paths so that
    // getPointAt / getTangentAt produce accurate arc-length mapping.
    spline.arcLengthDivisions = Math.max(200, n * 2);

    // Wrap into the same API the rest of the code expects:
    //   curve.getPoint(t)   → arc-length-uniform position
    //   curve.getTangent(t) → arc-length-uniform tangent
    const curve = new THREE.Curve();
    curve.faceOnRibbon = faceOnRibbon;
    curve.getLength = () => spline.getLength();

    curve.getPoint = (t) => {
      return spline.getPointAt(Math.max(0, Math.min(1, t)));
    };

    curve.getTangent = (t) => {
      if (this.closedSpline) {
        const u = Math.max(0, Math.min(1, t));
        return spline.getPointAt((u + 0.0001) % 1)
          .sub(spline.getPointAt((u - 0.0001 + 1) % 1)).normalize();
      }
      return spline.getTangentAt(Math.max(0, Math.min(1, t)));
    };

    return curve;
  }

  _getBasePointsPerSegment() {
    const basePointsPerSegment = 50;
    return this.helixMode
      ? Math.max(
          basePointsPerSegment,
          Math.ceil(basePointsPerSegment * (1 + this.helixPitch / 4)),
        )
      : basePointsPerSegment;
  }

  _getAdaptiveCornerTwists(tangents, curveLength, width) {
    const closed = this.closedSpline;
    const count = closed ? tangents.length - 1 : tangents.length;
    const spacing = curveLength / (tangents.length - 1);
    if (count < 2 || !Number.isFinite(spacing) || spacing <= 0) return tangents.map(() => 0);

    const threshold = this.adaptiveCornerTwistThreshold;
    const transitionLength = width * this.adaptiveCornerTwistTransitionLength;
    const suppressSplitCusps = !closed && !this.adaptiveCornerTwistAtCusps;
    // Cap intervals use the tile-layout path length, while banking samples
    // use the spline's arc length. Convert the cap fraction to that distance.
    const layoutLength = this.pathLength || curveLength;
    const capLength = curveLength * this._getCapWorldLength(layoutLength, width) / layoutLength;
    const distanceFromSplitCap = index => {
      const fromStart = suppressSplitCusps && this.splitCusps?.start ? index * spacing - capLength : Infinity;
      const fromEnd = suppressSplitCusps && this.splitCusps?.end ? (count - 1 - index) * spacing - capLength : Infinity;
      return Math.min(fromStart, fromEnd);
    };

    // The closing sample duplicates the start. Wrap the neighborhood so the
    // bank angle remains continuous across the seam of a closed drawing.
    const sampleIndex = index => closed
      ? (index + count) % count
      : Math.max(0, Math.min(count - 1, index));
    const targets = Array.from({ length: count }, (_, index) => {
      // A split cusp already has separate capped geometry. When excluded,
      // don't seed another bank inside either cap at the shared endpoint.
      if (distanceFromSplitCap(index) <= 0) return 0;
      const before = tangents[sampleIndex(index - 1)];
      const after = tangents[sampleIndex(index + 1)];
      const span = closed || (index > 0 && index < count - 1) ? 2 : 1;
      const turn = Math.atan2(before.x * after.y - before.y * after.x, before.dot(after));
      const curvature = turn / (span * spacing);

      // Positive curvature bends toward +V (the left side of the path).
      // Account for the alignment setting when estimating the inside-edge reach.
      const direction = Math.sign(curvature);
      const insideReach = width * Math.max(0,
        direction * this._getAlignedAcrossValue(-0.5),
        direction * this._getAlignedAcrossValue(0.5));
      const ratio = Math.abs(curvature) * insideReach;
      return direction * Math.PI / 2 * smoothstep(threshold, threshold + CORNER_TWIST_RATIO_RANGE, ratio);
    });

    // Extend each bank into its neighbors with a smooth falloff over the
    // chosen distance. Retain isolated peaks so a tight bend can still bank fully;
    // opposing banks blend as the direction of curvature changes.
    const radius = Math.min(closed ? Math.floor(count / 2) : count - 1,
      Math.ceil(transitionLength / spacing));
    const falloffs = Array.from({ length: radius + 1 }, (_, offset) =>
      offset === 0 ? 1 : 1 - smoothstep(0, transitionLength, offset * spacing));
    const twists = targets.map((_, index) => {
      let positive = 0;
      let negative = 0;
      for (let offset = -radius; offset <= radius; offset++) {
        const angle = targets[sampleIndex(index + offset)] * falloffs[Math.abs(offset)];
        positive = Math.max(positive, angle);
        negative = Math.min(negative, angle);
      }
      const cuspFade = smoothstep(0, Math.max(spacing, transitionLength), distanceFromSplitCap(index));
      return (positive + negative) * this.adaptiveCornerTwistStrength * cuspFade;
    });
    if (closed) twists.push(twists[0]);
    return twists;
  }

  createFrameSamples(curve, sampleCount, width = 0) {
    if (this.sphericalProjectionEnabled) {
      const samplePoints = [];
      const tangents = [];

      for (let i = 0; i < sampleCount; i++) {
        const t = i / (sampleCount - 1);
        samplePoints.push(
          this._projectCurvePointOntoSphere(
            curve.getPoint(t),
            new THREE.Vector3(),
          ),
        );
      }

      for (let i = 0; i < sampleCount; i++) {
        const t = i / (sampleCount - 1);
        const point = samplePoints[i];
        const prevPoint = samplePoints[Math.max(0, i - 1)];
        const nextPoint = samplePoints[Math.min(sampleCount - 1, i + 1)];
        const surfaceNormal = point
          .clone()
          .sub(this.sphericalProjectionCenter)
          .normalize();
        const tangent = nextPoint.clone().sub(prevPoint);

        if (tangent.lengthSq() < 1e-10) {
          tangent.copy(curve.getTangent(t));
        }

        tangents.push(
          this._projectDirectionOntoSurface(tangent, surfaceNormal, tangent),
        );
      }

      const rawCurvatures = tangents.map((_, index) => {
        const leftIndex = Math.max(0, index - CURVATURE_LOOKAHEAD_SAMPLES);
        const rightIndex = Math.min(
          sampleCount - 1,
          index + CURVATURE_LOOKAHEAD_SAMPLES,
        );

        if (leftIndex === rightIndex) {
          return 0;
        }

        return angleBetweenVectors(tangents[leftIndex], tangents[rightIndex]);
      });

      const smoothedCurvatures = rawCurvatures.map((_, index) =>
        averageSampleWindow(rawCurvatures, index, CURVATURE_SMOOTHING_RADIUS),
      );

      return samplePoints.map((point, index) => {
        const normal = point
          .clone()
          .sub(this.sphericalProjectionCenter)
          .normalize();
        const sideVector = this._computeSphericalSideVector(
          normal,
          tangents[index],
          null,
          new THREE.Vector3(),
        );

        return {
          normal,
          binormal: sideVector.clone(),
          widthDirection: normal.clone(),
          curvature: smoothedCurvatures[index] || 0,
        };
      });
    }

    const tangents = [];

    for (let i = 0; i < sampleCount; i++) {
      const t = i / (sampleCount - 1);
      tangents.push(curve.getTangent(t).normalize());
    }

    const rawCurvatures = tangents.map((_, index) => {
      const leftIndex = Math.max(0, index - CURVATURE_LOOKAHEAD_SAMPLES);
      const rightIndex = Math.min(
        sampleCount - 1,
        index + CURVATURE_LOOKAHEAD_SAMPLES,
      );

      if (leftIndex === rightIndex) {
        return 0;
      }

      return angleBetweenVectors(tangents[leftIndex], tangents[rightIndex]);
    });

    const smoothedCurvatures = rawCurvatures.map((_, index) =>
      averageSampleWindow(rawCurvatures, index, CURVATURE_SMOOTHING_RADIUS),
    );

    const cornerTwists = curve.faceOnRibbon && this.adaptiveCornerTwistEnabled
      && this.adaptiveCornerTwistStrength > 0 && width > 0
      ? this._getAdaptiveCornerTwists(tangents, curve.getLength(), width)
      : null;

    const initialTangent = tangents[0].clone();
    const up = new THREE.Vector3(0, 1, 0);
    let referenceNormal = up.cross(initialTangent).normalize();

    if (referenceNormal.length() < 0.1) {
      const right = new THREE.Vector3(1, 0, 0);
      referenceNormal = right.cross(initialTangent).normalize();
    }

    const frameSamples = [];
    let prevNormal = referenceNormal.clone();
    let prevTangent = initialTangent.clone();

    for (let i = 0; i < sampleCount; i++) {
      const tangent = tangents[i].clone();

      let normal;
      if (i === 0) {
        normal = prevNormal.clone();
      } else {
        const v1 = new THREE.Vector3().subVectors(tangent, prevTangent);
        const c1 = v1.dot(v1);

        if (c1 < 1e-10) {
          normal = prevNormal.clone();
        } else {
          const reflectedNormal = prevNormal
            .clone()
            .addScaledVector(v1, (-2 / c1) * v1.dot(prevNormal));
          const reflectedTangent = prevTangent
            .clone()
            .addScaledVector(v1, (-2 / c1) * v1.dot(prevTangent));
          const v2 = new THREE.Vector3().subVectors(tangent, reflectedTangent);
          const c2 = v2.dot(v2);

          normal =
            c2 < 1e-10
              ? reflectedNormal
              : reflectedNormal.addScaledVector(
                  v2,
                  (-2 / c2) * v2.dot(reflectedNormal),
                );
        }

        normal.normalize();
      }

      const binormal = new THREE.Vector3()
        .crossVectors(tangent, normal)
        .normalize();

      frameSamples.push({
        normal: normal.clone(),
        binormal: binormal.clone(),
        widthDirection: normal.clone(),
        curvature: smoothedCurvatures[i] || 0,
        cornerTwist: cornerTwists?.[i] ?? 0,
      });

      prevNormal = normal;
      prevTangent = tangent.clone();
    }

    if (this.closedSpline) {
      const frames = curve.computeFrenetFrames(sampleCount - 1, true);
      frameSamples.forEach((frame, index) => {
        frame.normal.copy(frames.normals[index]);
        frame.binormal.copy(frames.binormals[index]);
        frame.widthDirection.copy(frames.normals[index]);
      });
    }
    return frameSamples;
  }

  _sampleFrame(curve, frameSamples, globalT) {
    const clampedT = Math.max(0, Math.min(1, globalT));
    if (this.foldedPath) return sampleFoldFrame(this.foldedPath, clampedT * this.pathLength);
    if (this.pathGeometry?.type === "circle") {
      const theta = Math.PI * 2 * clampedT;
      const tangent = curve.getTangent(clampedT);
      const normal = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
      const alpha = Math.PI * (this.pathGeometry.halfTwists || 0) * clampedT
        + (this.pathGeometry.twistPhase || 0);
      return {
        point: curve.getPoint(clampedT),
        tangent,
        normal,
        binormal: new THREE.Vector3().crossVectors(tangent, normal),
        widthDirection: normal.clone().applyAxisAngle(tangent, -alpha),
        arcLength: clampedT * this.pathLength,
        globalT: clampedT,
        curvature: 0,
      };
    }
    const scaledIndex = clampedT * (frameSamples.length - 1);
    const lowerIndex = Math.floor(scaledIndex);
    const upperIndex = Math.min(frameSamples.length - 1, lowerIndex + 1);
    const alpha = scaledIndex - lowerIndex;

    if (this.sphericalProjectionEnabled) {
      const point = this._projectCurvePointOntoSphere(
        curve.getPoint(clampedT),
        new THREE.Vector3(),
      );
      const normal = point
        .clone()
        .sub(this.sphericalProjectionCenter)
        .normalize();
      const tangent = this._sampleSphericalTangent(
        curve,
        clampedT,
        frameSamples.length,
        normal,
        new THREE.Vector3(),
      );
      const fallbackSideVector = frameSamples[lowerIndex].binormal
        .clone()
        .lerp(frameSamples[upperIndex].binormal, alpha);
      const sideVector = this._computeSphericalSideVector(
        normal,
        tangent,
        fallbackSideVector,
        new THREE.Vector3(),
      );

      return {
        point,
        tangent,
        normal,
        binormal: sideVector.clone(),
        widthDirection: normal.clone(),
        arcLength: clampedT * this.pathLength,
        globalT: clampedT,
        curvature: THREE.MathUtils.lerp(
          frameSamples[lowerIndex].curvature || 0,
          frameSamples[upperIndex].curvature || 0,
          alpha,
        ),
      };
    }

    const tangent = curve.getTangent(clampedT).normalize();
    const point = curve.getPoint(clampedT);
    if (curve.faceOnRibbon && this.weaveProfile.length) {
      const length = curve.getLength();
      const { offset, slope } = sampleRibbonWeave(this.weaveProfile, clampedT * length, length, this.closedSpline);
      point.z += offset;
      // Reorient the cross-section around the actual lifted centerline,
      // retaining the source curve's planar curvature and texture distances.
      tangent.z += slope;
      tangent.normalize();
    }
    const normal = curve.faceOnRibbon
      ? new THREE.Vector3(-tangent.y, tangent.x, 0).normalize()
      : frameSamples[lowerIndex].normal
          .clone()
          .lerp(frameSamples[upperIndex].normal, alpha)
          .normalize();
    const binormal = new THREE.Vector3()
      .crossVectors(tangent, normal)
      .normalize();
    normal.crossVectors(binormal, tangent).normalize();

    const cornerTwist = THREE.MathUtils.lerp(
      frameSamples[lowerIndex].cornerTwist || 0,
      frameSamples[upperIndex].cornerTwist || 0,
      alpha,
    );
    const widthDirection = normal.clone();
    if (cornerTwist) widthDirection.applyAxisAngle(tangent, cornerTwist);

    return {
      point,
      tangent,
      normal,
      binormal,
      widthDirection,
      arcLength: clampedT * this.pathLength,
      globalT: clampedT,
      curvature: THREE.MathUtils.lerp(
        frameSamples[lowerIndex].curvature || 0,
        frameSamples[upperIndex].curvature || 0,
        alpha,
      ),
    };
  }

  _createAnimationScratch() {
    return {
      animatedNormal: new THREE.Vector3(),
      helixCenter: new THREE.Vector3(),
      radialDir: new THREE.Vector3(),
      acrossDir: new THREE.Vector3(),
      widthDirection: new THREE.Vector3(),
      animatedBinormal: new THREE.Vector3(),
    };
  }

  _getAlignedAcrossValue(acrossValue) {
    if (this.ribbonPathAlignmentMode === "inside") {
      return acrossValue - 0.5;
    }

    if (this.ribbonPathAlignmentMode === "outside") {
      return acrossValue + 0.5;
    }

    return acrossValue;
  }

  _getWaveFrequency() {
    // Whole cycles keep a closed path's animated seam continuous.
    return this.closedSpline && this.pathLength > 0
      ? Math.max(1, Math.round(this.pathLength * this.waveFrequency)) / this.pathLength
      : this.waveFrequency;
  }

  _getHelixPitch() {
    return this.closedSpline ? Math.max(1, Math.round(this.helixPitch)) : this.helixPitch;
  }

  _setAnimatedVertexPosition(
    target,
    frame,
    width,
    acrossValue,
    widthScale,
    time,
    strandOffset = 0,
    scratch,
  ) {
    const scaledAcross = this._getAlignedAcrossValue(acrossValue) * widthScale;
    const wavePhase = this.undulationEnabled
      ? Math.sin(
          frame.arcLength * this._getWaveFrequency() * Math.PI * 2 +
            time * this.waveSpeed,
        ) * this.waveAmplitude * (frame.waveScale ?? 1)
      : 0;

    if (this.foldedPath) {
      return setFoldedRibbonVertex(target, this.foldedPath, frame, scaledAcross * width, wavePhase, scratch);
    }
    if (this.helixMode) {
      const helixAngle =
        frame.globalT * this._getHelixPitch() * Math.PI * 2 + strandOffset;
      const animatedAngle = helixAngle + wavePhase;
      const cosA = Math.cos(animatedAngle);
      const sinA = Math.sin(animatedAngle);
      const helixRadius = this.helixRadius * width;
      const strandWidth = this.helixStrandWidth * width;

      scratch.helixCenter
        .copy(frame.point)
        .addScaledVector(frame.normal, cosA * helixRadius)
        .addScaledVector(frame.binormal, sinA * helixRadius);

      scratch.radialDir.copy(scratch.helixCenter).sub(frame.point).normalize();
      scratch.acrossDir
        .crossVectors(frame.tangent, scratch.radialDir)
        .normalize();

      target
        .copy(scratch.helixCenter)
        .addScaledVector(scratch.acrossDir, scaledAcross * strandWidth);
      return target;
    }

    scratch.widthDirection.copy(frame.widthDirection || frame.normal);
    scratch.animatedNormal.copy(scratch.widthDirection);
    scratch.animatedNormal.applyAxisAngle(frame.tangent, wavePhase);
    target
      .copy(frame.point)
      .addScaledVector(scratch.animatedNormal, scaledAcross * width);
    return target;
  }

  _setAnimatedTubeVertexPosition(
    target,
    frame,
    radius,
    theta,
    time,
    strandOffset = 0,
    scratch,
  ) {
    const wavePhase = this.undulationEnabled
      ? Math.sin(
          frame.arcLength * this._getWaveFrequency() * Math.PI * 2 +
            time * this.waveSpeed,
        ) * this.waveAmplitude
      : 0;

    if (this.helixMode) {
      const helixAngle =
        frame.globalT * this._getHelixPitch() * Math.PI * 2 + strandOffset;
      const animatedAngle = helixAngle + wavePhase;
      const cosA = Math.cos(animatedAngle);
      const sinA = Math.sin(animatedAngle);
      const helixRadius = this.helixRadius * this.lastWidth;

      scratch.helixCenter
        .copy(frame.point)
        .addScaledVector(frame.normal, cosA * helixRadius)
        .addScaledVector(frame.binormal, sinA * helixRadius);
      scratch.radialDir.copy(scratch.helixCenter).sub(frame.point).normalize();
      scratch.acrossDir
        .crossVectors(frame.tangent, scratch.radialDir)
        .normalize();

      target
        .copy(scratch.helixCenter)
        .addScaledVector(scratch.radialDir, Math.cos(theta) * radius)
        .addScaledVector(scratch.acrossDir, Math.sin(theta) * radius);
      return target;
    }

    scratch.widthDirection.copy(frame.widthDirection || frame.normal);
    scratch.animatedNormal
      .copy(scratch.widthDirection)
      .applyAxisAngle(frame.tangent, wavePhase);
    scratch.animatedBinormal
      .crossVectors(frame.tangent, scratch.animatedNormal)
      .normalize();

    target
      .copy(frame.point)
      .addScaledVector(scratch.animatedNormal, Math.cos(theta) * radius)
      .addScaledVector(scratch.animatedBinormal, Math.sin(theta) * radius);
    return target;
  }

  _createSegmentMesh(geometry, segmentIndex, overrideTileManager = null) {
    let material = null;
    const textureIndex = segmentIndex + this.segmentOffset;
    const activeTileManager = overrideTileManager || this.tileManager;

    if (
      activeTileManager &&
      typeof activeTileManager.getMaterial === "function"
    ) {
      material =
        activeTileManager.getMaterial(textureIndex, {
          orientationMirrorY: this.textureOrientationMirrorY,
        }) || null;
    }

    if (!material) {
      const tileTexture = activeTileManager.getTile(textureIndex);
      material = new THREE.MeshBasicMaterial({
        map: tileTexture,
        side: THREE.DoubleSide,
      });
    }

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  _getCurvatureRetainedInterval(curvature = 0, maxWidthScale = 1) {
    const clampedMaxWidthScale = clamp01(maxWidthScale);
    const narrowing = smoothstep(
      CURVATURE_NARROWING_START_ANGLE,
      CURVATURE_NARROWING_FULL_ANGLE,
      curvature,
    );
    const curvatureWidth = 1 - narrowing * (1 - CURVATURE_NARROWING_MIN_WIDTH);
    const retainedWidth = clamp01(
      Math.min(clampedMaxWidthScale, curvatureWidth),
    );
    const halfWidth = retainedWidth * 0.5;

    return [0.5 - halfWidth, 0.5 + halfWidth];
  }

  createStripRibbonSegmentWithCache(
    curve,
    startT,
    endT,
    width,
    time,
    segmentIndex,
    frameSamples,
    pointsPerSegment,
    strandOffset = 0,
    overrideTileManager = null,
    widthScaleFn = null,
    geometryOptions = {},
  ) {
    const geometry = this.createStripRibbonSegmentGeometryWithCache(
      curve,
      startT,
      endT,
      width,
      time,
      segmentIndex,
      frameSamples,
      pointsPerSegment,
      strandOffset,
      widthScaleFn,
      geometryOptions,
    );

    return this._createSegmentMesh(geometry, segmentIndex, overrideTileManager);
  }

  createStripRibbonSegmentGeometryWithCache(
    curve,
    startT,
    endT,
    width,
    time,
    segmentIndex,
    frameSamples,
    pointsPerSegment,
    strandOffset = 0,
    widthScaleFn = null,
    geometryOptions = {},
  ) {
    const geometry = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const maskVs = [];
    const edgeNoiseUs = [];
    const capStartUs = [];
    const capEndUs = [];
    const indices = [];
    const uStart = Number.isFinite(geometryOptions.uStart)
      ? geometryOptions.uStart
      : 0;
    const uEnd = Number.isFinite(geometryOptions.uEnd)
      ? geometryOptions.uEnd
      : 1;
    const capWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.capWorldLength) || 0.0001,
    );
    const pathLength = Math.max(
      0,
      Number(geometryOptions.pathLength) || this.pathLength || 0,
    );
    const tileWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.tileWorldLength) || width || 1,
    );

    const basePositions = [];
    const normals = [];
    const binormals = [];
    const widthDirections = [];
    const tangents = [];
    const arcLengths = [];
    const globalTs = [];
    const acrossValues = [];
    const widthScales = [];
    const scratch = this._createAnimationScratch();
    const vertex = new THREE.Vector3();
    const acrossSegments = this.foldedPath ? FOLD_ACROSS_SEGMENTS : 1;
    const stride = acrossSegments + 1;

    for (let i = 0; i <= pointsPerSegment; i++) {
      const localT = i / pointsPerSegment;
      const globalT = startT + (endT - startT) * localT;
      const frame = this._sampleFrame(curve, frameSamples, globalT);
      const widthScale = widthScaleFn
        ? Math.max(0, Math.min(1, widthScaleFn(localT, globalT)))
        : 1;

      const sampleU = uStart + localT * (uEnd - uStart);
      const edgeNoiseU = this.segmentOffset + frame.arcLength / tileWorldLength;
      const capStartU = frame.arcLength / capWorldLength;
      const capEndU = (pathLength - frame.arcLength) / capWorldLength;
      for (let j = 0; j <= acrossSegments; j++) {
        const v = j / acrossSegments;
        const acrossValue = v - 0.5;
        this._setAnimatedVertexPosition(vertex, frame, width, acrossValue, widthScale, time, strandOffset, scratch);
        positions.push(vertex.x, vertex.y, vertex.z);
        uvs.push(sampleU, v);
        maskVs.push(v);
        edgeNoiseUs.push(edgeNoiseU);
        capStartUs.push(capStartU);
        capEndUs.push(capEndU);
        basePositions.push(frame.point.clone());
        normals.push(frame.normal.clone());
        binormals.push(frame.binormal.clone());
        widthDirections.push((frame.widthDirection || frame.normal).clone());
        tangents.push(frame.tangent.clone());
        arcLengths.push(frame.arcLength);
        globalTs.push(frame.globalT);
        acrossValues.push(acrossValue);
        widthScales.push(widthScale);
      }

      if (i < pointsPerSegment) {
        for (let j = 0; j < acrossSegments; j++) {
          const base = i * stride + j;
          indices.push(base, base + 1, base + stride);
          indices.push(base + 1, base + stride + 1, base + stride);
        }
      }
    }

    const cacheTarget =
      this.helixMode && strandOffset > 0
        ? this._segmentCacheB
        : this._segmentCache;
    cacheTarget[segmentIndex] = {
      basePositions,
      normals,
      binormals,
      widthDirections,
      tangents,
      arcLengths,
      globalTs,
      acrossValues,
      widthScales,
      width,
      strandOffset,
    };

    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("maskV", new THREE.Float32BufferAttribute(maskVs, 1));
    geometry.setAttribute(
      "edgeNoiseU",
      new THREE.Float32BufferAttribute(edgeNoiseUs, 1),
    );
    geometry.setAttribute(
      "capStartU",
      new THREE.Float32BufferAttribute(capStartUs, 1),
    );
    geometry.setAttribute(
      "capEndU",
      new THREE.Float32BufferAttribute(capEndUs, 1),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    return geometry;
  }

  createTubeRibbonSegmentWithCache(
    curve,
    startT,
    endT,
    width,
    time,
    segmentIndex,
    frameSamples,
    pointsPerSegment,
    strandOffset = 0,
    overrideTileManager = null,
    geometryOptions = {},
  ) {
    const geometry = this.createTubeRibbonSegmentGeometryWithCache(
      curve,
      startT,
      endT,
      width,
      time,
      segmentIndex,
      frameSamples,
      pointsPerSegment,
      strandOffset,
      null,
      geometryOptions,
    );

    return this._createSegmentMesh(geometry, segmentIndex, overrideTileManager);
  }

  createTubeRibbonSegmentGeometryWithCache(
    curve,
    startT,
    endT,
    width,
    time,
    segmentIndex,
    frameSamples,
    pointsPerSegment,
    strandOffset = 0,
    _widthScaleFn = null,
    geometryOptions = {},
  ) {
    const geometry = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const maskVs = [];
    const edgeNoiseUs = [];
    const capStartUs = [];
    const capEndUs = [];
    const indices = [];
    const uStart = Number.isFinite(geometryOptions.uStart)
      ? geometryOptions.uStart
      : 0;
    const uEnd = Number.isFinite(geometryOptions.uEnd)
      ? geometryOptions.uEnd
      : 1;
    const capWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.capWorldLength) || 0.0001,
    );
    const pathLength = Math.max(
      0,
      Number(geometryOptions.pathLength) || this.pathLength || 0,
    );
    const tileWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.tileWorldLength) || width || 1,
    );
    const radialSegments = normalizeTubeRadialSegments(this.tubeRadialSegments);
    const ringVertexCount = radialSegments + 1;
    const strandWidthScale = this.helixMode ? this.helixStrandWidth : 1;
    const radius = width * strandWidthScale * this.tubeRadiusScale;
    const hemisphere = this.tubeEndStyle === "hemisphere";
    const capFraction = this.tubeEndStyle !== "open" && this.hasTubeEnds
      && pathLength > 0 && endT > startT
      ? Math.min(0.5, (radius * (hemisphere ? 1 : 2)) / pathLength)
      : 0;
    const ringSamples = getTubeRingSamples(pointsPerSegment, startT, endT, capFraction, hemisphere);
    const tubeTextureJoinOffsetRadians =
      ((this.tubeTextureJoinOffsetDegrees || 0) / 180) * Math.PI;
    this._lastWaveTime = time;

    const basePositions = [];
    const normals = [];
    const binormals = [];
    const widthDirections = [];
    const tangents = [];
    const arcLengths = [];
    const globalTs = [];
    const radialAngles = [];
    const vertexRadii = capFraction && (startT < capFraction || endT > 1 - capFraction)
      ? [] : null;
    const scratch = this._createAnimationScratch();
    const vertex = new THREE.Vector3();
    let previousRing = null;

    for (const localT of ringSamples) {
      const globalT = localT === 1 ? endT : startT + (endT - startT) * localT;
      const frame = this._sampleFrame(curve, frameSamples, globalT);
      const sampleU = uStart + localT * (uEnd - uStart);
      const edgeNoiseU = this.segmentOffset + frame.arcLength / tileWorldLength;
      const capStartU = frame.arcLength / capWorldLength;
      const capEndU = (pathLength - frame.arcLength) / capWorldLength;
      const capProgress = capFraction
        ? clamp01(1 - Math.min(globalT, 1 - globalT) / capFraction)
        : 0;
      const ringRadius = radius * (hemisphere
        ? Math.sqrt(1 - capProgress * capProgress)
        : 1 - capProgress * capProgress);
      const tip = capProgress === 1;
      const ringStart = radialAngles.length;
      const vertexCount = tip ? 1 : ringVertexCount;
      const texturePinch = smoothstep(0.5, 1, capProgress);

      for (let radialIndex = 0; radialIndex < vertexCount; radialIndex++) {
        const theta =
          (radialIndex / radialSegments) * Math.PI * 2 +
          tubeTextureJoinOffsetRadians;
        this._setAnimatedTubeVertexPosition(
          vertex,
          frame,
          ringRadius,
          theta,
          time,
          strandOffset,
          scratch,
        );

        positions.push(vertex.x, vertex.y, vertex.z);
        const mirroredV = getMirroredTubeTextureV(radialIndex, radialSegments);
        uvs.push(sampleU, THREE.MathUtils.lerp(mirroredV, 0.5, texturePinch));
        maskVs.push(0.5);
        edgeNoiseUs.push(edgeNoiseU);
        capStartUs.push(capStartU);
        capEndUs.push(capEndU);
        basePositions.push(frame.point.clone());
        normals.push(frame.normal.clone());
        binormals.push(frame.binormal.clone());
        widthDirections.push((frame.widthDirection || frame.normal).clone());
        tangents.push(frame.tangent.clone());
        arcLengths.push(frame.arcLength);
        globalTs.push(frame.globalT);
        radialAngles.push(theta);
        vertexRadii?.push(ringRadius);
      }

      if (previousRing) {
        for (let radialIndex = 0; radialIndex < radialSegments; radialIndex++) {
          const previous = previousRing.start + (previousRing.tip ? 0 : radialIndex);
          const current = ringStart + (tip ? 0 : radialIndex);
          if (!previousRing.tip) indices.push(previous, previous + 1, current);
          if (!tip) indices.push(previousRing.tip ? previous : previous + 1, current + 1, current);
        }
      }
      previousRing = { start: ringStart, tip };
    }

    const cacheTarget =
      this.helixMode && strandOffset > 0
        ? this._segmentCacheB
        : this._segmentCache;
    cacheTarget[segmentIndex] = {
      surfaceMode: "tube",
      basePositions,
      normals,
      binormals,
      widthDirections,
      tangents,
      arcLengths,
      globalTs,
      radialAngles,
      radius,
      vertexRadii,
      strandOffset,
    };

    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("maskV", new THREE.Float32BufferAttribute(maskVs, 1));
    geometry.setAttribute(
      "edgeNoiseU",
      new THREE.Float32BufferAttribute(edgeNoiseUs, 1),
    );
    geometry.setAttribute(
      "capStartU",
      new THREE.Float32BufferAttribute(capStartUs, 1),
    );
    geometry.setAttribute(
      "capEndU",
      new THREE.Float32BufferAttribute(capEndUs, 1),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    return geometry;
  }

  createMaskedRibbonSegmentWithCache(
    curve,
    startT,
    endT,
    width,
    time,
    segmentIndex,
    frameSamples,
    pointsPerSegment,
    intervalFn,
    strandOffset = 0,
    overrideTileManager = null,
    geometryOptions = {},
  ) {
    const geometry = new THREE.BufferGeometry();
    const positions = [];
    const uvs = [];
    const maskVs = [];
    const edgeNoiseUs = [];
    const capStartUs = [];
    const capEndUs = [];
    const indices = [];
    const uStart = Number.isFinite(geometryOptions.uStart)
      ? geometryOptions.uStart
      : 0;
    const uEnd = Number.isFinite(geometryOptions.uEnd)
      ? geometryOptions.uEnd
      : 1;
    const capWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.capWorldLength) || 0.0001,
    );
    const pathLength = Math.max(
      0,
      Number(geometryOptions.pathLength) || this.pathLength || 0,
    );
    const tileWorldLength = Math.max(
      0.0001,
      Number(geometryOptions.tileWorldLength) || width || 1,
    );

    const basePositions = [];
    const normals = [];
    const binormals = [];
    const widthDirections = [];
    const tangents = [];
    const arcLengths = [];
    const globalTs = [];
    const acrossValues = [];
    const widthScales = [];
    const scratch = this._createAnimationScratch();
    const left = new THREE.Vector3();
    const right = new THREE.Vector3();

    for (let i = 0; i <= pointsPerSegment; i++) {
      const localT = i / pointsPerSegment;
      const globalT = startT + (endT - startT) * localT;
      const frame = this._sampleFrame(curve, frameSamples, globalT);
      const [rawVStart, rawVEnd] = intervalFn
        ? intervalFn(localT, globalT, frame)
        : [0, 1];
      const vStart = clamp01(Math.min(rawVStart, rawVEnd));
      const vEnd = clamp01(Math.max(rawVStart, rawVEnd));
      const acrossStart = vStart - 0.5;
      const acrossEnd = vEnd - 0.5;

      this._setAnimatedVertexPosition(
        left,
        frame,
        width,
        acrossStart,
        1,
        time,
        strandOffset,
        scratch,
      );
      this._setAnimatedVertexPosition(
        right,
        frame,
        width,
        acrossEnd,
        1,
        time,
        strandOffset,
        scratch,
      );

      positions.push(left.x, left.y, left.z);
      positions.push(right.x, right.y, right.z);
      const sampleU = uStart + localT * (uEnd - uStart);
      const edgeNoiseU = this.segmentOffset + frame.arcLength / tileWorldLength;
      const capStartU = frame.arcLength / capWorldLength;
      const capEndU = (pathLength - frame.arcLength) / capWorldLength;
      uvs.push(sampleU, vStart);
      uvs.push(sampleU, vEnd);
      maskVs.push(vStart, vEnd);
      edgeNoiseUs.push(edgeNoiseU);
      edgeNoiseUs.push(edgeNoiseU);
      capStartUs.push(capStartU);
      capStartUs.push(capStartU);
      capEndUs.push(capEndU);
      capEndUs.push(capEndU);

      for (const acrossValue of [acrossStart, acrossEnd]) {
        basePositions.push(frame.point.clone());
        normals.push(frame.normal.clone());
        binormals.push(frame.binormal.clone());
        widthDirections.push((frame.widthDirection || frame.normal).clone());
        tangents.push(frame.tangent.clone());
        arcLengths.push(frame.arcLength);
        globalTs.push(frame.globalT);
        acrossValues.push(acrossValue);
        widthScales.push(1);
      }

      if (i < pointsPerSegment) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const cacheTarget =
      this.helixMode && strandOffset > 0
        ? this._segmentCacheB
        : this._segmentCache;
    cacheTarget[segmentIndex] = {
      basePositions,
      normals,
      binormals,
      widthDirections,
      tangents,
      arcLengths,
      globalTs,
      acrossValues,
      widthScales,
      width,
      strandOffset,
    };

    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("maskV", new THREE.Float32BufferAttribute(maskVs, 1));
    geometry.setAttribute(
      "edgeNoiseU",
      new THREE.Float32BufferAttribute(edgeNoiseUs, 1),
    );
    geometry.setAttribute(
      "capStartU",
      new THREE.Float32BufferAttribute(capStartUs, 1),
    );
    geometry.setAttribute(
      "capEndU",
      new THREE.Float32BufferAttribute(capEndUs, 1),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    return this._createSegmentMesh(geometry, segmentIndex, overrideTileManager);
  }

  /**
   * Full rebuild update (expensive - recreates all geometry)
   * @deprecated Use updateWaveAnimation for efficient animation updates
   */
  update(time) {
    if (this.lastPoints.length >= 2) {
      this.buildFromPoints(this.lastPoints, this.lastWidth, time);
    }
  }

  /**
   * Efficient in-place wave animation update
   * Only modifies vertex positions without recreating geometry or materials
   * Handles both Standard Ribbon and helix modes
   * @param {number|null} time - Wave time, or null to keep the current wave phase
   * @param {number|null} tubeJoinOffsetDegrees - Animated seam angle, or null for the manual angle
   */
  updateWaveAnimation(time, tubeJoinOffsetDegrees = this._animatedTubeJoinOffsetDegrees) {
    if (this.meshSegments.length === 0 || this._segmentCache.length === 0) {
      return;
    }

    const previousOffset = this._animatedTubeJoinOffsetDegrees;
    this._animatedTubeJoinOffsetDegrees = this.surfaceMode === "tube" ? tubeJoinOffsetDegrees : null;
    const updatesTubeJoin = this.surfaceMode === "tube"
      && (this._animatedTubeJoinOffsetDegrees !== null || previousOffset !== null);
    if (!updatesTubeJoin && (!this.undulationEnabled || time === null)) {
      return;
    }

    this._lastWaveTime = time ?? this._lastWaveTime;
    // Cached angles already include the manual Join Offset.
    const angleDelta = this._animatedTubeJoinOffsetDegrees === null ? 0
      : THREE.MathUtils.degToRad(this._animatedTubeJoinOffsetDegrees - this.tubeTextureJoinOffsetDegrees);

    // Update strand A (Standard Ribbon or helix strand A)
    this._updateStrandAnimation(
      this.meshSegments,
      this._segmentCache,
      this._lastWaveTime,
      angleDelta,
      updatesTubeJoin,
    );

    // Update strand B (helix mode only)
    if (
      this.helixMode &&
      this.helixMeshSegmentsB.length > 0 &&
      this._segmentCacheB.length > 0
    ) {
      this._updateStrandAnimation(
        this.helixMeshSegmentsB,
        this._segmentCacheB,
        this._lastWaveTime,
        angleDelta,
        updatesTubeJoin,
      );
    }
  }

  /**
   * Update vertex positions for a single strand (flat or helix)
   * @param {Array<THREE.Mesh>} meshes - The mesh segments to update
   * @param {Array} cache - The segment cache array
   * @param {number} time - Current animation time
   * @param {number} angleDelta - Tube rotation relative to the cached angles, in radians
   * @param {boolean} updatesTubeJoin - Whether to refresh the Tube normals
   */
  _updateStrandAnimation(meshes, cache, time, angleDelta, updatesTubeJoin) {
    const vertexPosition = new THREE.Vector3();
    const scratch = this._createAnimationScratch();

    for (let segIdx = 0; segIdx < meshes.length; segIdx++) {
      const mesh = meshes[segIdx];
      const segCache = cache[segIdx];

      if (!mesh || !segCache) continue;

      const positionAttr = mesh.geometry.attributes.position;
      const positions = positionAttr.array;
      const {
        basePositions,
        normals,
        binormals,
        widthDirections,
        tangents,
        arcLengths,
        globalTs,
        acrossValues,
        widthScales,
        waveScales,
        width,
        strandOffset,
        surfaceMode,
        radialAngles,
        radius,
        vertexRadii,
      } = segCache;

      for (let i = 0; i < basePositions.length; i++) {
        const frame = {
          point: basePositions[i],
          normal: normals[i],
          binormal: binormals[i],
          widthDirection: widthDirections[i],
          tangent: tangents[i],
          arcLength: arcLengths[i],
          globalT: globalTs[i],
          waveScale: waveScales?.[i],
        };

        if (surfaceMode === "tube") {
          this._setAnimatedTubeVertexPosition(
            vertexPosition,
            frame,
            vertexRadii?.[i] ?? radius,
            radialAngles[i] + angleDelta,
            time,
            strandOffset,
            scratch,
          );
        } else {
          this._setAnimatedVertexPosition(
            vertexPosition,
            frame,
            width,
            acrossValues[i],
            widthScales[i],
            time,
            strandOffset,
            scratch,
          );
        }

        const idx = i * 3;
        positions[idx] = vertexPosition.x;
        positions[idx + 1] = vertexPosition.y;
        positions[idx + 2] = vertexPosition.z;
      }

      // Flag buffer as needing GPU upload
      positionAttr.needsUpdate = true;

      // Recompute vertex normals for correct lighting
      if (surfaceMode !== "tube" || updatesTubeJoin || vertexRadii) {
        mesh.geometry.computeVertexNormals();
      }
    }
  }

  cleanupOldMesh() {
    // Clean up strand A segmented meshes
    this.meshSegments.forEach((mesh) => {
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) mesh.material.dispose();
      this.scene.remove(mesh);
    });
    this.meshSegments = [];
    this._segmentCache = [];

    // Clean up strand B (helix mode)
    this.helixMeshSegmentsB.forEach((mesh) => {
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) mesh.material.dispose();
      this.scene.remove(mesh);
    });
    this.helixMeshSegmentsB = [];
    this._segmentCacheB = [];
  }

  dispose() {
    this.cleanupOldMesh();
    this.lastPoints = [];
  }

  // Utility methods for drawing-to-ribbon conversion
  normalizeDrawingPoints(points) {
    if (points.length < 2) return points;

    // Find bounds of the drawing
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;

    points.forEach((p) => {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    });

    const width = maxX - minX;
    const height = maxY - minY;
    const centerX = minX + width / 2;
    const centerY = minY + height / 2;

    // Scale factor to normalize to [-4, 4] range
    const maxDimension = Math.max(width, height);
    const scale = maxDimension > 0 ? 8 / maxDimension : 1;

    // Normalize points to center and scale
    return points.map((p) => ({
      x: (p.x - centerX) * scale,
      y: (p.y - centerY) * scale * -1, // Flip Y axis to match THREE.js coordinates
    }));
  }

  /**
   * Remove duplicate/near-duplicate points that could cause CatmullRom degeneracy
   * NOTE: if duplicate points slip through the capture filter (2px), they'll be caught here after normalization.
   * @param {Array<THREE.Vector3>} points - Array of 3D points
   * @param {number} minDist - Minimum distance between consecutive points
   * @returns {Array<THREE.Vector3>} Cleaned points array
   */
  sanitizePoints(points, minDist = 0.001) {
    if (points.length < 2) return points;

    const cleaned = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const dist = points[i].distanceTo(cleaned[cleaned.length - 1]);
      if (dist >= minDist) {
        cleaned.push(points[i]);
      }
    }

    if (cleaned.length < 2) {
      console.warn("[Ribbon] After sanitization, not enough distinct points:", {
        original: points.length,
        cleaned: cleaned.length,
      });
    }

    return cleaned;
  }

  smoothPoints(points, numSamples = 100) {
    if (points.length < 2) return points;

    const curve = new CatmullRomCurve3(points, false, "centripetal");
    const smoothed = [];

    for (let i = 0; i < numSamples; i++) {
      smoothed.push(curve.getPoint(i / (numSamples - 1)));
    }

    return smoothed;
  }

  createRibbonFromDrawing(drawPoints) {
    if (drawPoints.length < 2) return;

    // console.log('[Ribbon] Starting createRibbonFromDrawing', {
    //     inputPoints: drawPoints.length
    // });

    // Convert 2D screen points to normalized coordinates
    const normalizedPoints = this.normalizeDrawingPoints(drawPoints);
    // console.log('[Ribbon] Normalized points', {
    //     count: normalizedPoints.length,
    //     sample: normalizedPoints.slice(0, 3)
    // });

    // Create 3D points from normalized 2D points (all with same Z value)
    const points3D = normalizedPoints.map(
      (p) => new THREE.Vector3(p.x, p.y, 0),
    );
    // console.log('[Ribbon] Created 3D points', {
    //     count: points3D.length
    // });

    // Sanitize points to remove duplicates that could cause CatmullRom degeneracy
    const sanitizedPoints = this.sanitizePoints(points3D);

    // Apply smoothing
    const smoothedPoints = this.smoothPoints(sanitizedPoints, 150);
    // console.log('[Ribbon] Smoothed points', {
    //     count: smoothedPoints.length
    // });

    // Build ribbon
    // console.log('[Ribbon] Building ribbon from points...');
    const result = this.buildFromPoints(smoothedPoints, 1.2);
    // console.log('[Ribbon] Ribbon build complete', {
    //     segmentCount: this.meshSegments.length,
    //     result: result ? 'success' : 'no result'
    // });

    return result;
  }
}
