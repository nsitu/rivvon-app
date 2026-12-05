import { splitAllPathsAtCusps3D } from './cuspSplitter.js';
import { normalizePointsMultiPath, sampleSvgSubpaths } from './svgPathToPoints.js';

export function logoSvgUrl(slug) {
    return `${import.meta.env.BASE_URL}vendor/simple-icons/${encodeURIComponent(slug)}.svg`;
}

export async function loadLogoDrawingPaths(slug, signal) {
    const response = await fetch(logoSvgUrl(slug), { signal });
    if (!response.ok) throw new Error(`Logo SVG returned HTTP ${response.status}`);

    const paths = sampleSvgSubpaths(await response.text());
    if (!paths.length) throw new Error('The logo SVG has no drawable paths');

    return normalizePointsMultiPath(splitAllPathsAtCusps3D(paths));
}
