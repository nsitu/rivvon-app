// Positions are relative to the available crop travel, in image UV coordinates.
export const BACKGROUND_IMAGE_POSITIONS = {
    topLeft: { label: 'Top left', uv: [0, 1] },
    topCenter: { label: 'Top center', uv: [0.5, 1] },
    topRight: { label: 'Top right', uv: [1, 1] },
    centerLeft: { label: 'Center left', uv: [0, 0.5] },
    center: { label: 'Center', uv: [0.5, 0.5] },
    centerRight: { label: 'Center right', uv: [1, 0.5] },
    bottomLeft: { label: 'Bottom left', uv: [0, 0] },
    bottomCenter: { label: 'Bottom center', uv: [0.5, 0] },
    bottomRight: { label: 'Bottom right', uv: [1, 0] },
};

export const DEFAULT_BACKGROUND_IMAGE_MOTION = Object.freeze({
    mode: 'off',
    staticPosition: null,
    startPosition: 'topLeft',
    endPosition: 'bottomRight',
    startZoom: 0,
    endZoom: 1,
});

export function resolveBackgroundImagePosition(position, legacyVerticalAlignment) {
    if (Object.hasOwn(BACKGROUND_IMAGE_POSITIONS, position)) return position;
    if (legacyVerticalAlignment === 0) return 'topCenter';
    if (legacyVerticalAlignment === 1) return 'bottomCenter';
    return 'center';
}

export function normalizeBackgroundImageMotion(value) {
    const defaults = DEFAULT_BACKGROUND_IMAGE_MOTION;
    const mode = value?.mode;
    const position = (key) => Object.hasOwn(BACKGROUND_IMAGE_POSITIONS, value?.[key]) ? value[key] : defaults[key];
    const zoom = (key) => Number.isFinite(value?.[key]) ? Math.max(0, Math.min(1, value[key])) : defaults[key];
    return {
        mode: mode === 'kenBurns' || mode === 'rotation' ? mode : defaults.mode,
        staticPosition: position('staticPosition'),
        startPosition: position('startPosition'),
        endPosition: position('endPosition'),
        startZoom: zoom('startZoom'),
        endZoom: zoom('endZoom'),
    };
}
