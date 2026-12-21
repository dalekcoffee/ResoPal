#!/usr/bin/env node
// Add a set (BP03, TD05, ...) to ResoPal, or find out which sets are new.
//
//   node tools/add-set.mjs --new           what Palify lists that the repo has no pool for
//   node tools/add-set.mjs set=BP03        snapshot it and wire it in
//   node tools/add-set.mjs --refresh       re-sync the generated parts from the files already here
//
// A set is wired in by DATA, not code. This tool does the data half:
//   1. data/pool-<set>.json     snapshotted from Palify (tools/fetch-pool.mjs; never hand-written)
//   2. BP: a data/pack-weights.json entry, cloned from the newest existing BP set
//      TD: data/decks.json rebuilt from the data/<set>-*.csv you supply
//   3. the SET REGISTRY block in index.html (what the ripper / starter list / catalogue offer)
//   4. data/version.json bumped, so the Worker refetches the data within ~5 minutes
//   5. SITE_VERSION in index.html bumped
// and prints what only a person can supply (pack art, a trial deck's card list).
// Nothing is committed or pushed. See docs/ADDING-A-SET.md.
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, DATA, SET_CODE, buildRegistry, applyRegistry, packName } from './sets-lib.mjs';

const argv = process.argv.slice(2);
const args = Object.fromEntries(argv.filter(a => a.includes('=')).map(a => a.split('=')));
const flag = f => argv.includes(f);
const UA = 'ResoPal/1.0 (+https://resopal.dalek.coffee)';
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
const readText = f => readFile(f, 'utf8');
const eolOf = t => (t.includes('\r\n') ? '\r\n' : '\n');
const writeJson = async (f, obj, like) => writeFile(f, (JSON.stringify(obj, null, 2) + '\n').replace(/\n/g, eolOf(like)));

async function catalogueSets() {
  const res = await fetch('https://palify.org/api/cards', { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`palify returned ${res.status}`);
  const { cards } = await res.json();
  const by = {};
  for (const c of cards) (by[c.setCode] ||= { cards: 0, name: c.set }).cards++;
  return by;
}

async function listNew() {
  const have = new Set((await buildRegistry()).map(s => s.code));
  const live = await catalogueSets();
  const fresh = Object.entries(live).filter(([c]) => SET_CODE.test(c) && !have.has(c));
  const other = Object.keys(live).filter(c => !SET_CODE.test(c));
  if (!fresh.length) console.log('Nothing new: every BP/TD set Palify lists already has a pool.');
  for (const [c, v] of fresh) console.log(`NEW  ${c}  ${v.cards} cards listed  "${v.name}"\n     -> node tools/add-set.mjs set=${c}`);
  if (other.length) console.log(`(not sets this tool handles: ${other.join(', ')})`);
}

if (flag('--new')) await listNew(); else await run();

async function run() {
const refresh = flag('--refresh');
const SET = String(args.set || '').toUpperCase();
if (!refresh) {
  if (!SET_CODE.test(SET)) { console.error('usage: node tools/add-set.mjs set=BP03 | set=TD05 | --new | --refresh'); process.exitCode = 2; return; }
  console.log(`== ${SET}`);
  // fetch-pool is the one place a pool is made; run it, do not reimplement it
  const live = (await catalogueSets())[SET];
  if (!live) {
    console.error(`Palify lists no cards for ${SET}. Run: node tools/add-set.mjs --new`);
    process.exitCode = 1; return;
  }
  console.log(`Palify lists ${live.cards} cards for ${SET}: "${live.name}"`);
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'fetch-pool.mjs'), `set=${SET}`], { stdio: 'inherit' });
}

const todo = [];
const touched = [];
if (!refresh) {
  // Palify lists a set's cards as they are announced, so an early snapshot can be a partial preview
  const pool = JSON.parse(await readText(path.join(DATA, `pool-${SET.toLowerCase()}.json`)));
  const n = Object.keys(pool.base || {}).length, full = SET.startsWith('BP') ? 90 : 20;
  if (n < full) todo.push(`Palify lists only ${n} cards for ${SET} so far - this looks like a partial preview. Re-run \`node tools/add-set.mjs set=${SET}\` once the full set is up (it is safe to repeat).`);
}

// ── booster pack: a weights entry, so the Worker can roll it ──────────────────
if (!refresh && SET.startsWith('BP')) {
  const wf = path.join(DATA, 'pack-weights.json');
  const text = await readText(wf);
  const w = JSON.parse(text);
  if (w.sets[SET]) console.log(`pack-weights.json already has ${SET}; left alone.`);
  else {
    const pool = JSON.parse(await readText(path.join(DATA, `pool-${SET.toLowerCase()}.json`)));
    const prev = Object.keys(w.sets).filter(k => k.startsWith('BP')).sort().pop();
    const entry = structuredClone(w.sets[prev]);
    entry.name = packName(pool.name);
    entry.code = SET;
    entry.$comment = `Odds copied from ${prev}: Bushiroad has not published ${SET} pull rates. Same pack shape, same hit-slot table. Edit here to change what players pull.`;
    delete entry.box;            // a set inherits the top-level box model unless it carries its own
    w.sets[SET] = entry;
    w.updated = new Date().toISOString().slice(0, 10);
    await writeJson(wf, w, text);
    touched.push(rel(wf));
    console.log(`pack-weights.json: added ${SET} "${entry.name}" (odds copied from ${prev})`);
    todo.push(`Check the odds in data/pack-weights.json for ${SET} - they are ${prev}'s, not published ones.`);
  }
}

// ── trial deck: decks.json from the CSV ──────────────────────────────────────
if (!refresh && SET.startsWith('TD')) {
  const reg = await buildRegistry();
  const me = reg.find(s => s.code === SET);
  if (!me?.csv) {
    const pool = JSON.parse(await readText(path.join(DATA, `pool-${SET.toLowerCase()}.json`)));
    const codes = Object.values(pool.byRarity).flat().map(e => e.code).filter(c => c.startsWith(SET + '-'));
    todo.push(`Add data/${SET.toLowerCase()}-<colour>-<colour>.csv (quantity,code,name - see data/td04-blue-purple.csv). `
      + `Quantities come from the official deck list, not from Palify's catalogue. Codes in the pool: ${[...new Set(codes)].sort().join(' ')}. Then run: node tools/add-set.mjs --refresh`);
  }
}

// ── generated parts, always re-derived from the files ─────────────────────────
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-decks.mjs')], { stdio: 'ignore' });
touched.push('data/decks.json');

const reg = await buildRegistry();
const hf = path.join(ROOT, 'index.html');
let html = await readText(hf);
html = applyRegistry(html, reg);
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
html = html.replace(/(SITE_VERSION = ')(\d{4}\.\d{2}\.\d{2})\.(\d+)(')/, (m, a, d, n, z) => `${a}${today}.${d === today ? +n + 1 : 1}${z}`);
await writeFile(hf, html);
touched.push('index.html');

const vf = path.join(DATA, 'version.json');
const vt = await readText(vf);
const v = JSON.parse(vt); v.v += 1;
await writeJson(vf, v, vt);
touched.push('data/version.json');

if (!refresh) touched.unshift(`data/pool-${SET.toLowerCase()}.json`);
const me = reg.find(s => s.code === SET);
if (me?.kind === 'bp' && !me.pack) {
  todo.push(`Add the pack art as assets/pack-${SET.toLowerCase()}.png (712x1500 RGBA, transparent punch hole, like pack-bp01.png), `
    + `then run: node tools/add-set.mjs --refresh. Until then the pack is rollable by the Worker but not offered in the ripper.`);
}

console.log('\nChanged:\n  ' + [...new Set(touched)].join('\n  '));
if (!refresh) console.log('Landscape printings are rotated by the "Rotate landscape printings" workflow once the pool is pushed.');
console.log(todo.length ? '\nStill needs a person:\n' + todo.map(t => '  - ' + t).join('\n') : '\nNothing else needed.');
console.log('\nReview with `git diff`, then commit and push. Nothing has been committed.');
}
