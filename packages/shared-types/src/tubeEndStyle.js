export const TUBE_END_STYLES = Object.freeze(['open', 'hemisphere', 'tapered']);

export function normalizeTubeEndStyle(value) {
    return TUBE_END_STYLES.includes(value) ? value : 'open';
}
