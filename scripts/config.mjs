// The one place for build settings and budgets.
export const config = {
  siteDir: '_site',
  cacheDir: '.cache/images',

  // Hosts whose images live in this repo.
  siteOrigins: ['https://shivamrana.me', 'https://trigonaminima.github.io'],

  images: {
    widths: [480, 800, 1600],
    // Animated files are large, and posts show them small.
    animatedWidths: [480, 800],
    lightboxWidth: 2000,
    // The width that `src` points at. Browsers use `srcset` first.
    fallbackWidth: 800,
    quality: { photo: 80, graphic: 85, animated: 70 },
    concurrency: 4,
    // The first image loads early only when at most this many characters come before it.
    // That is about one phone screen of text.
    eagerTextLimit: 1000,
  },

  // Must match .wrapper in _sass/_base.scss and $small in _sass/_variables.scss.
  layout: { contentWidth: 790, pagePadding: 60, columnBreakpoint: 600 },

  // `graphic` is for fills that carry meaning without text (WCAG 1.4.11).
  // tint: the least difference between a soft map fill and what is behind it.
  contrast: { minimum: 4.5, graphic: 3, tint: 1.4 },

  // World map on the travel page. Rebuild with `make map` after a change here.
  map: {
    // Natural Earth 10m, India's view of its borders. Only the 10m scale has this view.
    sourceUrl:
      'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries_ind.geojson',
    sha256: '3e67a5a6ddeff3247ca8400cd2514fd4a5ac6e5432823b25d610a7028597d45f',
    cachePath: '.cache/map/ne_10m_admin_0_countries_ind.geojson',
    outPath: '_data/world_map.json',
    // Size budgets in bytes, before compression. Every reader of the travel page downloads the flat map.
    maxBytes: 90_000,
    pageMaxBytes: 110_000,
    width: 960,
    digits: 1,
    // Share of border points to keep. Lower is smaller and rougher.
    simplify: '1.5%',
    exclude: [],
    // The same countries in longitude and latitude, for the globe view. The page loads it on demand.
    globe: {
      outPath: 'assets/maps/world.json',
      // 0.1 degree is under half a pixel on the globe.
      decimals: 1,
      maxBytes: 80_000,
      // Twice the turn speed in pixels. More draws only cost battery.
      framesPerSecond: 30,
      // Layout shift that the swap from the flat map to the globe may cause. Google's "good" limit is 0.1 for the whole page.
      maxLayoutShift: 0.02,
      // One redraw of every country. Half of a 60 Hz frame, so the page keeps time for the rest.
      frameBudgetMs: 8,
      // The browser script that draws it. The stress test times this file.
      script: 'js/travel-globe.js',
    },
    // Visited countries and states. `make map` checks every code in it.
    travelPath: '_data/travel.yml',

    // State borders of each visited country. The page loads one file when the reader opens a country.
    states: {
      sourceUrl:
        'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_1_states_provinces.geojson',
      sha256: '22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5',
      cachePath: '.cache/map/ne_10m_admin_1_states_provinces.geojson',
      outDir: 'assets/maps',
      // Longer side of the drawing, in SVG units.
      size: 600,
      digits: 1,
      simplify: '8%',
      // Smaller gaps between the outline and the states are border noise, not land.
      minRemainderKm2: 2000,
      // Where a country is not "one shape per record". See StateRule in country-states.mjs.
      rules: {
        // The state file has de facto borders. These make the states fill India's own outline.
        IN: { merge: { 'PK-JK': 'IN-JK', 'PK-GB': 'IN-LA' }, remainder: 'IN-LA' },
        // 232 counties and districts are too many. Show the four nations.
        GB: {
          groups: {
            field: 'geonunit',
            ids: { England: 'GB-ENG', Scotland: 'GB-SCT', Wales: 'GB-WLS', 'Northern Ireland': 'GB-NIR' },
          },
        },
        AE: { drop: ['AE-X01~', 'AE-X02~'], dropPrefix: 'Emirate of ' },
      },
    },
  },

  lighthouse: {
    runs: 3,
    pages: {
      '/': { performance: 0.85, accessibility: 1 },
      '/2023/12/ooty/': { performance: 0.9, accessibility: 1, cls: 0.1 },
      '/2021/08/flutter_app_3/': { performance: 0.9, accessibility: 1, cls: 0.1 },
      '/2026/07/linear-regression/': { performance: 0.9, accessibility: 1, cls: 0.1 },
    },
  },
};
