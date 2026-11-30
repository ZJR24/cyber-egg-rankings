// 临时诊断 v7（用完即删）：领域分 / IFBench 还能从哪拿？有没有 JSON API？
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const UA = { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' };
const grab = async (url) => {
  try {
    const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    return { status: res.status, text, flight: text.includes('self.__next_f') ? flightFrom(text) : '' };
  } catch (e) { return { status: 0, text: '', flight: '', err: e.message }; }
};

const lb = await grab(LB_URL);
const base = ['"initialModels":', '"models":']
  .flatMap((k) => arraysUnder(lb.flight, k))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);

console.log('=== 列表页其它数组 ===');
for (const k of ['"capabilityIndexes":', '"headlineIndexes":', '"generalEvaluations":', '"decisionEvaluations":', '"evaluations":', '"proprietaryEvaluations":']) {
  for (const a of arraysUnder(lb.flight, k)) {
    if (!a || !a.length) continue;
    console.log(`  ${k} len=${a.length} keys=${Object.keys(a[0] || {}).join(',')}`);
    console.log('   sample', JSON.stringify(a[0]).slice(0, 220));
  }
}

// 领域键在详情页的哪个结构里？
const pick = base.find((r) => r && r.release && r.release.slug);
const d = await grab(`https://artificialanalysis.ai/models/${pick.release.slug}`);
const i = d.flight.indexOf('"engineering"');
console.log('\n=== 详情页 engineering 上下文 ===');
console.log(i >= 0 ? d.flight.slice(Math.max(0, i - 900), i + 400) : '不存在');

// 试 API 端点
console.log('\n=== 试 JSON API ===');
for (const u of [
  'https://artificialanalysis.ai/api/leaderboard',
  'https://artificialanalysis.ai/api/models',
  'https://artificialanalysis.ai/leaderboards/models.json',
  'https://artificialanalysis.ai/api/data/models',
]) {
  const r = await grab(u);
  console.log(`  ${r.status} ${r.text.length}B ${u}`);
}
