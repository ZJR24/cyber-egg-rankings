// 临时诊断 v5（用完即删）：逐模型精确对表，确定 scores 新键 ↔ 老扁平字段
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

// ---------- 精确对表：同一个模型（按 name 唯一匹配） ----------
const byName = new Map();
for (const r of base) if (r && r.name) byName.set(r.name, r);

const FLAT = ['gpqa', 'hle', 'lcr', 'livecodebench', 'scicode', 'mmmuPro', 'terminalBench40', 'terminalBench41',
  'terminalBench21', 'tau2', 'tauBanking', 'ifbench', 'critpt', 'critptAgenticHard', 'hleDiamond',
  'frontierCode', 'frontierCode20', 'terminalBenchScience', 'automationBenchPartialScore',
  'omniscience', 'intelligenceIndex'];

for (const slug of ['claude-sonnet-5-5', 'qwen3-5-omni-plus', 'gpt-6-1', 'deepseek-v4-1-flash']) {
  const d = await grab(`https://artificialanalysis.ai/models/${slug}`);
  if (d.status !== 200) { console.log(`\n${slug}: HTTP ${d.status}`); continue; }
  const arr = arraysUnder(d.flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]);
  if (!arr) { console.log(`\n${slug}: 详情没有扁平行`); continue; }
  let compared = 0;
  const hits = new Map();   // "<flat> == <score>" -> count
  for (const fr of arr) {
    const lr = byName.get(fr.name);
    if (!lr || !lr.scores) continue;
    compared++;
    for (const f of FLAT) {
      const fv = fr[f];
      if (fv == null || typeof fv !== 'number') continue;
      for (const [sk, sv] of Object.entries(lr.scores)) {
        if (sv == null) continue;
        if (Math.abs(sv - fv) < 5e-9) hits.set(`${f} == ${sk}`, (hits.get(`${f} == ${sk}`) || 0) + 1);
      }
    }
  }
  console.log(`\n=== ${slug}：对上 ${compared} 个模型 ===`);
  [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24)
    .forEach(([k, n]) => console.log(`  ${k}  ×${n}`));
  // 特别核对 lcr vs livecodebench
  const sample = arr.find((x) => x.lcr != null && x.livecodebench != null);
  if (sample) console.log('  lcr≠livecodebench 样本:', sample.name, sample.lcr, sample.livecodebench);
  else console.log('  没有 lcr 与 livecodebench 同时非空的样本');
}

// ---------- releaseDate 覆盖度 ----------
const rels = arraysUnder(lb.flight, '"releases":').find((a) => a?.[0] && 'releaseDate' in a[0]) || [];
const relMap = new Map();
for (const r of rels) if (r && r.slug) relMap.set(r.slug, r);
let hit = 0; const miss = [];
for (const r of base) {
  const s = (r && r.release && r.release.slug) || r.id;
  const it = relMap.get(s);
  if (it && it.releaseDate) hit++; else if (r && r.intelligenceIndex != null) miss.push(s);
}
console.log(`\n=== releaseDate：列表 ${base.length} 行，releases 表 ${rels.length} 条，命中 ${hit} ===`);
console.log('  有分但缺 releaseDate 的（前 10）:', miss.slice(0, 10).join(', ') || '（无）');

// ---------- 领域分还在不在 ----------
const DOM = ['engineering', 'financeAndAccounting', 'legal', 'healthcareAndMedical', 'economics', 'strategyAndOps'];
const d2 = await grab('https://artificialanalysis.ai/models/claude-sonnet-5-5');
for (const k of DOM) {
  const re = new RegExp(`"${k}"\\s*:\\s*(-?[0-9.]+)`, 'g');
  const m = [...d2.flight.matchAll(re)];
  console.log(`  领域 ${k} 带数值出现 ${m.length} 次${m[0] ? '，例 ' + m[0][0] : ''}`);
}
const capObjs = [...d2.flight.matchAll(/"capabilities"\s*:\s*(\{[^}]{0,200})/g)].slice(0, 3);
console.log('  详情里 capabilities 对象样本:', capObjs.map((m) => m[1]).join(' | '));

// ---------- 每任务成本 ----------
const arr2 = arraysUnder(d2.flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]);
console.log('\n=== 每任务成本 ===');
console.log('  扁平行有 intelligenceIndexCostPerTask：', arr2.filter((x) => x.intelligenceIndexCostPerTask != null).length, '/', arr2.length);
for (const e of arraysUnder(d2.flight, '"evaluations":').slice(0, 1)) {
  console.log('  evaluations 样本:', JSON.stringify(e && e[0]));
}
console.log('  列表行有 intelligenceIndexCostPerTask：', base.filter((x) => x && x.intelligenceIndexCostPerTask != null).length, '/', base.length);
