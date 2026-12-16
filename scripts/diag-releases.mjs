import { writeFileSync, mkdirSync } from 'node:fs';
import { flightFrom, arraysUnder } from './lib-flight.mjs';
async function fetchText(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings diag)' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.text();
}
const lf = flightFrom(await fetchText('https://artificialanalysis.ai/leaderboards/models'));
const base = ['"initialModels":', '"models":'].flatMap((k) => arraysUnder(lf, k)).find((a) => a?.[0] && 'modelCreatorName' in a[0]);
const df = flightFrom(await fetchText('https://artificialanalysis.ai/models/jt-35b-flash'));
const relItems = arraysUnder(df, '"releases":').filter(Array.isArray).flat();
const map = new Map();
for (const it of relItems) if (it && it.slug && it.releaseDate) map.set(it.slug, it.releaseDate);
const baseSlugs = new Set(base.map((r) => r.release?.slug).filter(Boolean));
const covered = [...baseSlugs].filter((s) => map.has(s));
const out = { at: new Date().toISOString(), baseRows: base.length, baseUniqueReleaseSlugs: baseSlugs.size, releaseItems: relItems.length, releaseMapSize: map.size, baseRowsMatched: base.filter((r) => r.release?.slug && map.has(r.release.slug)).length, uniqueSlugsMatched: covered.length, missingSample: [...baseSlugs].filter((s) => !map.has(s)).slice(0, 10) };
mkdirSync('diagnostics', { recursive: true });
writeFileSync('diagnostics/releases-probe.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
