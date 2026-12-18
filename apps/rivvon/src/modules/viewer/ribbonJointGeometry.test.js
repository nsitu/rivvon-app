import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial, Scene, Vector3 } from 'three';
import { createJointedPath, createJointTileGeometry } from './ribbonJointGeometry.js';
import { buildRibbonTileIntervals } from './ribbonTileLayout.js';
import { RibbonSeries } from './ribbonSeries.js';
import { splitAtCusps3D } from './cuspSplitter.js';

const p = (x, y) => new Vector3(x, y, 0);
const corner = [p(-3.75, 0), p(0, 0), p(0, 4)];
const isDiscVertex = (geometry, cache, index) => cache.waveScales[index] === 0
    && geometry.attributes.capStartU.getX(index) === 2 && geometry.attributes.capEndU.getX(index) === 2;

describe('circular cusp joints', () => {
    it('terminates both ribbon ends tangentially to a width-sized disc and maps the disc across the tape tiles', () => {
        const path = createJointedPath(corner, [1], 1);
        const [joint] = path.joints;
        expect(joint.radius).toBe(0.5);
        expect(joint.center).toEqual(p(0, 0));
        expect(joint.axis.x).toBeCloseTo(Math.SQRT1_2);
        expect(joint.axis.y).toBeCloseTo(Math.SQRT1_2);
        expect(joint.distance).toBeCloseTo(3.75);
        const intervals = buildRibbonTileIntervals({ pathLength: path.length, tileWorldLength: 1 });
        const jointTiles = [];
        let contactVertices = 0;
        for (const interval of intervals) {
            const { geometry, cache } = createJointTileGeometry(path, interval, 1, 0, 0.5);
            const { position, uv } = geometry.attributes;
            let hasDisc = false;
            for (let i = 0; i < position.count; i++) {
                const point = new Vector3().fromBufferAttribute(position, i);
                if (isDiscVertex(geometry, cache, i)) {
                    hasDisc = true;
                    expect(point.z).toBe(0);
                    expect(point.length()).toBeLessThanOrEqual(0.500001);
                    const distance = joint.distance + point.dot(joint.axis);
                    expect(interval.tileIndex + uv.getX(i)).toBeCloseTo(distance, 5);
                    expect(uv.getY(i)).toBeCloseTo(0.5 + point.dot(joint.transverse), 5);
                    expect(cache.waveScales[i]).toBe(0);
                } else {
                    // No part of either body crosses the joint circumference.
                    expect(point.length()).toBeGreaterThanOrEqual(joint.radius - 1e-6);
                    const distance = cache.arcLengths[i];
                    if (Math.abs(distance - (joint.distance - joint.radius)) < 1e-6) {
                        expect(point.x).toBeCloseTo(-joint.radius);
                        expect(geometry.attributes.capEndU.getX(i)).toBeCloseTo(0);
                        expect(cache.waveScales[i]).toBeCloseTo(0);
                        contactVertices++;
                    }
                    if (Math.abs(distance - (joint.distance + joint.radius)) < 1e-6) {
                        expect(point.y).toBeCloseTo(joint.radius);
                        expect(geometry.attributes.capStartU.getX(i)).toBeCloseTo(0);
                        expect(cache.waveScales[i]).toBeCloseTo(0);
                        contactVertices++;
                    }
                }
            }
            if (hasDisc) jointTiles.push(interval.tileIndex);
            geometry.dispose();
        }
        expect(jointTiles).toEqual([3, 4]);
        expect(contactVertices).toBeGreaterThan(40);
    });

    it('uses a deterministic cusp tangent at a full reversal', () => {
        const path = createJointedPath([p(-4, 0), p(0, 0), p(-4, 0)], [1], 2);
        expect(path.joints[0].axis.distanceTo(p(0, 1))).toBeLessThan(1e-8);
        expect(path.joints[0].radius).toBe(1);
        expect(path.joints[0].polygon.every(point => Math.abs(point.length() - 1) < 1e-6)).toBe(true);
    });

    it('keeps curved approaches straight over the rounded cap so its circle touches the joint', () => {
        const path = createJointedPath([p(-4, -1), p(-1, -0.5), p(0, 0), p(0.2, 1), p(2, 4)], [2], 1);
        const [incoming, outgoing] = path.sections;
        const [joint] = path.joints;
        const intervals = buildRibbonTileIntervals({ pathLength: path.length, tileWorldLength: 1 });
        let capVertices = 0;
        for (const interval of intervals) {
            const { geometry, cache } = createJointTileGeometry(path, interval, 1, 0, 0);
            const { position, capStartU, capEndU, uv } = geometry.attributes;
            for (let i = 0; i < position.count; i++) {
                const vertex = new Vector3().fromBufferAttribute(position, i);
                if (isDiscVertex(geometry, cache, i)) continue;
                const distance = cache.arcLengths[i];
                const before = distance <= incoming.visibleEnd + 1e-6;
                const capU = before ? capEndU.getX(i) : capStartU.getX(i);
                if (capU > 0.5 + 1e-6) continue;
                const contact = before ? incoming.endContact : outgoing.startContact;
                const normal = new Vector3(-contact.tangent.y, contact.tangent.x, 0);
                const relative = vertex.clone().sub(contact.point);
                expect(relative.dot(contact.tangent)).toBeCloseTo((before ? -1 : 1) * capU, 5);
                expect(relative.dot(normal)).toBeCloseTo(uv.getY(i) - 0.5, 5);
                expect(vertex.distanceTo(joint.center)).toBeGreaterThanOrEqual(joint.radius - 1e-6);
                capVertices++;
            }
            geometry.dispose();
        }
        expect(capVertices).toBeGreaterThan(100);
    });

    it('keeps a single tape and synchronized flow through a joint, with a stationary planar disc during undulation', () => {
        const material = new MeshBasicMaterial();
        const series = new RibbonSeries(new Scene());
        let pendingWrap = 0;
        let wrappedTiles = 0;
        series.setTileManager({
            getMaterial: () => material,
            getOrCreateMaterialForSegment: () => material,
            isFlowEnabled: () => true,
            getFlowSpeed: () => 1,
            getTileFlowOffset: () => 2,
            getPendingFlowWrapTiles: () => pendingWrap,
            wrapFlowOffset: count => { wrappedTiles += count; pendingWrap = 0; },
        });
        series.setHelixOptions({
            faceOnRibbonEnabled: true, cuspJointEnabled: true, cuspSplittingEnabled: false,
            cuspSplitAngle: 105, undulationEnabled: true, capStyle: 'rounded',
        });
        try {
            series.buildFromMultiplePaths([corner], 1, 0);
            expect(series.ribbons).toHaveLength(1);
            const ribbon = series.ribbons[0];
            expect(ribbon.jointedPath.joints).toHaveLength(1);
            expect(ribbon.meshSegments).toHaveLength(8);
            expect(ribbon.meshSegments.map(mesh => mesh.userData.tapeTileIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
            const jointMesh = ribbon.meshSegments[3];
            const position = jointMesh.geometry.attributes.position;
            const incomingCapVertices = Array.from({ length: position.count }, (_, i) => i)
                .filter(i => jointMesh.geometry.attributes.capEndU.getX(i) < 0.5);
            expect(incomingCapVertices.length).toBeGreaterThan(0);
            for (const i of incomingCapVertices) {
                expect(jointMesh.geometry.attributes.capEndStyle.getX(i)).toBe(1);
                expect(position.getX(i)).toBeCloseTo(-0.5 - jointMesh.geometry.attributes.capEndU.getX(i), 5);
            }
            const outgoingMesh = ribbon.meshSegments[4];
            const outgoingCapVertices = Array.from({ length: outgoingMesh.geometry.attributes.position.count }, (_, i) => i)
                .filter(i => outgoingMesh.geometry.attributes.capStartU.getX(i) < 0.5);
            expect(outgoingCapVertices.length).toBeGreaterThan(0);
            for (const i of outgoingCapVertices) {
                expect(outgoingMesh.geometry.attributes.capStartStyle.getX(i)).toBe(1);
                expect(outgoingMesh.geometry.attributes.position.getY(i)).toBeCloseTo(0.5 + outgoingMesh.geometry.attributes.capStartU.getX(i), 5);
            }
            const discVertices = Array.from({ length: position.count }, (_, i) => i)
                .filter(i => isDiscVertex(jointMesh.geometry, ribbon._segmentCache[3], i));
            const original = discVertices.map(i => new Vector3().fromBufferAttribute(position, i).toArray());
            expect(original.length).toBeGreaterThan(10);
            series.update(2);
            expect(discVertices.map(i => new Vector3().fromBufferAttribute(position, i).toArray())).toEqual(original);
            series.initFlowMaterials();
            expect(series._flowWasActive).toBe(true);
            expect(series._flowMaterials.map(entry => entry.baseIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
            pendingWrap = 1;
            expect(series.updateFlowMaterials()).toMatchObject({ wrapped: true, wholeTiles: 1, segmentEntries: 8 });
            expect(wrappedTiles).toBe(1);

            series.setHelixOptions({ capStyle: 'square' });
            series.rebuildUpdate(0);
            expect(series.ribbons[0].meshSegments[3].geometry.attributes.capEndStyle.array.every(value => value === 0)).toBe(true);

            series.setHelixOptions({ ribbonWidthScale: 1.5 });
            series.rebuildUpdate(0);
            expect(series.ribbons[0].jointedPath.joints[0].radius).toBeCloseTo(0.75);
            series.setHelixOptions({ cuspSplitAngle: 60 });
            series.rebuildUpdate(0);
            expect(series.ribbons[0].jointedPath).toBeNull();
            series.setHelixOptions({ cuspSplitAngle: 105, cuspJointEnabled: false, cuspSplittingEnabled: true });
            series.rebuildUpdate(0);
            expect(series.ribbons).toHaveLength(2);
            expect(series.sourcePathsPoints).toEqual([corner]);
        } finally {
            series.dispose();
            material.dispose();
        }
    });

    it('recovers previously split cusps and retains their joints when smoothing is enabled', () => {
        const source = splitAtCusps3D([p(-4, 0), p(0, 0), p(-3, 1)]);
        const series = new RibbonSeries(new Scene());
        series.setHelixOptions({ faceOnRibbonEnabled: true, cuspJointEnabled: true, cuspSplittingEnabled: false,
            svgSmoothNodesEnabled: true, pathSmoothingAmount: 0.35 });
        try {
            const prepared = series._resolveGeometryPaths(source, 1);
            expect(prepared.resolvedPaths).toHaveLength(1);
            expect(prepared.jointedPaths[0].joints).toHaveLength(1);
            expect(prepared.jointedPaths[0].joints[0].center).toEqual(p(0, 0));
        } finally {
            series.dispose();
        }
    });
});
