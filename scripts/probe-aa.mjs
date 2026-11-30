// 临时诊断 v4（用完即删）：确定 scores 新键 ↔ 老扁平字段 的数值映射 + releaseDate / 领域分来源
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const grab = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' } });
  const text = await res.text();
  return { status: res.status, text, flight: flightFrom(text) };
};

const lb = await grab(LB_URL);
const base = ['"initialModels":', '"models":']
  .flatMap((k) => arraysUnder(lb.flight, k))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);

// ---------- ① releaseDate 在列表页哪里 ----------
console.log('=== 列表页 "releases" 数组 ===');
for (const a of arraysUnder(lb.flight, '"releases":')) {
  if (!a) continue;
  console.log(' len', a.length, 'keys', Object.keys(a[0] || {}).join(','));
  console.log(' sample', JSON.stringify(a[0]).slice(0, 300));
}

// ---------- ② 领域分还在不在 ----------
const DOMAIN_KEYS = ['engineering', 'financeAndAccounting', 'legal', 'healthcareAndMedical', 'economics', 'strategyAndOps'];
console.log('\n=== 列表页里这些领域键出现次数 ===');
for (const k of DOMAIN_KEYS) console.log(`  ${k}: ${(lb.flight.match(new RegExp(k, 'g')) || []).length}`);
console.log('  顶层 capabilities 对象样本:',
  JSON.stringify((base.find((r) => r && r.capabilities && Object.keys(r.capabilities).length) || {}).capabilities));

// ---------- ③ 用详情页的 28 行扁平字段，反查 scores 新键的数值对应 ----------
const pick = base.find((r) => r && r.release && r.release.slug && r.intelligenceIndex != null);
const d = await grab(`https://artificialanalysis.ai/models/${pick.release.slug}`);
const flatArr = arraysUnder(d.flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]);
console.log(`\n=== 详情 ${pick.release.slug}：扁平行 ${flatArr ? flatArr.length : 0} 条 ===`);

const bySlug = new Map();
for (const r of base) {
  const s = (r && r.release && r.release.slug) || r.id;
  if (s) bySlug.set(s, r);
}
const CAND = {
  'GPQA Diamond': { flat: 'gpqa', score: ['gpqa-diamond', 'gpqa'] },
  HLE: { flat: 'hle', score: ['humanitys-last-exam', 'hle-diamond', 'hle'] },
  LiveCodeBench: { flat: 'lcr', score: ['livecodebench', 'lcr'] },
  SciCode: { flat: 'scicode', score: ['scicode'] },
  'MMMU-Pro': { flat: 'mmmuPro', score: ['mmmu-pro', 'mmmuPro'] },
  'Terminal-Bench': { flat: 'terminalBench40', score: ['terminalbench-4-0', 'terminalbench-hard', 'terminalBench40'] },
  'τ²-Bench': { flat: 'tau2', score: ['tau2-bench', 'tau2'] },
  'τ-Banking': { flat: 'tauBanking', score: ['tau3-banking', 'tauBanking'] },
  IFBench: { flat: 'ifbench', score: ['ifbench'] },
  CritPT: { flat: 'critpt', score: ['critpt'] },
};

const rows = [];
for (const fr of (flatArr || [])) {
  const sl = fr.slug || (fr.release && fr.release.slug);
  const lr = bySlug.get(sl);
  if (lr) rows.push({ flat: fr, score: lr.scores || {} });
}
console.log('可对上的行:', rows.length);
for (const [label, c] of Object.entries(CAND)) {
  const hits = [];
  for (const { flat, score } of rows) {
    const fv = flat[c.flat];
    if (fv == null) continue;
    for (const sk of c.score) {
      const sv = score[sk];
      if (sv != null) hits.push({ sk, diff: Math.abs(sv - fv), fv, sv });
    }
  }
  if (!hits.length) { console.log(`  ${label}: 无对照样本`); continue; }
  const per = new Map();
  for (const h of hits) {
    const cur = per.get(h.sk) || { n: 0, maxDiff: 0 };
    cur.n++; cur.maxDiff = Math.max(cur.maxDiff, h.diff);
    per.set(h.sk, cur);
  }
  console.log(`  ${label}（扁平 ${c.flat}）→ ` + [...per.entries()]
    .map(([k, v]) => `${k}: n=${v.n} maxDiff=${v.maxDiff.toExponential(2)}`).join(' | '));
}

// ---------- ④ 有分模型的 scores 键并集 vs 覆盖 ----------
const scored = base.filter((r) => r && r.intelligenceIndex != null);
console.log('\n=== 128 个有分模型：每个模型 scores 里非空键数分布 ===');
const dist = new Map();
for (const r of scored) {
  const n = Object.values(r.scores || {}).filter((v) => v != null).length;
  dist.set(n, (dist.get(n) || 0) + 1);
}
console.log([...dist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}个键:${v}行`).join('  '));
