import * as THREE from 'three';
import { useSceneBackground } from '../src/composables/viewer/useSceneBackground.js';
import { useRenderFilter } from '../src/composables/viewer/useRenderFilter.js';
import { createSceneBaseColorPass } from '../src/modules/viewer/sceneBaseColorPass.js';
import { applyRendererDisplayConfig } from '../src/modules/viewer/rendererConfig.js';
import { ARTWORK_BACKDROP_FLAG } from '../src/modules/viewer/artworkBlend.js';
import { TileManager } from '../src/modules/viewer/tileManager.js';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
// Independent reference colours for source [.75, .25, .5] over base [.25, .5, .75].
const blendReferences = {
    multiply: [.1875, .125, .375], screen: [.8125, .625, .875],
    overlay: [.375, .25, .75], difference: [.5, .25, .25],
    darken: [.25, .25, .5], lighten: [.75, .5, .75], hardLight: [.625, .25, .75],
    exclusion: [.625, .5, .5], colorDodge: [1, 2 / 3, 1], colorBurn: [0, 0, .5],
    hue: [.775, .275, .525], saturation: [.25, .5, .75],
    color: [.775, .275, .525], luminosity: [.225, .475, .725],
};
const referenceLum = c => .3 * c[0] + .59 * c[1] + .11 * c[2];
const referenceSat = c => Math.max(...c) - Math.min(...c);
function referenceSetLum(c, l) {
    let result = c.map(v => v + l - referenceLum(c));
    const luminosity = referenceLum(result), n = Math.min(...result), x = Math.max(...result);
    if (n < 0) result = result.map(v => luminosity + (v - luminosity) * luminosity / (luminosity - n));
    if (x > 1) result = result.map(v => luminosity + (v - luminosity) * (1 - luminosity) / (x - luminosity));
    return result;
}
function referenceSetSat(c, s) {
    const order = [0, 1, 2].sort((a, b) => c[a] - c[b]), [low, mid, high] = order;
    const result = [0, 0, 0];
    if (c[high] > c[low]) { result[mid] = (c[mid] - c[low]) * s / (c[high] - c[low]); result[high] = s; }
    return result;
}
function referenceBlend(mode, b, s) {
    if (mode === 'hue') return referenceSetLum(referenceSetSat(s, referenceSat(b)), referenceLum(b));
    if (mode === 'saturation') return referenceSetLum(referenceSetSat(b, referenceSat(s)), referenceLum(b));
    if (mode === 'color') return referenceSetLum(s, referenceLum(b));
    if (mode === 'luminosity') return referenceSetLum(b, referenceLum(s));
    const functions = {
        multiply: (b, s) => b * s, screen: (b, s) => b + s - b * s,
        softLight: (b, s) => s < .5 ? b - (1 - 2 * s) * b * (1 - b) : b + (2 * s - 1) * (Math.sqrt(b) - b),
        overlay: (b, s) => b <= .5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s), difference: (b, s) => Math.abs(b - s),
        darken: Math.min, lighten: Math.max,
        hardLight: (b, s) => s <= .5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s),
        exclusion: (b, s) => b + s - 2 * b * s,
        colorDodge: (b, s) => b === 0 ? 0 : s === 1 ? 1 : Math.min(1, b / (1 - s)),
        colorBurn: (b, s) => b === 1 ? 1 : s === 0 ? 0 : 1 - Math.min(1, (1 - b) / s),
    };
    return b.map((v, i) => functions[mode](v, s[i]));
}
const canvasMode = mode => mode.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
function canvasReference(mode, b, s) {
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.fillStyle = `rgb(${b.join(',')})`; context.fillRect(0, 0, 1, 1);
    context.globalCompositeOperation = canvasMode(mode);
    assert(context.globalCompositeOperation === canvasMode(mode), `Missing Canvas reference mode ${mode}`);
    context.fillStyle = `rgb(${s.join(',')})`; context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
}
const sourceRGB = [.75, .25, .5], baseRGB = [.25, .5, .75];
const expectedPixel = (blend, strength, sourceAlpha = .5, baseAlpha = 1, gpu = false) => {
    const alpha = sourceAlpha + baseAlpha * (1 - sourceAlpha);
    const full = blend.map((value, i) => (sourceAlpha * (1 - baseAlpha) * sourceRGB[i]
        + sourceAlpha * baseAlpha * value + (1 - sourceAlpha) * baseAlpha * baseRGB[i]) / alpha);
    let normal;
    if (gpu) {
        const source = new THREE.Color().setRGB(...sourceRGB, THREE.SRGBColorSpace).toArray();
        const base = new THREE.Color().setRGB(...baseRGB, THREE.SRGBColorSpace).toArray();
        normal = new THREE.Color().setRGB(...source.map((value, i) =>
            (value * sourceAlpha + base[i] * baseAlpha * (1 - sourceAlpha)) / alpha)).convertLinearToSRGB().toArray();
    } else {
        normal = sourceRGB.map((value, i) => (value * sourceAlpha + baseRGB[i] * baseAlpha * (1 - sourceAlpha)) / alpha);
    }
    return [...full.map((value, i) => Math.round(255 * (normal[i] * (1 - strength) + value * strength))), Math.round(alpha * 255)];
};
const errors = [];
window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
window.artworkBlendTest = (async () => {
    const report = [];
    const ribbonReferences = new Map();
    for (const type of ['webgl', 'webgpu']) {
        const gpu = type === 'webgpu';
        const modules = gpu ? await Promise.all([import('three/webgpu'), import('three/tsl')]) : null;
        const renderer = gpu ? new modules[0].WebGPURenderer({ alpha: true, antialias: false })
            : new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
        if (gpu) { await renderer.init(); renderer.backend.device.addEventListener('uncapturederror', event => errors.push(event.error.message)); }
        renderer.setPixelRatio(1); renderer.setSize(96, 64); applyRendererDisplayConfig(renderer, null, type);
        document.body.append(renderer.domElement);
        const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10);
        camera.position.z = 3;
        const app = { artworkBlendMode: 'softLight', renderFilterMode: 'none', renderAntialiasEnabled: false, contrast: 1, saturation: 1 };
        function material(rgb, alpha = 1, transparent = false) {
            if (gpu) {
                const result = new modules[0].MeshBasicNodeMaterial();
                const linear = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);
                result.colorNode = modules[1].vec4(modules[1].vec3(...linear.toArray()), alpha);
                result.transparent = transparent; return result;
            }
            return new THREE.ShaderMaterial({ transparent,
                vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
                fragmentShader: `void main(){gl_FragColor=vec4(${rgb.join(',')},${Number(alpha).toFixed(4)});}` });
        }
        const geometry = new THREE.PlaneGeometry(2, 2);
        const backdrop = new THREE.Mesh(geometry, material([.25, .5, .75])); backdrop.position.z = -1; backdrop.userData[ARTWORK_BACKDROP_FLAG] = true;
        const artwork = new THREE.Mesh(new THREE.PlaneGeometry(.8, .7), material([.75, .25, .5], .5, true)); artwork.position.y = .4;
        scene.add(backdrop, artwork);
        const filter = useRenderFilter({ app, renderer: { value: renderer }, scene: { value: scene }, camera: { value: camera } });
        await filter.initRenderFilter(type);
        const baseColorPass = createSceneBaseColorPass(renderer);
        async function pixel(x, y, opaque = false) {
            filter.renderScene();
            if (opaque) baseColorPass.render(app.backgroundBaseColor);
            const copy = new OffscreenCanvas(renderer.domElement.width, renderer.domElement.height), context = copy.getContext('2d'); context.drawImage(renderer.domElement, 0, 0);
            return [...context.getImageData(x, y, 1, 1).data];
        }
        const close = (actual, expected, label, tolerance = 3) => assert(actual.every((v, i) => Math.abs(v - expected[i]) <= tolerance), `${type} ${label}: ${actual} expected ${expected}`);
        try {
            app.artworkBlendMode = 'normal';
            const normalReference = await pixel(48, 19);
            const modeResults = [];
            for (const [mode, blend] of Object.entries(blendReferences)) {
                app.artworkBlendMode = mode;
                for (const strength of [0, .5, 1]) {
                    app.artworkBlendStrength = strength;
                    const expected = expectedPixel(blend, strength, .5, 1, gpu);
                    close(await pixel(48, 19), expected, `${mode} ${strength} source-over`);
                    if (strength === 0) close(await pixel(48, 19), normalReference, `${mode} zero strength matches Normal`);
                    app.renderFilterMode = 'gradientMap'; app.gradientMapMix = 0;
                    close(await pixel(48, 19), expected, `${mode} ${strength} neutral post-filter`);
                    app.renderFilterMode = 'none';
                    backdrop.visible = false;
                    close(await pixel(48, 19), expectedPixel(blend, strength, .5, 0, gpu), `${mode} ${strength} transparent backdrop`);
                    backdrop.visible = true;
                    const original = backdrop.material;
                    backdrop.material = material(baseRGB, .5);
                    close(await pixel(48, 19), expectedPixel(blend, strength, .5, .5, gpu), `${mode} ${strength} partial backdrop`);
                    backdrop.material.dispose(); backdrop.material = original;
                    // Exercise the actual offscreen export route, then display its texture.
                    const Target = gpu ? THREE.RenderTarget : THREE.WebGLRenderTarget;
                    const target = new Target(192, 128, { colorSpace: renderer.outputColorSpace });
                    const outputMaterial = gpu ? new modules[0].MeshBasicNodeMaterial() : new THREE.MeshBasicMaterial({ map: target.texture });
                    if (gpu) {
                        const { texture, uv, vec2, float } = modules[1], coordinates = uv();
                        outputMaterial.colorNode = texture(target.texture, vec2(coordinates.x, float(1).sub(coordinates.y)));
                    }
                    outputMaterial.toneMapped = false;
                    const outputScene = new THREE.Scene(), quad = new THREE.Mesh(geometry, outputMaterial); outputScene.add(quad);
                    filter.renderScene(target); renderer.setRenderTarget(null);
                    renderer.render(outputScene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
                    const copy = new OffscreenCanvas(96, 64), context = copy.getContext('2d'); context.drawImage(renderer.domElement, 0, 0);
                    close([...context.getImageData(48, 19, 1, 1).data], expected, `${mode} ${strength} export target`);
                    target.dispose(); outputMaterial.dispose();
                    close(await pixel(48, 19), expected, `${mode} ${strength} restored preview`);
                }
                modeResults.push(mode);
            }
            const originalArtwork = artwork.material, originalBackdrop = backdrop.material;
            const edgeColors = [
                [[0, 0, 0], [255, 255, 255]], [[255, 255, 255], [0, 0, 0]],
                [[0, 255, 128], [255, 0, 128]], [[128, 128, 128], [255, 32, 224]],
                [[32, 224, 128], [128, 128, 128]], [[0, 255, 0], [255, 0, 255]],
                [[0, 0, 255], [255, 0, 0]], [[255, 0, 0], [0, 255, 255]],
                [[0, 0, 0], [0, 0, 0]], [[255, 255, 255], [255, 255, 255]],
                ...[[32, 128, 224], [32, 224, 128], [128, 32, 224], [128, 224, 32], [224, 32, 128], [224, 128, 32]]
                    .map(b => [b, [b[2], b[0], b[1]]]),
            ];
            for (const [base, source] of edgeColors) {
                backdrop.material = material(base.map(v => v / 255));
                artwork.material = material(source.map(v => v / 255));
                for (const mode of Object.keys(blendReferences)) {
                    app.artworkBlendMode = mode; app.artworkBlendStrength = 1;
                    close(await pixel(48, 19), canvasReference(mode, base, source), `${mode} Canvas reference ${base}/${source}`);
                }
                backdrop.material.dispose(); artwork.material.dispose();
            }
            artwork.material = originalArtwork; backdrop.material = originalBackdrop;
            app.artworkBlendMode = 'softLight'; app.artworkBlendStrength = 1;
            const blended = await pixel(48, 19), background = await pixel(48, 48);
            close(blended, [80, 112, 191, 255], 'soft-light source-over');
            close(background, [64, 128, 191, 255], 'background orientation');
            backdrop.visible = false;
            const transparent = await pixel(48, 19);
            close(transparent, [191, 64, 128, 128], 'transparent backdrop');
            backdrop.visible = true;
            const previousBackdropMaterial = backdrop.material;
            backdrop.material = material([.25, .5, .75], .5); // Opaque material with partial alpha, like the scene background.
            const partial = await pixel(48, 19);
            // sa = ba = .5: premultiplied encoded RGB = [.34375, .28125, .5], alpha = .75.
            close(partial, [117, 96, 170, 191], 'partial-alpha backdrop');
            backdrop.material.dispose(); backdrop.material = previousBackdropMaterial;
            app.renderFilterMode = 'gradientMap'; app.gradientMapMix = 0;
            const filtered = await pixel(48, 19);
            close(filtered, blended, 'neutral post-filter');
            backdrop.visible = false;
            const filteredTransparent = await pixel(48, 19);
            close(filteredTransparent, transparent, 'transparent post-filter');
            backdrop.visible = true;
            app.renderFilterMode = 'none';
            renderer.setSize(192, 128);
            const resized = await pixel(96, 38); close(resized, blended, 'export-size framing');
            renderer.setSize(96, 64); close(await pixel(48, 19), blended, 'restored preview');
            const previousArtworkMaterial = artwork.material;
            artwork.material = material([.75, .25, .5]); artwork.material._hasCapMask = true; artwork.material.alphaToCoverage = true;
            const behind = new THREE.Mesh(artwork.geometry, material([.2, .8, .3])); behind.position.set(0, .4, -.5); scene.add(behind);
            const crossing = await pixel(48, 19);
            close(crossing, [96, 96, 191, 255], 'depth-tested crossing');
            assert(artwork.material.alphaToCoverage && !artwork.material.transparent, type + ' cap material was not restored');
            scene.remove(behind); behind.material.dispose(); artwork.material.dispose(); artwork.material = previousArtworkMaterial;
            app.artworkBlendMode = 'normal';
            const normal = await pixel(48, 19);
            assert(normal.some((v, i) => i < 3 && Math.abs(v - blended[i]) > 15), `${type}: Normal did not differ from Soft Light`);
            backdrop.visible = false;
            artwork.visible = false;
            close(await pixel(48, 48, true), [26, 26, 46, 255], 'default opaque base', 1);
            app.backgroundBaseColor = '#123456';
            close(await pixel(48, 48, true), [18, 52, 86, 255], 'custom opaque base', 1);
            const previousMaterial = backdrop.material;
            const darkBackdrop = material([.035, .04, .05], .7);
            backdrop.material = darkBackdrop;
            backdrop.visible = true;
            try {
                const [r, g, b, alpha] = await pixel(48, 48);
                const expected = [r, g, b].map((channel, index) => (channel * alpha + [18, 52, 86][index] * (255 - alpha)) / 255);
                const composited = await pixel(48, 48, true);
                close(composited, [...expected, 255], 'base beneath semitransparent backdrop', 1);
                renderer.setSize(192, 128);
                close(await pixel(96, 96, true), composited, 'opaque base at export size');
                renderer.setSize(96, 64);
            } finally {
                darkBackdrop.dispose();
                backdrop.material = previousMaterial;
                artwork.visible = true;
            }
            report.push({ renderer: type, modeResults, blended, background, transparent, partial, filtered, filteredTransparent, resized, crossing, normal });
        } finally { baseColorPass.dispose(); filter.disposeRenderFilter(); geometry.dispose(); artwork.geometry.dispose(); artwork.material.dispose(); backdrop.material.dispose(); }

        // Use actual ribbon shaders with the Cave Fish lighting, transparency and blend settings.
        const manager = new TileManager({ renderer, rendererType: type, tileCount: 1,
            sceneLightingEnabled: true, contrast: 1.14, saturation: 1.13 });
        if (gpu) manager._webgpuDeps = { threeWebGPU: modules[0], threeTSL: modules[1] };
        const ribbonTile = new THREE.DataArrayTexture(new Uint8Array([42, 27, 73, 255]), 1, 1, 1);
        ribbonTile.needsUpdate = true;
        manager.arrayTextures = [ribbonTile];
        manager.materials = [new THREE.MeshBasicMaterial()];
        const ribbonScene = new THREE.Scene();
        const ribbonGeometry = new THREE.PlaneGeometry(2, 2);
        const ribbonBackdrop = new THREE.Mesh(ribbonGeometry, material([.08, .12, .17]));
        ribbonBackdrop.position.z = -1;
        ribbonBackdrop.userData[ARTWORK_BACKDROP_FLAG] = true;
        const staticRibbonMaterial = manager.getMaterial(0, { orientationMirrorY: true });
        const ribbon = new THREE.Mesh(ribbonGeometry, staticRibbonMaterial);
        ribbon.rotation.y = Math.PI / 3;
        ribbonScene.add(ribbonBackdrop, ribbon);
        const ribbonApp = { artworkBlendMode: 'screen', artworkBlendStrength: 1,
            renderFilterMode: 'none', renderAntialiasEnabled: false,
            transparentShadowsEnabled: true, transparencyMethod: 'brightness', transparencyMode: 'shadows',
            transparentShadowsThresholdMin: 0, transparentShadowsThresholdMax: .19 };
        const ribbonFilter = useRenderFilter({ app: ribbonApp, renderer: { value: renderer },
            scene: { value: ribbonScene }, camera: { value: camera } });
        await ribbonFilter.initRenderFilter(type);
        try {
            for (const [path, shader] of [['static', staticRibbonMaterial], ['flow', manager.createFlowMaterial(0)]]) {
                ribbon.material = shader;
                for (const intensity of [0, 1, 2]) {
                    manager.setSceneLighting(intensity !== 0, intensity);
                    ribbonFilter.renderScene();
                    const ctx = new OffscreenCanvas(96, 64).getContext('2d');
                    ctx.drawImage(renderer.domElement, 0, 0);
                    const pixel = [...ctx.getImageData(48, 32, 1, 1).data];
                    const key = `${path} lighting intensity ${intensity}`;
                    if (gpu) close(pixel, ribbonReferences.get(key), key);
                    else ribbonReferences.set(key, pixel);
                }
                assert(ribbonReferences.get(`${path} lighting intensity 1`)[2] < ribbonReferences.get(`${path} lighting intensity 0`)[2]
                    && ribbonReferences.get(`${path} lighting intensity 2`)[2] > ribbonReferences.get(`${path} lighting intensity 1`)[2],
                `${path} lighting did not respond to intensity`);
            }
        } finally {
            ribbonFilter.disposeRenderFilter(); manager.dispose(); ribbonGeometry.dispose(); ribbonBackdrop.material.dispose();
        }

        // Real background paths: sharp, blurred and gradient, with a translucent image.
        const backgroundScene = new THREE.Scene(), backgroundCamera = new THREE.PerspectiveCamera(40, 1.5, .1, 100);
        const tile = new THREE.DataArrayTexture(new Uint8Array([64, 128, 191, 255]), 1, 1, 1);
        tile.needsUpdate = true;
        const backgroundApp = { rendererType: type, backgroundBaseEnabled: false,
            backgroundOverlayEnabled: true, backgroundOverlayColor: '#4080bf', backgroundOverlayOpacity: 1,
            backgroundTextureEnabled: true, backgroundTexture: 'card' };
        const backgroundCtx = { app: backgroundApp, renderer: { value: renderer }, scene: { value: backgroundScene },
            camera: { value: backgroundCamera }, backgroundTexture: { value: null }, getBackgroundTime: () => 0,
            tileManager: { value: { arrayTextures: [tile], variant: 'waves', currentLayer: 0, getLayerCount: () => 1, getSeamlessLoopDuration: () => 12 } } };
        const runtime = useSceneBackground(backgroundCtx), load = THREE.TextureLoader.prototype.load;
        THREE.TextureLoader.prototype.load = function(_url, onLoad) {
            const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
            const context = canvas.getContext('2d'); context.fillStyle = 'rgba(191,64,128,0.5)'; context.fillRect(0, 0, 1, 1);
            const texture = new THREE.CanvasTexture(canvas); onLoad(texture); return texture;
        };
        try {
            for (const path of ['sharp', 'blurred', 'gradient']) {
                backgroundApp.backgroundMode = path === 'gradient' ? 'gradient' : 'texture';
                backgroundApp.backgroundBlurEnabled = path === 'blurred';
                await runtime.setBackgroundFromTileManager({ opacity: 1 });
                for (const mode of ['softLight', ...Object.keys(blendReferences)]) {
                    backgroundApp.backgroundTextureBlendMode = mode;
                    for (const strength of [0, .5, 1]) {
                        backgroundApp.backgroundTextureBlendStrength = strength;
                        for (const options of [{}, { blurMode: 'export', width: 192, height: 128 }, {}]) {
                            runtime.updateBackground({ timeSeconds: 0, ...options });
                            renderer.setRenderTarget(null); renderer.render(backgroundScene, backgroundCamera);
                            const copy = new OffscreenCanvas(96, 64), context = copy.getContext('2d'); context.drawImage(renderer.domElement, 0, 0);
                            // The inputs retain Three's sRGB texture/tint decoding.
                            const base = new THREE.Color('#4080bf').toArray(), source = new THREE.Color('#bf4080').toArray();
                            const blended = referenceBlend(mode, base, source);
                            const result = base.map((b, i) => b * .5 + .5 * (source[i] * (1 - strength) + blended[i] * strength));
                            close([...context.getImageData(48, 32, 1, 1).data], [...result.map(v => Math.round(v * 255)), 255], `${path} background ${mode} ${strength}`);
                        }

                    }
                }
            }
        } finally { THREE.TextureLoader.prototype.load = load; runtime.disposeBackground(); tile.dispose(); renderer.dispose(); }

    }
    assert(!errors.length, errors.join('\n'));
    console.log('[Artwork blend test] Passed');
    return report;
})();
