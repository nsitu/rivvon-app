// vite.config.mjs
// Unified Vue 3 Rivvon app.
import { defaultClientConditions, defineConfig, loadEnv, normalizePath } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueDevTools from 'vite-plugin-vue-devtools';
import tailwindcss from '@tailwindcss/vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { resolve, posix } from 'path';
import { getRuntimeAssetEntries } from './config/runtimeAssets.mjs';
import { patchFfmpegCore } from './config/patchFfmpegCore.mjs';

const TASKS_VISION_VERSION = '0.10.34';
const TASKS_VISION_WASM_SOURCE = normalizePath(resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm/*'));
const TASKS_VISION_WASM_DEST = `vendor/mediapipe/tasks-vision/${TASKS_VISION_VERSION}/wasm`;
const BUILD_TIMESTAMP = new Date().toISOString();

function resolveManualChunk(id) {
    const normalizedId = id.split('\\').join('/');

    if (!normalizedId.includes('/node_modules/')) {
        return undefined;
    }

    if (normalizedId.includes('/node_modules/@sentry/')) {
        return 'sentry';
    }

    if (normalizedId.includes('three.webgpu')) {
        return 'three-webgpu';
    }

    if (normalizedId.includes('three.tsl')) {
        return 'three-tsl';
    }

    if (normalizedId.includes('/node_modules/three/examples/jsm/') || normalizedId.includes('/node_modules/three/addons/')) {
        return 'three-addons';
    }

    if (normalizedId.includes('/node_modules/three/')) {
        return 'three-core';
    }

    return undefined;
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, __dirname, '');
    const shouldCopyRuntimeAssets = env.VITE_ASSET_MODE === 'local' || !env.VITE_ASSET_BASE_URL;
    const staticCopyTargets = [
        {
            src: normalizePath(resolve(__dirname, 'node_modules/simple-icons/icons/*.svg')),
            dest: 'vendor/simple-icons',
        },
        {
            // Pinned single-threaded core: works without SharedArrayBuffer/COEP.
            // Keep the matching JS loader on Pages; the large WASM is manifest-managed.
            src: normalizePath(resolve(__dirname, 'node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js')),
            dest: 'vendor/ffmpeg/0.12.10',
            rename: 'ffmpeg-core-stackfix.js',
            transform: patchFfmpegCore,
        },
        {
            // Ship the adapted shader source and its LGPL attribution/license.
            src: normalizePath(resolve(__dirname, 'src/modules/slyce/deinterlace/{bwdif.wgsl,COPYING.LGPLv2.1,NOTICE.md}')),
            dest: 'licenses/bwdif',
        },
        {
            src: TASKS_VISION_WASM_SOURCE,
            dest: TASKS_VISION_WASM_DEST,
        },
    ];

    if (shouldCopyRuntimeAssets) {
        staticCopyTargets.push(
            ...getRuntimeAssetEntries().map((entry) => ({
                src: normalizePath(resolve(__dirname, entry.localSourcePath || entry.sourcePath)),
                dest: posix.dirname(entry.localPath.replace(/^\//, '')),
            }))
        );
    }

    return {
        base: '/',
        define: {
            'import.meta.env.VITE_BUILD_TIMESTAMP': JSON.stringify(BUILD_TIMESTAMP),
        },
        build: {
            target: 'esnext',
            outDir: 'dist',
            rollupOptions: {
                input: {
                    main: resolve(__dirname, 'index.html'),
                },
                output: {
                    manualChunks: resolveManualChunk,
                },
            },
        },
        optimizeDeps: {
            exclude: ['@ffmpeg/ffmpeg'],
            // Worker-only dynamic imports can otherwise trigger a dev reload on first use.
            include: ['onnxruntime-web'],
            esbuildOptions: {
                target: 'esnext',
            }
        },
        plugins: [
            viteStaticCopy({
                targets: staticCopyTargets,
            }),
            tailwindcss(),
            vue(),
            vueDevTools(),
        ],
        resolve: {
            // Avoid the bundled Emscripten loader's new URL(...wasm, import.meta.url),
            // which makes Vite emit WASM even when wasmPaths points at the CDN.
            // Workers inherit these conditions; both inference paths use the manifest.
            conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
            alias: {
                '@': resolve(__dirname, 'src'),
                '@viewer': resolve(__dirname, 'src/modules/viewer'),
                '@slyce': resolve(__dirname, 'src/modules/slyce'),
                '@shared': resolve(__dirname, 'src/modules/shared'),
            }
        },
        // Dev server configuration
        server: {
            // Keep the default dev origin aligned with the API's CORS allowlist.
            // `127.0.0.1` remains supported as an explicit CLI host override.
            host: 'localhost',
            open: '/',
            headers: {
                // Using 'credentialless' instead of 'require-corp' to allow cross-origin images
                // (thumbnails from cdn.rivvon.ca, Google profile pics) without CORP headers
                // SharedArrayBuffer is still available with credentialless COEP
                'Cross-Origin-Opener-Policy': 'same-origin',
                'Cross-Origin-Embedder-Policy': 'credentialless',
            },
        },
        // Worker configuration for the texture-creation workers.
        worker: {
            format: 'es',
        },
    };
});

