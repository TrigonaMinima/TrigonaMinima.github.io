import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checksum } from '../../scripts/build-world-map.mjs';
import { config } from '../../scripts/config.mjs';

/** A square country. d3-geo wants the outer ring clockwise, as seen on a map. */
export function square(lon, lat, size = 10) {
  return [[[lon, lat], [lon, lat + size], [lon + size, lat + size], [lon + size, lat], [lon, lat]]];
}

export function country(props, coordinates, type = 'Polygon') {
  return {
    type: 'Feature',
    properties: { ISO_A2_EH: '-99', ADM0_A3: 'XXX', NAME: 'Nowhere', POP_EST: 0, ...props },
    geometry: { type, coordinates },
  };
}

/** A state or province, with the Natural Earth admin-1 fields that the build reads. */
export function state(props, coordinates) {
  return { type: 'Feature', properties: { name: props.name_en, geonunit: '', ...props }, geometry: { type: 'Polygon', coordinates } };
}

export const collection = (...features) => ({ type: 'FeatureCollection', features });

/** Rings of a path: "M" starts a ring, "L" has points, "l" has steps from the last point. */
export function rings(d) {
  /** @type {number[][][]} */
  const out = [];
  let point = [0, 0];
  for (const [, command, text] of d.matchAll(/([MLlA])([^MLlAZz]*)/g)) {
    const numbers = (text.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    // The globe joins two points on its rim with an arc. Only the end point matters here.
    const from = command === 'A' ? numbers.length - 2 : 0;
    for (let i = from; i < numbers.length; i += 2) {
      // Rounded, so the sum of many steps stays on the grid of the file.
      point = command === 'l' ? [point[0] + numbers[i], point[1] + numbers[i + 1]].map((v) => Math.round(v * 1e6) / 1e6) : [numbers[i], numbers[i + 1]];
      if (command === 'M') out.push([]);
      out[out.length - 1].push(point);
    }
  }
  return out;
}

/** Even-odd rule, so holes and islands both work. */
export function pathCovers(d, [x, y]) {
  let inside = false;
  for (const ring of rings(d)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** What `fetch` gives back for a download. */
export const download = (body, status = 200) => async () => new Response(body, { status });

/**
 * A throwaway folder for the map build, with options that expect `source` as the country download
 * and `statesSource` as the state download. Both start in the cache, so no test needs the network.
 * The folder starts with an old map, so a test can see whether a failed run touched it.
 */
export async function makeMapDir(source, statesSource = '{}', travel = 'visited: []\n') {
  const dir = await mkdtemp(path.join(tmpdir(), 'blog-map-'));
  const options = {
    ...config.map,
    sourceUrl: 'https://example.test/countries.geojson',
    sha256: checksum(source),
    cachePath: path.join(dir, 'source.geojson'),
    outPath: path.join(dir, 'world_map.json'),
    travelPath: path.join(dir, 'travel.yml'),
    simplify: '100%',
    exclude: [],
    globe: { ...config.map.globe, outPath: path.join(dir, 'globe.json') },
    states: {
      ...config.map.states,
      sourceUrl: 'https://example.test/states.geojson',
      sha256: checksum(statesSource),
      cachePath: path.join(dir, 'states.geojson'),
      outDir: path.join(dir, 'maps'),
      simplify: '100%',
      minRemainderKm2: 0,
      rules: {},
    },
  };
  const oldMap = '{"old":true}';
  await writeFile(options.outPath, oldMap);
  await writeFile(options.travelPath, travel);
  return {
    options,
    oldMap,
    cache: (text) => writeFile(options.cachePath, text),
    cacheStates: (text) => writeFile(options.states.cachePath, text),
    writeOldState: async (code) => {
      await mkdir(options.states.outDir, { recursive: true });
      await writeFile(path.join(options.states.outDir, `${code}.json`), oldMap);
    },
    writeOldGlobe: () => writeFile(options.globe.outPath, oldMap),
    readMap: () => readFile(options.outPath, 'utf8'),
    readGlobe: () => readFile(options.globe.outPath, 'utf8'),
    readState: (code) => readFile(path.join(options.states.outDir, `${code}.json`), 'utf8'),
    list: async () => (await readdir(dir)).filter((name) => name !== 'travel.yml').sort(),
    listStates: async () => (await readdir(options.states.outDir).catch(() => [])).sort(),
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
}
