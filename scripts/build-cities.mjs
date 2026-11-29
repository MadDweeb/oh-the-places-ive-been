// Regenerates data/cities.tsv from GeoNames (via the all-the-cities npm package, CC BY 4.0).
// Keeps places with at least 5,000 people, plus capitals and regional capitals.
// Run from the repository root:  npm i --no-save all-the-cities && node scripts/build-cities.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const cities = require('all-the-cities');

const KEEP_CODES = new Set(['PPLC', 'PPLA', 'PPLA2']);
const rows = cities
  .filter(c => c.population >= 5000 || (KEEP_CODES.has(c.featureCode) && c.population > 0))
  .sort((a, b) => b.population - a.population)
  .map(c => {
    const [lon, lat] = c.loc.coordinates;
    return [c.name.replace(/\t/g, ' '), c.country, lat.toFixed(3), lon.toFixed(3), c.population].join('\t');
  });

writeFileSync('data/cities.tsv', 'name\tcountry\tlat\tlon\tpopulation\n' + rows.join('\n') + '\n');
console.log(`Wrote ${rows.length} cities`);
