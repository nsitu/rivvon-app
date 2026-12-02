import * as THREE from 'three';
import { BLEND_MODES_GLSL, createBlendNode } from './blendModes.js';
import { getBlendModeIndex, normalizeBlendStrength } from '../../../../../packages/shared-types/src/blendModes.js';
import { BACKGROUND_IMAGE_POSITIONS, resolveBackgroundImagePosition } from '../../../../../packages/shared-types/src/backgroundImageMotion.js';
import { createGradientMapLut, serializeGradientMapStops, GRADIENT_MAP_LUT_SIZE, normalizeGradientMapMix } from './gradientMap.js';
import { getBackgroundImageCoverZoom, getBackgroundTextureCoverScale, normalizeBackgroundImageZoom, normalizeBackgroundTextureVerticalAlignment } from './backgroundTextures.js';

export const STATIC_TEXTURE_ADJUSTMENTS_GLSL = /* glsl */ `
    uniform float uStaticTextureBlendMode;
    uniform float uStaticTextureBlendStrength;
    ${BLEND_MODES_GLSL}
    uniform float uStaticTextureContrast;
    uniform float uStaticTextureSaturation;
    uniform bool uStaticTextureGradientMapEnabled;
    uniform float uStaticTextureGradientMapMix;
    uniform sampler2D uStaticTextureGradientMap;
    uniform vec2 uStaticTextureUvScale;
    uniform vec2 uStaticTextureUvCross;
    uniform vec2 uStaticTextureUvOffset;

    vec2 getStaticTextureUv(vec2 uv) {
        return uv * uStaticTextureUvScale + uv.yx * uStaticTextureUvCross + uStaticTextureUvOffset;
    }

    vec3 adjustStaticTexture(vec3 color) {
        vec3 weights = vec3(0.2126, 0.7152, 0.0722);
        float luminance = dot(color, weights);
        vec3 saturated = mix(vec3(luminance), color, uStaticTextureSaturation);
        vec3 contrasted = clamp((saturated - 0.5) * uStaticTextureContrast + 0.5, 0.0, 1.0);
        if (uStaticTextureGradientMapEnabled) {
            float position = clamp(dot(contrasted, weights), 0.0, 1.0);
            vec3 mapped = texture2D(uStaticTextureGradientMap, vec2(position, 0.5)).rgb;
            return mix(contrasted, mapped, uStaticTextureGradientMapMix);
        }
        return contrasted;
    }
`;

const normalizeAmount = value => Number.isFinite(Number(value))
    ? Math.max(0, Math.min(2, Number(value))) : 1;

// One LUT per background runtime, shared by its source/display materials and
// reused across preview and export. Adjust only the static sample before blend.
export function createBackgroundTextureAdjustments(app, sourceTexture = null, { isVideo = false } = {}) {
    const gradientTexture = new THREE.DataTexture(new Uint8Array(GRADIENT_MAP_LUT_SIZE * 4), GRADIENT_MAP_LUT_SIZE, 1);
    gradientTexture.name = 'RivvonBackgroundTextureGradientMapLUT';
    gradientTexture.colorSpace = THREE.SRGBColorSpace;
    gradientTexture.minFilter = THREE.LinearFilter;
    gradientTexture.magFilter = THREE.LinearFilter;
    gradientTexture.generateMipmaps = false;
    const uniforms = {
        uStaticTextureBlendMode: { value: 1 },
        uStaticTextureBlendStrength: { value: 1 },
        uStaticTextureContrast: { value: 1 },
        uStaticTextureSaturation: { value: 1 },
        uStaticTextureGradientMapEnabled: { value: false },
        uStaticTextureGradientMapMix: { value: 1 },
        uStaticTextureGradientMap: { value: gradientTexture },
        uStaticTextureUvScale: { value: new THREE.Vector2(1, 1) },
        uStaticTextureUvCross: { value: new THREE.Vector2(0, 0) },
        uStaticTextureUvOffset: { value: new THREE.Vector2(0, 0) },
    };
    const nodeUniformSets = new Set();
    let gradientSignature = null;

    function update(surfaceAspect = 1, viewWidth, viewHeight, motionAngle = 0) {
        uniforms.uStaticTextureBlendMode.value = getBlendModeIndex(app.backgroundTextureBlendMode, 'softLight');
        uniforms.uStaticTextureBlendStrength.value = normalizeBlendStrength(app.backgroundTextureBlendStrength);
        const image = sourceTexture?.image;
        const imageWidth = image?.naturalWidth || image?.width;
        const imageHeight = image?.naturalHeight || image?.height;
        const coverZoom = getBackgroundImageCoverZoom(imageWidth, imageHeight, viewWidth, viewHeight);
        const scale = uniforms.uStaticTextureUvScale.value;
        const cross = uniforms.uStaticTextureUvCross.value;
        const offset = uniforms.uStaticTextureUvOffset.value;
        const motion = app.backgroundImageMotion;
        if (!isVideo && motion?.mode === 'rotation' && coverZoom > 0 && surfaceAspect > 0 && Number.isFinite(surfaceAspect)) {
            // The view's corners sweep a circle. Fitting its diameter inside the
            // shorter image side gives the smallest fixed zoom for the whole turn.
            const imageUnitsPerViewHeight = Math.min(imageWidth, imageHeight) / Math.hypot(surfaceAspect, 1);
            const u = imageUnitsPerViewHeight / imageWidth;
            const v = imageUnitsPerViewHeight / imageHeight;
            const cos = Math.cos(motionAngle), sin = Math.sin(motionAngle);
            scale.set(cos * surfaceAspect * u, cos * v);
            cross.set(-sin * u, sin * surfaceAspect * v);
            offset.set((1 - scale.x - cross.x) * 0.5, (1 - scale.y - cross.y) * 0.5);
        } else {
            scale.set(...getBackgroundTextureCoverScale(imageWidth, imageHeight, surfaceAspect));
            cross.set(0, 0);
            if (!isVideo && motion?.mode === 'kenBurns' && coverZoom > 0 && coverZoom < 1) {
                applyKenBurnsCrop(motion, coverZoom, motionAngle, scale, offset);
            } else {
                const zoom = normalizeBackgroundImageZoom(app.backgroundImageZoom);
                if (coverZoom && zoom > coverZoom) scale.multiplyScalar(coverZoom / zoom);
                const [x, y] = isVideo
                    ? [0.5, 1 - normalizeBackgroundTextureVerticalAlignment(app.backgroundTextureVerticalAlignment)]
                    : BACKGROUND_IMAGE_POSITIONS[resolveBackgroundImagePosition(motion?.staticPosition, app.backgroundTextureVerticalAlignment)].uv;
                offset.set((1 - scale.x) * x, (1 - scale.y) * y);
            }
        }
        uniforms.uStaticTextureContrast.value = normalizeAmount(app.backgroundTextureContrast);
        uniforms.uStaticTextureSaturation.value = normalizeAmount(app.backgroundTextureSaturation);
        uniforms.uStaticTextureGradientMapEnabled.value = !!app.backgroundTextureGradientMapEnabled;
        uniforms.uStaticTextureGradientMapMix.value = normalizeGradientMapMix(app.backgroundTextureGradientMapMix);
        const signature = serializeGradientMapStops(app.backgroundTextureGradientMapStops);
        if (signature !== gradientSignature) {
            gradientTexture.image.data = createGradientMapLut(app.backgroundTextureGradientMapStops);
            gradientTexture.needsUpdate = true;
            gradientSignature = signature;
        }
        for (const nodes of nodeUniformSets) {
            for (const key of Object.keys(nodes)) nodes[key].value = uniforms[key].value;
        }
        return coverZoom;
    }

    function applyKenBurnsCrop(motion, coverZoom, angle, scale, offset) {
        const [startX, startY] = BACKGROUND_IMAGE_POSITIONS[motion.startPosition].uv;
        const [endX, endY] = BACKGROUND_IMAGE_POSITIONS[motion.endPosition].uv;
        const startScale = coverZoom / Math.max(coverZoom, motion.startZoom);
        const endScale = coverZoom / Math.max(coverZoom, motion.endZoom);
        const { lerp } = THREE.MathUtils;
        // A cosine eases to a stop at both ends of the path, including the loop seam.
        const motionWeight = (1 - Math.cos(angle)) / 2;
        // Interpolate the two crop rectangles so the whole path stays within the image.
        offset.set(
            lerp((1 - scale.x * startScale) * startX, (1 - scale.x * endScale) * endX, motionWeight),
            lerp((1 - scale.y * startScale) * startY, (1 - scale.y * endScale) * endY, motionWeight),
        );
        scale.multiplyScalar(lerp(startScale, endScale, motionWeight));
    }

    function getStaticTextureNodeUv(sourceUv, nodes) {
        return sourceUv.mul(nodes.uStaticTextureUvScale)
            .add(sourceUv.yx.mul(nodes.uStaticTextureUvCross))
            .add(nodes.uStaticTextureUvOffset);
    }

    function createNode(tsl, sourceUv, material) {
        const { uniform, dot, vec2, vec3, mix, texture } = tsl;
        const nodes = Object.fromEntries(Object.entries(uniforms)
            .filter(([key]) => key !== 'uStaticTextureGradientMap')
            .map(([key, entry]) => [key, uniform(entry.value)]));
        nodeUniformSets.add(nodes);
        material._staticTextureAdjustmentUniforms = nodes;
        material.addEventListener('dispose', () => nodeUniformSets.delete(nodes));
        const sampleUv = getStaticTextureNodeUv(sourceUv, nodes);
        const color = texture(sourceTexture, sampleUv).rgb;
        const weights = vec3(0.2126, 0.7152, 0.0722);
        const luminance = dot(color, weights);
        const saturated = mix(vec3(luminance), color, nodes.uStaticTextureSaturation);
        const contrasted = saturated.sub(0.5).mul(nodes.uStaticTextureContrast).add(0.5).clamp(0, 1);
        const position = dot(contrasted, weights).clamp(0, 1);
        const mapped = texture(gradientTexture, vec2(position, 0.5)).rgb;
        const mixed = mix(contrasted, mapped, nodes.uStaticTextureGradientMapMix);
        return nodes.uStaticTextureGradientMapEnabled.select(mixed, contrasted);
    }

    function compositeNode(tsl, sourceUv, material, base, softLightBlend) {
        const adjusted = createNode(tsl, sourceUv, material);
        const nodes = material._staticTextureAdjustmentUniforms;
        const sampleUv = getStaticTextureNodeUv(sourceUv, nodes);
        const alpha = tsl.texture(sourceTexture, sampleUv).a;
        const selected = createBlendNode(tsl, base, adjusted, nodes.uStaticTextureBlendMode, nodes.uStaticTextureBlendStrength);
        // Preserve the legacy background Soft Light node graph for existing presets.
        const softLight = tsl.mix(adjusted, softLightBlend(base, adjusted), nodes.uStaticTextureBlendStrength);
        const blended = nodes.uStaticTextureBlendMode.equal(1).select(softLight, selected);
        return tsl.mix(base, blended, alpha);
    }
    update();
    return { uniforms, update, createNode, compositeNode, dispose: () => { nodeUniformSets.clear(); gradientTexture.dispose(); } };
}
