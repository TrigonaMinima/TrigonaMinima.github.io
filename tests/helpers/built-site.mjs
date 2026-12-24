import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { load } from 'cheerio';
import { config } from '../../scripts/config.mjs';

/** Every page of the site that `make build` produced. */
export const pages = globSync('**/*.html', { cwd: config.siteDir })
  .sort()
  .map((name) => {
    const html = readFileSync(path.join(config.siteDir, name), 'utf8');
    return { name, $: load(html) };
  });

export function builtPage(name) {
  const found = pages.find((p) => p.name === name);
  if (!found) throw new Error(`${name} is not in ${config.siteDir}. Run make build first.`);
  return found;
}
