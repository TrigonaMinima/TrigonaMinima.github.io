import { readFileSync } from 'node:fs';
import { config } from '../../scripts/config.mjs';
import { packRing } from '../../scripts/world-map.mjs';

/** Fine enough that a test point keeps its place. */
export const TEST_SCALE = 1e6;

/** A country as the globe file stores it, from GeoJSON MultiPolygon coordinates. */
export function packed(coordinates, scale = TEST_SCALE) {
  return { id: 'XX', polygons: coordinates.map((polygon) => polygon.map((ring) => packRing(ring, scale))) };
}

/**
 * The globe file as GeoJSON features, for d3-geo.
 * @param {{ scale: number, countries: { id: string, polygons: number[][][] }[] }} globe
 */
export function globeFeatures({ scale, countries }) {
  return countries.map(({ id, polygons }) => ({
    type: 'Feature',
    id,
    geometry: {
      type: 'MultiPolygon',
      coordinates: polygons.map((polygon) =>
        polygon.map((steps) => {
          const ring = [];
          let lon = 0;
          let lat = 0;
          for (let i = 0; i < steps.length; i += 2) {
            lon += steps[i];
            lat += steps[i + 1];
            ring.push([lon / scale, lat / scale]);
          }
          return [...ring, ring[0]];
        }),
      ),
    },
  }));
}

/**
 * The drawing functions of the browser script. It is a classic script, so it runs here with a stand-in page
 * that has no map. It then defines its functions and stops.
 * @returns {{ prepare: Function, paths: Function }}
 */
export function loadGlobe() {
  const window = /** @type {any} */ ({});
  new Function('window', 'document', readFileSync(config.map.globe.script, 'utf8'))(window, { querySelector: () => null });
  return window.travelGlobe;
}
