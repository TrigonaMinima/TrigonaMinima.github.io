# Tests

Run `make install` once, then `npx playwright install chromium`. `make test` builds the site first, because some tests read `_site`.

| Category | Command | Covers |
|---|---|---|
| Functional | `make test` | `functional/markup`: URL parsing, image widths, `sizes`, tag rewriting, idempotence (property test). `functional/images`: WebP copies, rotation, GIF frames, SVG skip, metadata, cache, error reports. `functional/site`: language, landmarks, labels, canonical host, MathJax only on math pages, image dimensions, no build files in the output. |
| Functional, browser | `make test-e2e` | `e2e/site`: heatmap, theme toggle, clock pause, lightbox, image proportions on phone and desktop, space reserved before images load, links that stand out in dark mode on every page, math, fonts. Third-party widgets are blocked. |
| Regression | `make test` | `regression/contrast`: theme colors stay at 4.5:1 or more. `regression/gallery-golden`: exact HTML for a gallery. `regression/copies`: the PhotoSwipe files match the package, and the layout numbers match the stylesheet. |
| Chaos | `make test-chaos` | `chaos/optimize-site`: missing image, corrupt image, unchanged pages after a failure, recovery after a killed run. |
| Mutation | `make test-mutation` | `scripts/markup.mjs`. |
| Dependencies | `make audit` | No known vulnerabilities in `package-lock.json`. Needs `osv-scanner` (`brew install osv-scanner`). Part of `make test-all`. The `overrides` in `package.json` force fixed versions inside Stryker. Remove them when a Stryker release passes the audit without them. |

Stress is skipped. This is a static site with no server load. `make psi` checks the Lighthouse budgets in `scripts/config.mjs`.

To accept a planned change in the golden file: `npx vitest run --config tests/vitest.config.mjs -u tests/regression`.
