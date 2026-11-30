// 临时诊断 v2（用完即删）：定位「分项能力分」现在挂在哪
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';

async function grab(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' } });
  const text = await res.text();
  return { status: res.status, text, flight: flightFrom(text) };
}

const lb = await grab(LB_URL);
const base = ['"initialModels":', '"models":']
  .flatMap((key) => arraysUnder(lb.flight, key))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);

const r0 = base.find((r) => r.scores) || base[0];
console.log('=== 一个列表项的完整形态 ===');
console.log(JSON.stringify(r0, null, 1).slice(0, 3000));

console.log('\n=== scores 覆盖率 ===');
console.log('有 scores:', base.filter((r) => r && r.scores).length, '/', base.length);
const sv = base.filter((r) => r && r.scores);
if (sv.length) {
  const keys = new Set();
  for (const r of sv.slice(0, 40)) Object.keys(r.scores || {}).forEach((k) => keys.add(k));
  console.log('scores 的 key:', [...keys].join(', '));
  console.log('样例:', JSON.stringify(sv[0].scores).slice(0, 1200));
}
console.log('\n=== release / suffix ===');
console.log('有 release:', base.filter((r) => r && r.release).length);
console.log(JSON.stringify((base.find((r) => r.release) || {}).release).slice(0, 800));

// 详情页：用 name 拼 slug（不是 UUID）
const nameSlug = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const withName = base.filter((r) => r && r.name && r.scores).slice(0, 2);
for (const pick of (withName.length ? withName : base.slice(0, 1))) {
  const s = nameSlug(pick.name);
  const u = `https://artificialanalysis.ai/models/${s}`;
  const d = await grab(u);
  console.log(`\n=== detail ${u} → ${d.status} flight ${d.flight.length} ===`);
  if (d.status !== 200) continue;
  const keys = new Map();
  const re = /"([A-Za-z][A-Za-z0-9_]{2,30})":\s*\[/g;
  let m;
  while ((m = re.exec(d.flight))) keys.set(m[1], (keys.get(m[1]) || 0) + 1);
  console.log('detail array keys:', [...keys.keys()].join(', '));
  // 找带 gpqa / hle 之类字段的对象数组
  for (const k of ['"scores":', '"evaluations":', '"models":', '"benchmarks":', '"data":']) {
    for (const arr of arraysUnder(d.flight, k)) {
      if (!arr || !arr.length) continue;
      console.log(`  array ${k} len=${arr.length} keys=${Object.keys(arr[0] || {}).slice(0, 22).join(',')}`);
    }
  }
  // 直接在整页文本里找 gpqa
  for (const probe of ['gpqa', 'hle', 'livecodebench', 'scicode', 'releaseDate', 'capabilities']) {
    const i = d.flight.indexOf(probe);
    console.log(`  text "${probe}": ${i < 0 ? '不存在' : '出现 @' + i + ' → ' + JSON.stringify(d.flight.slice(i - 60, i + 160))}`);
  }
}
