// Turns the SVG files of https://github.com/hampusborgos/country-flags into small pictures and a list.
// Usage: node tools/flags/bake.mjs <folder with svg/ and countries.json> [path of Chrome]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [from, executablePath] = process.argv.slice(2);
/** The same flag as another country's. */
const SAME = ['bv', 'sj', 'um', 'hm', 'mf'];
const NAMES = {
  eu: 'European Union', 'gb-eng': 'England', 'gb-sct': 'Scotland', 'gb-wls': 'Wales', 'gb-nir': 'Northern Ireland', xk: 'Kosovo',
  bo: 'Bolivia', bn: 'Brunei', cd: 'DR Congo', cg: 'Congo', ci: 'Ivory Coast', cz: 'Czechia', fk: 'Falkland Islands', fm: 'Micronesia', gb: 'United Kingdom', ir: 'Iran', kp: 'North Korea',
  kr: 'South Korea', la: 'Laos', md: 'Moldova', mk: 'North Macedonia', ps: 'Palestine', ru: 'Russia', sy: 'Syria', sz: 'Eswatini', tw: 'Taiwan', tz: 'Tanzania', us: 'United States', va: 'Vatican', ve: 'Venezuela', vn: 'Vietnam', cn: 'China', cc: 'Cocos Islands', sx: 'Sint Maarten', wf: 'Wallis and Futuna', gs: 'South Georgia',
  vg: 'British Virgin Islands', vi: 'US Virgin Islands', tr: 'Turkey', cv: 'Cape Verde', mm: 'Myanmar', ly: 'Libya', sh: 'Saint Helena',
};
const SHORT = { ae: 'UAE', eu: 'EUROPE', gb: 'UK', us: 'USA' };
const known = JSON.parse(readFileSync(`${from}/countries.json`, 'utf8'));
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage();
const list = [];
for (const file of readdirSync(`${from}/svg`)) {
  const id = file.slice(0, -4);
  if (SAME.includes(id)) continue;
  const svg = `data:image/svg+xml;base64,${readFileSync(`${from}/svg/${file}`).toString('base64')}`;
  const { ratio, data } = await page.evaluate(async (src) => {
    const i = new Image();
    i.src = src;
    await i.decode();
    const ratio = i.naturalWidth / i.naturalHeight;
    const c = document.createElement('canvas');
    c.height = ratio > 2 ? Math.round(512 / ratio) : 256;
    c.width = Math.round(c.height * ratio);
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    return { ratio, data: c.toDataURL('image/webp', 0.9) };
  }, svg);
  writeFileSync(`public/assets/flags/${id}.webp`, Buffer.from(data.split(',')[1], 'base64'));
  const name = NAMES[id] ?? known[id.toUpperCase()];
  if (!name) throw new Error(`No name for ${id}`);
  list.push([id, name, Number(ratio.toFixed(3)), ...(SHORT[id] ? [SHORT[id]] : [])]);
}
await browser.close();
list.sort((a, b) => a[1].localeCompare(b[1], 'en'));
writeFileSync('src/hangar/flagList.ts', `/** Made by tools/flags/bake.mjs: code, name, width divided by height, and what to write on a rocket if not the name. */
export const FLAG_LIST: Array<[id: string, name: string, ratio: number, short?: string]> = [
${list.map((f) => `  ${JSON.stringify(f).replace(/,/g, ', ')},`).join('\n')}
];
`);
console.log(list.length, 'flags');
