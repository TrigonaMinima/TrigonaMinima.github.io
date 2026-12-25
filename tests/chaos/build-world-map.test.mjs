import { writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCountryMaps, buildWorldMap, checksum } from '../../scripts/build-world-map.mjs';
import { collection, country, download, makeMapDir, square, state } from '../helpers/geo.mjs';

const good = JSON.stringify(collection(country({ ISO_A2_EH: 'IN', NAME: 'India' }, square(70, 10, 20))));
const empty = JSON.stringify(collection());
const offline = async () => { throw new TypeError('fetch failed'); };

let dir;
beforeEach(async () => {
  dir = await makeMapDir(good);
});
afterEach(() => dir.cleanup());

describe('buildWorldMap under failure', () => {
  it('should_say_that_the_download_failed_when_the_network_is_down', async () => {
    await expect(buildWorldMap({ ...dir.options, fetch: offline })).rejects.toThrow(/download.*example\.test.*fetch failed/is);
  });

  it.each([
    ['the network is down', { fetch: offline }],
    ['the download is refused', { fetch: download('busy', 503) }],
    ['the checksum is wrong', { fetch: download('tampered') }],
    ['the source is cut short', { fetch: download(good.slice(0, 40)), sha256: checksum(good.slice(0, 40)) }],
    ['the source has no countries', { fetch: download(empty), sha256: checksum(empty) }],
  ])('should_keep_the_old_map_when_%s', async (_, change) => {
    await buildWorldMap({ ...dir.options, ...change }).catch(() => {});
    expect(await dir.readMap()).toBe(dir.oldMap);
  });

  it('should_keep_the_old_globe_when_the_network_is_down', async () => {
    await dir.writeOldGlobe();
    await buildWorldMap({ ...dir.options, fetch: offline }).catch(() => {});
    expect(await dir.readGlobe()).toBe(dir.oldMap);
  });

  it('should_not_cache_a_download_with_the_wrong_checksum', async () => {
    await buildWorldMap({ ...dir.options, fetch: download('tampered') }).catch(() => {});
    expect(await dir.list()).toEqual(['world_map.json']);
  });

  it('should_leave_no_partial_file_after_a_failure', async () => {
    await buildWorldMap({ ...dir.options, fetch: download(empty), sha256: checksum(empty) }).catch(() => {});
    expect(await dir.list()).toEqual(['source.geojson', 'world_map.json']);
  });

  it('should_recover_on_the_next_run', async () => {
    await buildWorldMap({ ...dir.options, fetch: download('tampered') }).catch(() => {});
    await buildWorldMap({ ...dir.options, fetch: download(good) });
    expect(JSON.parse(await dir.readMap()).countries[0].id).toBe('IN');
  });
});

describe('buildCountryMaps under failure', () => {
  const states = JSON.stringify(collection(state({ iso_a2: 'IN', iso_3166_2: 'IN-N', name_en: 'North' }, square(70, 20))));
  let maps;
  beforeEach(async () => {
    maps = await makeMapDir(good, states, 'visited: [IN]\n');
    await maps.cache(good);
    await maps.writeOldState('IN');
  });
  afterEach(() => maps.cleanup());

  it('should_say_which_download_failed_when_the_network_is_down', async () => {
    await expect(buildCountryMaps({ ...maps.options, fetch: offline })).rejects.toThrow(/download.*states\.geojson.*fetch failed/is);
  });

  it.each([
    ['the network is down', { fetch: offline }],
    ['the checksum is wrong', { fetch: download('tampered') }],
    ['the travel file is not valid YAML', { travelPath: 'bad' }],
    ['the travel file is missing', { travelPath: 'missing' }],
  ])('should_keep_the_old_state_file_when_%s', async (_, change) => {
    if (change.travelPath === 'bad') await writeFile(maps.options.travelPath, 'visited: [IN');
    const travelPath = change.travelPath === 'missing' ? `${maps.options.travelPath}.gone` : maps.options.travelPath;
    await buildCountryMaps({ ...maps.options, ...change, travelPath }).catch(() => {});
    expect(await maps.readState('IN')).toBe(maps.oldMap);
  });

  it('should_name_a_travel_file_that_it_cannot_read', async () => {
    await writeFile(maps.options.travelPath, 'visited: [IN');
    await expect(buildCountryMaps({ ...maps.options, fetch: download(states) })).rejects.toThrow(/travel\.yml/);
  });

  it('should_write_no_file_when_a_later_country_fails', async () => {
    await writeFile(maps.options.travelPath, 'visited: [IN, ZZ]\n');
    await buildCountryMaps({ ...maps.options, fetch: download(states) }).catch(() => {});
    expect(await maps.readState('IN')).toBe(maps.oldMap);
  });

  it('should_recover_on_the_next_run', async () => {
    await buildCountryMaps({ ...maps.options, fetch: offline }).catch(() => {});
    await buildCountryMaps({ ...maps.options, fetch: download(states) });
    expect(JSON.parse(await maps.readState('IN')).states[0].id).toBe('IN-N');
  });
});
