// 临时诊断 v6（用完即删）：预演「修好之后」的产出覆盖率，跑在真实源站上
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const grab = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' } });
  const text = await res.text();
  return { status: res.status, text, flight: flightFrom(text) };
};

// 与 sync-aa.mjs 同一张分项表：标签 → [新 scores 键..., 老扁平字段...]
const BENCH_SRC = [
  ['GPQA Diamond', ['gpqa-diamond'], ['gpqa']],
  ['HLE', ['humanitys-last-exam'], ['hle']],
  ['LiveCodeBench', ['livecodebench'], ['livecodebench']],
  ['SciCode', ['scicode'], ['scicode']],
  ['MMMU-Pro', ['mmmu-pro'], ['mmmuPro']],
  ['Terminal-Bench', ['terminalbench-4-0', 'terminalbench-4-1'], ['terminalBench40', 'terminalBench41']],
  ['τ²-Bench', ['tau2-bench'], ['tau2']],
  ['τ-Banking', ['tau3-banking'], ['tauBanking']],
  ['IFBench', ['ifbench'], ['ifbench']],
  ['CritPT', ['critpt'], ['critpt']],
];
const BENCH_GROUPS = [
  ['编程', ['LiveCodeBench', 'SciCode']],
  ['数学推理', ['GPQA Diamond', 'HLE']],
  ['Agent 任务', ['Terminal-Bench', 'τ²-Bench', 'τ-Banking']],
  ['指令遵循', ['IFBench']],
  ['多模态', ['MMMU-Pro']],
  ['自我批判', ['CritPT']],
];
const DOMAINS = ['engineering', 'financeAndAccounting', 'legal', 'healthcareAndMedical', 'economics', 'strategyAndOps'];

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const lb = await grab(LB_URL);
const base = ['"initialModels":', '"models":']
  .flatMap((k) => arraysUnder(lb.flight, k))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);

// releaseDate 表
const rels = arraysUnder(lb.flight, '"releases":').find((a) => a?.[0] && 'releaseDate' in a[0]) || [];
const relDate = new Map();
for (const r of rels) if (r && r.slug) relDate.set(r.slug, r.releaseDate || null);

// 详情页（照旧只抓一页）
const pick = base.find((r) => r && r.release && r.release.slug && r.intelligenceIndex != null);
const d = await grab(`https://artificialanalysis.ai/models/${pick.release.slug}`);
const flatRows = arraysUnder(d.flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]) || [];
const flatByName = new Map();
for (const r of flatRows) if (r && r.name) flatByName.set(r.name, r);
console.log(`详情页扁平行 ${flatRows.length} 条；其中带 capabilities(领域) 的 ${flatRows.filter((r) => r.capabilities && Object.keys(r.capabilities).length).length} 条`);

// 预演：每个列表行都算出 benchmarks / domains / groups / releaseDate
const built = base.map((r) => {
  const sc = (r && r.scores) || {};
  const fl = flatByName.get(r && r.name) || {};
  const benches = {};
  for (const [label, scoreKeys, flatKeys] of BENCH_SRC) {
    let v = null;
    for (const k of scoreKeys) { v = num(sc[k]); if (v != null) break; }
    if (v == null) for (const k of flatKeys) { v = num(fl[k]); if (v != null) break; }
    if (v != null) benches[label] = Number(v.toFixed(4));
  }
  const groups = {};
  for (const [label, keys] of BENCH_GROUPS) {
    const vals = keys.map((k) => benches[k]).filter((v) => v != null);
    if (vals.length) groups[label] = Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4));
  }
  const dom = {};
  const cap = (fl.capabilities) || null;
  if (cap) for (const k of DOMAINS) { const v = num(cap[k]); if (v != null) dom[k] = Number(v.toFixed(2)); }
  const relSlug = (r && r.release && r.release.slug) || null;
  return {
    name: r && r.name, id: r && (r.id || r.release && r.release.slug),
    score: num(r && r.intelligenceIndex), price: num(r && r.price1mInputTokens),
    benches, groups, dom,
    releaseDate: (relSlug && relDate.get(relSlug)) || null,
  };
});

// 预演「发布集」：有分 + 有价（沿用 sync-aa 的准入）
const joined = built.filter((m) => m.score != null && m.price != null);
console.log(`\n可发布（有分+有价）: ${joined.length} / ${built.length}`);

const stat = (arr, fn) => arr.filter(fn).length;
console.log(`\n=== 发布集 ${joined.length} 个模型的覆盖率 ===`);
console.log(`  benchmarks 非空: ${stat(joined, (m) => Object.keys(m.benches).length)}`);
console.log(`  groups 非空    : ${stat(joined, (m) => Object.keys(m.groups).length)}`);
console.log(`  domains 非空   : ${stat(joined, (m) => Object.keys(m.dom).length)}`);
console.log(`  releaseDate    : ${stat(joined, (m) => m.releaseDate)}`);

console.log('\n  —— 逐基准覆盖（发布集）——');
for (const [label] of BENCH_SRC) console.log(`    ${label}: ${stat(joined, (m) => m.benches[label] != null)}`);
console.log('\n  —— 六个雷达组覆盖（发布集）——');
for (const [label] of BENCH_GROUPS) console.log(`    ${label}: ${stat(joined, (m) => m.groups[label] != null)}`);

// 有多少模型能画出完整的六轴能力雷达
const six = joined.filter((m) => BENCH_GROUPS.every(([l]) => m.groups[l] != null)).length;
const five = joined.filter((m) => BENCH_GROUPS.filter(([l]) => m.groups[l] != null).length >= 5).length;
const four = joined.filter((m) => BENCH_GROUPS.filter(([l]) => m.groups[l] != null).length >= 4).length;
console.log(`\n  六轴齐全 ${six} / 五轴以上 ${five} / 四轴以上 ${four}`);

console.log('\n  样例（第一个有分有价的）:', JSON.stringify(joined[0], null, 1).slice(0, 700));
const best = joined.slice().sort((a, b) => Object.keys(b.groups).length - Object.keys(a.groups).length)[0];
console.log('  轴最全的:', best.name, JSON.stringify(best.groups));
