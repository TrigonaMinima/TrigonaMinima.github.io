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

  contrast: { minimum: 4.5 },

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
