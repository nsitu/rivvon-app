import * as THREE from 'three';
import { BLEND_MODES_GLSL, createBlendNode } from './blendModes.js';
import { getBlendModeIndex, normalizeBlendStrength } from '../../../../../packages/shared-types/src/blendModes.js';
import { ARTWORK_DEFAULTS } from '../../../../../packages/shared-types/src/scenePreset.js';

export { BLEND_MODE_OPTIONS as ARTWORK_BLEND_OPTIONS, normalizeBlendMode as normalizeArtworkBlendMode } from '../../../../../packages/shared-types/src/blendModes.js';

// Layer tags avoid depending on mesh names or changing the camera's layers.
export const ARTWORK_BACKDROP_FLAG = 'rivvonArtworkBackdrop';
export const BACKGROUND_RENDER_ORDER = -10000;

/** Blend the completed depth-tested artwork with its backdrop. Inputs and
 * output are premultiplied; blend modes operate on straight sRGB. */
export function createArtworkBlendCompositor(ctx) {
    let rendererType = 'webgl', webGPUDeps = null;
    let artworkTarget = null, backgroundTarget = null, material = null;
    let outputEncodedAlpha = null;
    let blendMode = null, blendStrength = null;
    let captionTexture = null, captionMode = null;
    let compositeScene = null, compositeCamera = null, compositeMesh = null, geometry = null;
    const drawingSize = new THREE.Vector2();
    const captionBaseColor = new THREE.Color();

    function dispose() {
        artworkTarget?.dispose(); backgroundTarget?.dispose(); material?.dispose(); geometry?.dispose();
        artworkTarget = backgroundTarget = material = geometry = compositeScene = compositeCamera = compositeMesh = null;
        outputEncodedAlpha = null;
        blendMode = blendStrength = null;
        captionTexture = captionMode = null;
    }
    function init(type, deps = null) { dispose(); rendererType = type; webGPUDeps = deps; }

    function createTarget(width, height, artwork) {
        const Target = rendererType === 'webgpu' ? THREE.RenderTarget : THREE.WebGLRenderTarget;
        const target = new Target(width, height, {
            depthBuffer: artwork, stencilBuffer: false,
            minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
            // WebGL's ribbon shaders already write encoded RGB numerically.
            // WebGPU writes linear RGB; its compositor explicitly converts the
            // straight colors for blending and returns linear premultiplied RGB.
            colorSpace: THREE.LinearSRGBColorSpace,
            type: rendererType === 'webgl' && ctx.renderer.value.extensions?.has('EXT_color_buffer_float') === false
                ? THREE.UnsignedByteType : THREE.HalfFloatType,
            samples: artwork && ctx.app.renderAntialiasEnabled !== false
                ? Math.min(4, ctx.renderer.value.capabilities?.maxSamples ?? 4) : 0,
        });
        target.texture.generateMipmaps = false;
        target.texture.name = artwork ? 'RivvonArtworkBlendSource' : 'RivvonArtworkBlendBackdrop';
        return target;
    }

    function createMaterial() {
        if (rendererType === 'webgpu') {
            const { MeshBasicNodeMaterial } = webGPUDeps.threeWebGPU;
            const { uv, texture, vec2, vec3, vec4, float, uniform, mix, max, sRGBTransferOETF, sRGBTransferEOTF } = webGPUDeps.threeTSL;
            const mat = new MeshBasicNodeMaterial();
            const coordinates = uv();
            // Match the existing WebGPU filter's render-target orientation.
            const sampleUv = vec2(coordinates.x, float(1).sub(coordinates.y));
            // Preserve exact white through the transfer function's floating-point
            // rounding: Dodge/Burn have explicit boundary cases at 1.
            const encode = color => mix(sRGBTransferOETF(color), vec3(1), color.greaterThanEqual(vec3(1)));
            const source = texture(artworkTarget.texture, sampleUv);
            let backdrop = texture(backgroundTarget.texture, sampleUv);
            if (captionTexture) {
                // Blend captions against the visible background, including the scene base color.
                const caption = texture(captionTexture, coordinates);
                const backgroundAlpha = backdrop.a.clamp(0, 1);
                const backgroundLinear = backdrop.rgb.div(max(backgroundAlpha, float(0.00001))).clamp(0, 1);
                const baseColor = uniform(captionBaseColor);
                const visibleBackground = encode(backgroundLinear).mul(backgroundAlpha)
                    .add(baseColor.mul(float(1).sub(backgroundAlpha)));
                captionMode = uniform(0);
                const captionColor = createBlendNode(webGPUDeps.threeTSL, visibleBackground, encode(caption.rgb), captionMode, float(1));
                const remaining = float(1).sub(caption.a);
                backdrop = vec4(sRGBTransferEOTF(captionColor).mul(caption.a).add(backdrop.rgb.mul(remaining)),
                    caption.a.add(backgroundAlpha.mul(remaining)));
            }
            const sourceAlpha = source.a.clamp(0, 1), backdropAlpha = backdrop.a.clamp(0, 1);
            const sourceLinear = source.rgb.div(max(sourceAlpha, float(0.00001))).clamp(0, 1);
            const backdropLinear = backdrop.rgb.div(max(backdropAlpha, float(0.00001))).clamp(0, 1);
            const sourceColor = encode(sourceLinear), base = encode(backdropLinear);
            blendMode = uniform(getBlendModeIndex(ctx.app.artworkBlendMode));
            blendStrength = uniform(normalizeBlendStrength(ctx.app.artworkBlendStrength));
            const blended = createBlendNode(webGPUDeps.threeTSL, base, sourceColor, blendMode, float(1));
            const alpha = sourceAlpha.add(backdropAlpha.mul(float(1).sub(sourceAlpha)));
            const fullBlend = sourceColor.mul(sourceAlpha.mul(float(1).sub(backdropAlpha)))
                .add(blended.mul(sourceAlpha.mul(backdropAlpha)))
                .add(base.mul(backdropAlpha.mul(float(1).sub(sourceAlpha))));
            // Normal's WebGPU path composites in linear light. Interpolate the
            // final displayed results so 0% actually matches that Normal result.
            const normalLinear = sourceLinear.mul(sourceAlpha)
                .add(backdropLinear.mul(backdropAlpha.mul(float(1).sub(sourceAlpha))));
            const normalEncoded = sRGBTransferOETF(normalLinear.div(max(alpha, float(0.00001)))).mul(alpha);
            const encoded = mix(normalEncoded, fullBlend, blendStrength);
            // Convert straight RGB, then reassociate alpha. Encoding premultiplied
            // RGB directly would introduce halos along translucent edges.
            const straight = encoded.div(max(alpha, float(0.00001)));
            outputEncodedAlpha = uniform(false);
            const linearPremultiplied = sRGBTransferEOTF(straight).mul(alpha);
            // The screen output pass converts RGB without unassociating alpha.
            // Supply inverse-transferred encoded premultiplication for that pass.
            mat.colorNode = vec4(outputEncodedAlpha.select(sRGBTransferEOTF(encoded), linearPremultiplied), alpha);
            mat.depthTest = mat.depthWrite = false;
            mat.blending = THREE.NoBlending;
            mat.toneMapped = false;
            return mat;
        }
        return new THREE.ShaderMaterial({
            defines: captionTexture ? { BLEND_CAPTIONS: 1 } : {},
            uniforms: { tArtwork: { value: artworkTarget.texture }, tBackdrop: { value: backgroundTarget.texture },
                uBlendMode: { value: 0 }, uBlendStrength: { value: 1 },
                tCaption: { value: captionTexture }, uCaptionMode: { value: 0 }, uCaptionBaseColor: { value: captionBaseColor } },
            vertexShader: `varying vec2 vUv;
                void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
            fragmentShader: `precision highp float;
                varying vec2 vUv;
                uniform sampler2D tArtwork;
                uniform sampler2D tBackdrop;
                uniform float uBlendMode;
                uniform float uBlendStrength;
                #ifdef BLEND_CAPTIONS
                uniform sampler2D tCaption;
                uniform float uCaptionMode;
                uniform vec3 uCaptionBaseColor;
                #endif
                ${BLEND_MODES_GLSL}
                void main() {
                    vec4 source = texture2D(tArtwork, vUv);
                    vec4 backdrop = texture2D(tBackdrop, vUv);
                    #ifdef BLEND_CAPTIONS
                    vec4 caption = texture2D(tCaption, vUv);
                    vec3 visibleBackground = clamp(backdrop.rgb + uCaptionBaseColor * (1.0 - backdrop.a), 0.0, 1.0);
                    vec3 captionColor = rivvonBlend(visibleBackground, caption.rgb, uCaptionMode, 1.0);
                    backdrop = vec4(captionColor * caption.a, caption.a) + backdrop * (1.0 - caption.a);
                    #endif
                    float sa = clamp(source.a, 0.0, 1.0);
                    float ba = clamp(backdrop.a, 0.0, 1.0);
                    vec3 s = clamp(source.rgb / max(sa, 0.00001), 0.0, 1.0);
                    vec3 b = clamp(backdrop.rgb / max(ba, 0.00001), 0.0, 1.0);
                    vec3 blended = rivvonBlend(b, s, uBlendMode, uBlendStrength);
                    vec3 color = sa * (1.0 - ba) * s + sa * ba * blended + (1.0 - sa) * ba * b;
                    gl_FragColor = vec4(color, sa + ba * (1.0 - sa));
                }`,
            depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
        });
    }

    function ensureResources(target, nextCaptionTexture) {
        const renderer = ctx.renderer.value;
        const width = target?.width || renderer.getDrawingBufferSize(drawingSize).x;
        const height = target?.height || drawingSize.y;
        if (!artworkTarget) {
            artworkTarget = createTarget(width, height, true); backgroundTarget = createTarget(width, height, false);
            geometry = new THREE.PlaneGeometry(2, 2);
            compositeScene = new THREE.Scene();
            compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        } else {
            artworkTarget.setSize(width, height); backgroundTarget.setSize(width, height);
        }
        if (!material || captionTexture !== nextCaptionTexture) {
            material?.dispose();
            captionTexture = nextCaptionTexture;
            captionMode = null;
            material = createMaterial();
            if (compositeMesh) {
                compositeMesh.material = material;
            } else {
                compositeMesh = new THREE.Mesh(geometry, material);
                compositeScene.add(compositeMesh);
            }
        }
    }

    function render(target, renderArtwork, captions = null) {
        ensureResources(target, captions?.texture ?? null);
        const mode = getBlendModeIndex(ctx.app.artworkBlendMode);
        // Preserve ordinary source-over for artwork when only captions blend.
        const strength = mode === 0 ? 0 : normalizeBlendStrength(ctx.app.artworkBlendStrength);
        if (blendMode) { blendMode.value = mode; blendStrength.value = strength; }
        else { material.uniforms.uBlendMode.value = mode; material.uniforms.uBlendStrength.value = strength; }
        if (captions) {
            const mode = getBlendModeIndex(captions.mode);
            captionBaseColor.setStyle(ctx.app.backgroundBaseColor ?? ARTWORK_DEFAULTS.backgroundBaseColor, THREE.LinearSRGBColorSpace);
            if (captionMode) captionMode.value = mode;
            else material.uniforms.uCaptionMode.value = mode;
        }
        const renderer = ctx.renderer.value, scene = ctx.scene.value, camera = ctx.camera.value;
        const savedTarget = renderer.getRenderTarget();
        const savedColor = renderer.getClearColor(new THREE.Color()), savedAlpha = renderer.getClearAlpha();
        const savedBackground = scene.background;
        const drawables = [], backdrops = [], shadows = [], backdropMaterials = new Map();
        // Preserve ancestor visibility. Only toggle drawables, never groups,
        // cameras, or lights; camera-attached backgrounds must remain reachable.
        scene.traverse(object => {
            if (object.isMesh || object.isLine || object.isPoints || object.isSprite) {
                (object.userData?.[ARTWORK_BACKDROP_FLAG] ? backdrops : drawables).push({ object, visible: object.visible });
            }
            if (object.isLight && object.shadow) shadows.push({ shadow: object.shadow, auto: object.shadow.autoUpdate, needs: object.shadow.needsUpdate });
        });
        const shadowAuto = renderer.shadowMap?.autoUpdate, shadowNeeds = renderer.shadowMap?.needsUpdate;
        try {
            backdrops.forEach(({ object }) => { object.visible = false; });
            scene.background = null;
            renderer.setClearColor(0, 0); renderer.setRenderTarget(artworkTarget); renderer.clear();
            renderArtwork(); // Produces the depth-tested ribbon and its shadow maps.

            backdrops.forEach(({ object, visible }) => { object.visible = visible; });
            drawables.forEach(({ object }) => { object.visible = false; });
            // Keep the maps produced with the artwork visible. Otherwise a
            // background-only draw would refresh them with no shadow casters.
            for (const { object } of backdrops) {
                for (const mat of Array.isArray(object.material) ? object.material : [object.material]) {
                    if (!mat || mat.transparent || backdropMaterials.has(mat)) continue;
                    backdropMaterials.set(mat, { transparent: mat.transparent, blending: mat.blending, premultipliedAlpha: mat.premultipliedAlpha });
                    // Background shaders can write partial alpha with opaque
                    // materials. Store it as premultiplied coverage for this pass.
                    mat.transparent = true; mat.blending = THREE.NormalBlending; mat.premultipliedAlpha = false; mat.needsUpdate = true;
                }
            }
            shadows.forEach(({ shadow }) => { shadow.autoUpdate = false; shadow.needsUpdate = false; });
            if (renderer.shadowMap) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false; }
            scene.background = savedBackground;
            renderer.setClearColor(savedColor, savedAlpha); renderer.setRenderTarget(backgroundTarget); renderer.clear();
            renderer.render(scene, camera);
            if (outputEncodedAlpha) outputEncodedAlpha.value = target === null && renderer.outputColorSpace === THREE.SRGBColorSpace;
            renderer.setRenderTarget(target); renderer.render(compositeScene, compositeCamera);
        } finally {
            for (const { object, visible } of [...drawables, ...backdrops]) object.visible = visible;
            for (const { shadow, auto, needs } of shadows) { shadow.autoUpdate = auto; shadow.needsUpdate = needs; }
            if (renderer.shadowMap) { renderer.shadowMap.autoUpdate = shadowAuto; renderer.shadowMap.needsUpdate = shadowNeeds; }
            for (const [mat, original] of backdropMaterials) { Object.assign(mat, original); mat.needsUpdate = true; }
            scene.background = savedBackground;
            renderer.setClearColor(savedColor, savedAlpha); renderer.setRenderTarget(savedTarget);
        }
    }

    return { init, render, dispose };
}
