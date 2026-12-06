import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  Ribbon,
  getMirroredTubeTextureV,
  normalizeTubeRadialSegments,
} from "./ribbon.js";

describe("tube ribbon geometry", () => {
  it("normalizes radial resolution to a bounded even count", () => {
    expect(normalizeTubeRadialSegments(3)).toBe(4);
    expect(normalizeTubeRadialSegments(7)).toBe(8);
    expect(normalizeTubeRadialSegments(30)).toBe(24);
  });

  it("maps one texture forward and one mirrored around the tube", () => {
    const values = Array.from({ length: 9 }, (_, index) =>
      getMirroredTubeTextureV(index, 8),
    );

    expect(values).toEqual([0, 0.25, 0.5, 0.75, 1, 0.75, 0.5, 0.25, 0]);
  });

  it("builds closed tube side walls while keeping planar masks away from the seams", () => {
    const ribbon = new Ribbon(new THREE.Scene());
    ribbon.setHelixOptions({
      surfaceMode: "tube",
      tubeRadiusScale: 0.5,
      tubeRadialSegments: 8,
      undulationEnabled: false,
    });
    ribbon.pathLength = 2;

    const curve = ribbon.createCurveFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
    ]);
    const frameSamples = ribbon.createFrameSamples(curve, 3);
    const geometry = ribbon.createTubeRibbonSegmentGeometryWithCache(
      curve,
      0,
      1,
      1,
      0,
      0,
      frameSamples,
      2,
      0,
      null,
      { pathLength: 2, tileWorldLength: 1, capWorldLength: 1 },
    );

    expect(geometry.attributes.position.count).toBe(27);
    expect(geometry.index.count).toBe(96);
    expect(
      Array.from(geometry.attributes.maskV.array).every(
        (value) => value === 0.5,
      ),
    ).toBe(true);

    const positions = geometry.attributes.position;
    const first = new THREE.Vector3().fromBufferAttribute(positions, 0);
    const seamDuplicate = new THREE.Vector3().fromBufferAttribute(positions, 8);
    expect(first.distanceTo(seamDuplicate)).toBeLessThan(1e-6);
    expect(Math.hypot(first.y, first.z)).toBeCloseTo(0.5, 6);

    geometry.dispose();
    ribbon.dispose();
  });

  it("rotates the tube seam so the mirrored join can start at 90 degrees", () => {
    const baseRibbon = new Ribbon(new THREE.Scene());
    baseRibbon.setHelixOptions({
      surfaceMode: "tube",
      tubeRadiusScale: 0.5,
      tubeRadialSegments: 8,
      undulationEnabled: false,
    });
    baseRibbon.pathLength = 2;

    const offsetRibbon = new Ribbon(new THREE.Scene());
    offsetRibbon.setHelixOptions({
      surfaceMode: "tube",
      tubeRadiusScale: 0.5,
      tubeRadialSegments: 8,
      tubeTextureJoinOffsetDegrees: 90,
      undulationEnabled: false,
    });
    offsetRibbon.pathLength = 2;

    const curve = baseRibbon.createCurveFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
    ]);
    const frameSamples = baseRibbon.createFrameSamples(curve, 3);

    const baseGeometry = baseRibbon.createTubeRibbonSegmentGeometryWithCache(
      curve,
      0,
      1,
      1,
      0,
      0,
      frameSamples,
      2,
      0,
      null,
      { pathLength: 2, tileWorldLength: 1, capWorldLength: 1 },
    );
    const offsetGeometry =
      offsetRibbon.createTubeRibbonSegmentGeometryWithCache(
        curve,
        0,
        1,
        1,
        0,
        0,
        frameSamples,
        2,
        0,
        null,
        { pathLength: 2, tileWorldLength: 1, capWorldLength: 1 },
      );

    const baseVertexAtQuarterTurn = new THREE.Vector3().fromBufferAttribute(
      baseGeometry.attributes.position,
      2,
    );
    const offsetFirstVertex = new THREE.Vector3().fromBufferAttribute(
      offsetGeometry.attributes.position,
      0,
    );
    expect(offsetFirstVertex.distanceTo(baseVertexAtQuarterTurn)).toBeLessThan(
      1e-6,
    );

    baseGeometry.dispose();
    offsetGeometry.dispose();
    baseRibbon.dispose();
    offsetRibbon.dispose();
  });

  it("selects tube geometry through the normal build path and disables planar cap masks", () => {
    const scene = new THREE.Scene();
    const ribbon = new Ribbon(scene);
    const material = new THREE.MeshBasicMaterial();
    ribbon.setTileManager({
      getMaterial: () => material,
      getOptimalUndulationPeriod: () => 3,
    });
    ribbon.setHelixOptions({
      surfaceMode: "tube",
      tubeRadiusScale: 0.5,
      tubeRadialSegments: 8,
      capStyle: "swallowtail",
      undulationEnabled: false,
    });

    ribbon.buildFromPoints(
      [new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0)],
      1,
      0,
    );

    expect(ribbon.meshSegments).toHaveLength(1);
    const geometry = ribbon.meshSegments[0].geometry;
    expect(geometry.attributes.position.count).toBe(51 * 9);
    expect(
      Array.from(geometry.attributes.capStartStyle.array).every(
        (value) => value === 0,
      ),
    ).toBe(true);
    expect(
      Array.from(geometry.attributes.capEndStyle.array).every(
        (value) => value === 0,
      ),
    ).toBe(true);

    ribbon.dispose();
    material.dispose();
  });

  it("rotates the join in place with undulation off and restores the manual angle", () => {
    const ribbon = new Ribbon(new THREE.Scene());
    const material = new THREE.MeshBasicMaterial();
    ribbon.setTileManager({ getMaterial: () => material });
    ribbon.setHelixOptions({
      surfaceMode: "tube",
      tubeTextureJoinOffsetDegrees: 90,
      undulationEnabled: false,
    });
    ribbon.buildFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)], 1, 0);
    const geometry = ribbon.meshSegments[0].geometry;
    const seamPosition = () => new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, 0);
    const manualPosition = seamPosition();

    ribbon.updateWaveAnimation(0, 0);
    const startPosition = seamPosition();
    expect(startPosition.distanceTo(manualPosition)).toBeGreaterThan(0.1);

    ribbon.updateWaveAnimation(1, 90);
    expect(seamPosition().distanceTo(manualPosition)).toBeLessThan(1e-6);
    expect(ribbon.meshSegments[0].geometry).toBe(geometry);

    ribbon.updateWaveAnimation(4, 360);
    expect(seamPosition().distanceTo(startPosition)).toBeLessThan(1e-6);

    ribbon.updateWaveAnimation(null, null);
    expect(seamPosition().distanceTo(manualPosition)).toBeLessThan(1e-6);

    ribbon.dispose();
  });

  it.each([
    ["hemisphere", 0.24, Math.sqrt(0.5 ** 2 - 0.26 ** 2)],
    ["tapered", 0.5, 0.375],
  ])("shapes %s caps inside the original path with continuous longitudinal UVs", (
    tubeEndStyle, sampleDistance, expectedRadius,
  ) => {
    const ribbon = new Ribbon(new THREE.Scene());
    const material = new THREE.MeshBasicMaterial();
    ribbon.setTileManager({ getMaterial: () => material });
    ribbon.setHelixOptions({ surfaceMode: "tube", tubeEndStyle, undulationEnabled: false });
    ribbon.buildFromPoints([new THREE.Vector3(), new THREE.Vector3(2.2, 0, 0)], 1, 0);

    const [first, middle, last] = ribbon.meshSegments.map(mesh => mesh.geometry);
    const { position, uv, normal } = first.attributes;
    expect(new THREE.Vector3().fromBufferAttribute(position, 0).toArray()).toEqual([0, 0, 0]);
    expect(normal.getX(0)).toBeCloseTo(-1);
    expect([uv.getX(0), uv.getY(0)]).toEqual([0, 0.5]);
    const capVertex = Array.from({ length: position.count }, (_, i) => i)
      .find(i => Math.abs(position.getX(i) - sampleDistance) < 1e-6);
    expect(Math.hypot(position.getY(capVertex), position.getZ(capVertex))).toBeCloseTo(expectedRadius);
    for (let i = 0; i < position.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(position.getX(i), 6);
    }

    // The final cap starts on the preceding tile. Its matching rings keep
    // the same cross section and circumferential UV at the tile boundary.
    const previousRing = middle.attributes.position.count - 9;
    for (let i = 0; i < 9; i++) {
      const previous = new THREE.Vector3().fromBufferAttribute(middle.attributes.position, previousRing + i);
      const next = new THREE.Vector3().fromBufferAttribute(last.attributes.position, i);
      expect(previous.distanceTo(next)).toBeLessThan(1e-6);
      expect(middle.attributes.uv.getY(previousRing + i)).toBeCloseTo(last.attributes.uv.getY(i));
    }
    const end = last.attributes.position.count - 1;
    expect(last.attributes.position.getX(end)).toBeCloseTo(2.2);
    expect(last.attributes.normal.getX(end)).toBeCloseTo(1);
    expect(last.attributes.uv.getX(end)).toBeCloseTo(0.2);
    expect(last.attributes.uv.getY(end)).toBe(0.5);

    ribbon.updateWaveAnimation(1, 90);
    expect(last.attributes.position.getX(end)).toBeCloseTo(2.2);
    expect(Math.hypot(last.attributes.position.getY(end), last.attributes.position.getZ(end))).toBe(0);
    expect(Math.hypot(position.getY(capVertex), position.getZ(capVertex))).toBeCloseTo(expectedRadius);
    ribbon.dispose();
  });

  it("moves the inward tip to the new last visible tile in a procedural pool", () => {
    const ribbon = new Ribbon(new THREE.Scene());
    const material = new THREE.MeshBasicMaterial();
    ribbon.setTileManager({ getMaterial: () => material });
    ribbon.setHelixOptions({ surfaceMode: "tube", tubeEndStyle: "tapered", undulationEnabled: false });
    const points = length => [new THREE.Vector3(), new THREE.Vector3(length, 0, 0)];
    ribbon.buildPooledSegmentedRibbon(points(1.2), 1, 0, { maxSegmentCount: 3 });

    ribbon.updatePooledSegmentedRibbon(points(0.4), 1, 1);
    const [first, second, third] = ribbon.meshSegments;
    expect([first.visible, second.visible, third.visible]).toEqual([true, false, false]);
    const { position, uv } = first.geometry.attributes;
    const end = position.count - 1;
    expect(position.getX(end)).toBeCloseTo(0.4);
    expect(Math.hypot(position.getY(end), position.getZ(end))).toBe(0);
    expect(uv.getX(end)).toBeCloseTo(0.4);
    expect(uv.getY(end)).toBe(0.5);
    ribbon.dispose();
  });

  it("keeps full-size rings when a closed path is built with a cap style", () => {
    const ribbon = new Ribbon(new THREE.Scene());
    const material = new THREE.MeshBasicMaterial();
    ribbon.setTileManager({ getMaterial: () => material });
    ribbon.setHelixOptions({ surfaceMode: "tube", tubeEndStyle: "hemisphere" });
    ribbon.buildFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(1, 1, 0),
      new THREE.Vector3(),
    ], 1, 0);
    expect(ribbon.hasTubeEnds).toBe(false);
    expect(ribbon.meshSegments.every(mesh => mesh.geometry.attributes.position.count === 51 * 9)).toBe(true);
    ribbon.dispose();
  });
});
