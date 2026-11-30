// 临时诊断（用完即删）：看主源列表页 / 详情页到底有没有分项字段
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const BENCH = ['gpqa', 'hle', 'lcr', 'scicode', 'mmmuPro', 'terminalBench40', 'tau2', 'tauBanking', 'ifbench', 'critpt'];

async function grab(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' } });
  const text = await res.text();
  return { status: res.status, bytes: text.length, flight: flightFrom(text) };
}

function report(tag, base) {
  console.log(`\n=== ${tag} === len=${base.length}`);
  const keys = new Set();
  for (const r of base.slice(0, 5)) Object.keys(r || {}).forEach((k) => keys.add(k));
  console.log('first-row keys:', [...keys].sort().join(', '));
  for (const f of [...BENCH, 'releaseDate', 'capabilities', 'omniscience', 'price1mInputTokens', 'intelligenceIndex']) {
    const n = base.filter((r) => r && r[f] !== undefined && r[f] !== null).length;
    console.log(`  ${f}: ${n}/${base.length}`);
  }
  const caps = base.filter((r) => r && r.capabilities && typeof r.capabilities === 'object');
  console.log('  capabilities obj:', caps.length, caps[0] ? Object.keys(caps[0].capabilities).join(',') : '');
}

const lb = await grab(LB_URL);
console.log('leaderboard HTTP', lb.status, lb.bytes, 'B  flight', lb.flight.length);
// 列出 flight 里所有 `"xxx":[` 形态的 key 及其长度
const seenKeys = new Map();
for (const chunk of lb.flight.split('",')) {
  const m = chunk.match(/"([A-Za-z0-9_]{2,30})":\[/);
  if (m) seenKeys.set(m[1], (seenKeys.get(m[1]) || 0) + 1);
}
console.log('array keys on leaderboard:', [...seenKeys.keys()].join(', '));

const base = ['"initialModels":', '"models":']
  .flatMap((key) => arraysUnder(lb.flight, key))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);
if (!base) { console.log('!! leaderboard vendor array not found'); process.exit(0); }
report('leaderboard vendor array', base);

const pick = base.find((r) => (r.slug || r.id) && !r.deprecated) || base.find((r) => r.slug || r.id);
const key = pick.slug || pick.id;
console.log('\npick key:', key);
for (const u of [`https://artificialanalysis.ai/models/${key}`,
                 `https://artificialanalysis.ai/models/${encodeURIComponent(String(pick.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'))}`]) {
  try {
    const d = await grab(u);
    console.log(`\ndetail ${u} → HTTP ${d.status} ${d.bytes} B flight ${d.flight.length}`);
    const arrs = arraysUnder(d.flight, '"models":');
    console.log('  "models": arrays =', arrs.map((a) => (a ? a.length : 'null')).join(', '));
    const withMetric = arrs.find((a) => a?.[0] && 'price1mBlended0To3To1' in a[0]);
    if (withMetric) report('detail metric array', withMetric);
    else {
      const biggest = arrs.filter(Boolean).sort((a, b) => b.length - a.length)[0];
      if (biggest) report('detail biggest array', biggest);
    }
  } catch (e) {
    console.log('detail ERR', u, e.message);
  }
}
