import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTextureLoader } from './useTextureLoader.js';
import { TileManager } from '../../modules/viewer/tileManager';

vi.mock('../../modules/viewer/tileManager', () => ({ TileManager: vi.fn() }));
afterEach(() => vi.resetAllMocks());

describe('renderer texture rebuild', () => {
    it('reuses active KTX2 bytes across WebGL, WebGPU, and back after disposal', async () => {
        const loadFromRemote = vi.fn();
        vi.mocked(TileManager).mockImplementation(function (options) {
            return {
                rendererType: options.rendererType,
                loadFromRemote,
                async loadFromSession(textureSet, entry, report) {
                    this.currentTextureSet = textureSet;
                    this.zipFiles = entry.zipFiles;
                    this.variant = entry.variant;
                    report('downloading', 1, 1);
                    report('building', 1, 1);
                    return true;
                },
                getTileCount: () => 1,
                getLayerCount: () => 2,
                dispose() { this.zipFiles = null; },
            };
        });

        const bytes = new Uint8Array([1, 2, 3]);
        const ctx = {
            renderer: { value: {} },
            app: { threeContext: { rendererType: 'webgl' }, setActiveTextureCrossSectionType: vi.fn() },
            tileManager: { value: new TileManager({ rendererType: 'webgl' }) },
            tileManagers: { value: [] },
        };
        Object.assign(ctx.tileManager.value, {
            currentTextureSet: { id: 'cloud-texture' }, variant: 'waves', zipFiles: { '0.ktx2': bytes },
        });
        const loader = useTextureLoader(ctx);
        const progress = vi.fn();

        for (const rendererType of ['webgpu', 'webgl']) {
            const entries = loader.captureTextureEntries();
            ctx.tileManager.value.dispose();
            ctx.tileManager.value = null;
            ctx.app.threeContext.rendererType = rendererType;

            expect(await loader.restoreTextureEntries(entries, progress)).toBe(true);
            expect(ctx.tileManager.value.rendererType).toBe(rendererType);
            expect(ctx.tileManager.value.currentTextureSet.id).toBe('cloud-texture');
            expect(ctx.tileManager.value.zipFiles['0.ktx2']).toBe(bytes);
        }

        expect(loadFromRemote).not.toHaveBeenCalled();
        expect(progress.mock.calls.map(([stage]) => stage)).not.toContain('downloading');
    });
});

describe('preset texture staging progress', () => {
    it('aggregates decoding progress across textures without going back to the download stage', async () => {
        vi.mocked(TileManager).mockImplementation(function () { return {
            loadFromSession: vi.fn(async (texture, entry, report) => {
                report('downloading', 100, 100);
                for (let index = 1; index <= texture.tile_count; index++) report('building', index, texture.tile_count);
                return true;
            }), setFlowSpeed: vi.fn(), setFlowEnabled: vi.fn(), dispose: vi.fn(),
        }; });
        const loader = useTextureLoader({ app: {}, renderer: { value: null } });
        const progress = vi.fn();
        const entries = [1, 2].map(tile_count => ({ textureSet: { tile_count }, tileEntry: {} }));
        await loader.stagePresetTextures(entries, {}, progress);
        expect(progress.mock.calls.map(call => call[0])).toEqual(Array(6).fill('building'));
        expect(progress.mock.calls.map(call => call[1])).toEqual([0, 1, 1, 2, 3, 3]);
        expect(progress.mock.calls.every(call => call[2] === 3)).toBe(true);
    });
});
