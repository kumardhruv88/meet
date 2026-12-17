// Builds the extension into dist/ (load it unpacked from there, or zip it for the stores).
// APP_URL and API_URL come from the environment, like the rest of the stack.
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { context, build } from 'esbuild';
import { SYNC_SITES } from '@watchalong/protocol/sources';
import pkg from './package.json' with { type: 'json' };

const watch = process.argv.includes('--watch');
const appUrl = new URL(process.env.APP_URL ?? 'http://localhost:7645');
const apiUrl = new URL(process.env.API_URL ?? 'http://localhost:4000');
const out = 'dist';

// Host patterns for every supported site, from the same registry the app uses.
const HOSTS = {
  youtube: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://music.youtube.com/*'],
  netflix: ['https://www.netflix.com/*'],
  prime: [
    'https://www.primevideo.com/*',
    'https://www.amazon.com/*',
    'https://www.amazon.in/*',
    'https://www.amazon.co.uk/*',
  ],
  hotstar: ['https://www.hotstar.com/*', 'https://www.jiocinema.com/*'],
  disney: ['https://www.disneyplus.com/*'],
  crunchyroll: ['https://www.crunchyroll.com/*'],
  hulu: ['https://www.hulu.com/*'],
  max: ['https://play.max.com/*', 'https://www.max.com/*'],
  sonyliv: ['https://www.sonyliv.com/*'],
  zee5: ['https://www.zee5.com/*'],
  twitch: ['https://www.twitch.tv/*'],
  vimeo: ['https://vimeo.com/*'],
};
const missing = SYNC_SITES.filter((s) => HOSTS[s.key] === undefined).map((s) => s.key);
if (missing.length > 0) throw new Error(`No host patterns for: ${missing.join(', ')}`);
const siteMatches = Object.values(HOSTS).flat();

const manifest = {
  manifest_version: 3,
  name: 'WatchAlong',
  short_name: 'WatchAlong',
  version: pkg.version,
  description: 'Watch Netflix, Prime Video, YouTube and more in sync with your WatchAlong call.',
  minimum_chrome_version: '116',
  permissions: ['storage'],
  host_permissions: [...siteMatches, `${apiUrl.origin}/*`],
  background: { service_worker: 'background.js', type: 'module' },
  action: { default_title: 'WatchAlong', default_popup: 'popup.html' },
  content_scripts: [
    { matches: [`${appUrl.origin}/*`], js: ['bridge.js'], run_at: 'document_start' },
    { matches: siteMatches, js: ['player.js'], run_at: 'document_idle' },
    { matches: HOSTS.netflix, js: ['netflix-main.js'], run_at: 'document_start', world: 'MAIN' },
  ],
};

const options = {
  entryPoints: {
    background: 'src/background.ts',
    bridge: 'src/content/bridge.ts',
    player: 'src/content/player.ts',
    'netflix-main': 'src/content/netflix-main.ts',
    popup: 'src/popup/popup.ts',
  },
  outdir: out,
  bundle: true,
  format: 'esm',
  target: 'chrome116',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  legalComments: 'none',
  define: {
    __APP_URL__: JSON.stringify(appUrl.origin),
    __API_URL__: JSON.stringify(apiUrl.origin),
  },
  logLevel: 'info',
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
await copyFile('src/popup/popup.html', `${out}/popup.html`);
await copyFile('src/popup/popup.css', `${out}/popup.css`);
if (watch) await (await context(options)).watch();
else await build(options);
