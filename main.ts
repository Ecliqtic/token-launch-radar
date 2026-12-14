// Token launch radar entry (Node 22, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// scores every records-no-token protocol with the peer model in lib/model.ts,
// writes the ranked board to <output>/board.json and the dashboard data to
// <output>/data.js, copies this repository's dashboard/ and screenshots/ into
// the output, and writes <output>/dossier.json with the vendored make.fun
// library. The output directory is --output, else $MAKEFUN_OUTPUT_DIR, else
// /output. Two runs on the same snapshot write identical bytes: nothing here
// reads the clock, the network or any randomness.
//
//   node main.ts --input snapshot.json --output out
//   node main.ts --input snapshot.json --output out --board-only
//
// --board-only writes board.json and data.js and skips the dashboard copy and
// dossier, for checking the model before the page exists. A full run refuses
// to finish without the dashboard and its three screenshots.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4194304 };
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const boardOnly = process.argv.includes('--board-only');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
const boardFile = {
  as_of: snapshot.as_of,
  floor_usd: snapshot.floor_usd,
  watchlist_count: radar.watchlist_count,
  rows: board,
};
writeFileSync(join(out, 'board.json'), `${JSON.stringify(boardFile, null, 2)}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${radar.watchlist_count} watchlist, ` +
    `${board.length} ranked rows (${radar.early_count} early below the floor), ` +
    `${radar.live_count} live-token protocols set aside, ${radar.peer_count} valuation peers\n`,
);

if (boardOnly) {
  process.stdout.write(`token radar: board-only run wrote ${join(out, 'board.json')} and ${join(out, 'data.js')}\n`);
  process.exit(0);
}

/** Copy a directory tree of regular files, skipping dot-names, sorted for determinism. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (statSync(path).isDirectory()) {
      copied.push(...copyTree(path, join(to, name)).map((child) => join(name, child)));
    } else if (statSync(path).isFile()) {
      copyFileSync(path, join(to, name));
      copied.push(name);
    }
  }
  return copied;
}

const dashboardFiles = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
if (!dashboardFiles.includes('index.html')) fail('dashboard/index.html is missing');
if (!dashboardFiles.some((name) => name.endsWith('.css'))) fail('dashboard/ holds no .css file');
if (!dashboardFiles.some((name) => name.endsWith('.js'))) fail('dashboard/ holds no .js file');

const screenshots = copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
if (screenshots.length < 3) {
  fail(`screenshots/ holds ${screenshots.length} image(s): hand in 3, the board, a detail view and a filtered view`);
}
for (const name of screenshots) {
  if (!PLAIN_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

// The dossier is written last: the scorer rebuilds it from this output
// directory and compares bytes, so it must describe the final files.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

process.stdout.write(
  `token radar: wrote board.json, data.js, dashboard/ (${dashboardFiles.length} files), ` +
    `screenshots/ (${screenshots.length} images) and dossier.json to ${out}\n`,
);
