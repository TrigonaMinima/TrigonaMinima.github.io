import { geoMercator, geoPath } from 'd3-geo';

/** @typedef {import('geojson').Polygon | import('geojson').MultiPolygon} Area */
/** @typedef {{ iso_a2: string, iso_3166_2: string, name: string, name_en?: string | null, [field: string]: unknown }} StateProps */
/** @typedef {import('geojson').FeatureCollection<Area, StateProps>} States */
/** @typedef {import('geojson').Feature<Area, { id: string }>} StatePart */
/**
 * How one country departs from "one shape per admin-1 record".
 * @typedef {object} StateRule
 * @property {Record<string, string>} [merge] Record of another country, to the state that takes it.
 * @property {{ field: string, ids: Record<string, string> }} [groups] Join records that share a field value.
 * @property {string[]} [drop] Records to leave out.
 * @property {string} [dropPrefix] Text to cut from the start of names.
 * @property {string} [remainder] State that takes land of the country that no record covers.
 */
/** @typedef {{ id: string, name: string, d: string }} State */
/** @typedef {{ width: number, height: number, scale: number, translate: [number, number], states: State[] }} CountryMap */

/**
 * The admin-1 records of one country, each with the id of the shape it belongs to.
 * @param {States} admin1
 * @param {string} code ISO 3166-1 alpha-2
 * @param {StateRule} [rule]
 * @returns {{ features: StatePart[], names: Map<string, string> }}
 */
export function selectStates(admin1, code, { merge = {}, groups, drop = [], dropPrefix = '' } = {}) {
  /** @type {StatePart[]} */
  const features = [];
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const { properties, geometry } of admin1.features) {
    const own = properties.iso_a2 === code;
    const code2 = properties.iso_3166_2;
    if ((!own && !merge[code2]) || drop.includes(code2)) continue;

    let id = merge[code2] ?? code2;
    let name = properties.name_en ?? properties.name;
    if (own && groups) {
      name = String(properties[groups.field]);
      id = groups.ids[name];
      if (!id) throw new Error(`${code2} has ${groups.field} "${name}", which has no group.`);
    }
    // A claimed area keeps the name of the state that takes it.
    if (own) names.set(id, name.startsWith(dropPrefix) ? name.slice(dropPrefix.length) : name);
    features.push({ type: 'Feature', properties: { id }, geometry });
  }
  return { features, names };
}

/**
 * One SVG path per state, drawn from the top left corner.
 * @param {{ id: string, name: string, geometry: Area }[]} shapes
 * @param {{ size: number, digits: number }} options `size` is the longer side of the drawing.
 * @returns {CountryMap}
 */
export function toCountryMap(shapes, { size, digits }) {
  const whole = /** @type {import('geojson').GeometryCollection} */ ({
    type: 'GeometryCollection',
    geometries: shapes.map((shape) => shape.geometry),
  });
  const projection = geoMercator().fitSize([size, size], whole);
  // fitSize centers the shorter side. Move the drawing so that the view box has no empty band.
  const [[left, top], [right, bottom]] = geoPath(projection).bounds(whole);
  const [x, y] = projection.translate();
  projection.translate([x - left, y - top]);
  const path = geoPath(projection).digits(digits);

  return {
    width: Math.ceil(right - left),
    height: Math.ceil(bottom - top),
    // Tests rebuild the projection from these two.
    scale: projection.scale(),
    translate: projection.translate(),
    states: [...shapes]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, name, geometry }) => ({ id, name, d: path(geometry) ?? '' })),
  };
}
