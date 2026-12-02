import {
    AddEquation, Color, CustomBlending, LinearSRGBColorSpace, Mesh, OneFactor,
    OneMinusDstAlphaFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
} from 'three';
import { ARTWORK_DEFAULTS } from '../../../../../packages/shared-types/src/scenePreset.js';

function createWebGLPass(renderer, color) {
    const material = new ShaderMaterial({
        uniforms: { baseColor: { value: color } },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform vec3 baseColor; void main() { gl_FragColor = vec4(baseColor, 1.0); }',
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: OneMinusDstAlphaFactor,
        blendDst: OneFactor,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
    });
    const geometry = new PlaneGeometry(2, 2);
    const quad = new Mesh(geometry, material);
    quad.frustumCulled = false;
    const scene = new Scene();
    scene.add(quad);
    const camera = new OrthographicCamera();

    return {
        render() {
            const autoClear = renderer.autoClear;
            renderer.autoClear = false;
            try { renderer.render(scene, camera); }
            finally { renderer.autoClear = autoClear; }
        },
        dispose() { geometry.dispose(); material.dispose(); },
    };
}

function createWebGPUPass(renderer, color) {
    const context = renderer.getContext();
    const { device } = renderer.backend;
    const { format } = context.getCurrentTexture();
    const shader = device.createShaderModule({ code: `
        @group(0) @binding(0) var<uniform> baseColor: vec4f;

        @vertex fn vertexMain(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
            let positions = array(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
            return vec4f(positions[i], 0, 1);
        }

        @fragment fn fragmentMain() -> @location(0) vec4f { return baseColor; }
    ` });
    const under = { srcFactor: 'one-minus-dst-alpha', dstFactor: 'one' };
    const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: shader, entryPoint: 'vertexMain' },
        fragment: { module: shader, entryPoint: 'fragmentMain', targets: [{ format, blend: { color: under, alpha: under } }] },
    });
    const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer } }],
    });

    return {
        render(colorChanged) {
            if (colorChanged) device.queue.writeBuffer(buffer, 0, new Float32Array([color.r, color.g, color.b, 1]));
            const encoder = device.createCommandEncoder();
            const pass = encoder.beginRenderPass({ colorAttachments: [{
                view: context.getCurrentTexture().createView(), loadOp: 'load', storeOp: 'store',
            }] });
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, bindGroup);
            pass.draw(3);
            pass.end();
            device.queue.submit([encoder.finish()]);
        },
        dispose() { buffer.destroy(); },
    };
}

// Composite under the resolved, display-ready scene so the canvas contains
// the same color the viewer shows, including under semitransparent layers.
export function createSceneBaseColorPass(renderer) {
    const color = new Color();
    const pass = renderer.backend?.isWebGPUBackend
        ? createWebGPUPass(renderer, color)
        : createWebGLPass(renderer, color);
    let previousColor;
    return {
        render(baseColor = ARTWORK_DEFAULTS.backgroundBaseColor) {
            const colorChanged = baseColor !== previousColor;
            if (colorChanged) {
                color.setStyle(baseColor, LinearSRGBColorSpace);
                previousColor = baseColor;
            }
            pass.render(colorChanged);
        },
        dispose: pass.dispose,
    };
}
