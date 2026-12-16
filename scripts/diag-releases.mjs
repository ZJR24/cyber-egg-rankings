import { writeFileSync, mkdirSync } from 'node:fs';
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
const countIn = (s, k) => s.split(k).length - 1;
const html = await fetchText(LB);
const flight = flightFrom(html);
const out = { at: new Date().toISOString(), htmlLen: html.length, flightLen: flight.length };
out.counts = {};
for (const k of ['releaseDate', 'release_date', 'releasedAt', '"releases"', 'Release date', 'Release Date', 'released', 'Released']) {
  out.counts[k] = { html: countIn(html, k), flight: countIn(flight, k) };
}
const modelArrays = arraysUnder(flight, '"models":');
out.modelsArrays = modelArrays.map((a, i) => ({ i, isArray: Array.isArray(a), len: Array.isArray(a) ? a.length : null, firstKeys: Array.isArray(a) && a[0] ? Object.keys(a[0]) : null, sample: Array.isArray(a) ? a.slice(0, 2) : null }));
const tok = (re) => { const m = new Map(); for (const x of flight.matchAll(re)) m.set(x[0], (m.get(x[0]) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40); };
out.releaseTokens = tok(/[A-Za-z_]*[Rr]elease[A-Za-z_]*/g);
out.dateTokens = tok(/[A-Za-z_]*[Dd]ate[A-Za-z_]*/g);
const base = ['"initialModels":', '"models":'].flatMap((k) => arraysUnder(flight, k)).find((a) => a?.[0] && 'modelCreatorName' in a[0]);
out.baseLen = base?.length || null;
const pick = base?.find((r) => r.name === 'Claude Sonnet 5.5') || base?.find((r) => r.name === 'GLM-5.3-Flash') || base?.[0];
out.pick = pick ? { id: pick.id, name: pick.name, release: pick.release } : null;
if (pick?.release?.slug) {
  const url = `https://artificialanalysis.ai/models/${pick.release.slug}`;
  const dhtml = await fetchText(url);
  const dflight = flightFrom(dhtml);
  out.detail = { url, htmlLen: dhtml.length, flightLen: dflight.length, releaseDateCount: countIn(dflight, '"releaseDate"'), releasesCount: countIn(dflight, '"releases":') };
  const dbase = arraysUnder(dflight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]) || arraysUnder(dflight, '"initialModels":')[0];
  out.detail.rowsLen = dbase?.length || null;
  out.detail.rowKeys = dbase?.[0] ? Object.keys(dbase[0]) : null;
  const self = dbase?.find((r) => r.id === pick.id) || dbase?.find((r) => r.release?.slug === pick.release.slug);
  out.detail.self = self ? { id: self.id, name: self.name, releaseDate: self.releaseDate, release: self.release } : null;
  out.detail.rowsWithDate = dbase?.filter((r) => r.releaseDate).length || 0;
  out.detail.rowsSample = dbase?.slice(0, 3).map((r) => ({ id: r.id, name: r.name, releaseDate: r.releaseDate, release: r.release })) || [];
}
for (const u of ['https://artificialanalysis.ai/leaderboards', 'https://artificialanalysis.ai/models']) {
  const key = 'alt_' + u.split('/').pop();
  try {
    const h = await fetchText(u);
    const f = flightFrom(h);
    out[key] = { htmlLen: h.length, flightLen: f.length, releases: countIn(f, '"releases":'), releaseDate: countIn(f, '"releaseDate"') };
  } catch (e) { out[key] = 'ERR ' + e.message; }
}
mkdirSync('diagnostics', { recursive: true });
writeFileSync('diagnostics/releases-probe.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out).slice(0, 2500));
