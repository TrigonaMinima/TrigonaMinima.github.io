import { geoCentroid, geoEqualEarth, geoPath } from 'd3-geo';

/** @typedef {{ id: string, name: string, d: string }} Country */
/** @typedef {{ width: number, height: number, scale: number, translate: [number, number], countries: Country[] }} WorldMap */
/** @typedef {{ ISO_A2_EH: string, ADM0_A3: string, NAME: string, NAME_LONG?: string, POP_EST: number }} CountryProps */
/** @typedef {import('geojson').FeatureCollection<import('geojson').Polygon | import('geojson').MultiPolygon, CountryProps>} Countries */

const ISO_CODE = /^[A-Z]{2}$/;

/** @param {CountryProps} properties */
export const countryName = (properties) => properties.NAME_LONG ?? properties.NAME;

/** @typedef {{ id: string, name: string, geometry: import('geojson').MultiPolygon }} CountryShape */

/**
 * One shape per country code, in id order.
 * @param {Countries} geojson
 * @param {string[]} exclude
 * @returns {CountryShape[]}
 */
function countryShapes(geojson, exclude) {
  /** @type {Map<string, { name: string, population: number, coordinates: import('geojson').Position[][][] }>} */
  const byId = new Map();
  for (const { properties, geometry } of geojson.features) {
    // Military bases and reefs have no ISO code. They still need a shape, or the map has holes.
    const id = ISO_CODE.test(properties.ISO_A2_EH) ? properties.ISO_A2_EH : properties.ADM0_A3;
    if (exclude.includes(id)) continue;
    const entry = byId.get(id) ?? { name: '', population: -Infinity, coordinates: [] };
    byId.set(id, entry);
    // Territories share their owner's code (Australia has four parts). The mainland gives the name.
    if (properties.POP_EST > entry.population) {
      entry.population = properties.POP_EST;
      entry.name = countryName(properties);
    }
    entry.coordinates.push(...(geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates));
  }
  return [...byId].sort(([a], [b]) => a.localeCompare(b)).map(([id, { name, coordinates }]) => ({
    id,
    name,
    geometry: { type: 'MultiPolygon', coordinates },
  }));
}

/**
 * The same path with each point as a step from the one before. Steps are short numbers, so the path is a third smaller.
 * @param {string} d A path of "M", "L" and "Z" only, as d3-geo writes a polygon.
 * @param {number} digits Decimal places of the path.
 */
export function relativePath(d, digits) {
  const unit = 10 ** digits;
  // Whole numbers, so the steps add up to the same points with no drift.
  const text = (/** @type {number} */ value) => String(value / unit).replace(/^(-?)0\./, '$1.');
  return d.replace(/M([^MZ]*)(Z?)/g, (_, /** @type {string} */ ring, /** @type {string} */ close) => {
    const points = ring.split('L').map((pair) => pair.split(',').map((value) => Math.round(Number(value) * unit)));
    const steps = [];
    for (let i = 1; i < points.length; i += 1) {
      const step = [points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]];
      if (step[0] || step[1]) steps.push(...step);
    }
    // A minus sign separates two numbers as well as a space does.
    const line = steps.length ? `l${steps.map(text).join(' ').replaceAll(' -', '-')}` : '';
    return `M${text(points[0][0])},${text(points[0][1])}${line}${close && 'z'}`;
  });
}

/**
 * Turn Natural Earth countries into one SVG path per country code.
 * @param {Countries} geojson
 * @param {{ width: number, digits: number, exclude: string[] }} options
 * @returns {WorldMap}
 */
export function toWorldMap(geojson, { width, digits, exclude }) {
  const shapes = countryShapes(geojson, exclude);
  const world = /** @type {import('geojson').GeometryCollection} */ ({
    type: 'GeometryCollection',
    geometries: shapes.map((shape) => shape.geometry),
  });
  const projection = geoEqualEarth().fitWidth(width, world);
  const path = geoPath(projection).digits(digits);

  return {
    width,
    height: Math.ceil(path.bounds(world)[1][1]),
    // Tests rebuild the projection from these two.
    scale: projection.scale(),
    translate: projection.translate(),
    countries: shapes.map(({ id, name, geometry }) => ({ id, name, d: relativePath(path(geometry) ?? '', digits) })),
  };
}

/**
 * A closed ring as whole numbers: its first point, then the step to each next point. The closing point is left out.
 * Points that round to the point before them are left out too.
 * @param {import('geojson').Position[]} ring
 * @param {number} scale Units in one degree.
 */
export function packRing(ring, scale) {
  /** @type {number[]} */
  const steps = [];
  let lastLon = 0;
  let lastLat = 0;
  for (const [lon, lat] of ring.slice(0, -1)) {
    const x = Math.round(lon * scale);
    const y = Math.round(lat * scale);
    if (steps.length && x === lastLon && y === lastLat) continue;
    steps.push(x - lastLon, y - lastLat);
    lastLon = x;
    lastLat = y;
  }
  // The ring closes by itself, so an end that is back on the start is a repeat.
  while (steps.length > 2 && lastLon === steps[0] && lastLat === steps[1]) {
    lastLat -= /** @type {number} */ (steps.pop());
    lastLon -= /** @type {number} */ (steps.pop());
  }
  return steps;
}

/** @typedef {{ id: string, center: number[], polygons: number[][][] }} GlobeCountry */

/**
 * The same countries in longitude and latitude. The globe in the browser draws them again on every frame.
 * Not GeoJSON: whole numbers and steps make the file less than half the size.
 * @param {Countries} geojson
 * @param {{ exclude: string[], decimals: number }} options
 * @returns {{ scale: number, countries: GlobeCountry[] }}
 */
export function toGlobe(geojson, { exclude, decimals }) {
  const scale = 10 ** decimals;
  return {
    scale,
    countries: countryShapes(geojson, exclude).map(({ id, geometry }) => {
      const all = geometry.coordinates.map((polygon) => polygon.map((ring) => packRing(ring, scale)));
      // A ring of one or two points has no area on this grid.
      const polygons = all.map((polygon) => polygon.filter((ring) => ring.length >= 6)).filter((polygon) => polygon.length);
      return {
        id,
        // The globe turns to this point when the country takes the keyboard focus.
        center: geoCentroid(geometry).map((value) => Math.round(value * scale) / scale),
        // A country smaller than the grid stays as a dot, so the list still matches the flat map.
        polygons: polygons.length ? polygons : [[all[0][0]]],
      };
    }),
  };
}
