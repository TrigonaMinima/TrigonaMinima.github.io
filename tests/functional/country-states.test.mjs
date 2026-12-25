import { geoMercator } from 'd3-geo';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCountryMaps } from '../../scripts/build-world-map.mjs';
import { selectStates, toCountryMap } from '../../scripts/country-states.mjs';
import { collection, country, makeMapDir, pathCovers, rings, square, state } from '../helpers/geo.mjs';

const north = state({ iso_a2: 'IN', iso_3166_2: 'IN-N', name_en: 'North' }, square(70, 20));
const south = state({ iso_a2: 'IN', iso_3166_2: 'IN-S', name_en: 'South' }, square(70, 10));
const claimed = state({ iso_a2: 'PK', iso_3166_2: 'PK-X', name_en: 'Claimed' }, square(60, 20));
const other = state({ iso_a2: 'BT', iso_3166_2: 'BT-1', name_en: 'Paro' }, square(90, 20, 2));
const admin1 = collection(north, south, claimed, other);
const ids = (features) => features.map((f) => f.properties.id).sort();

describe('selectStates', () => {
  it('should_take_only_the_states_of_the_country', () => {
    expect(ids(selectStates(admin1, 'IN').features)).toEqual(['IN-N', 'IN-S']);
  });

  it('should_use_the_english_name', () => {
    expect(selectStates(admin1, 'IN').names.get('IN-N')).toBe('North');
  });

  it('should_fall_back_to_the_local_name', () => {
    const plain = state({ iso_a2: 'IN', iso_3166_2: 'IN-P', name_en: null, name: 'Plain' }, square(0, 0));
    expect(selectStates(collection(plain), 'IN').names.get('IN-P')).toBe('Plain');
  });

  it('should_give_a_claimed_area_the_id_of_its_state', () => {
    const { features } = selectStates(admin1, 'IN', { merge: { 'PK-X': 'IN-N' } });
    expect(ids(features)).toEqual(['IN-N', 'IN-N', 'IN-S']);
  });

  it('should_keep_the_name_of_the_state_that_takes_a_claimed_area', () => {
    const { names } = selectStates(collection(claimed, north), 'IN', { merge: { 'PK-X': 'IN-N' } });
    expect(names.get('IN-N')).toBe('North');
  });

  it('should_leave_out_dropped_areas', () => {
    expect(ids(selectStates(admin1, 'IN', { drop: ['IN-S'] }).features)).toEqual(['IN-N']);
  });

  it('should_cut_a_prefix_from_names', () => {
    const dubai = state({ iso_a2: 'AE', iso_3166_2: 'AE-DU', name_en: 'Emirate of Dubai' }, square(55, 25, 1));
    expect(selectStates(collection(dubai), 'AE', { dropPrefix: 'Emirate of ' }).names.get('AE-DU')).toBe('Dubai');
  });

  describe('with groups', () => {
    const rule = { groups: { field: 'geonunit', ids: { England: 'GB-ENG', Wales: 'GB-WLS' } } };
    const counties = collection(
      state({ iso_a2: 'GB', iso_3166_2: 'GB-KEN', name_en: 'Kent', geonunit: 'England' }, square(0, 51, 1)),
      state({ iso_a2: 'GB', iso_3166_2: 'GB-ESX', name_en: 'Essex', geonunit: 'England' }, square(0, 52, 1)),
      state({ iso_a2: 'GB', iso_3166_2: 'GB-POW', name_en: 'Powys', geonunit: 'Wales' }, square(-4, 52, 1)),
    );

    it('should_give_every_part_the_id_of_its_group', () => {
      expect(ids(selectStates(counties, 'GB', rule).features)).toEqual(['GB-ENG', 'GB-ENG', 'GB-WLS']);
    });

    it('should_name_a_group_after_the_field_value', () => {
      expect(selectStates(counties, 'GB', rule).names.get('GB-ENG')).toBe('England');
    });

    it('should_reject_a_part_without_a_group', () => {
      const stray = state({ iso_a2: 'GB', iso_3166_2: 'GB-X', name_en: 'Stray', geonunit: 'Mars' }, square(0, 0));
      expect(() => selectStates(collection(stray), 'GB', rule)).toThrow(/GB-X.*Mars/);
    });
  });
});

describe('toCountryMap', () => {
  const options = { size: 600, digits: 1 };
  const shapes = [
    { id: 'IN-N', name: 'North', geometry: north.geometry },
    { id: 'IN-S', name: 'South', geometry: south.geometry },
  ];

  it('should_return_one_path_per_state_in_id_order', () => {
    expect(toCountryMap([...shapes].reverse(), options).states.map((s) => s.id)).toEqual(['IN-N', 'IN-S']);
  });

  it('should_keep_the_state_name', () => {
    expect(toCountryMap(shapes, options).states[1].name).toBe('South');
  });

  // d3 curves the edges of a large square, so the fit is close, not exact.
  it('should_fit_the_longer_side_to_the_size', () => {
    const map = toCountryMap(shapes, options);
    expect(Math.abs(Math.max(map.width, map.height) - 600)).toBeLessThan(6);
  });

  it('should_keep_every_point_inside_the_view_box', () => {
    const map = toCountryMap(shapes, options);
    const points = map.states.flatMap((s) => rings(s.d).flat());
    expect(points.every(([x, y]) => x >= 0 && x <= map.width && y >= 0 && y <= map.height)).toBe(true);
  });

  it('should_leave_no_empty_band_at_the_top_or_left', () => {
    const map = toCountryMap(shapes, options);
    const points = map.states.flatMap((s) => rings(s.d).flat());
    expect([Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))]).toEqual([0, 0]);
  });

  it('should_draw_each_state_in_its_place', () => {
    const map = toCountryMap(shapes, options);
    const project = geoMercator().scale(map.scale).translate(map.translate);
    expect(pathCovers(map.states[1].d, project([75, 15]))).toBe(true);
  });
});

describe('buildCountryMaps', () => {
  const countries = JSON.stringify(collection(
    country({ ISO_A2_EH: 'IN', NAME: 'India' }, square(60, 10, 20)),
    country({ ISO_A2_EH: 'BT', NAME: 'Bhutan' }, square(90, 20, 2)),
    country({ ISO_A2_EH: 'FJ', NAME: 'Fiji' }, square(170, -20, 2)),
  ));
  const states = JSON.stringify(admin1);
  let dir;
  const start = async (travel, rules = {}) => {
    dir = await makeMapDir(countries, states, travel);
    dir.options.states.rules = rules;
    await dir.cache(countries);
    await dir.cacheStates(states);
  };
  beforeEach(() => start('visited: [IN, BT]\n'));
  afterEach(() => dir.cleanup());
  const readStates = async (code) => JSON.parse(await dir.readState(code));

  it('should_write_one_file_per_visited_country', async () => {
    await buildCountryMaps(dir.options);
    expect(await dir.listStates()).toEqual(['BT.json', 'IN.json']);
  });

  it('should_put_the_country_name_in_the_file', async () => {
    await buildCountryMaps(dir.options);
    expect((await readStates('BT')).name).toBe('Bhutan');
  });

  it('should_list_the_states_of_the_country', async () => {
    await buildCountryMaps(dir.options);
    expect((await readStates('IN')).states.map((s) => s.name)).toEqual(['North', 'South']);
  });

  it('should_merge_a_claimed_area_into_its_state', async () => {
    await start('visited: [IN]\n', { IN: { merge: { 'PK-X': 'IN-N' } } });
    await buildCountryMaps(dir.options);
    const map = await readStates('IN');
    const project = geoMercator().scale(map.scale).translate(map.translate);
    expect(pathCovers(map.states[0].d, project([65, 25]))).toBe(true);
  });

  it('should_give_land_that_no_state_covers_to_the_remainder_state', async () => {
    // The country is 20 degrees wide. Its states cover only the east half.
    await start('visited: [IN]\n', { IN: { remainder: 'IN-S' } });
    await buildCountryMaps(dir.options);
    const map = await readStates('IN');
    const project = geoMercator().scale(map.scale).translate(map.translate);
    expect(pathCovers(map.states[1].d, project([62, 12]))).toBe(true);
  });

  it('should_report_how_many_files_it_wrote', async () => {
    await expect(buildCountryMaps(dir.options)).resolves.toMatchObject({ countries: 2 });
  });

  it('should_reject_a_visited_code_that_the_world_map_does_not_have', async () => {
    await start('visited: [IN, ZZ]\n');
    await expect(buildCountryMaps(dir.options)).rejects.toThrow(/travel\.yml.*ZZ/s);
  });

  it('should_reject_a_visited_country_without_states', async () => {
    await start('visited: [FJ]\n');
    await expect(buildCountryMaps(dir.options)).rejects.toThrow(/no states.*FJ/is);
  });

  it('should_accept_a_visited_state_that_the_country_has', async () => {
    await start('visited: [IN]\nstates:\n  IN: [IN-N]\n');
    await expect(buildCountryMaps(dir.options)).resolves.toMatchObject({ countries: 1 });
  });

  it('should_reject_a_visited_state_that_the_country_does_not_have', async () => {
    await start('visited: [IN]\nstates:\n  IN: [IN-Q]\n');
    await expect(buildCountryMaps(dir.options)).rejects.toThrow(/travel\.yml.*IN-Q/s);
  });

  it('should_reject_states_of_a_country_that_is_not_visited', async () => {
    await start('visited: [IN]\nstates:\n  BT: [BT-1]\n');
    await expect(buildCountryMaps(dir.options)).rejects.toThrow(/travel\.yml.*BT/s);
  });
});
