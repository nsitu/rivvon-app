import { normalizeBlendMode } from '../../../../../packages/shared-types/src/blendModes.js';
import { createArtworkBlendCompositor } from '../../modules/viewer/artworkBlend.js';
import { createSceneCaptionBackdrop } from '../../modules/viewer/sceneCaptionBackdrop.js';
import * as THREE from 'three';
import {
    createGradientMapLut,
    serializeGradientMapStops,
    normalizeGradientMapMix,
} from '../../modules/viewer/gradientMap.js';

export function useRenderFilter(ctx) {
    const artworkBlend = createArtworkBlendCompositor(ctx);
    let activeRendererType = 'webgl';
    let webGPUDeps = null;
    let captionBackdropPass = null;
    let filterScene = null;
    let filterCamera = null;
    let filterGeometry = null;
    let filterQuad = null;
    let filterMaterial = null;
    let filterRenderTarget = null;
    let filterMaterialSignature = null;
    let filterMaterialTexture = null;
    let filterContrastUniform = null;
    let filterSaturationUniform = null;
    let filterGradientMapMixUniform = null;
    let filterEncodedAlphaUniform = null;
    let filterGradientTexture = null;
    let filterGradientSignature = null;
    let overlapRenderTarget = null;
    let overlapDebugMaterial = null;
    let overlapDebugTexture = null;
    let overlapPrepassTexture = null;
    const transparentReferenceColor = new THREE.Color(0xffffff);

    function getActiveFilterMode() {
        return ctx.app.renderFilterMode === 'gradientMap'
            ? ctx.app.renderFilterMode
            : 'none';
    }

    function isTransparentShadowsEnabled() {
        return ctx.app.transparentShadowsEnabled === true;
    }

    function isOverlapOnlyTransparencyEnabled() {
        return isTransparentShadowsEnabled()
            && ctx.app.overlapOnlyTransparencyEnabled === true;
    }

    function isPeakTroughTransparencyEnabled() {
        return ctx.app.peakTroughTransparencyEnabled === true
            && ctx.app.activeTextureCrossSectionType === 'waves';
    }

    function isPeakTroughBlurEnabled() {
        return ctx.app.peakTroughBlurEnabled === true
            && ctx.app.activeTextureCrossSectionType === 'waves';
    }

    function getPeakTroughBlurAmount() {
        const amount = Number(ctx.app.peakTroughBlurAmount);
        return Number.isFinite(amount) ? Math.min(16, Math.max(1, amount)) : 4;
    }

    function getPeakTroughGradientRange() {
        const start = Number(ctx.app.peakTroughGradientStart);
        const end = Number(ctx.app.peakTroughGradientEnd);
        const normalizedStart = Number.isFinite(start) ? Math.min(1, Math.max(0, start)) : 0.65;
        const normalizedEnd = Number.isFinite(end) ? Math.min(1, Math.max(0, end)) : 1;

        return {
            start: Math.min(normalizedStart, normalizedEnd - 0.0001),
            end: Math.max(normalizedEnd, normalizedStart + 0.0001),
        };
    }

    function getContrastValue() {
        const value = Number(ctx.app.contrast);
        return Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 1;
    }

    function getSaturationValue() {
        const value = Number(ctx.app.saturation);
        return Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 1;
    }

    function isTransparencyHighlightsMode() {
        return ctx.app.transparencyMode === 'highlights';
    }

    function getTransparencyMethodId() {
        if (ctx.app.transparencyMethod === 'color') return 1;
        if (ctx.app.transparencyMethod === 'saturation') return 2;
        return 0;
    }

    function getTransparencyReferenceColor() {
        try {
            transparentReferenceColor.set(ctx.app.transparencyReferenceColor || '#ffffff');
        } catch {
            transparentReferenceColor.set('#ffffff');
        }

        return transparentReferenceColor;
    }

    function getTransparentShadowsThresholds() {
        const min = Number(ctx.app.transparentShadowsThresholdMin);
        const max = Number(ctx.app.transparentShadowsThresholdMax);

        return {
            min: Number.isFinite(min) ? Math.min(1, Math.max(0, min)) : 0.2,
            max: Number.isFinite(max) ? Math.min(1, Math.max(0, max)) : 0.5,
        };
    }

    function getPostProcessFilterMode() {
        const mode = getActiveFilterMode();
        return mode === 'gradientMap'
            ? mode
            : 'none';
    }

    function syncGradientMapTexture() {
        const signature = serializeGradientMapStops(ctx.app.gradientMapStops);
        if (filterGradientTexture && filterGradientSignature === signature) {
            return filterGradientTexture;
        }

        const data = createGradientMapLut(ctx.app.gradientMapStops);
        if (!filterGradientTexture) {
            filterGradientTexture = new THREE.DataTexture(
                data,
                data.length / 4,
                1,
                THREE.RGBAFormat,
                THREE.UnsignedByteType,
            );
            filterGradientTexture.name = 'RivvonGradientMapLUT';
            filterGradientTexture.colorSpace = THREE.SRGBColorSpace;
            filterGradientTexture.minFilter = THREE.LinearFilter;
            filterGradientTexture.magFilter = THREE.LinearFilter;
            filterGradientTexture.wrapS = THREE.ClampToEdgeWrapping;
            filterGradientTexture.wrapT = THREE.ClampToEdgeWrapping;
            filterGradientTexture.generateMipmaps = false;
        } else {
            filterGradientTexture.image.data = data;
        }

        filterGradientTexture.needsUpdate = true;
        filterGradientSignature = signature;
        return filterGradientTexture;
    }

    function getFilterMaterialSignature() {
        const mode = getPostProcessFilterMode();
        return mode;
    }

    function shouldApplyFilter() {
        return getPostProcessFilterMode() !== 'none';
    }

    async function initRenderFilter(rendererType = 'webgl') {
        disposeRenderFilter();

        activeRendererType = rendererType === 'webgpu' ? 'webgpu' : 'webgl';
        filterScene = new THREE.Scene();
        filterCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        filterGeometry = new THREE.PlaneGeometry(2, 2);

        if (activeRendererType === 'webgpu') {
            const [threeWebGPU, threeTSL] = await Promise.all([
                import('three/webgpu'),
                import('three/tsl')
            ]);

            webGPUDeps = { threeWebGPU, threeTSL };
        }
        artworkBlend.init(activeRendererType, webGPUDeps);
    }

    function createRenderTarget(width, height, { depthBuffer = true, colorSpace = null } = {}) {
        const options = {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            colorSpace: colorSpace ?? ctx.renderer.value?.outputColorSpace ?? THREE.LinearSRGBColorSpace,
            depthBuffer,
            stencilBuffer: false,
        };

        const target = activeRendererType === 'webgpu'
            ? new THREE.RenderTarget(width, height, options)
            : new THREE.WebGLRenderTarget(width, height, options);

        target.texture.colorSpace = options.colorSpace;
        return target;
    }

    function ensureOverlapRenderTarget() {
        const renderer = ctx.renderer.value;
        if (!renderer?.domElement) {
            return false;
        }

        const width = renderer.domElement.width;
        const height = renderer.domElement.height;
        if (!width || !height) {
            return false;
        }

        const needsNewTarget = !overlapRenderTarget
            || overlapRenderTarget.width !== width
            || overlapRenderTarget.height !== height;

        if (needsNewTarget) {
            overlapRenderTarget?.dispose?.();
            overlapRenderTarget = createRenderTarget(width, height, {
                depthBuffer: false,
                colorSpace: THREE.NoColorSpace,
            });
            overlapRenderTarget.texture.generateMipmaps = false;
            // Keep the coverage transitions crisp; the shader applies the
            // intentional overlap threshold separately.
            overlapRenderTarget.texture.minFilter = THREE.NearestFilter;
            overlapRenderTarget.texture.magFilter = THREE.NearestFilter;
            overlapRenderTarget.texture.wrapS = THREE.ClampToEdgeWrapping;
            overlapRenderTarget.texture.wrapT = THREE.ClampToEdgeWrapping;
        }

        return true;
    }

    function getRibbonMaskRoot() {
        return ctx.ribbonSeries?.value?.getTransformRoot?.()
            ?? ctx.overlapMaskRoot?.value
            ?? null;
    }

    function renderOverlapMask(targetOverride = undefined) {
        const renderer = ctx.renderer.value;
        const camera = ctx.camera.value;
        const root = getRibbonMaskRoot();
        if (!renderer || !camera || !root || !ensureOverlapRenderTarget()) {
            return false;
        }
        const renderTarget = targetOverride === undefined
            ? overlapRenderTarget
            : targetOverride;
        const visibilityOverrides = [];
        const materialOverrides = [];
        const objectMaterialOverrides = [];
        const overriddenMaterials = new Set();
        let originalSharedOverlapMaskTexture;
        if (!overlapPrepassTexture) {
            overlapPrepassTexture = new THREE.DataTexture(
                new Uint8Array([0, 0, 0, 255]),
                1,
                1,
                THREE.RGBAFormat,
                THREE.UnsignedByteType,
            );
            overlapPrepassTexture.colorSpace = THREE.NoColorSpace;
            overlapPrepassTexture.flipY = false;
            overlapPrepassTexture.needsUpdate = true;
        }
        root.traverse((object) => {
            if (!object.isMesh || !object.material) {
                return;
            }
            const materials = Array.isArray(object.material)
                ? object.material
                : [object.material];
            const maskMaterials = materials.map((material) => (
                material?._overlapMaskMaterial ??
                (material?._overlapMaskPassUniform ? material : null)
            ));

            if (maskMaterials.some((material) => !material)) {
                visibilityOverrides.push({ object, visible: object.visible });
                object.visible = false;
                return;
            }

            // Keep the original material so WebGL shaders and WebGPU
            // NodeMaterials can execute their cap/edge/filmstrip-aware mask
            // branch during the coverage prepass.
            objectMaterialOverrides.push({ object, material: object.material });
            object.material = Array.isArray(object.material)
                ? maskMaterials
                : maskMaterials[0];

            maskMaterials.forEach((material) => {
                if (material._overlapMaskMaterial || !material._overlapMaskPassUniform) {
                    return;
                }

                if (overriddenMaterials.has(material)) {
                    return;
                }

                overriddenMaterials.add(material);
                materialOverrides.push({
                    material,
                    overlapMaskPass: material._overlapMaskPassUniform.value,
                    transparentShadows: material._transparentShadowsUniform?.value,
                    overlapOnlyTransparency: material._overlapOnlyTransparencyUniform?.value,
                    peakTroughTransparency: material._peakTroughTransparencyUniform?.value,
                    transparent: material.transparent,
                    blending: material.blending,
                    depthWrite: material.depthWrite,
                    depthTest: material.depthTest,
                    alphaToCoverage: material.alphaToCoverage,
                    toneMapped: material.toneMapped,
                    overlapMaskTexture: material._overlapMaskTextureNode?.value
                        ?? (material.uniforms?.uOverlapMask
                            ? (originalSharedOverlapMaskTexture
                                ?? material.uniforms.uOverlapMask.value)
                            : undefined),
                });

                if (originalSharedOverlapMaskTexture === undefined && material.uniforms?.uOverlapMask) {
                    originalSharedOverlapMaskTexture = material.uniforms.uOverlapMask.value;
                }

                material._overlapMaskPassUniform.value = 1;
                if (material._transparentShadowsUniform) {
                    material._transparentShadowsUniform.value = 0;
                }
                if (material._overlapOnlyTransparencyUniform) {
                    material._overlapOnlyTransparencyUniform.value = 0;
                }
                if (material._peakTroughTransparencyUniform) {
                    material._peakTroughTransparencyUniform.value = 0;
                }
                material.transparent = true;
                material.blending = THREE.AdditiveBlending;
                material.depthWrite = false;
                material.depthTest = false;
                material.alphaToCoverage = false;
                material.toneMapped = false;
                if (material._overlapMaskTextureNode) {
                    material._overlapMaskTextureNode.value = overlapPrepassTexture;
                }
                if (material.uniforms?.uOverlapMask) {
                    material.uniforms.uOverlapMask.value = overlapPrepassTexture;
                }
                material.needsUpdate = true;
            });
        });

        const savedClearColor = renderer.getClearColor(new THREE.Color());
        const savedClearAlpha = renderer.getClearAlpha();

        try {
            renderer.setClearColor(0x000000, 0);
            renderer.setRenderTarget(renderTarget);
            renderer.clear();
            renderer.render(root, camera);
        } finally {
            objectMaterialOverrides.forEach(({ object, material }) => {
                object.material = material;
            });
            visibilityOverrides.forEach(({ object, visible }) => {
                object.visible = visible;
            });
            materialOverrides.forEach((override) => {
                const {
                    material,
                    overlapMaskPass,
                    transparentShadows,
                    overlapOnlyTransparency,
                    peakTroughTransparency,
                    transparent,
                    blending,
                    depthWrite,
                    depthTest,
                    alphaToCoverage,
                    toneMapped,
                    overlapMaskTexture,
                } = override;
                material._overlapMaskPassUniform.value = overlapMaskPass;
                if (material._transparentShadowsUniform && transparentShadows !== undefined) {
                    material._transparentShadowsUniform.value = transparentShadows;
                }
                if (material._overlapOnlyTransparencyUniform && overlapOnlyTransparency !== undefined) {
                    material._overlapOnlyTransparencyUniform.value = overlapOnlyTransparency;
                }
                if (material._peakTroughTransparencyUniform && peakTroughTransparency !== undefined) {
                    material._peakTroughTransparencyUniform.value = peakTroughTransparency;
                }
                material.transparent = transparent;
                material.blending = blending;
                material.depthWrite = depthWrite;
                material.depthTest = depthTest;
                material.alphaToCoverage = alphaToCoverage;
                material.toneMapped = toneMapped;
                if (material._overlapMaskTextureNode) {
                    material._overlapMaskTextureNode.value = overlapMaskTexture;
                }
                if (material.uniforms?.uOverlapMask) {
                    material.uniforms.uOverlapMask.value = overlapMaskTexture;
                }
                material.needsUpdate = true;
            });
            renderer.setRenderTarget(null);
            renderer.setClearColor(savedClearColor, savedClearAlpha);
        }

        return true;
    }

    function ensureOverlapDebugMaterial(texture) {
        if (overlapDebugMaterial && overlapDebugTexture === texture) {
            return overlapDebugMaterial;
        }

        overlapDebugMaterial?.dispose?.();
        overlapDebugMaterial = null;
        overlapDebugTexture = texture;

        if (activeRendererType === 'webgpu') {
            const { MeshBasicNodeMaterial } = webGPUDeps.threeWebGPU;
            const { texture: textureNode, uv, vec2, vec3, vec4, float } = webGPUDeps.threeTSL;
            const baseUv = uv();
            const sampleUv = vec2(baseUv.x, float(1).sub(baseUv.y));
            const sampledMask = textureNode(texture, sampleUv);
            overlapDebugMaterial = new MeshBasicNodeMaterial();
            overlapDebugMaterial.colorNode = vec4(
                vec3(sampledMask.r),
                float(1.0),
            );
        } else {
            overlapDebugMaterial = new THREE.ShaderMaterial({
                uniforms: {
                    tOverlapMask: { value: texture },
                },
                vertexShader: `
                    varying vec2 vUv;
                    void main() {
                        vUv = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                `,
                fragmentShader: `
                    precision highp float;
                    uniform sampler2D tOverlapMask;
                    varying vec2 vUv;
                    void main() {
                        float coverage = texture2D(tOverlapMask, vUv).r;
                        gl_FragColor = vec4(vec3(coverage), 1.0);
                    }
                `,
            });
        }

        overlapDebugMaterial.toneMapped = false;
        overlapDebugMaterial.transparent = false;
        overlapDebugMaterial.depthWrite = false;
        overlapDebugMaterial.depthTest = false;
        return overlapDebugMaterial;
    }

    function renderOverlapMaskDebug(target = null) {
        const renderer = ctx.renderer.value;
        if (!renderer || !filterScene || !filterCamera || !filterGeometry || !overlapRenderTarget) {
            return false;
        }

        if (!filterQuad) {
            filterQuad = new THREE.Mesh(filterGeometry, null);
            filterQuad.frustumCulled = false;
            filterScene.add(filterQuad);
        }

        filterQuad.material = ensureOverlapDebugMaterial(overlapRenderTarget.texture);
        const savedClearColor = renderer.getClearColor(new THREE.Color());
        const savedClearAlpha = renderer.getClearAlpha();

        try {
            renderer.setClearColor(0x000000, 1);
            renderer.setRenderTarget(target);
            renderer.clear();
            renderer.render(filterScene, filterCamera);
        } finally {
            renderer.setClearColor(savedClearColor, savedClearAlpha);
        }

        return true;
    }

    function createWebGLFilterMaterial(texture) {
        const filterMode = getPostProcessFilterMode();
        const filteredColorExpression = filterMode === 'gradientMap'
            ? 'mix(contrasted, texture2D(uGradientMap, vec2(clamp(filteredLuminance, 0.0, 1.0), 0.5)).rgb, uGradientMapMix)'
            : 'contrasted';

        return new THREE.ShaderMaterial({
            uniforms: {
                tDiffuse: { value: texture },
                uGradientMap: { value: syncGradientMapTexture() },
                uGradientMapMix: { value: normalizeGradientMapMix(ctx.app.gradientMapMix) },
                uContrast: { value: getContrastValue() },
                uSaturation: { value: getSaturationValue() },
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                precision highp float;
                uniform sampler2D tDiffuse;
                uniform sampler2D uGradientMap;
                uniform float uGradientMapMix;
                uniform float uContrast;
                uniform float uSaturation;
                varying vec2 vUv;

                void main() {
                    vec4 color = texture2D(tDiffuse, vUv);

                    float alpha = color.a;
                    vec3 unpremultiplied = alpha > 0.0 ? (color.rgb / alpha) : vec3(0.0);

                    float luminance = dot(unpremultiplied, vec3(0.2126, 0.7152, 0.0722));

                    vec3 saturated = mix(vec3(luminance), unpremultiplied, uSaturation);
                    vec3 contrasted = (saturated - 0.5) * uContrast + 0.5;
                    float filteredLuminance = dot(contrasted, vec3(0.2126, 0.7152, 0.0722));

                    vec3 filteredColor = ${filteredColorExpression};
                    vec3 premultipliedFiltered = filteredColor * alpha;
                    gl_FragColor = vec4(premultipliedFiltered, alpha);
                }
            `,
            transparent: true,
            depthWrite: false,
            depthTest: false,
        });
    }

    function createWebGPUFilterMaterial(texture) {
        const { MeshBasicNodeMaterial } = webGPUDeps.threeWebGPU;
        const { texture: textureNode, uniform, uv, float, vec2, vec3, vec4, dot, max, mix, sRGBTransferEOTF, sRGBTransferOETF } = webGPUDeps.threeTSL;
        const filterMode = getPostProcessFilterMode();
        const contrastValue = getContrastValue();
        const saturationValue = getSaturationValue();

        const material = new MeshBasicNodeMaterial();
        const baseUv = uv();
        const sampleUv = vec2(baseUv.x, float(1).sub(baseUv.y));
        const sampledColor = textureNode(texture, sampleUv);
        const contrastUniform = uniform(float(contrastValue));
        const saturationUniform = uniform(float(saturationValue));
        const gradientMapMixUniform = uniform(normalizeGradientMapMix(ctx.app.gradientMapMix));
        const alpha = sampledColor.a;
        const safeAlpha = max(alpha, float(0.00001));
        const unpremultiplied = sampledColor.rgb.div(safeAlpha);
        const luminance = dot(unpremultiplied, vec3(0.2126, 0.7152, 0.0722));
        const saturated = mix(vec3(luminance, luminance, luminance), unpremultiplied, saturationUniform);
        const contrasted = saturated.sub(vec3(0.5)).mul(contrastUniform).add(vec3(0.5));
        const filteredLuminance = dot(contrasted, vec3(0.2126, 0.7152, 0.0722));
        let filteredBase;
        if (filterMode === 'gradientMap') {
            const gradientPosition = filteredLuminance
                .max(float(0))
                .min(float(1));
            const mapped = textureNode(
                syncGradientMapTexture(),
                vec2(gradientPosition, float(0.5)),
            ).rgb;
            filteredBase = mix(contrasted, mapped, gradientMapMixUniform);
        } else {
            filteredBase = contrasted;
        }

        const premultipliedFiltered = filteredBase.mul(alpha);

        filterContrastUniform = contrastUniform;
        filterSaturationUniform = saturationUniform;
        filterGradientMapMixUniform = gradientMapMixUniform;
        filterEncodedAlphaUniform = uniform(false);
        const encodedPremultiplied = sRGBTransferOETF(filteredBase.clamp(0, 1)).mul(alpha);
        material.colorNode = vec4(filterEncodedAlphaUniform.select(sRGBTransferEOTF(encodedPremultiplied), premultipliedFiltered), alpha);
        material.transparent = true;
        material.depthWrite = false;
        material.depthTest = false;

        return material;
    }

    function ensureFilterQuad(texture) {
        if (!filterScene || !filterGeometry) {
            return false;
        }

        syncGradientMapTexture();
        const nextSignature = getFilterMaterialSignature();

        if (!filterQuad) {
            filterQuad = new THREE.Mesh(filterGeometry, null);
            filterQuad.frustumCulled = false;
            filterScene.add(filterQuad);
        }

        const needsNewMaterial = !filterMaterial
            || filterMaterialSignature !== nextSignature
            || filterMaterialTexture !== texture;

        if (!needsNewMaterial) {
            return true;
        }

        if (activeRendererType === 'webgpu') {
            filterMaterial?.dispose?.();
            filterMaterial = createWebGPUFilterMaterial(texture);
            filterQuad.material = filterMaterial;
            filterMaterialSignature = nextSignature;
            filterMaterialTexture = texture;
            return true;
        }

        filterMaterial?.dispose?.();
        filterMaterial = createWebGLFilterMaterial(texture);
        filterQuad.material = filterMaterial;
        filterMaterialSignature = nextSignature;
        filterMaterialTexture = texture;
        return true;
    }

    function ensureFilterResources(target = null) {
        const renderer = ctx.renderer.value;
        if (!renderer?.domElement || !filterScene || !filterCamera) {
            return false;
        }

        const width = target?.width || renderer.domElement.width;
        const height = target?.height || renderer.domElement.height;

        if (!width || !height) {
            return false;
        }

        const needsNewTarget = !filterRenderTarget
            || filterRenderTarget.width !== width
            || filterRenderTarget.height !== height;

        if (needsNewTarget) {
            filterRenderTarget?.dispose?.();
            filterRenderTarget = createRenderTarget(width, height);
        }

        return ensureFilterQuad(filterRenderTarget.texture);
    }

    function syncTransparentShadowsMaterials(scene) {
        const enabled = isTransparentShadowsEnabled();
        const peakTroughEnabled = isPeakTroughTransparencyEnabled();
        const peakTroughBlurEnabled = isPeakTroughBlurEnabled();
        const peakTroughBlurAmount = getPeakTroughBlurAmount();
        const peakTroughGradient = getPeakTroughGradientRange();
        const useHighlights = isTransparencyHighlightsMode();
        const overlapOnlyEnabled = isOverlapOnlyTransparencyEnabled();
        const transparencyMethodId = getTransparencyMethodId();
        const referenceColor = getTransparencyReferenceColor();
        const { min, max } = getTransparentShadowsThresholds();

        scene.traverse((obj) => {
            const materials = Array.isArray(obj.material)
                ? obj.material
                : (obj.material ? [obj.material] : []);

            materials.forEach((material) => {
                if (!material?._transparentShadowsUniform) {
                    return;
                }

                material._transparentShadowsUniform.value = enabled ? 1 : 0;
                if (material._peakTroughTransparencyUniform) {
                    material._peakTroughTransparencyUniform.value = peakTroughEnabled ? 1 : 0;
                }
                if (material._peakTroughBlurUniform) {
                    material._peakTroughBlurUniform.value = peakTroughBlurEnabled ? 1 : 0;
                }
                if (material._peakTroughBlurAmountUniform) {
                    material._peakTroughBlurAmountUniform.value = peakTroughBlurAmount;
                }
                if (material._peakTroughGradientStartUniform) {
                    material._peakTroughGradientStartUniform.value = peakTroughGradient.start;
                }
                if (material._peakTroughGradientEndUniform) {
                    material._peakTroughGradientEndUniform.value = peakTroughGradient.end;
                }
                if (material._transparentHighlightsUniform) {
                    material._transparentHighlightsUniform.value = useHighlights ? 1 : 0;
                }
                if (material._transparencyMethodUniform) {
                    material._transparencyMethodUniform.value = transparencyMethodId;
                }
                if (material._transparentReferenceColorUniform) {
                    const uniformColor = material._transparentReferenceColorUniform.value;
                    if (uniformColor?.copy) {
                        uniformColor.copy(referenceColor);
                    } else {
                        material._transparentReferenceColorUniform.value = referenceColor;
                    }
                }
                if (material._transparentShadowsMinUniform) {
                    material._transparentShadowsMinUniform.value = min;
                }
                if (material._transparentShadowsMaxUniform) {
                    material._transparentShadowsMaxUniform.value = max;
                }
                if (material._overlapOnlyTransparencyUniform) {
                    material._overlapOnlyTransparencyUniform.value = overlapOnlyEnabled ? 1 : 0;
                }

                const original = material._transparentShadowsOriginalState || {
                    transparent: material.transparent,
                    depthWrite: material.depthWrite,
                    alphaToCoverage: material.alphaToCoverage,
                };

                const hasTransparencyEffect = enabled || peakTroughEnabled;
                const nextTransparent = hasTransparencyEffect ? true : original.transparent;
                const nextDepthWrite = hasTransparencyEffect ? false : original.depthWrite;
                const nextAlphaToCoverage = hasTransparencyEffect ? false : original.alphaToCoverage;

                if (
                    material.transparent !== nextTransparent
                    || material.depthWrite !== nextDepthWrite
                    || material.alphaToCoverage !== nextAlphaToCoverage
                ) {
                    material.transparent = nextTransparent;
                    material.depthWrite = nextDepthWrite;
                    material.alphaToCoverage = nextAlphaToCoverage;
                    material.needsUpdate = true;
                }
            });
        });
    }

    function applyCapMaskFilterOverrides(scene, artworkLayer = false) {
        const overrides = [];

        scene.traverse((obj) => {
            const materials = Array.isArray(obj.material)
                ? obj.material
                : (obj.material ? [obj.material] : []);

            materials.forEach((material) => {
                if (!material || (!material._hasCapMask && !(artworkLayer && material.alphaToCoverage))) {
                    return;
                }

                overrides.push({
                    material,
                    transparent: material.transparent,
                    depthWrite: material.depthWrite,
                    depthTest: material.depthTest,
                    alphaTest: material.alphaTest,
                    alphaToCoverage: material.alphaToCoverage,
                });

                // For post-processing to preserve cap transparency correctly,
                // use real alpha blending instead of alpha-to-coverage while
                // retaining depth behavior to avoid sorting artifacts.
                const wasTransparent = material.transparent;
                material.transparent = true;
                if (!artworkLayer) material.depthWrite = true;
                material.depthTest = true;
                if (!artworkLayer || !wasTransparent) material.alphaTest = Math.max(material.alphaTest || 0, 0.05);
                material.alphaToCoverage = false;
                material.needsUpdate = true;
            });
        });

        return overrides;
    }

    function restoreCapMaskFilterOverrides(overrides) {
        overrides.forEach(({ material, transparent, depthWrite, depthTest, alphaTest, alphaToCoverage }) => {
            material.transparent = transparent;
            material.depthWrite = depthWrite;
            material.depthTest = depthTest;
            material.alphaTest = alphaTest;
            material.alphaToCoverage = alphaToCoverage;
            material.needsUpdate = true;
        });
    }

    function renderScene(target = null, captionBackdrop = null) {
        const scene = ctx.scene.value;
        if (!captionBackdrop || !scene || !ctx.renderer.value || !ctx.camera.value) {
            captionBackdropPass?.dispose();
            captionBackdropPass = null;
            renderSceneLayers(target);
            return;
        }
        captionBackdropPass ??= createSceneCaptionBackdrop(activeRendererType === 'webgpu' ? webGPUDeps : null);
        const texture = captionBackdropPass.update(captionBackdrop);
        const mode = normalizeBlendMode(captionBackdrop.blendMode);
        if (mode !== 'normal') {
            renderSceneLayers(target, { texture, mode });
            return;
        }
        const { mesh } = captionBackdropPass;
        scene.add(mesh);
        try {
            renderSceneLayers(target);
        } finally {
            scene.remove(mesh);
        }
    }

    function renderSceneLayers(target, blendedCaptions = null) {
        const renderer = ctx.renderer.value;
        if (!renderer || !ctx.scene.value || !ctx.camera.value) {
            return;
        }

        syncTransparentShadowsMaterials(ctx.scene.value);

        const overlapEnabled = isOverlapOnlyTransparencyEnabled();
        const configuredTileManagers = ctx.tileManagers?.value;
        const primaryTileManager = ctx.tileManager?.value;
        const tileManagers = Array.isArray(configuredTileManagers) && configuredTileManagers.length > 0
            ? configuredTileManagers
            : (primaryTileManager ? [primaryTileManager] : []);
        tileManagers.forEach((tileManager) => {
            tileManager.setOverlapMaskTexture?.(
                overlapEnabled && ensureOverlapRenderTarget()
                    ? overlapRenderTarget.texture
                    : null,
            );
        });

        if (overlapEnabled) {
            if (ctx.app.overlapMaskDebugEnabled === true) {
                renderOverlapMask();
                renderOverlapMaskDebug(target);
                return;
            }
            renderOverlapMask();
        }

        const filtered = shouldApplyFilter() && ensureFilterResources(target);
        const compositeLayers = Boolean(blendedCaptions) || normalizeBlendMode(ctx.app.artworkBlendMode) !== 'normal';
        if (compositeLayers) {
            artworkBlend.render(filtered ? filterRenderTarget : target, () => {
                const overrides = applyCapMaskFilterOverrides(ctx.scene.value, true);
                try { renderer.render(ctx.scene.value, ctx.camera.value); }
                finally { restoreCapMaskFilterOverrides(overrides); }
            }, blendedCaptions);
            if (!filtered) return;
        } else {
            artworkBlend.dispose(); // Normal keeps its original render path and memory footprint.
            if (!filtered) {
                renderer.setRenderTarget(target);
                renderer.render(ctx.scene.value, ctx.camera.value);
                return;
            }
        }

        filterQuad.material = filterMaterial;
        // The blend target already contains premultiplied source-over coverage.
        // Drawing the filtered result with normal blending would apply alpha twice.
        const blending = compositeLayers ? THREE.NoBlending : THREE.NormalBlending;
        if (filterMaterial.blending !== blending) { filterMaterial.blending = blending; filterMaterial.needsUpdate = true; }
        if (filterEncodedAlphaUniform) filterEncodedAlphaUniform.value = compositeLayers && target === null && renderer.outputColorSpace === THREE.SRGBColorSpace;

        if (filterMaterial?.uniforms?.uContrast) {
            filterMaterial.uniforms.uContrast.value = getContrastValue();
        }
        if (filterMaterial?.uniforms?.uSaturation) {
            filterMaterial.uniforms.uSaturation.value = getSaturationValue();
        }
        if (filterContrastUniform) {
            filterContrastUniform.value = getContrastValue();
        }
        if (filterSaturationUniform) {
            filterSaturationUniform.value = getSaturationValue();
        }
        if (filterMaterial?.uniforms?.uGradientMapMix) {
            filterMaterial.uniforms.uGradientMapMix.value = normalizeGradientMapMix(ctx.app.gradientMapMix);
        }
        if (filterGradientMapMixUniform) {
            filterGradientMapMixUniform.value = normalizeGradientMapMix(ctx.app.gradientMapMix);
        }

        // Save current clear color and alpha
        const savedClearColor = renderer.getClearColor(new THREE.Color());
        const savedClearAlpha = renderer.getClearAlpha();
        const capMaskOverrides = compositeLayers ? [] : applyCapMaskFilterOverrides(ctx.scene.value);

        try {
            // Render scene to filter target with transparent clear color
            if (!compositeLayers) {
                renderer.setClearColor(0x000000, 0); // Clear to transparent black
                renderer.setRenderTarget(filterRenderTarget);
                renderer.clear();
                renderer.render(ctx.scene.value, ctx.camera.value);
            }
        } finally {
            restoreCapMaskFilterOverrides(capMaskOverrides);
        }

        // Restore clear color and render filtered result to target
        renderer.setClearColor(savedClearColor, savedClearAlpha);
        renderer.setRenderTarget(target);
        renderer.render(filterScene, filterCamera);
    }

    function disposeRenderFilter() {
        captionBackdropPass?.dispose();
        captionBackdropPass = null;
        artworkBlend.dispose();
        filterRenderTarget?.dispose?.();
        filterRenderTarget = null;

        filterMaterial?.dispose?.();
        filterMaterial = null;
        filterMaterialSignature = null;
        filterMaterialTexture = null;
        filterContrastUniform = null;
        filterSaturationUniform = null;
        filterGradientMapMixUniform = null;
        filterEncodedAlphaUniform = null;

        filterGradientTexture?.dispose?.();
        filterGradientTexture = null;
        filterGradientSignature = null;

        overlapRenderTarget?.dispose?.();
        overlapRenderTarget = null;
        overlapDebugMaterial?.dispose?.();
        overlapDebugMaterial = null;
        overlapDebugTexture = null;
        overlapPrepassTexture?.dispose?.();
        overlapPrepassTexture = null;

        if (filterQuad && filterScene) {
            filterScene.remove(filterQuad);
        }
        filterQuad = null;

        filterGeometry?.dispose?.();
        filterGeometry = null;

        filterScene = null;
        filterCamera = null;
        webGPUDeps = null;
    }

    return {
        initRenderFilter,
        renderScene,
        disposeRenderFilter,
    };
}
