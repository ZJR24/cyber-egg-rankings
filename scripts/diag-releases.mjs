import { writeFileSync, mkdirSync } from 'node:fs';
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const url = 'https://artificialanalysis.ai/leaderboards/models';
let html = '';
for (let i = 1; i <= 3; i++) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings diag)' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    html = await res.text();
    break;
  } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1000 * i)); }
}
const flight = flightFrom(html);
const count = (s, k) => s.split(k).length - 1;
const out = {
  at: new Date().toISOString(),
  htmlLen: html.length,
  flightLen: flight.length,
  counts: Object.fromEntries(['"releases":','"releaseDate":','"releaseDate"','releaseDate','"initialModels":','"models":','"release":'].map((k) => [k, count(flight, k)])),
};
const relArrays = arraysUnder(flight, '"releases":');
out.releaseArrays = relArrays.map((a) => ({ ok: Array.isArray(a), len: Array.isArray(a) ? a.length : null, first: Array.isArray(a) ? a.slice(0, 2) : null }));
const base = ['"initialModels":', '"models":'].flatMap((k) => arraysUnder(flight, k)).find((a) => a?.[0] && 'modelCreatorName' in a[0]);
out.baseLen = base ? base.length : null;
out.baseKeys = base?.[0] ? Object.keys(base[0]) : null;
out.baseSample = (base || []).slice(0, 4).map((r) => ({ id: r.id, slug: r.slug, name: r.name, release: r.release, releaseSlug: r.releaseSlug, releaseDate: r.releaseDate }));
const relItems = relArrays.filter(Array.isArray).flat();
out.releaseItemCount = relItems.length;
out.releaseItemKeys = relItems[0] ? Object.keys(relItems[0]) : null;
out.releaseItemSample = relItems.slice(0, 3);
const dateSlugs = new Set();
for (const it of relItems) if (it && (it.slug || it.id || it.releaseSlug) && (it.releaseDate || it.date)) dateSlugs.add(it.slug || it.id || it.releaseSlug);
out.dateSlugCount = dateSlugs.size;
if (base) out.baseReleaseMatch = base.filter((r) => r.release?.slug && dateSlugs.has(r.release.slug)).length;
const positions = [];
let p = -1;
while ((p = flight.indexOf('"releaseDate"', p + 1)) !== -1 && positions.length < 5) positions.push(p);
out.ctxAll = positions.map((q) => flight.slice(Math.max(0, q - 120), q + 220));
mkdirSync('diagnostics', { recursive: true });
writeFileSync('diagnostics/releases-probe.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out).slice(0, 2000));
