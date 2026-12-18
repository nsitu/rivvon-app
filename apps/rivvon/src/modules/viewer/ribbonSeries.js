/**
 * RibbonSeries - Manages multiple ribbons rendered together with continuous texturing
 */

import { Box3, Group, Vector3 } from "three";
import { Ribbon } from "./ribbon.js";
import { DEFAULT_CAP_STYLE } from "./capStyle.js";
import {
  projectPathsToSphere, samplePathsForSphericalProjection,
  getSphericalProjectionArtworkAspectRatio, deriveSphericalProjectionLatitudeBounds,
} from "./sphericalProjection.js";
import { repeatPathGrid, assertGridRepeatGeometryBudget } from "./gridRepeat.js";
import { GRID_REPEAT_DEFAULTS } from '../../../../../packages/shared-types/src/gridRepeat.js';
import { samplePathSmoothing, sampleSplitPathSmoothing } from "./pathSmoothing.js";
import { DEFAULT_CUSP_SPLIT_ANGLE, getSplitCuspEndpoints, resolveCuspPaths, splitAtCusps2D } from "./cuspSplitter.js";
import { groupCuspSections } from "./ribbonCuspGeometry.js";
import { createFoldedPath } from "./ribbonFoldGeometry.js";
import { createJointedPath } from "./ribbonJointGeometry.js";
import { smoothSimplifiedStroke } from "./strokeSmoothing.js";
import { buildRibbonWeaveProfiles } from "./ribbonWeaving.js";
import {
  calculatePolylineLength,
  getProceduralSourceFrame,
} from "./proceduralPaths.js";

const TEXTURE_ORIENTATION_EPSILON = 0.000001;
const TEXTURE_ORIENTATION_SAMPLE_COUNT = 9;
const ARTWORK_FACING_NORMAL = new Vector3(0, 0, 1);

function yieldToBrowser() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => setTimeout(resolve, 0));
      return;
    }

    setTimeout(resolve, 0);
  });
}

export class RibbonSeries {
  /**
   * Create a new ribbon series
   * @param {THREE.Scene} scene - The Three.js scene to add ribbons to
   */
  constructor(scene) {
    this.scene = scene;
    this.ribbons = []; // Array of Ribbon instances
    this.tileManager = null;
    this.tileManagers = []; // Array of TileManagers for multi-texture mode
    this.tubeTextureJoinOffsetDegrees = 0;
    this.totalSegmentCount = 0; // For tracking total segments across all ribbons
    this.sourcePathsPoints = []; // Preserve original source paths for geometry mode rebuilds
    this.svgNodes = null;
    this.captureControlPaths = null;
    this.lastPathsPoints = []; // Store for animation updates
    this.lastWidth = 1;
    this._flowMaterials = []; // Track materials for flow updates
    this._flowMaterialsTransitioning = false;
    this._flowMaterialTransitionId = 0;
    this._flowWasActive = null; // Track last flow state (null = not yet initialized)
    this._lastFlowWrapStats = null;
    this._resolvedSphericalProjectionRadius = null;
    this.projectionArtworkAspectRatio = 1;
    this.proceduralSource = null;
    this._proceduralDebug = null;
    this._layoutDebug = null;
    this.normalizeTextureOrientation = true;

    // Round-robin mapping: each entry is { ribbon, strand, tileManager }
    this._strandTileManagerMap = [];

    // Shared transform root so head tracking can move the artwork
    // without touching the background or other scene content.
    this._bounds = new Box3();
    this._pivotCenter = new Vector3();
    this._transformRoot = new Group();
    this._transformRoot.name = "RibbonSeriesRoot";
    this._contentGroup = new Group();
    this._contentGroup.name = "RibbonSeriesContent";
    this._transformRoot.add(this._contentGroup);
    this.scene.add(this._transformRoot);

    // Helix mode options (forwarded to each Ribbon)
    this._helixOptions = {
      helixMode: false,
      helixRadius: 0.2,
      helixPitch: 9.0,
      helixStrandWidth: 0.5,
      ribbonWidthScale: 1,
      surfaceMode: "ribbon",
      faceOnRibbonEnabled: false,
      adaptiveCornerTwistEnabled: false,
      adaptiveCornerTwistStrength: 1,
      adaptiveCornerTwistThreshold: 0.35,
      adaptiveCornerTwistTransitionLength: 0.5,
      adaptiveCornerTwistAtCusps: true,
      ribbonWeavingEnabled: false,
      ribbonWeavingHeight: 1,
      ribbonWeavingTransitionLength: 1,
      ribbonWeavingAtCusps: false,
      ribbonWeavingMeetAtCusps: false,
      tubeRadiusScale: 0.5,
      tubeRadialSegments: 8,
      tubeEndStyle: "open",
      undulationEnabled: true,
      capStyle: DEFAULT_CAP_STYLE,
      cornerNarrowingEnabled: false,
      pathSmoothingAmount: 1,
      cuspSplittingEnabled: true,
      cuspFoldEnabled: false,
      cuspJointEnabled: false,
      cuspFoldRadius: 0.15,
      cuspAdaptiveEnabled: false,
      cuspAdaptiveFoldAngle: 30,
      cuspAdaptiveSplitAngle: 60,
      cuspSplitAngle: DEFAULT_CUSP_SPLIT_ANGLE,
      ...GRID_REPEAT_DEFAULTS,
      sphericalProjectionEnabled: false,
      sphericalProjectionRadius: null,
      sphericalProjectionWrapDegrees: null,
      sphericalProjectionLowerLatitudeDegrees: null,
      sphericalProjectionUpperLatitudeDegrees: null,
    };
  }

  /**
   * Set helix mode parameters, forwarded to all child ribbons
   * @param {object} options - { helixMode, helixRadius, helixPitch, helixStrandWidth, ribbonWidthScale, surfaceMode, capStyle, cornerNarrowingEnabled, undulationEnabled }
   * @returns {RibbonSeries} this for chaining
   */
  setHelixOptions(options = {}) {
    Object.assign(this._helixOptions, options);
    // Forward to all existing ribbons
    for (const ribbon of this.ribbons) {
      ribbon.setHelixOptions(this.proceduralSource
        ? { ...this._helixOptions, faceOnRibbonEnabled: false }
        : this._helixOptions);
    }
    return this;
  }

  /**
   * Set the tile manager for texturing (single-texture mode)
   * @param {TileManager} tileManager - The tile manager instance
   * @returns {RibbonSeries} this for chaining
   */
  setTileManager(tileManager) {
    this.tileManager = tileManager;
    this.tileManagers = [tileManager];
    return this;
  }

  /**
   * Set multiple tile managers for multi-texture mode.
   * Textures are distributed round-robin across strands.
   * @param {TileManager[]} tileManagers - Array of TileManager instances
   * @returns {RibbonSeries} this for chaining
   */
  setTileManagers(tileManagers) {
    this.tileManagers = tileManagers;
    this.tileManager = tileManagers[0] || null;
    return this;
  }

  setNormalizeTextureOrientation(enabled) {
    this.normalizeTextureOrientation = !!enabled;
    this._applyTextureOrientationToRibbons(this.lastPathsPoints);
    return this;
  }

  setVisible(visible) {
    this._transformRoot.visible = !!visible;
    return this;
  }

  _clonePaths(pathsPoints = []) {
    return pathsPoints.map((points) => points.map((point) => point.clone()));
  }

  _calculateTextureOrientationMirrors(pathsPoints = []) {
    // A Möbius band has no global facing side; retain its intrinsic V axis.
    if (!this.normalizeTextureOrientation || this.proceduralSource?.type === "mobius") {
      return pathsPoints.map(() => false);
    }

    return pathsPoints.map((points) => {
      if (!Array.isArray(points) || points.length < 2) {
        return false;
      }

      const pathLength = calculatePolylineLength(points);
      if (
        !Number.isFinite(pathLength) ||
        pathLength <= TEXTURE_ORIENTATION_EPSILON
      ) {
        return false;
      }

      const probeRibbon = new Ribbon(this._contentGroup);
      probeRibbon.setHelixOptions({
        ...this._helixOptions,
        faceOnRibbonEnabled: !this.proceduralSource && this._helixOptions.faceOnRibbonEnabled,
        sphericalProjectionRadius:
          this._resolvedSphericalProjectionRadius ||
          this._helixOptions.sphericalProjectionRadius,
      });
      probeRibbon.pathLength = pathLength;

      const curve = probeRibbon.createCurveFromPoints(points);
      const frameSamples = probeRibbon.createFrameSamples(
        curve,
        Math.max(2, TEXTURE_ORIENTATION_SAMPLE_COUNT),
      );
      // Face-on ribbons have their V axis in XY, so use artwork up as the
      // stable reference for Normalize Orientation instead of artwork depth.
      const orientationReference = curve.faceOnRibbon
        ? new Vector3(0, 1, 0)
        : ARTWORK_FACING_NORMAL;
      let score = 0;
      let sampleTotal = 0;

      for (let i = 0; i < TEXTURE_ORIENTATION_SAMPLE_COUNT; i += 1) {
        const t =
          TEXTURE_ORIENTATION_SAMPLE_COUNT === 1
            ? 0.5
            : i / (TEXTURE_ORIENTATION_SAMPLE_COUNT - 1);
        const frame = probeRibbon._sampleFrame(curve, frameSamples, t);
        const widthDirection = frame?.widthDirection || frame?.normal;

        if (
          !widthDirection ||
          widthDirection.lengthSq() <= TEXTURE_ORIENTATION_EPSILON
        ) {
          continue;
        }

        score += widthDirection.clone().normalize().dot(orientationReference);
        sampleTotal += 1;
      }

      return sampleTotal > 0 && score < -TEXTURE_ORIENTATION_EPSILON;
    });
  }

  _applyTextureOrientationToRibbons(pathsPoints = []) {
    const mirrors = this._calculateTextureOrientationMirrors(pathsPoints);
    let ribbonIndex = 0;

    for (let pathIndex = 0; pathIndex < pathsPoints.length; pathIndex += 1) {
      const points = pathsPoints[pathIndex];
      if (!Array.isArray(points) || points.length < 2) {
        continue;
      }

      const ribbon = this.ribbons[ribbonIndex];
      if (ribbon) {
        ribbon.setTextureOrientationMirrorY(mirrors[pathIndex]);
      }
      ribbonIndex += 1;
    }
  }

  _resolveGeometryPaths(pathsPoints, width = this.lastWidth, options = this._helixOptions) {
    const sourcePaths = this._clonePaths(pathsPoints);
    const faceOnTreatmentAvailable = options.faceOnRibbonEnabled
      && !options.helixMode && options.surfaceMode !== "tube" && !options.sphericalProjectionEnabled;
    const jointEnabled = options.cuspJointEnabled && faceOnTreatmentAvailable;
    const adaptiveEnabled = !jointEnabled && options.cuspAdaptiveEnabled && faceOnTreatmentAvailable;
    const foldEnabled = !jointEnabled && (options.cuspFoldEnabled || adaptiveEnabled) && faceOnTreatmentAvailable;
    const connectedCusps = foldEnabled || jointEnabled;
    const foldAngle = Math.min(options.cuspAdaptiveFoldAngle ?? 30, options.cuspAdaptiveSplitAngle ?? 60);
    const cuspAngle = adaptiveEnabled
      ? Math.max(options.cuspAdaptiveFoldAngle ?? 30, options.cuspAdaptiveSplitAngle ?? 60)
      : options.cuspSplitAngle ?? DEFAULT_CUSP_SPLIT_ANGLE;
    const cuspSplittingEnabled = options.cuspSplittingEnabled !== false || connectedCusps;
    // Keep the established settings key for compatibility with saved SVG scenes.
    const smoothingEnabled = !!options.svgSmoothNodesEnabled;
    let cuspPaths = [];
    if (cuspSplittingEnabled || !smoothingEnabled) {
      if (this.captureControlPaths?.length) {
        cuspPaths = this.captureControlPaths.flatMap(path => {
          const parts = path.passthrough ? [path.points] : smoothSimplifiedStroke(path.points, { cuspAngle, cuspSplittingEnabled });
          // Classify captured cusps using the same control points that selected
          // the section boundaries, before rounding changes their tangents.
          const foldStarts = adaptiveEnabled && !path.passthrough
            ? getSplitCuspEndpoints(splitAtCusps2D(path.points, cuspAngle)
                .map(part => part.map(point => new Vector3(point.x, point.y, 0))), foldAngle)
            : [];
          return parts.map((part, index) => ({
            points: part.map(point => new Vector3(point.x, point.y, 0)),
            splitCusps: { start: index > 0, end: index < parts.length - 1 },
            foldAtStart: adaptiveEnabled ? !!foldStarts[index]?.start : undefined,
          }));
        });
        // Keep the original captured coordinates exactly at the default angle.
        if (cuspSplittingEnabled && cuspAngle === DEFAULT_CUSP_SPLIT_ANGLE) {
          cuspPaths = cuspPaths.length === sourcePaths.length
            ? cuspPaths.map((path, index) => ({ ...path, points: sourcePaths[index] }))
            : resolveCuspPaths(sourcePaths, cuspAngle, true, connectedCusps);
        }
      } else {
        cuspPaths = resolveCuspPaths(sourcePaths, cuspAngle, cuspSplittingEnabled, connectedCusps);
      }
    }
    if (adaptiveEnabled) {
      const foldStarts = getSplitCuspEndpoints(cuspPaths.map(path => path.points), foldAngle);
      cuspPaths = cuspPaths.map((path, index) => ({
        ...path,
        foldAtStart: path.foldAtStart ?? (path.splitCusps.start && foldStarts[index].start),
      }));
    }
    const smoothPaths = smoothingEnabled
      ? (cuspSplittingEnabled
          ? sampleSplitPathSmoothing(cuspPaths, this.svgNodes, this.captureControlPaths, cuspAngle, options.pathSmoothingAmount)
          : samplePathSmoothing(sourcePaths, this.svgNodes, this.captureControlPaths, options.pathSmoothingAmount))
      : [];
    if (!smoothPaths.length && !cuspPaths.length) {
      cuspPaths = resolveCuspPaths(sourcePaths, cuspAngle, cuspSplittingEnabled, connectedCusps);
    }
    const sourceDescriptors = smoothPaths.length
      ? smoothPaths.map(path => ({ points: path.points, splineNodes: path.nodes, closed: path.closed, splitCusps: path.splitCusps, foldAtStart: path.foldAtStart }))
      : cuspPaths.map(path => ({ ...path, closed: false }));
    let descriptors = repeatPathGrid(connectedCusps ? groupCuspSections(sourceDescriptors) : sourceDescriptors, options, width);
    let buildPaths = descriptors.map(path => path.points);
    const artworkAspectRatio = getSphericalProjectionArtworkAspectRatio(buildPaths);
    const latitudeBounds = options.sphericalProjectionVerticalWrapAuto === true
      ? deriveSphericalProjectionLatitudeBounds(options.sphericalProjectionWrapDegrees, artworkAspectRatio)
      : { lower: options.sphericalProjectionLowerLatitudeDegrees, upper: options.sphericalProjectionUpperLatitudeDegrees };
    const projectionOptions = {
      radius: options.sphericalProjectionRadius,
      wrapDegrees: options.sphericalProjectionWrapDegrees,
      lowerLatitudeDegrees: latitudeBounds.lower,
      upperLatitudeDegrees: latitudeBounds.upper,
    };

    if (options.gridRepeatEnabled && options.sphericalProjectionEnabled) {
      descriptors = samplePathsForSphericalProjection(descriptors, projectionOptions);
      buildPaths = descriptors.map(path => path.points);
    }
    const closedPaths = descriptors.map(path => path.closed);
    const effectiveWidth = options.surfaceMode === 'tube' ? width : width * (options.ribbonWidthScale ?? 1);
    if (!options.sphericalProjectionEnabled) {
      const foldedPaths = foldEnabled ? descriptors.map(path => createFoldedPath(
        path.points, path.cuspIndices, effectiveWidth, options.cuspFoldRadius, options.ribbonPathAlignmentMode,
      )) : [];
      const jointedPaths = jointEnabled ? descriptors.map(path => createJointedPath(path.points, path.cuspIndices, effectiveWidth)) : [];
      assertGridRepeatGeometryBudget(buildPaths, effectiveWidth, options, foldedPaths, jointedPaths);
      let weaveProfiles;
      if (options.ribbonWeavingEnabled && options.faceOnRibbonEnabled
          && !options.helixMode && options.surfaceMode !== "tube") {
        const weavePaths = descriptors.map((path, index) => {
          if (path.points.length < 2 || foldedPaths[index] || jointedPaths[index]) return path;
          const probe = new Ribbon(null);
          probe.closedSpline = path.closed;
          probe.splineNodes = path.splineNodes;
          probe.setHelixOptions(options);
          return { ...path, curve: probe.createCurveFromPoints(path.points) };
        });
        weaveProfiles = buildRibbonWeaveProfiles(weavePaths, effectiveWidth, options);
      }
      return {
        sourcePaths,
        resolvedPaths: buildPaths,
        closedPaths,
        splineNodes: descriptors.map(path => path.splineNodes),
        splitCusps: descriptors.map(path => path.splitCusps),
        weaveProfiles,
        foldedPaths,
        jointedPaths,
        sphericalProjectionRadius: null,
        artworkAspectRatio,
      };
    }

    const { radius, paths } = projectPathsToSphere(buildPaths, projectionOptions);
    assertGridRepeatGeometryBudget(paths, effectiveWidth, options);

    return {
      sourcePaths,
      resolvedPaths: paths,
      closedPaths,
      sphericalProjectionRadius: radius,
      artworkAspectRatio,
    };
  }

  _updateTransformRoot(pathsPoints) {
    this._bounds.makeEmpty();

    for (const points of pathsPoints) {
      for (const point of points) {
        this._bounds.expandByPoint(point);
      }
    }

    if (this._bounds.isEmpty()) {
      this._pivotCenter.set(0, 0, 0);
    } else {
      this._bounds.getCenter(this._pivotCenter);
    }

    this._transformRoot.position.copy(this._pivotCenter);
    this._contentGroup.position.copy(this._pivotCenter).multiplyScalar(-1);
    this._contentGroup.quaternion.identity();
    this._contentGroup.scale.setScalar(1);
    this._transformRoot.updateMatrixWorld(true);
  }

  /**
   * Build ribbons from multiple path point arrays
   * @param {Array<Array<THREE.Vector3>>} pathsPoints - Array of point arrays (one per path)
   * @param {number} width - Ribbon width
   * @param {number} time - Animation time
   * @returns {Array<Ribbon>} The created ribbons
   */
  buildFromMultiplePaths(pathsPoints, width = 1, time = 0, preparedGeometry = null) {
    if (!pathsPoints || pathsPoints.length === 0) {
      console.warn("[RibbonSeries] No paths provided");
      return [];
    }

    // console.log('[RibbonSeries] Building from', pathsPoints.length, 'paths');

    const { sourcePaths, resolvedPaths, sphericalProjectionRadius, closedPaths, splineNodes, splitCusps, weaveProfiles, foldedPaths, jointedPaths, artworkAspectRatio } =
      preparedGeometry || this._resolveGeometryPaths(pathsPoints, width);

    // Clean up existing ribbons first
    this.cleanup();
    this.proceduralSource = null;
    this._proceduralDebug = null;

    // Store both the original source geometry and the resolved build geometry.
    this.sourcePathsPoints = this._clonePaths(sourcePaths);
    this.lastPathsPoints = this._clonePaths(resolvedPaths);
    this.lastWidth = width;
    this._resolvedSphericalProjectionRadius = sphericalProjectionRadius;
    this.projectionArtworkAspectRatio = artworkAspectRatio;
    this._updateTransformRoot(this.lastPathsPoints);

    const effectiveWidth = this._getEffectiveSurfaceWidth(width);

    let segmentOffset = 0; // Track cumulative segment count for texture continuity
    const N = this.tileManagers.length; // Number of available TileManagers
    let textureIndex = 0; // Running index for round-robin TileManager assignment
    const textureOrientationMirrors = this._calculateTextureOrientationMirrors(
      this.lastPathsPoints,
    );

    for (let i = 0; i < this.lastPathsPoints.length; i++) {
      const points = this.lastPathsPoints[i];

      if (points.length < 2) {
        console.warn(
          `[RibbonSeries] Path ${i} has insufficient points, skipping`,
        );
        continue;
      }

      const ribbon = new Ribbon(this._contentGroup);
      ribbon.closedSpline = closedPaths[i] === true;
      // Use the authored spline directly unless projection required dense input.
      ribbon.splineNodes = splineNodes?.[i] ?? null;
      ribbon.splitCusps = splitCusps?.[i] ?? null;
      ribbon.weaveProfile = weaveProfiles?.[i] ?? [];
      ribbon.foldedPath = foldedPaths?.[i] ?? null;
      ribbon.jointedPath = jointedPaths?.[i] ?? null;

      // Assign TileManager for strand A via round-robin
      const tmA =
        N > 0 ? this.tileManagers[textureIndex % N] : this.tileManager;
      if (tmA) {
        ribbon.setTileManager(tmA);
      }
      this._strandTileManagerMap.push({
        ribbon,
        strand: "A",
        tileManager: tmA,
      });
      textureIndex++;

      // Apply helix options before building
      ribbon.setHelixOptions({
        ...this._helixOptions,
        sphericalProjectionRadius,
      });

      // If helix mode and multiple textures, assign strand B a different TileManager
      if (this._helixOptions.helixMode && N > 1) {
        const tmB = this.tileManagers[textureIndex % N];
        ribbon.setTileManagerB(tmB);
        this._strandTileManagerMap.push({
          ribbon,
          strand: "B",
          tileManager: tmB,
        });
        textureIndex++;
      } else if (this._helixOptions.helixMode) {
        // Single texture: strand B uses same TileManager (existing behavior)
        this._strandTileManagerMap.push({
          ribbon,
          strand: "B",
          tileManager: tmA,
        });
      }

      // Set segment offset for continuous texture indexing
      ribbon.setSegmentOffset(segmentOffset);
      ribbon.setTextureOrientationMirrorY(textureOrientationMirrors[i]);

      // Build the ribbon
      ribbon.buildFromPoints(points, effectiveWidth, time);

      // Update offset for next ribbon
      segmentOffset += ribbon.meshSegments.length;

      this.ribbons.push(ribbon);

      // console.log(`[RibbonSeries] Ribbon ${i}: ${ribbon.meshSegments.length} segments, offset was ${segmentOffset - ribbon.meshSegments.length}`);
    }

    this.totalSegmentCount = segmentOffset;
    this._layoutDebug = this._collectLayoutDebugInfo();
    //console.log(`[RibbonSeries] Total segments across all ribbons: ${this.totalSegmentCount}`);

    return this.ribbons;
  }

  /**
   * Build a single ribbon (for backward compatibility)
   * @param {Array<THREE.Vector3>} points - Array of points for a single path
   * @param {number} width - Ribbon width
   * @param {number} time - Animation time
   * @returns {Array<Ribbon>} The created ribbon (in array for consistency)
   */
  buildFromPoints(points, width = 1, time = 0) {
    return this.buildFromMultiplePaths([points], width, time);
  }

  _getEffectiveSurfaceWidth(width = 1) {
    if (this.proceduralSource?.type === "mobius") {
      return this.proceduralSource.settings.width;
    }
    if (this._helixOptions.surfaceMode === "tube") {
      return width;
    }

    const ribbonWidthScale = Number.isFinite(
      this._helixOptions.ribbonWidthScale,
    )
      ? this._helixOptions.ribbonWidthScale
      : 1;

    return width * ribbonWidthScale;
  }

  _getProceduralPathMetrics(
    pathsPoints,
    effectiveWidth,
    maxPathLengths = [],
    pathLengths = [],
  ) {
    const safeWidth = Math.max(0.01, effectiveWidth || 1);

    return pathsPoints.map((points, index) => {
      const pathLength = Number.isFinite(pathLengths[index])
        ? pathLengths[index]
        : calculatePolylineLength(points);
      const maxPathLength = Math.max(
        pathLength,
        Number(maxPathLengths[index]) || pathLength,
      );

      return {
        pathIndex: index,
        pathLength,
        maxPathLength,
        activeSegmentCount: Math.max(1, Math.ceil(pathLength / safeWidth)),
        maxSegmentCount: Math.max(1, Math.ceil(maxPathLength / safeWidth)),
      };
    });
  }

  _createProceduralDebug(pathMetrics, sourceDebug = null) {
    const pathLength = pathMetrics.reduce(
      (sum, metrics) => sum + metrics.pathLength,
      0,
    );
    const maxPathLength = pathMetrics.reduce(
      (sum, metrics) => sum + metrics.maxPathLength,
      0,
    );
    const activeSegmentCount = pathMetrics.reduce(
      (sum, metrics) => sum + metrics.activeSegmentCount,
      0,
    );
    const maxSegmentCount = pathMetrics.reduce(
      (sum, metrics) => sum + metrics.maxSegmentCount,
      0,
    );

    return {
      pathLength,
      maxPathLength,
      activeSegmentCount,
      maxSegmentCount,
      inactiveSegmentCount: Math.max(0, maxSegmentCount - activeSegmentCount),
      paths: pathMetrics.map((metrics) => ({
        pathIndex: metrics.pathIndex,
        pathLength: metrics.pathLength,
        maxPathLength: metrics.maxPathLength,
        activeSegmentCount: metrics.activeSegmentCount,
        maxSegmentCount: metrics.maxSegmentCount,
        inactiveSegmentCount: Math.max(
          0,
          metrics.maxSegmentCount - metrics.activeSegmentCount,
        ),
      })),
      layout: this._layoutDebug,
      source: sourceDebug,
    };
  }

  buildPooledSinglePath(points, width = 1, time = 0, options = {}) {
    if (!points || points.length < 2) {
      console.warn("[RibbonSeries] Procedural path has insufficient points");
      return [];
    }

    this.cleanup();

    const sourcePaths = [points.map((point) => point.clone())];
    this.sourcePathsPoints = this._clonePaths(sourcePaths);
    this.lastPathsPoints = this._clonePaths(sourcePaths);
    this.lastWidth = width;
    this._resolvedSphericalProjectionRadius = null;
    this._updateTransformRoot(this.lastPathsPoints);

    const ribbon = new Ribbon(this._contentGroup);
    const tmA = this.tileManagers[0] || this.tileManager;
    if (tmA) {
      ribbon.setTileManager(tmA);
    }

    ribbon.setPathGeometry(options.pathGeometry);
    ribbon.setHelixOptions({
      ...this._helixOptions,
      helixMode: false,
      faceOnRibbonEnabled: false,
      sphericalProjectionEnabled: false,
    });
    ribbon.setSegmentOffset(0);
    ribbon.setTextureOrientationMirrorY(
      this._calculateTextureOrientationMirrors(this.lastPathsPoints)[0],
    );
    ribbon.buildPooledSegmentedRibbon(
      points,
      this._getEffectiveSurfaceWidth(width),
      time,
      options,
    );

    this.ribbons.push(ribbon);
    this._strandTileManagerMap.push({ ribbon, strand: "A", tileManager: tmA });
    this.totalSegmentCount = ribbon.meshSegments.length;
    this._layoutDebug = this._collectLayoutDebugInfo();

    return this.ribbons;
  }

  buildPooledMultiplePaths(pathsPoints, width = 1, time = 0, options = {}) {
    if (!pathsPoints || pathsPoints.length === 0) {
      console.warn("[RibbonSeries] No procedural paths provided");
      return [];
    }

    this.cleanup();

    const sourcePaths = this._clonePaths(pathsPoints);
    this.sourcePathsPoints = this._clonePaths(sourcePaths);
    this.lastPathsPoints = this._clonePaths(sourcePaths);
    this.lastWidth = width;
    this._resolvedSphericalProjectionRadius = null;
    this._updateTransformRoot(this.lastPathsPoints);

    const pathOptions = Array.isArray(options.pathOptions)
      ? options.pathOptions
      : [];
    const effectiveWidth = this._getEffectiveSurfaceWidth(width);
    const N = this.tileManagers.length;
    let textureIndex = 0;
    let segmentOffset = 0;
    const textureOrientationMirrors = this._calculateTextureOrientationMirrors(
      this.lastPathsPoints,
    );

    for (let index = 0; index < this.lastPathsPoints.length; index += 1) {
      const points = this.lastPathsPoints[index];

      if (!points || points.length < 2) {
        console.warn(
          `[RibbonSeries] Procedural path ${index} has insufficient points, skipping`,
        );
        continue;
      }

      const ribbon = new Ribbon(this._contentGroup);
      const tmA =
        N > 0 ? this.tileManagers[textureIndex % N] : this.tileManager;
      if (tmA) {
        ribbon.setTileManager(tmA);
      }
      this._strandTileManagerMap.push({
        ribbon,
        strand: "A",
        tileManager: tmA,
      });
      textureIndex += 1;

      ribbon.setHelixOptions({
        ...this._helixOptions,
        helixMode: false,
        faceOnRibbonEnabled: false,
        sphericalProjectionEnabled: false,
        sphericalProjectionRadius: null,
      });
      ribbon.setSegmentOffset(segmentOffset);
      ribbon.setTextureOrientationMirrorY(textureOrientationMirrors[index]);
      ribbon.buildPooledSegmentedRibbon(
        points,
        effectiveWidth,
        time,
        pathOptions[index] || {},
      );

      segmentOffset += ribbon.meshSegments.length;
      this.ribbons.push(ribbon);
    }

    this.totalSegmentCount = segmentOffset;
    this._layoutDebug = this._collectLayoutDebugInfo();

    return this.ribbons;
  }

  updatePooledSinglePath(points, width = 1, time = 0, options = {}) {
    if (!points || points.length < 2 || this.ribbons.length === 0) {
      return this.buildPooledSinglePath(points, width, time, options);
    }

    const sourcePaths = [points.map((point) => point.clone())];
    this.sourcePathsPoints = this._clonePaths(sourcePaths);
    this.lastPathsPoints = this._clonePaths(sourcePaths);
    this.lastWidth = width;
    this._updateTransformRoot(this.lastPathsPoints);

    const ribbon = this.ribbons[0];
    ribbon.setTextureOrientationMirrorY(
      this._calculateTextureOrientationMirrors(this.lastPathsPoints)[0],
    );
    ribbon.updatePooledSegmentedRibbon(
      points,
      this._getEffectiveSurfaceWidth(width),
      time,
      options,
    );
    this.totalSegmentCount = ribbon.meshSegments.length;
    this._layoutDebug = this._collectLayoutDebugInfo();

    return this.ribbons;
  }

  updatePooledMultiplePaths(pathsPoints, width = 1, time = 0, options = {}) {
    const validPathCount = Array.isArray(pathsPoints)
      ? pathsPoints.filter(
          (points) => Array.isArray(points) && points.length >= 2,
        ).length
      : 0;

    if (
      validPathCount === 0 ||
      this.ribbons.length !== validPathCount ||
      this._helixOptions.helixMode
    ) {
      return this.buildPooledMultiplePaths(pathsPoints, width, time, options);
    }

    const sourcePaths = this._clonePaths(pathsPoints);
    this.sourcePathsPoints = this._clonePaths(sourcePaths);
    this.lastPathsPoints = this._clonePaths(sourcePaths);
    this.lastWidth = width;
    this._resolvedSphericalProjectionRadius = null;
    this._updateTransformRoot(this.lastPathsPoints);

    const pathOptions = Array.isArray(options.pathOptions)
      ? options.pathOptions
      : [];
    const effectiveWidth = this._getEffectiveSurfaceWidth(width);
    const textureOrientationMirrors = this._calculateTextureOrientationMirrors(
      this.lastPathsPoints,
    );
    let segmentOffset = 0;
    let ribbonIndex = 0;

    for (let index = 0; index < this.lastPathsPoints.length; index += 1) {
      const points = this.lastPathsPoints[index];

      if (!points || points.length < 2) {
        continue;
      }

      const ribbon = this.ribbons[ribbonIndex];
      const pathOption = pathOptions[index] || {};
      const expectedMaxSegmentCount = Math.max(
        1,
        Math.ceil(
          Number(pathOption.maxSegmentCount) ||
            ribbon?.meshSegments.length ||
            1,
        ),
      );

      if (!ribbon || ribbon.meshSegments.length !== expectedMaxSegmentCount) {
        return this.buildPooledMultiplePaths(pathsPoints, width, time, options);
      }

      ribbon.setSegmentOffset(segmentOffset);
      ribbon.setTextureOrientationMirrorY(textureOrientationMirrors[index]);
      ribbon.updatePooledSegmentedRibbon(
        points,
        effectiveWidth,
        time,
        pathOption,
      );
      segmentOffset += ribbon.meshSegments.length;
      ribbonIndex += 1;
    }

    this.totalSegmentCount = segmentOffset;
    this._layoutDebug = this._collectLayoutDebugInfo();

    return this.ribbons;
  }

  buildFromProceduralSource(sourceConfig = {}, width = 1, time = 0) {
    const frame = getProceduralSourceFrame(sourceConfig, time);
    // Do not carry source-specific width rules into a different source.
    this.proceduralSource = null;
    const effectiveWidth = frame.width ?? this._getEffectiveSurfaceWidth(width);
    const pathMetrics = this._getProceduralPathMetrics(
      frame.paths,
      effectiveWidth,
      frame.maxPathLengths,
      frame.pathLengths,
    );
    const pathOptions = pathMetrics.map((metrics) => ({
      ...frame.pathOptions?.[metrics.pathIndex],
      activeSegmentCount: metrics.activeSegmentCount,
      maxSegmentCount: metrics.maxSegmentCount,
    }));

    this.proceduralSource = {
      type: frame.type,
      settings: frame.settings,
      isStatic: !!frame.isStatic,
      width,
      runtimeState: frame.runtimeState,
      maxObservedPathLengths: pathMetrics.map(
        (metrics) => metrics.maxPathLength,
      ),
      maxSegmentCounts: pathMetrics.map((metrics) => metrics.maxSegmentCount),
      lastTime: time,
    };
    const ribbons =
      frame.paths.length > 1
        ? this.buildPooledMultiplePaths(frame.paths, width, time, {
            pathOptions,
          })
        : this.buildPooledSinglePath(
            frame.paths[0],
            width,
            time,
            pathOptions[0] || {},
          );
    this._proceduralDebug = this._createProceduralDebug(
      pathMetrics,
      frame.debug,
    );
    this.initFlowMaterials();
    return ribbons;
  }

  updateProcedural(time = 0, loopDuration) {
    if (!this.proceduralSource) {
      return null;
    }

    const source = this.proceduralSource;
    if (source.isStatic) {
      // Texture flow remains active without rebuilding unchanged geometry.
      source.lastTime = time;
      return this._proceduralDebug;
    }
    const frame = getProceduralSourceFrame(
      {
        type: source.type,
        settings: source.settings,
      },
      time,
      source.runtimeState,
      loopDuration,
    );
    const effectiveWidth = this._getEffectiveSurfaceWidth(source.width);
    const previousMaxObservedPathLengths =
      Array.isArray(source.maxObservedPathLengths) &&
      source.maxObservedPathLengths.length > 0
        ? source.maxObservedPathLengths
        : frame.maxPathLengths;
    const previousMaxSegmentCounts = Array.isArray(source.maxSegmentCounts)
      ? source.maxSegmentCounts
      : [];

    const pathMetrics = this._getProceduralPathMetrics(
      frame.paths,
      effectiveWidth,
      previousMaxObservedPathLengths,
      frame.pathLengths,
    );
    const nextMaxObservedPathLengths = [];
    const nextMaxSegmentCounts = [];
    let poolGrew = frame.paths.length !== this.ribbons.length;

    for (const metrics of pathMetrics) {
      const previousMaxObservedPathLength = Math.max(
        metrics.maxPathLength,
        Number(previousMaxObservedPathLengths[metrics.pathIndex]) || 0,
      );
      const previousMaxSegmentCount = Math.max(
        metrics.maxSegmentCount,
        Number(previousMaxSegmentCounts[metrics.pathIndex]) || 0,
      );
      const pathGrew =
        metrics.pathLength > previousMaxObservedPathLength * 1.02 ||
        metrics.activeSegmentCount > previousMaxSegmentCount;

      const nextMaxObservedPathLength = pathGrew
        ? metrics.pathLength
        : previousMaxObservedPathLength;
      const nextMaxSegmentCount = pathGrew
        ? Math.max(previousMaxSegmentCount, metrics.activeSegmentCount)
        : previousMaxSegmentCount;

      metrics.maxPathLength = Math.max(
        metrics.pathLength,
        nextMaxObservedPathLength,
      );
      metrics.maxSegmentCount = Math.max(
        metrics.activeSegmentCount,
        nextMaxSegmentCount,
      );
      nextMaxObservedPathLengths[metrics.pathIndex] = metrics.maxPathLength;
      nextMaxSegmentCounts[metrics.pathIndex] = metrics.maxSegmentCount;
      poolGrew = poolGrew || pathGrew;
    }

    const pathOptions = pathMetrics.map((metrics) => ({
      activeSegmentCount: metrics.activeSegmentCount,
      maxSegmentCount: metrics.maxSegmentCount,
    }));

    if (poolGrew) {
      if (frame.paths.length > 1) {
        this.buildPooledMultiplePaths(frame.paths, source.width, time, {
          pathOptions,
        });
      } else {
        this.buildPooledSinglePath(
          frame.paths[0],
          source.width,
          time,
          pathOptions[0] || {},
        );
      }
      this.initFlowMaterials();
    } else {
      if (frame.paths.length > 1) {
        this.updatePooledMultiplePaths(frame.paths, source.width, time, {
          pathOptions,
        });
      } else {
        this.updatePooledSinglePath(
          frame.paths[0],
          source.width,
          time,
          pathOptions[0] || {},
        );
      }
    }

    source.runtimeState = frame.runtimeState;
    source.maxObservedPathLengths = nextMaxObservedPathLengths;
    source.maxSegmentCounts = nextMaxSegmentCounts;
    source.lastTime = time;
    this._proceduralDebug = this._createProceduralDebug(
      pathMetrics,
      frame.debug,
    );

    return this._proceduralDebug;
  }

  getProceduralDebugInfo() {
    return this._proceduralDebug;
  }

  _collectLayoutDebugInfo() {
    const ribbonLayouts = this.ribbons
      .map((ribbon, index) => ({
        ribbonIndex: index,
        ...(ribbon.layoutMetadata || {}),
      }))
      .filter((layout) => layout.layoutMode);

    if (ribbonLayouts.length === 0) {
      return null;
    }

    return {
      layoutMode: ribbonLayouts[0].layoutMode,
      pathLength: ribbonLayouts.reduce(
        (sum, layout) => sum + (layout.pathLength || 0),
        0,
      ),
      tileWorldLength: ribbonLayouts[0].tileWorldLength,
      visibleTileCount: ribbonLayouts.reduce(
        (sum, layout) => sum + (layout.visibleTileCount || 0),
        0,
      ),
      totalAllocatedSegmentCount: ribbonLayouts.reduce(
        (sum, layout) => sum + (layout.totalAllocatedSegmentCount || 0),
        0,
      ),
      partialFinalTileU:
        ribbonLayouts[ribbonLayouts.length - 1]?.partialFinalTileU || 0,
      capWorldLength: ribbonLayouts[0].capWorldLength,
      capSegmentsTouched: ribbonLayouts.reduce(
        (sum, layout) => sum + (layout.capSegmentsTouched || 0),
        0,
      ),
      ribbons: ribbonLayouts,
    };
  }

  getLayoutDebugInfo() {
    this._layoutDebug = this._collectLayoutDebugInfo();
    return this._layoutDebug;
  }

  /**
   * Update all ribbons (for animation)
   * Uses efficient in-place position updates instead of full geometry rebuild
   * @param {number|null} time - Wave time, or null when scroll controls the wave phase
   * @param {number|null} tubeJoinOffsetDegrees - Animated seam angle, or null for the manual angle
   */
  update(time, tubeJoinOffsetDegrees = null) {
    if (this.ribbons.length === 0) return;

    for (const ribbon of this.ribbons) {
      ribbon.updateWaveAnimation(time, tubeJoinOffsetDegrees);
    }
  }

  getUndulationPeriod() {
    return this.ribbons[0]?.getUndulationPeriod?.() || 3.0;
  }

  setUndulationTime(timeSeconds) {
    if (this.ribbons.length === 0 || !Number.isFinite(timeSeconds)) {
      return;
    }

    for (const ribbon of this.ribbons) {
      ribbon.setUndulationTime(timeSeconds);
    }
  }

  /**
   * Full rebuild update (expensive - recreates all geometry and materials)
   * Use this when ribbon paths change, not for regular animation
   * @param {number} time - Animation time
   */
  rebuildUpdate(time, preparedGeometry = null) {
    if (this.proceduralSource) {
      const source = this.proceduralSource;
      return this.buildFromProceduralSource(source, source.width, time);
    }
    if (this.lastPathsPoints.length > 0) {
      // Preserve flow state before rebuild
      const wasActive = this._flowWasActive;

      this.buildFromMultiplePaths(this.sourcePathsPoints, this.lastWidth, time, preparedGeometry);

      // Restore flow state
      this._flowWasActive = wasActive;
      this.initFlowMaterials();
    }
  }

  /**
   * Initialize materials for all segments.
   * Uses dual-texture flow materials when flow is enabled,
   * or shared single-texture materials when flow is disabled (optimized).
   * Should be called once after building ribbons.
   */
  #createFlowMaterialInitializer() {
    // Clear any existing flow materials tracked by all TileManagers
    for (const tm of this.tileManagers) {
      tm.clearFlowMaterialCache?.();
      tm.clearFlowMaterials?.();
      tm.clearEphemeralStaticMaterials?.();
    }

    this._flowMaterials = [];

    const flowActive =
      this.tileManager.isFlowEnabled?.() &&
      this.tileManager.getFlowSpeed?.() !== 0;

    const processSegment = (ribbon, segmentIndex, globalSegmentIndex) => {
      const mesh = ribbon.meshSegments[segmentIndex];
      const tmA = ribbon.tileManager || this.tileManager;
      const tmB = ribbon.tileManagerB || tmA;
      const baseIndex = mesh.userData?.tapeTileIndex ?? globalSegmentIndex;
      const materialOptions = {
        orientationMirrorY: ribbon.textureOrientationMirrorY,
      };
      const material = tmA.getOrCreateMaterialForSegment(
        baseIndex,
        flowActive,
        materialOptions,
      );

      if (material) {
        mesh.material = material;
        this._flowMaterials.push({
          mesh,
          material,
          baseIndex,
          tileManager: tmA,
          materialOptions,
        });

        // Assign strand B material (may use a different TileManager in multi-texture mode).
        if (ribbon.helixMeshSegmentsB && ribbon.helixMeshSegmentsB[segmentIndex]) {
          const meshB = ribbon.helixMeshSegmentsB[segmentIndex];
          const baseIndexB = meshB.userData?.tapeTileIndex ?? baseIndex;
          const materialB = tmB.getOrCreateMaterialForSegment(
            baseIndexB,
            flowActive,
            materialOptions,
          );

          if (materialB) {
            meshB.material = materialB;
            this._flowMaterials.push({
              mesh: meshB,
              material: materialB,
              baseIndex: baseIndexB,
              tileManager: tmB,
              materialOptions,
            });
          }
        }
      }

      return globalSegmentIndex + 1;
    };

    const finish = () => {
      this._lastTileOffset = this.tileManager.getTileFlowOffset?.() || 0;
      this._flowWasActive = flowActive;

      console.log(
        `[RibbonSeries] Initialized ${this._flowMaterials.length} materials (flow ${flowActive ? "enabled - dual texture" : "disabled - single texture"}, ${this.tileManagers.length} texture set(s))`,
      );
    };

    return { processSegment, finish, flowActive };
  }

  initFlowMaterials() {
    if (!this.tileManager) return;

    const initializer = this.#createFlowMaterialInitializer();
    let globalSegmentIndex = 0;

    for (const ribbon of this.ribbons) {
      for (let s = 0; s < ribbon.meshSegments.length; s++) {
        globalSegmentIndex = initializer.processSegment(
          ribbon,
          s,
          globalSegmentIndex,
        );
      }
    }

    initializer.finish();
  }

  async initFlowMaterialsAsync({ batchSize = 16 } = {}) {
    if (!this.tileManager) return;

    const transitionId = ++this._flowMaterialTransitionId;
    this._flowMaterialsTransitioning = true;
    try {
      const initializer = this.#createFlowMaterialInitializer();
      let globalSegmentIndex = 0;
      let segmentsSinceYield = 0;
      const safeBatchSize = Math.max(1, Math.floor(Number(batchSize) || 16));

      for (const ribbon of this.ribbons) {
        for (let s = 0; s < ribbon.meshSegments.length; s++) {
          globalSegmentIndex = initializer.processSegment(
            ribbon,
            s,
            globalSegmentIndex,
          );
          segmentsSinceYield += 1;

          if (segmentsSinceYield >= safeBatchSize) {
            segmentsSinceYield = 0;
            await yieldToBrowser();
            if (transitionId !== this._flowMaterialTransitionId) {
              return;
            }
          }
        }
      }

      if (transitionId === this._flowMaterialTransitionId) {
        initializer.finish();
      }
    } finally {
      if (transitionId === this._flowMaterialTransitionId) {
        this._flowMaterialsTransitioning = false;
      }
    }
  }

  /**
   * Update flow materials when tile offset changes (texture pair swap).
   * This creates the continuous conveyor belt effect.
   * Call this from the animation loop after tileManager.tick().
   */
  updateFlowMaterials() {
    if (!this.tileManager || !this._flowMaterials) return null;

    if (this._flowMaterialsTransitioning) return null;

    // Check if flow state has changed (enabled/disabled)
    const flowActive =
      this.tileManager.isFlowEnabled?.() &&
      this.tileManager.getFlowSpeed?.() !== 0;

    // Only reinitialize if flow state actually changed (and we've initialized before)
    if (this._flowWasActive !== null && flowActive !== this._flowWasActive) {
      // Flow state changed - reinitialize with appropriate material type
      console.log(
        `[RibbonSeries] Flow state changed, reinitializing materials`,
      );
      this.initFlowMaterials();
      return null;
    }

    // If flow is not active, nothing to update each frame
    if (!flowActive) return null;

    const wholeTiles = this.tileManager.getPendingFlowWrapTiles?.() || 0;

    if (wholeTiles !== 0) {
      const stats = {
        wrapped: true,
        wholeTiles,
        segmentEntries: this._flowMaterials.length,
      };

      // Need to swap texture pairs and wrap the offset

      // Update tile offset in all TileManagers
      for (const tm of this.tileManagers) {
        tm.wrapFlowOffset(wholeTiles);
        tm.clearFlowMaterials?.();
      }

      // Rebind each segment to the already-cached material for its updated tile pair.
      for (const entry of this._flowMaterials) {
        const {
          mesh,
          baseIndex,
          tileManager: entryTm,
          materialOptions,
        } = entry;
        const tm = entryTm || this.tileManager;

        const newMaterial = tm.getOrCreateMaterialForSegment(
          baseIndex,
          true,
          materialOptions,
        );

        if (newMaterial) {
          if (mesh.material !== newMaterial) {
            mesh.material = newMaterial;
          }
          entry.material = newMaterial;
        }
      }

      this._lastFlowWrapStats = stats;
      return stats;
    }

    // The continuous flow offset is handled by the shared uniform in shaders
    // WebGPU uniforms are updated in TileManager.tick()
    return null;
  }

  /**
   * Get the total number of segments across all ribbons
   * @returns {number} Total segment count
   */
  getTotalSegmentCount() {
    return this.totalSegmentCount;
  }

  /**
   * Get all ribbon instances
   * @returns {Array<Ribbon>} Array of ribbons
   */
  getRibbons() {
    return this.ribbons;
  }

  /**
   * Get a specific ribbon by index
   * @param {number} index - Ribbon index
   * @returns {Ribbon|null} The ribbon or null if not found
   */
  getRibbon(index) {
    return this.ribbons[index] || null;
  }

  /**
   * Get the shared transform root for the full ribbon series.
   * @returns {THREE.Group}
   */
  getTransformRoot() {
    return this._transformRoot;
  }

  /**
   * Copy the artwork pivot's current world-space position into a target vector.
   * @param {THREE.Vector3} target - Vector that receives the world position
   * @returns {THREE.Vector3}
   */
  getWorldCenter(target) {
    if (!target || !this._transformRoot) return target;
    this._transformRoot.updateWorldMatrix(true, false);
    return this._transformRoot.getWorldPosition(target);
  }

  /**
   * Clean up all ribbons and clear cached path data
   */
  cleanup() {
    for (const tm of this.tileManagers) {
      tm.clearFlowMaterialCache?.();
    }

    this.ribbons.forEach((ribbon) => ribbon.dispose());
    this.ribbons = [];
    this._flowMaterials = [];
    this._strandTileManagerMap = [];
    this._lastTileOffset = 0;
    // Note: Don't reset _flowWasActive here - it tracks across rebuilds
    this.totalSegmentCount = 0;
    this.sourcePathsPoints = [];
    this.lastPathsPoints = [];
    this.lastWidth = 1;
    this._resolvedSphericalProjectionRadius = null;
    this._layoutDebug = null;
  }

  /**
   * Dispose of all resources
   */
  dispose() {
    this.cleanup();

    if (this._transformRoot) {
      this.scene.remove(this._transformRoot);
      this._transformRoot.clear();
      this._transformRoot = null;
      this._contentGroup = null;
    }
  }
}
