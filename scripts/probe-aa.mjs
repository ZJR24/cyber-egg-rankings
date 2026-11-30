// 临时诊断 v3（用完即删）：量 scores 覆盖率 + releaseDate 从哪来
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const grab = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' } });
  const text = await res.text();
  return { status: res.status, text, flight: flightFrom(text) };
};

const lb = await grab(LB_URL);
console.log('leaderboard: releaseDate 出现次数 =', (lb.flight.match(/releaseDate/g) || []).length);

const base = ['"initialModels":', '"models":']
  .flatMap((k) => arraysUnder(lb.flight, k))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);

// 每个 scores 子键的覆盖率（293 行）
const cover = new Map();
for (const r of base) for (const k of Object.keys((r && r.scores) || {})) cover.set(k, (cover.get(k) || 0) + 1);
console.log('\n=== scores 子键覆盖率（分母 ' + base.length + '） ===');
[...cover.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${k}: ${n}`));

// 我们 BENCHMARKS 关心的那几个，在新 scores 里叫什么
const WANT = ['gpqa', 'hle', 'lcr', 'scicode', 'mmmuPro', 'terminalBench40', 'tau2', 'tauBanking', 'ifbench', 'critpt'];
console.log('\n=== 老字段名 → 新 scores 里是否还在（逐行） ===');
for (const f of WANT) {
  const n = base.filter((r) => r && r[f] !== undefined && r[f] !== null).length;
  console.log(`  ${f}: ${n}/${base.length}`);
}

// 有分的模型（intelligenceIndex 非空）+ 其 scores 覆盖率
const scored = base.filter((r) => r && r.intelligenceIndex != null);
console.log('\n有 intelligenceIndex 的行:', scored.length);
const cover2 = new Map();
for (const r of scored) for (const k of Object.keys((r && r.scores) || {})) cover2.set(k, (cover2.get(k) || 0) + 1);
[...cover2.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`  ${k}: ${n}`));

// 详情页的 releases 数组什么形态
const slug = (base.find((r) => r && r.release && r.release.slug) || {}).release.slug;
const d = await grab(`https://artificialanalysis.ai/models/${slug}`);
console.log(`\n=== detail ${slug} ${d.status} ===`);
const rels = arraysUnder(d.flight, '"releases":');
for (const a of rels) {
  if (!a) continue;
  console.log('releases len', a.length, 'keys', Object.keys(a[0] || {}).join(','));
  console.log('  sample', JSON.stringify(a[0]).slice(0, 400));
}
console.log('detail 里 releaseDate 次数 =', (d.flight.match(/releaseDate/g) || []).length);
// detail 里带分项的数组
for (const k of ['"initialModels":', '"models":']) {
  for (const a of arraysUnder(d.flight, k)) {
    if (!a || !a.length) continue;
    console.log(`  ${k} len=${a.length} hasGpqa=${a.filter((x) => x && x.gpqa != null).length} hasScores=${a.filter((x) => x && x.scores).length}`);
    if (a[0] && ('gpqa' in a[0] || 'scores' in a[0])) console.log('   keys:', Object.keys(a[0]).join(','));
  }
}
// 找一个有分项的模型的 detail，确认 128 个有分模型里 detail 能拿到什么
const rich = base.find((r) => r && r.intelligenceIndex != null && r.release && r.release.slug
  && r.scores && Object.keys(r.scores).length >= 5);
if (rich) {
  const u = `https://artificialanalysis.ai/models/${rich.release.slug}`;
  const d2 = await grab(u);
  console.log(`\n=== rich detail ${u} ${d2.status} ===`);
  const i = d2.flight.indexOf('"releaseDate"');
  console.log('releaseDate @', i, i >= 0 ? JSON.stringify(d2.flight.slice(i - 120, i + 120)) : '');
  const j = d2.flight.indexOf('"gpqa"');
  console.log('gpqa @', j, j >= 0 ? JSON.stringify(d2.flight.slice(j - 700, j + 300)) : '');
}
