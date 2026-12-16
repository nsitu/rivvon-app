import { writeFile } from 'node:fs/promises';

const metadataUrl = 'https://fonts.google.com/metadata/fonts';
const response = await fetch(metadataUrl);
if (!response.ok) throw new Error(`Google Fonts catalog request failed (${response.status}).`);
const { familyMetadataList } = await response.json();
if (!familyMetadataList?.length) throw new Error('Google Fonts returned an empty catalog.');

const fallbackFamilies = { Serif: 'serif', Monospace: 'monospace', Handwriting: 'cursive' };
const families = familyMetadataList.sort((first, second) => first.family.localeCompare(second.family, 'en'));
const rows = families.map(({ family, fonts, category }) => {
    const styles = Object.keys(fonts);
    const normal = styles.filter(style => /^\d+$/.test(style));
    const candidates = normal.length ? normal : styles;
    const weight = candidates.map(style => parseInt(style, 10)).sort((a, b) => Math.abs(a - 500) - Math.abs(b - 500))[0];
    if (!Number.isFinite(weight)) throw new Error(`Missing styles for ${family}.`);
    const style = normal.length ? `wght@${weight}` : `ital,wght@1,${weight}`;
    return `    ${JSON.stringify(family)}: ${JSON.stringify([style, fallbackFamilies[category] ?? 'sans-serif'])}`;
});

const target = new URL('../src/modules/viewer/googleCaptionFonts.json', import.meta.url);
await writeFile(target, `{\n${rows.join(',\n')}\n}\n`);
console.log(`Updated ${rows.length} caption fonts.`);
