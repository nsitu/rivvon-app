export const VIEWER_PANEL_KEYS = Object.freeze({
    text: 'textPanelVisible',
    textureBrowser: 'textureBrowserVisible',
    texturePreview: 'texturePreviewVisible',
    drawings: 'drawingBrowserVisible',
    presets: 'presetBrowserVisible',
    textureCreator: 'textureCreatorVisible',
    audioCreator: 'audioCreatorVisible',
    realtimeSampler: 'realtimeSamplerVisible',
    tools: 'toolsPanelVisible',
    emoji: 'emojiPickerVisible',
    logo: 'logoPickerVisible',
    contour: 'contourPanelVisible',
    sineWave: 'sineWavePanelVisible',
    clock: 'clockPanelVisible',
    mobius: 'mobiusPanelVisible',
    about: 'aboutPanelVisible',
    howItWorks: 'howItWorksPanelVisible',
});

export function createViewerPanelVisibilityState() {
    return Object.fromEntries(
        Object.values(VIEWER_PANEL_KEYS).map((stateKey) => [stateKey, false])
    );
}

export function isViewerPanelVisible(app, panelId) {
    const stateKey = VIEWER_PANEL_KEYS[panelId];
    return stateKey ? Boolean(app[stateKey]) : false;
}
