// Rebuilds the map data for the travel page. Run by hand with `make map`; the output is committed.
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mapshaper from 'mapshaper';
import { config } from './config.mjs';
import { writeAtomic } from './images.mjs';
import { parse } from 'yaml';
import { selectStates, toCountryMap } from './country-states.mjs';
import { countryName, toGlobe, toWorldMap } from './world-map.mjs';

/** @typedef {typeof config.map & { fetch?: typeof globalThis.fetch }} MapOptions */
/** @typedef {{ sourceUrl: string, sha256: string, cachePath: string, fetch?: typeof globalThis.fetch }} Source */

/** @param {string} text */
export const checksum = (text) => createHash('sha256').update(text).digest('hex');

/**
 * The cached source, or a fresh download when there is no cache yet.
 * @param {Source} source
 */
async function readSource({ sourceUrl, sha256, cachePath, fetch = globalThis.fetch }) {
  const cached = await readFile(cachePath, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (cached !== null) {
    if (checksum(cached) !== sha256) {
      throw new Error(`Checksum mismatch for ${cachePath}. Delete it and run make map again.`);
    }
    return cached;
  }

  let response;
  try {
    response = await fetch(sourceUrl);
  } catch (cause) {
    throw new Error(`Cannot download ${sourceUrl}: ${/** @type {Error} */ (cause).message}`, { cause });
  }
  if (!response.ok) throw new Error(`Cannot download ${sourceUrl}: HTTP ${response.status}`);
  const text = await response.text();
  // Check before caching, so a bad download never reaches the next run.
  if (checksum(text) !== sha256) throw new Error(`Checksum mismatch for the download from ${sourceUrl}.`);
  await mkdir(path.dirname(cachePath), { recursive: true });
  await writeAtomic(cachePath, text);
  return text;
}

/**
 * The parsed source. Every failure names the file or the URL.
 * @param {Source} source
 * @param {string} what What the features are, for the error message.
 */
async function loadSource(source, what) {
  const text = await readSource(source);
  let geojson;
  try {
    geojson = JSON.parse(text);
  } catch (cause) {
    throw new Error(`${source.cachePath} is not valid JSON: ${/** @type {Error} */ (cause).message}`, { cause });
  }
  if (!geojson?.features?.length) throw new Error(`${source.cachePath} has no ${what}.`);
  return geojson;
}

/**
 * @param {string} commands
 * @param {Record<string, object>} input
 * @returns {Promise<any>} The GeoJSON that the commands write to out.json.
 */
async function shape(commands, input) {
  // gj2008 keeps the ring direction that d3-geo reads.
  const output = await mapshaper.applyCommands(`${commands} -o gj2008 out.json`, input);
  return JSON.parse(output['out.json'].toString());
}

const collection = (/** @type {object[]} */ features) => ({ type: 'FeatureCollection', features });

/**
 * @param {MapOptions} options
 * @returns {Promise<{ countries: number, bytes: number, globeBytes: number }>}
 */
export async function buildWorldMap(options) {
  const geojson = await loadSource(options, 'countries');
  // keep-shapes stops small countries from vanishing.
  const simple = await shape(`-i source.json -simplify ${options.simplify} keep-shapes`, { 'source.json': geojson });
  const map = toWorldMap(simple, options);
  const json = `${JSON.stringify(map)}\n`;
  const globe = `${JSON.stringify(toGlobe(simple, { exclude: options.exclude, decimals: options.globe.decimals }))}\n`;
  await mkdir(path.dirname(options.globe.outPath), { recursive: true });
  await Promise.all([writeAtomic(options.outPath, json), writeAtomic(options.globe.outPath, globe)]);
  return { countries: map.countries.length, bytes: json.length, globeBytes: globe.length };
}

/**
 * The visited countries and states from the travel file.
 * @param {string} travelPath
 * @returns {Promise<{ visited: string[], states: Record<string, string[]> }>}
 */
async function readTravel(travelPath) {
  let travel;
  try {
    travel = parse(await readFile(travelPath, 'utf8'));
  } catch (cause) {
    throw new Error(`Cannot read ${travelPath}: ${/** @type {Error} */ (cause).message}`, { cause });
  }
  const states = Object.entries(travel?.states ?? {}).map(([code, list]) => [code, list ?? []]);
  return { visited: travel?.visited ?? [], states: Object.fromEntries(states) };
}

/**
 * Writes one file of state shapes per visited country. The page loads a file when the reader opens that country.
 * @param {MapOptions} options
 * @returns {Promise<{ countries: number, bytes: number }>}
 */
export async function buildCountryMaps(options) {
  const { travelPath, states: stateOptions, fetch } = options;
  const { outDir, simplify, minRemainderKm2, rules } = stateOptions;
  const travel = await readTravel(travelPath);
  const [world, admin1] = await Promise.all([
    loadSource(options, 'countries'),
    loadSource({ ...stateOptions, fetch }, 'states'),
  ]);

  const stray = Object.keys(travel.states).find((code) => !travel.visited.includes(code));
  if (stray) throw new Error(`${travelPath} lists states of ${stray}, which is not in the visited list.`);

  /** @type {[string, string][]} */
  const files = [];
  for (const code of travel.visited) {
    /** @type {import('./country-states.mjs').StateRule} */
    const rule = /** @type {Record<string, object>} */ (rules)[code] ?? {};
    const outline = world.features.filter((/** @type {any} */ f) => f.properties.ISO_A2_EH === code);
    if (!outline.length) throw new Error(`${travelPath} names ${code}, which the world map does not have.`);
    const { features, names } = selectStates(admin1, code, rule);
    if (!features.length) throw new Error(`${stateOptions.cachePath} has no states for ${code}.`);

    // Land inside the outline that no state covers goes to the remainder state. Slivers along the border do not.
    const remainder = rule.remainder
      ? `-erase target=country source=states -explode target=country -filter 'this.area > ${minRemainderKm2 * 1e6}' target=country ` +
        `-each 'id = "${rule.remainder}"' target=country -merge-layers target=states,country force `
      : '-target states ';
    const simple = await shape(
      `-i states.json country.json combine-files ${remainder}-dissolve id -simplify ${simplify} keep-shapes`,
      { 'states.json': collection(features), 'country.json': collection(outline) },
    );
    const shapes = simple.features.map((/** @type {any} */ f) => ({
      id: f.properties.id,
      name: names.get(f.properties.id),
      geometry: f.geometry,
    }));

    const unknown = (travel.states[code] ?? []).find((id) => !names.has(id));
    if (unknown) throw new Error(`${travelPath} names ${unknown}, which the map of ${code} does not have.`);
    const name = countryName(outline[0].properties);
    files.push([path.join(outDir, `${code}.json`), `${JSON.stringify({ id: code, name, ...toCountryMap(shapes, stateOptions) })}\n`]);
  }

  // Write only after every country is good, so a failure leaves the old set whole.
  await mkdir(outDir, { recursive: true });
  await Promise.all(files.map(([file, json]) => writeAtomic(file, json)));
  return { countries: files.length, bytes: files.reduce((sum, [, json]) => sum + json.length, 0) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const kb = (/** @type {number} */ bytes) => `${Math.round(bytes / 1024)} KB`;
  try {
    const world = await buildWorldMap(config.map);
    console.log(`Wrote ${world.countries} countries to ${config.map.outPath} (${kb(world.bytes)}).`);
    console.log(`Wrote the globe to ${config.map.globe.outPath} (${kb(world.globeBytes)}).`);
    const states = await buildCountryMaps(config.map);
    console.log(`Wrote ${states.countries} country maps to ${config.map.states.outDir} (${kb(states.bytes)}).`);
  } catch (error) {
    console.error(/** @type {Error} */ (error).message);
    process.exitCode = 1;
  }
}
