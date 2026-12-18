import { BufferGeometry, Float32BufferAttribute, Vector2, Vector3 } from 'three';
import { createCuspSections, cuspAxis, sectionTangent } from './ribbonCuspGeometry.js';

export const JOINT_ACROSS_SEGMENTS = 24;
export const JOINT_LONGITUDINAL_SAMPLES = 50;
const CIRCLE_SEGMENTS = 64;
const EPSILON = 1e-8;

function normalTo(tangent) {
    return new Vector3(-tangent.y, tangent.x, 0);
}

/** Lay out discs on the same material distance axis as the connected ribbon. */
export function createJointedPath(points, cuspIndices, width) {
    const path = createCuspSections(points, cuspIndices);
    if (!path) return null;
    const radius = width / 2;
    const joints = [];
    for (let i = 0; i < path.sections.length - 1; i++) {
        const before = path.sections[i];
        const after = path.sections[i + 1];
        const incoming = sectionTangent(before, 1);
        const outgoing = sectionTangent(after, 0);
        const axis = cuspAxis(incoming, outgoing);
        const transverse = normalTo(axis);
        const center = before.curve.getPointAt(1);
        // The cap tips touch the disc at radial contact points. Include both
        // exact contact angles in the tessellated perimeter.
        const incomingRadial = incoming.clone().negate();
        const angles = [
            ...Array.from({ length: CIRCLE_SEGMENTS }, (_, index) => -Math.PI + 2 * Math.PI * index / CIRCLE_SEGMENTS),
            Math.atan2(incomingRadial.dot(transverse), incomingRadial.dot(axis)),
            Math.atan2(outgoing.dot(transverse), outgoing.dot(axis)),
        ].map(angle => angle >= Math.PI - EPSILON ? -Math.PI : angle).sort((a, b) => a - b);
        const polygon = angles.filter((angle, index) => index === 0 || angle - angles[index - 1] > EPSILON)
            .map(angle => new Vector2(radius * Math.cos(angle), radius * Math.sin(angle)));
        const joint = { center, distance: before.end, radius, axis, transverse, polygon };
        before.endJoint = joint;
        before.endContact = { point: center.clone().addScaledVector(incoming, -radius), tangent: incoming };
        after.startJoint = joint;
        after.startContact = { point: center.clone().addScaledVector(outgoing, radius), tangent: outgoing };
        joints.push(joint);
    }
    for (const section of path.sections) {
        section.visibleStart = section.start + (section.startJoint ? radius : 0);
        section.visibleEnd = section.end - (section.endJoint ? radius : 0);
        section.capLength = Math.min(width, Math.max(0, section.visibleEnd - section.visibleStart));
    }
    return { ...path, joints };
}

function endInfluence(distance, reach, capRun) {
    const t = Math.max(0, Math.min(1, (reach - distance) / (reach - capRun)));
    return t * t * (3 - 2 * t);
}

/** Clip the disc to a texture tile's longitudinal bounds. */
function clipDisc(polygon, boundary, direction) {
    const clipped = [];
    for (let i = 0; i < polygon.length; i++) {
        const previous = polygon[(i + polygon.length - 1) % polygon.length];
        const current = polygon[i];
        const previousInside = direction * (previous.x - boundary) >= 0;
        const currentInside = direction * (current.x - boundary) >= 0;
        if (previousInside !== currentInside) {
            const t = (boundary - previous.x) / (current.x - previous.x);
            clipped.push(new Vector2(boundary, previous.y + t * (current.y - previous.y)));
        }
        if (currentInside) clipped.push(current);
    }
    return clipped.filter((point, index) =>
        point.distanceToSquared(clipped[(index + clipped.length - 1) % clipped.length]) > EPSILON ** 2);
}

/** One tile mesh contains both the ribbon sections and any portions of joint discs. */
export function createJointTileGeometry(path, interval, width, segmentOffset, alignmentOffset) {
    const positions = [];
    const uvs = [];
    const maskVs = [];
    const edgeNoiseUs = [];
    const capStartUs = [];
    const capEndUs = [];
    const indices = [];
    const cache = {
        basePositions: [], normals: [], binormals: [], widthDirections: [], tangents: [],
        arcLengths: [], globalTs: [], acrossValues: [], widthScales: [], waveScales: [],
        width, strandOffset: 0,
    };
    const radius = width / 2;
    const tileLength = interval.tileEndDistance - interval.tileStartDistance;
    const zAxis = new Vector3(0, 0, 1);

    function appendVertex(point, tangent, normal, distance, v, across, waveScale, capStartU, capEndU) {
        const vertex = point.clone().addScaledVector(normal, (across + alignmentOffset) * width);
        positions.push(vertex.x, vertex.y, vertex.z);
        const u = Math.max(0, Math.min(1, (distance - interval.tileStartDistance) / tileLength));
        uvs.push(u, v);
        maskVs.push(v);
        edgeNoiseUs.push(segmentOffset + distance / tileLength);
        capStartUs.push(capStartU);
        capEndUs.push(capEndU);
        cache.basePositions.push(point);
        cache.normals.push(normal);
        cache.binormals.push(zAxis);
        cache.widthDirections.push(normal);
        cache.tangents.push(tangent);
        cache.arcLengths.push(distance);
        cache.globalTs.push(distance / path.length);
        cache.acrossValues.push(across);
        cache.widthScales.push(1);
        cache.waveScales.push(waveScale);
    }

    for (const section of path.sections) {
        if (section.visibleStart >= interval.visibleEndDistance) break;
        const start = Math.max(section.visibleStart, interval.visibleStartDistance);
        const end = Math.min(section.visibleEnd, interval.visibleEndDistance);
        if (end - start <= EPSILON) continue;
        const samples = Math.max(1, Math.ceil((end - start) / tileLength * JOINT_LONGITUDINAL_SAMPLES));
        const visibleLength = section.visibleEnd - section.visibleStart;
        const influenceLength = Math.min(width, visibleLength / (section.startContact && section.endContact ? 2 : 1));
        const capRun = Math.min(section.capLength / 2, influenceLength * 0.8);
        const stride = JOINT_ACROSS_SEGMENTS + 1;
        const offset = positions.length / 3;
        for (let i = 0; i <= samples; i++) {
            const distance = start + i / samples * (end - start);
            const t = Math.max(0, Math.min(1, (distance - section.start) / section.length));
            const point = section.curve.getPointAt(t);
            const tangent = sectionTangent(section, t);
            const startDistance = distance - section.visibleStart;
            const endDistance = section.visibleEnd - distance;
            const startWeight = section.startContact ? endInfluence(startDistance, influenceLength, capRun) : 0;
            const endWeight = section.endContact ? endInfluence(endDistance, influenceLength, capRun) : 0;
            // Straighten the cap into the radial contact direction, then
            // smoothly return to the original centerline beyond the cap.
            if (startWeight > 0) {
                point.lerp(section.startContact.point.clone().addScaledVector(section.startContact.tangent, startDistance), startWeight);
                tangent.lerp(section.startContact.tangent, startWeight).normalize();
            }
            if (endWeight > 0) {
                point.lerp(section.endContact.point.clone().addScaledVector(section.endContact.tangent, -endDistance), endWeight);
                tangent.lerp(section.endContact.tangent, endWeight).normalize();
            }
            const normal = normalTo(tangent);
            const influence = Math.max(startWeight, endWeight);
            for (let j = 0; j <= JOINT_ACROSS_SEGMENTS; j++) {
                const v = j / JOINT_ACROSS_SEGMENTS;
                appendVertex(point, tangent, normal, distance, v, v - 0.5 - alignmentOffset * influence, 1 - influence,
                    startDistance / section.capLength, endDistance / section.capLength);
            }
            if (i < samples) {
                for (let j = 0; j < JOINT_ACROSS_SEGMENTS; j++) {
                    const base = offset + i * stride + j;
                    indices.push(base, base + 1, base + stride, base + 1, base + stride + 1, base + stride);
                }
            }
        }
    }

    for (const joint of path.joints) {
        // Permit a disc on a very short terminal section to extend beyond
        // the tape's physical ends, holding the terminal texture sample.
        if (joint.distance - radius >= interval.tileEndDistance) break;
        if (joint.distance + radius <= interval.tileStartDistance) continue;
        let polygon = joint.polygon;
        if (interval.tileIndex > 0) polygon = clipDisc(polygon, interval.tileStartDistance - joint.distance, 1);
        if (interval.visibleEndDistance < path.length - EPSILON) polygon = clipDisc(polygon, interval.tileEndDistance - joint.distance, -1);
        if (polygon.length < 3) continue;
        const offset = positions.length / 3;
        for (const local of polygon) {
            const point = joint.center.clone().addScaledVector(joint.axis, local.x).addScaledVector(joint.transverse, local.y);
            appendVertex(point, joint.axis, joint.transverse, joint.distance + local.x, 0.5 + local.y / width, -alignmentOffset, 0, 2, 2);
        }
        for (let i = 1; i < polygon.length - 1; i++) indices.push(offset, offset + i + 1, offset + i);
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('maskV', new Float32BufferAttribute(maskVs, 1));
    geometry.setAttribute('edgeNoiseU', new Float32BufferAttribute(edgeNoiseUs, 1));
    geometry.setAttribute('capStartU', new Float32BufferAttribute(capStartUs, 1));
    geometry.setAttribute('capEndU', new Float32BufferAttribute(capEndUs, 1));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return { geometry, cache };
}

/** Conservative allowance for extra section rows and clipped disc perimeters. */
export function jointVertexBudget(path, tiles) {
    return (tiles + path.joints.length) * (JOINT_LONGITUDINAL_SAMPLES + 1) * (JOINT_ACROSS_SEGMENTS + 1)
        + path.joints.reduce((sum, joint) => sum + 2 * (joint.polygon.length + 2), 0);
}
