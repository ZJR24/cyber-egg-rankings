import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB = 'https://artificialanalysis.ai/leaderboards/models';
async function fetchText(url) {
  let last;
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings diag)' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (e) { last = e; if (i < 3) await new Promise((r) => setTimeout(r, 1000 * i)); }
  }
  throw last;
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function seedsFor(base, limit) {
  const seeds = []; const seenCreator = new Set();
  const ordered = base.filter((r) => r && r.release?.slug && !r.deprecated).slice()
    .sort((a, b) => (num(b.intelligenceIndex) ?? -1) - (num(a.intelligenceIndex) ?? -1));
  for (const r of ordered) {
    const c = (r.modelCreatorName || '').trim().toLowerCase();
    if (seenCreator.has(c)) continue;
    seenCreator.add(c); seeds.push(r.release.slug);
    if (seeds.length >= limit) break;
  }
  for (const r of ordered) { if (seeds.length >= limit) break; if (!seeds.includes(r.release.slug)) seeds.push(r.release.slug); }
  return seeds;
}
const t0 = Date.now();
const lf = flightFrom(await fetchText(LB));
const base = ['"initialModels":', '"models":'].flatMap((k) => arraysUnder(lf, k)).find((a) => a?.[0] && 'modelCreatorName' in a[0]);
const published = JSON.parse(readFileSync('data/rankings.json', 'utf8'));
const pubIds = new Set((published.models || []).map((m) => m.slug));
const MAX = 36;
const seeds = seedsFor(base, MAX);
const domById = new Map();
const out = { at: new Date().toISOString(), baseLen: base.length, pubCount: pubIds.size, stats: {}, errors: [] };
let bytes = 0;
for (let i = 0; i < seeds.length; i += 4) {
  const batch = seeds.slice(i, i + 4);
  const got = await Promise.all(batch.map(async (slug) => {
    try {
      const html = await fetchText(`https://artificialanalysis.ai/models/${slug}`);
      const flight = flightFrom(html);
      const rows = arraysUnder(flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]) || [];
      return { slug, htmlLen: html.length, rows };
    } catch (e) { return { slug, err: e.message, rows: [] }; }
  }));
  for (const g of got) {
    if (g.htmlLen) bytes += g.htmlLen;
    if (g.err) out.errors.push(g.slug + ': ' + g.err);
    for (const r of g.rows) {
      const id = r.id || r.slug;
      if (!id) continue;
      const hasDom = !!(r.capabilities && Object.keys(r.capabilities).length);
      if (!domById.has(id)) domById.set(id, hasDom);
      else if (hasDom) domById.set(id, true);
    }
  }
  const n = Math.min(i + 4, MAX);
  if (n === 12 || n === 24 || n === 36) {
    out.stats[n] = {
      ms: Date.now() - t0,
      bytes,
      extras: domById.size,
      pubWithDomains: [...pubIds].filter((id) => domById.get(id) === true).length,
      pubPct: Math.round(([...pubIds].filter((id) => domById.get(id) === true).length / pubIds.size) * 100),
    };
  }
}
out.totalMs = Date.now() - t0;
mkdirSync('diagnostics', { recursive: true });
writeFileSync('diagnostics/rankings-coverage.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out).slice(0, 2500));
