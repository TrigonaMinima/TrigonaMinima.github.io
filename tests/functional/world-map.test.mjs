import { geoContains, geoEqualEarth } from 'd3-geo';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildWorldMap, checksum } from '../../scripts/build-world-map.mjs';
import { toGlobe, toWorldMap } from '../../scripts/world-map.mjs';
import { collection, country, download, makeMapDir, pathCovers, rings, square } from '../helpers/geo.mjs';
import { globeFeatures } from '../helpers/globe.mjs';

const options = { width: 960, digits: 1, exclude: [] };
const india = country({ ISO_A2_EH: 'IN', ADM0_A3: 'IND', NAME: 'India', POP_EST: 1000 }, square(70, 10, 20));
const bhutan = country({ ISO_A2_EH: 'BT', ADM0_A3: 'BTN', NAME: 'Bhutan', POP_EST: 10 }, square(-40, -30));
const island = country({ ISO_A2_EH: 'IN', ADM0_A3: 'INX', NAME: 'Far Island', POP_EST: 1 }, square(-100, -20, 5));
const byId = (map, id) => map.countries.find((c) => c.id === id);

describe('toWorldMap', () => {
  it('should_return_one_record_per_country', () => {
    const map = toWorldMap(collection(india, bhutan), options);
    expect(map.countries.map((c) => c.id)).toEqual(['BT', 'IN']);
  });

  it('should_keep_the_country_name', () => {
    const map = toWorldMap(collection(india, bhutan), options);
    expect(byId(map, 'BT').name).toBe('Bhutan');
  });

  // Steps are shorter than positions. The page has 243 of these paths.
  it('should_write_each_point_as_a_step_from_the_one_before', () => {
    const map = toWorldMap(collection(bhutan), options);
    expect(byId(map, 'BT').d).toMatch(/^M[\d.]+,[\d.]+l[\d. -]+z$/);
  });

  it('should_use_the_three_letter_code_when_there_is_no_iso_code', () => {
    const base = country({ ADM0_A3: 'ESB', NAME: 'Dhekelia' }, square(30, 30, 2));
    const map = toWorldMap(collection(india, base), options);
    expect(map.countries.map((c) => c.id)).toEqual(['ESB', 'IN']);
  });

  it('should_merge_the_parts_of_one_country', () => {
    const map = toWorldMap(collection(island, india), options);
    expect(rings(byId(map, 'IN').d)).toHaveLength(2);
  });

  it('should_name_a_merged_country_after_its_most_populous_part', () => {
    const map = toWorldMap(collection(island, india), options);
    expect(byId(map, 'IN').name).toBe('India');
  });

  it('should_leave_out_excluded_countries', () => {
    const ice = country({ ISO_A2_EH: 'AQ', ADM0_A3: 'ATA', NAME: 'Antarctica' }, square(0, -85, 5));
    const map = toWorldMap(collection(india, ice), { ...options, exclude: ['AQ'] });
    expect(map.countries.map((c) => c.id)).toEqual(['IN']);
  });

  it('should_draw_every_part_of_a_multipolygon', () => {
    const two = country({ ISO_A2_EH: 'GB' }, [square(-5, 50, 5), square(-8, 54, 2)], 'MultiPolygon');
    const map = toWorldMap(collection(india, two), options);
    expect(rings(byId(map, 'GB').d)).toHaveLength(2);
  });

  it('should_fit_the_map_to_the_given_width', () => {
    const map = toWorldMap(collection(india, bhutan), options);
    expect(map.width).toBe(960);
  });

  it('should_draw_a_country_where_its_projection_puts_it', () => {
    const map = toWorldMap(collection(india, bhutan), options);
    const project = geoEqualEarth().scale(map.scale).translate(map.translate);
    expect(pathCovers(byId(map, 'IN').d, project([80, 20]))).toBe(true);
  });

  it('should_round_coordinates_to_the_given_digits', () => {
    const map = toWorldMap(collection(india, bhutan), options);
    expect(byId(map, 'IN').d).not.toMatch(/\.\d{2}/);
  });

  it('should_keep_every_point_inside_the_view_box', async () => {
    // Two far countries hold the map at world scale, as the real data does.
    const west = country({ ISO_A2_EH: 'WW' }, square(-179, 0, 5));
    const east = country({ ISO_A2_EH: 'EE' }, square(174, 0, 5));
    const lon = fc.integer({ min: -170, max: 160 });
    const lat = fc.integer({ min: -80, max: 70 });
    await fc.assert(
      fc.property(lon, lat, (x, y) => {
        const map = toWorldMap(collection(west, east, country({ ISO_A2_EH: 'AA' }, square(x, y))), options);
        const points = map.countries.flatMap((c) => rings(c.d).flat());
        return points.every(([px, py]) => px >= 0 && px <= map.width && py >= 0 && py <= map.height);
      }),
    );
  });
});

describe('toGlobe', () => {
  const options = { exclude: [], decimals: 1 };
  const tiny = country({ ISO_A2_EH: 'MC', NAME: 'Monaco', POP_EST: 1 }, square(7.41, 43.72, 0.02));
  const far = country({ ISO_A2_EH: 'IN', NAME: 'Islands', POP_EST: 1 }, square(92.123456, 10.987654, 1));

  it('should_have_the_same_countries_as_the_flat_map', () => {
    const source = collection(india, bhutan, far);
    const flat = toWorldMap(source, { width: 960, digits: 1, exclude: [] }).countries.map((c) => c.id);
    expect(toGlobe(source, options).countries.map((c) => c.id)).toEqual(flat);
  });

  it('should_keep_longitude_and_latitude', () => {
    const [feature] = globeFeatures(toGlobe(collection(bhutan), options));
    expect(geoContains(feature, [-35, -25])).toBe(true);
  });

  it('should_give_each_country_its_center', () => {
    const [bt] = toGlobe(collection(bhutan), options).countries;
    expect(bt.center.map(Math.round)).toEqual([-35, -25]);
  });

  it('should_say_how_many_units_make_a_degree', () => {
    expect(toGlobe(collection(far), options).scale).toBe(10);
  });

  // Whole numbers and small steps compress well. This file is the largest download of the globe.
  it('should_store_a_ring_as_its_first_point_and_the_steps_after_it', () => {
    const [islands] = toGlobe(collection(far), options).countries;
    expect(islands.polygons).toEqual([[[921, 110, 0, 10, 10, 0, 0, -10]]]);
  });

  it('should_drop_a_point_that_rounds_to_the_point_before_it', () => {
    const ring = [[[10, 10], [10, 20], [10.01, 20.01], [20, 20], [20, 10], [10, 10]]];
    const [xx] = toGlobe(collection(country({ ISO_A2_EH: 'XX' }, ring)), options).countries;
    expect(xx.polygons[0][0]).toHaveLength(8);
  });

  it('should_drop_an_island_that_is_smaller_than_the_grid', () => {
    const rock = country({ ISO_A2_EH: 'IN', NAME: 'Rock', POP_EST: 1 }, square(60.01, 5.01, 0.02));
    const [inCountry] = toGlobe(collection(india, rock), options).countries;
    expect(inCountry.polygons).toHaveLength(1);
  });

  // Every country of the flat map needs an entry, or the two lists stop matching.
  it('should_keep_a_country_that_is_smaller_than_the_grid', () => {
    const [monaco] = toGlobe(collection(tiny), options).countries;
    expect(monaco.polygons).toHaveLength(1);
  });

  it('should_leave_out_excluded_codes', () => {
    expect(toGlobe(collection(india, bhutan), { ...options, exclude: ['BT'] }).countries.map((c) => c.id)).toEqual(['IN']);
  });
});

describe('buildWorldMap', () => {
  const source = JSON.stringify(collection(india, bhutan));
  const empty = JSON.stringify(collection());
  let dir;
  beforeEach(async () => {
    dir = await makeMapDir(source);
  });
  afterEach(() => dir.cleanup());

  it('should_write_the_map_from_a_cached_source', async () => {
    await dir.cache(source);
    await buildWorldMap(dir.options);
    expect(JSON.parse(await dir.readMap()).countries.map((c) => c.id)).toEqual(['BT', 'IN']);
  });

  it('should_write_the_globe_with_the_same_countries', async () => {
    await dir.cache(source);
    await buildWorldMap(dir.options);
    expect(JSON.parse(await dir.readGlobe()).countries.map((c) => c.id)).toEqual(['BT', 'IN']);
  });

  it('should_download_the_source_when_there_is_no_cache', async () => {
    await buildWorldMap({ ...dir.options, fetch: download(source) });
    expect(JSON.parse(await dir.readMap()).countries.map((c) => c.id)).toEqual(['BT', 'IN']);
  });

  it('should_cache_the_download_for_the_next_run', async () => {
    await buildWorldMap({ ...dir.options, fetch: download(source) });
    expect(await dir.list()).toEqual(['globe.json', 'source.geojson', 'world_map.json']);
  });

  it('should_not_download_when_the_cache_is_good', async () => {
    await dir.cache(source);
    const fetch = async () => { throw new Error('must not download'); };
    await expect(buildWorldMap({ ...dir.options, fetch })).resolves.toMatchObject({ countries: 2 });
  });

  it('should_report_the_status_of_a_refused_download', async () => {
    await expect(buildWorldMap({ ...dir.options, fetch: download('gone', 404) })).rejects.toThrow(/example\.test.*404/s);
  });

  it('should_reject_a_download_with_the_wrong_checksum', async () => {
    await expect(buildWorldMap({ ...dir.options, fetch: download('tampered') })).rejects.toThrow(/checksum/i);
  });

  it('should_reject_a_cached_source_with_the_wrong_checksum', async () => {
    await dir.cache(source.slice(0, 50));
    await expect(buildWorldMap(dir.options)).rejects.toThrow(/checksum.*source\.geojson/is);
  });

  it('should_name_a_source_that_is_not_valid_json', async () => {
    await dir.cache('not json');
    await expect(buildWorldMap({ ...dir.options, sha256: checksum('not json') })).rejects.toThrow(/source\.geojson/);
  });

  it('should_reject_a_source_without_countries', async () => {
    await dir.cache(empty);
    await expect(buildWorldMap({ ...dir.options, sha256: checksum(empty) })).rejects.toThrow(/no countries/i);
  });
});
