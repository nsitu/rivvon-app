// src/composables/viewer/useTextureLoader.js
// Texture loading: local files, remote API, and multi-texture mode

import { TileManager } from '../../modules/viewer/tileManager';

/**
 * Handles loading KTX2 texture sets from various sources into TileManagers.
 *
 * @param {Object} ctx  - Shared context refs from useThreeSetup
 * @param {Object} deps - Cross-composable dependencies
 * @param {Function} deps.rebuildRibbonsWithNewTextures - Rebuild ribbons after texture swap
 * @param {Function} deps.setBackgroundFromTileManager  - Update scene background
 * @param {Function} deps.setFlowState                  - Sync flow animation state
 */
export function useTextureLoader(ctx, deps = {}) {

    function createTileManager(options = {}) {
        return new TileManager({
            renderer: ctx.renderer.value,
            rendererType: ctx.app.threeContext?.rendererType ?? ctx.app.rendererType,
            rotate90: true,
            repeatMode: ctx.app.textureRepeatMode,
            flipVertical: ctx.app.textureFlipVertical,
            flowAlignmentEnabled: ctx.app.flowCycleAlignmentEnabled,
            layerAnimationEnabled: ctx.app.textureAnimationEnabled,
            layerAnimationReversed: ctx.app.textureAnimationReversed,
            edgeDriftEnabled: ctx.app.edgeDriftEnabled,
            edgeNoiseTransparencyMax: ctx.app.edgeNoiseTransparencyMax,
            edgeNoisePatternLength: ctx.app.edgeNoisePatternLength,
            edgeNoiseMirrored: ctx.app.edgeNoiseMirrored,
            filmstripStyleEnabled: ctx.app.filmstripStyleEnabled,
            filmstripMotionEnabled: ctx.app.filmstripMotionEnabled,
            filmstripMotionSpeed: ctx.app.filmstripMotionSpeed,
            filmstripGapLength: ctx.app.filmstripGapLength,
            filmstripHoleLength: ctx.app.filmstripHoleLength,
            filmstripAperture: ctx.app.filmstripAperture,
            filmstripHoleRoundedness: ctx.app.filmstripHoleRoundedness,
            contrast: ctx.app.renderFilterMode === 'gradientMap' ? 1 : ctx.app.contrast,
            saturation: ctx.app.renderFilterMode === 'gradientMap' ? 1 : ctx.app.saturation,
            sceneLightingEnabled: ctx.app.sceneLightingEnabled,
            sceneLightingIntensity: ctx.app.sceneLightingIntensity,
            webgpuMaterialMode: 'node',
            ...options,
        });
    }

    async function finalizeTextureLoad({ clearMultiTexture = true, onProgress = null, backgroundOptions } = {}) {
        onProgress?.('applying', 0, 1);

        if (clearMultiTexture) {
            clearMultiTextureState();
        }

        const activeManagers = ctx.tileManagers.value.length > 0
            ? ctx.tileManagers.value
            : (ctx.tileManager.value ? [ctx.tileManager.value] : []);
        const activeTypes = new Set(activeManagers.map(manager => manager?.variant).filter(Boolean));
        ctx.app.setActiveTextureCrossSectionType(
            activeTypes.size === 1 ? [...activeTypes][0] : null
        );

        deps.setFlowState?.(ctx.app.flowState);
        deps.rebuildRibbonsWithNewTextures?.();
        await deps.setBackgroundFromTileManager?.(backgroundOptions);

        onProgress?.('applying', 1, 1);
    }

    /**
     * Dispose any extra TileManagers from multi-texture mode,
     * keeping only the primary tileManager.value.
     */
    function clearMultiTextureState() {
        for (const tm of ctx.tileManagers.value) {
            if (tm !== ctx.tileManager.value) tm.dispose?.();
        }
        ctx.tileManagers.value = [];
    }

    function captureTextureEntries() {
        const managers = ctx.tileManagers.value.length ? ctx.tileManagers.value : [ctx.tileManager.value];
        const entries = [];
        for (const manager of managers) {
            const tileCount = manager?.getTileCount() || 0;
            const layerCount = manager?.getLayerCount() || 0;
            const zipFiles = manager?.zipFiles;
            if (!tileCount || !layerCount || !zipFiles || !Array.from({ length: tileCount }, (_, index) =>
                zipFiles[`${index}.ktx2`]?.byteLength).every(Boolean)) return [];

            // Disposal drops the manager's reference. KTX2 parsing transfers a copy to the worker.
            entries.push({
                textureSet: {
                    ...manager.currentTextureSet,
                    tile_count: tileCount,
                    layer_count: layerCount,
                    cross_section_type: manager.variant,
                },
                tileEntry: { zipFiles, tileCount, layerCount, variant: manager.variant, source: manager.textureSourceLabel, isComplete: true },
            });
        }
        return entries;
    }

    async function restoreTextureEntries(entries, onProgress = null) {
        if (!entries.length) return false;
        const managers = [];
        const total = entries.reduce((sum, entry) => sum + entry.tileEntry.tileCount, 0);
        let completed = 0;
        onProgress?.('building', 0, total);

        try {
            for (const { textureSet, tileEntry } of entries) {
                const manager = createTileManager();
                managers.push(manager);
                const success = await manager.loadFromSession(textureSet, tileEntry, (stage, current) => {
                    if (stage === 'building') onProgress?.('building', completed + current, total);
                });
                if (!success) throw manager.lastLoadError || new Error('Could not rebuild the active texture.');
                completed += tileEntry.tileCount;
            }
        } catch (error) {
            managers.forEach(manager => manager.dispose());
            console.warn('[ThreeSetup] Could not rebuild active textures:', error);
            return false;
        }

        ctx.tileManager.value = managers[0];
        ctx.tileManagers.value = managers.length > 1 ? managers : [];
        await finalizeTextureLoad({ clearMultiTexture: false, onProgress, backgroundOptions: { allowMissingImage: true } });
        return true;
    }

    /**
     * Load new texture set
     */
    async function loadTextures(source) {
        if (!ctx.renderer.value) {
            console.error('[ThreeSetup] Cannot load textures - not initialized');
            return;
        }

        // Create new TileManager with the specified source
        ctx.tileManager.value = createTileManager({ source });
        await ctx.tileManager.value.loadAllTiles();

        await finalizeTextureLoad();
    }

    /**
     * Load textures from remote API (texture browser)
     * @param {Object} textureSet - Texture set data from API
     * @param {Function} onProgress - Progress callback (stage, current, total)
     */
    async function loadTexturesFromRemote(textureSet, onProgress = null) {
        if (!ctx.tileManager.value) {
            console.error('[ThreeSetup] Cannot load remote textures - not initialized');
            return false;
        }

        try {
            const success = await ctx.tileManager.value.loadFromRemote(textureSet, onProgress);

            if (!success && ctx.tileManager.value?.lastLoadError) {
                throw ctx.tileManager.value.lastLoadError;
            }

            if (success) {
                console.log(`[ThreeSetup] Remote texture loaded: ${ctx.tileManager.value.getTileCount()} tiles`);
                await finalizeTextureLoad({ onProgress });
            }

            return success;
        } catch (error) {
            console.error('[ThreeSetup] Failed to load remote textures:', error);
            throw error;
        }
    }

    /**
     * Load textures from the shared in-memory session cache.
     * @param {Object} textureSet - Texture set metadata
     * @param {Object|null} tileEntry - Optional cached tile entry
     * @param {Function} onProgress - Progress callback (stage, current, total)
     */
    async function loadTexturesFromSession(textureSet, tileEntry = null, onProgress = null) {
        if (!ctx.tileManager.value) {
            console.error('[ThreeSetup] Cannot load session textures - not initialized');
            return false;
        }

        try {
            const success = await ctx.tileManager.value.loadFromSession(textureSet, tileEntry, onProgress);

            if (!success && ctx.tileManager.value?.lastLoadError) {
                throw ctx.tileManager.value.lastLoadError;
            }

            if (success) {
                console.log(`[ThreeSetup] Session texture loaded: ${ctx.tileManager.value.getTileCount()} tiles`);
                await finalizeTextureLoad({ onProgress });
            }

            return success;
        } catch (error) {
            console.error('[ThreeSetup] Failed to load session textures:', error);
            throw error;
        }
    }

    /**
     * Load textures from local IndexedDB storage
     * @param {Object} textureSet - Texture set metadata from localStorage service
     * @param {Function} getTiles - Function to get tiles: (textureSetId) => Promise<Array>
     * @param {Function} onProgress - Progress callback (stage, current, total)
     */
    async function loadTexturesFromLocal(textureSet, getTiles, onProgress = null) {
        if (!ctx.tileManager.value) {
            console.error('[ThreeSetup] Cannot load local textures - not initialized');
            return false;
        }

        try {
            const success = await ctx.tileManager.value.loadFromLocal(textureSet, getTiles, onProgress);

            if (!success && ctx.tileManager.value?.lastLoadError) {
                throw ctx.tileManager.value.lastLoadError;
            }

            if (success) {
                console.log(`[ThreeSetup] Local texture loaded: ${ctx.tileManager.value.getTileCount()} tiles`);
                await finalizeTextureLoad({ onProgress });
            }

            return success;
        } catch (error) {
            console.error('[ThreeSetup] Failed to load local textures:', error);
            throw error;
        }
    }

    /**
     * Load textures from already-fetched local tile records.
     * @param {Object} textureSet - Texture set metadata from localStorage service
     * @param {Array} tiles - Local tile records
     * @param {Function} onProgress - Progress callback (stage, current, total)
     */
    async function loadTexturesFromTileRecords(textureSet, tiles, onProgress = null) {
        if (!ctx.tileManager.value) {
            console.error('[ThreeSetup] Cannot load local tile records - not initialized');
            return false;
        }

        try {
            const success = await ctx.tileManager.value.loadFromTileRecords(textureSet, tiles, onProgress);

            if (!success && ctx.tileManager.value?.lastLoadError) {
                throw ctx.tileManager.value.lastLoadError;
            }

            if (success) {
                console.log(`[ThreeSetup] Local tile records loaded: ${ctx.tileManager.value.getTileCount()} tiles`);
                await finalizeTextureLoad({ onProgress });
            }

            return success;
        } catch (error) {
            console.error('[ThreeSetup] Failed to load local tile records:', error);
            throw error;
        }
    }

    /**
     * Load multiple texture sets simultaneously (multi-texture mode).
     * Creates one TileManager per texture set, distributes via round-robin to ribbon strands.
     * @param {Array<{textureSet: Object, source: string, tiles?: Array, getTiles?: Function}>} textureSetsWithMeta
     *   Each entry needs: textureSet (metadata), source ('remote'|'local').
     *   For local: also getTiles function. For remote: textureSet has tile URLs.
     * @param {Function} onProgress - Optional progress callback (index, total)
     */
    async function loadMultipleTextures(textureSetsWithMeta, onProgress = null) {
        if (!ctx.renderer.value) {
            console.error('[ThreeSetup] Cannot load textures - not initialized');
            return false;
        }

        console.log(`[ThreeSetup] Loading ${textureSetsWithMeta.length} texture sets for multi-texture mode`);

        // Dispose all existing TileManagers
        for (const tm of ctx.tileManagers.value) {
            tm.dispose?.();
        }
        if (ctx.tileManager.value && !ctx.tileManagers.value.includes(ctx.tileManager.value)) {
            ctx.tileManager.value.dispose?.();
        }

        try {
            // Create and load all TileManagers in parallel
            const newTileManagers = await Promise.all(
                textureSetsWithMeta.map(async (entry, index) => {
                    const tm = createTileManager();

                    let success = false;
                    if (entry.source === 'local' && entry.getTiles) {
                        success = await tm.loadFromLocal(entry.textureSet, entry.getTiles);
                    } else {
                        success = await tm.loadFromRemote(entry.textureSet);
                    }

                    if (!success) {
                        console.warn(`[ThreeSetup] Failed to load texture set ${index}`);
                        tm.dispose();
                        return null;
                    }

                    onProgress?.(index + 1, textureSetsWithMeta.length);
                    return tm;
                })
            );

            // Filter out failed loads
            const validTileManagers = newTileManagers.filter(Boolean);
            if (validTileManagers.length === 0) {
                console.error('[ThreeSetup] All texture sets failed to load');
                return false;
            }

            // Store references
            ctx.tileManagers.value = validTileManagers;
            ctx.tileManager.value = validTileManagers[0]; // Primary for background, single-texture compat

            console.log(`[ThreeSetup] Loaded ${validTileManagers.length} TileManagers`);

            await finalizeTextureLoad({ clearMultiTexture: false, onProgress });

            return true;
        } catch (error) {
            console.error('[ThreeSetup] Failed to load multiple textures:', error);
            return false;
        }
    }

    return {
        captureTextureEntries,
        restoreTextureEntries,
        async loadDefaultTexture() {
            const manager = createTileManager();
            ctx.tileManager.value = manager;
            await manager.loadAllTiles();
            ctx.app.setActiveTextureCrossSectionType(manager.variant);
            deps.setFlowState?.(ctx.app.flowState);
            await deps.setBackgroundFromTileManager?.({ allowMissingImage: true });
        },
        async stagePresetTextures(entries, artwork, onProgress = null) {
            const prepared = [];
            const totalTiles = entries.reduce((sum, entry) => sum + Number(entry.textureSet.tile_count), 0);
            let completedTiles = 0;
            onProgress?.('building', 0, totalTiles);
            try {
                for (const entry of entries) {
                    const tm = createTileManager({
                        repeatMode: artwork.textureRepeatMode, flipVertical: artwork.textureFlipVertical,
                        flowAlignmentEnabled: artwork.flowCycleAlignmentEnabled, layerAnimationEnabled: artwork.textureAnimationEnabled,
                        layerAnimationReversed: artwork.textureAnimationReversed, edgeDriftEnabled: artwork.edgeDriftEnabled,
                        edgeNoiseTransparencyMax: artwork.edgeNoiseTransparencyMax, edgeNoisePatternLength: artwork.edgeNoisePatternLength,
                        edgeNoiseMirrored: artwork.edgeNoiseMirrored, filmstripStyleEnabled: artwork.filmstripStyleEnabled,
                        filmstripMotionEnabled: artwork.filmstripMotionEnabled, filmstripMotionSpeed: artwork.filmstripMotionSpeed,
                        filmstripGapLength: artwork.filmstripGapLength, filmstripHoleLength: artwork.filmstripHoleLength,
                        filmstripAperture: artwork.filmstripAperture, filmstripHoleRoundedness: artwork.filmstripHoleRoundedness,
                        contrast: artwork.renderFilterMode === 'gradientMap' ? 1 : artwork.contrast,
                        saturation: artwork.renderFilterMode === 'gradientMap' ? 1 : artwork.saturation,
                        sceneLightingEnabled: artwork.sceneLightingEnabled, sceneLightingIntensity: artwork.sceneLightingIntensity,
                    });
                    prepared.push(tm);
                    const tileCount = Number(entry.textureSet.tile_count);
                    if (!await tm.loadFromSession(entry.textureSet, entry.tileEntry, (stage, current) => {
                        // Downloads are already complete; aggregate decoding across all textures.
                        if (stage === 'building') onProgress?.('building', completedTiles + Math.min(tileCount, current), totalTiles);
                    })) throw new Error('A preset texture could not be decoded.');
                    completedTiles += tileCount;
                    onProgress?.('building', completedTiles, totalTiles);
                    tm.setFlowSpeed(artwork.flowState === 'backward' ? -artwork.flowSpeed : artwork.flowSpeed);
                    tm.setFlowEnabled(artwork.flowState !== 'off');
                }
                return prepared;
            } catch (error) { prepared.forEach(tm => tm.dispose()); throw error; }
        },
        clearMultiTextureState,
        loadTextures,
        loadTexturesFromRemote,
        loadTexturesFromSession,
        loadTexturesFromLocal,
        loadTexturesFromTileRecords,
        loadMultipleTextures
    };
}
