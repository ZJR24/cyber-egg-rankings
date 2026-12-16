import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { flightFrom, arraysUnder } from './lib-flight.mjs';
async function fetchText(url) {
  let last;
  for (let i = 1; i <= 3; i++) {
    try { const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings diag)' }, signal: AbortSignal.timeout(30000) }); if (!res.ok) throw new Error('HTTP ' + res.status); return await res.text(); }
    catch (e) { last = e; if (i < 3) await new Promise((r) => setTimeout(r, 1000 * i)); }
  }
  throw last;
}
const out = { at: new Date().toISOString() };
const lhtml = await fetchText('https://artificialanalysis.ai/leaderboards/models');
const lf = flightFrom(lhtml);
const rwh = arraysUnder(lf, '"releasesWithHosts":');
out.rwh = rwh.map((a) => ({ isArray: Array.isArray(a), len: Array.isArray(a) ? a.length : null, firstKeys: Array.isArray(a) && a[0] ? Object.keys(a[0]) : null, sample: Array.isArray(a) ? a.slice(0, 2) : null }));
const dhtml = await fetchText('https://artificialanalysis.ai/models/jt-35b-flash');
const df = flightFrom(dhtml);
const relArrays = arraysUnder(df, '"releases":');
out.detailReleases = relArrays.map((a) => ({ isArray: Array.isArray(a), len: Array.isArray(a) ? a.length : null, firstKeys: Array.isArray(a) && a[0] ? Object.keys(a[0]) : null, sample: Array.isArray(a) ? a.slice(0, 3) : null }));
// published ids from repo data/rankings.json (previous snapshot)
let pub = [];
try { const cur = JSON.parse(readFileSync('data/rankings.json', 'utf8')); pub = (cur.models || []).map((m) => m.slug); } catch {}
out.pubCount = pub.length;
const relItems = relArrays.filter(Array.isArray).flat();
out.relItemsWithDate = relItems.filter((it) => it && it.releaseDate).length;
if (pub.length) {
  const map = new Map();
  for (const it of relItems) if (it && (it.slug || it.id) && it.releaseDate) map.set(it.slug || it.id, it.releaseDate);
  out.pubMatchedBySlug = pub.filter((id) => map.has(id)).length;
  // try matching via release slug? published ids are UUID; rel item maybe slug = release slug
}
// also find mapping from initialModels: id -> release slug; then check releases map by release slug
const dbase = arraysUnder(df, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]) || [];
const relMap = new Map();
for (const it of relItems) if (it && it.slug && it.releaseDate) relMap.set(it.slug, it.releaseDate);
out.detailRows = dbase.length;
out.detailRowsMatchedByReleaseSlug = dbase.filter((r) => r.release?.slug && relMap.has(r.release.slug)).length;
mkdirSync('diagnostics', { recursive: true });
writeFileSync('diagnostics/releases-probe.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out).slice(0, 6000));
