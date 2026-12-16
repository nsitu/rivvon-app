import * as THREE from 'three';
import { ARTWORK_BACKDROP_FLAG, BACKGROUND_RENDER_ORDER } from './artworkBlend.js';

export function createSceneCaptionBackdrop(webGPUDeps = null) {
    const geometry = new THREE.PlaneGeometry(2, 2);
    // Blend in the opaque render queue, before artwork of any material type.
    const defaults = {
        transparent: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
    };
    let material;
    let texture;
    let surface;
    let textureWidth;
    let textureHeight;
    if (webGPUDeps) {
        const { MeshBasicNodeMaterial } = webGPUDeps.threeWebGPU;
        const { positionLocal, vec4 } = webGPUDeps.threeTSL;
        material = new MeshBasicNodeMaterial(defaults);
        material.vertexNode = vec4(positionLocal.xy, 0, 1);
    } else {
        material = new THREE.ShaderMaterial({
            ...defaults,
            uniforms: { captions: { value: null } },
            vertexShader: `varying vec2 captionUv;
                void main() {
                    captionUv = uv;
                    gl_Position = vec4(position.xy, 0.0, 1.0);
                }`,
            fragmentShader: `uniform sampler2D captions;
                varying vec2 captionUv;
                void main() { gl_FragColor = texture2D(captions, captionUv); }`,
        });
    }
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'RivvonCaptionBackdrop';
    mesh.userData[ARTWORK_BACKDROP_FLAG] = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = BACKGROUND_RENDER_ORDER + 2;

    return {
        mesh,
        update(next) {
            const { canvas } = next;
            if (texture?.image !== canvas || textureWidth !== canvas.width || textureHeight !== canvas.height) {
                texture?.dispose();
                texture = new THREE.CanvasTexture(canvas);
                textureWidth = canvas.width;
                textureHeight = canvas.height;
                texture.generateMipmaps = false;
                texture.minFilter = THREE.LinearFilter;
                if (webGPUDeps) {
                    texture.colorSpace = THREE.SRGBColorSpace;
                    material.map = texture;
                    material.needsUpdate = true;
                } else {
                    material.uniforms.captions.value = texture;
                }
            } else if (next !== surface) {
                texture.needsUpdate = true;
            }
            surface = next;
            return texture;
        },
        dispose() {
            mesh.removeFromParent();
            texture?.dispose();
            geometry.dispose();
            material.dispose();
        },
    };
}
