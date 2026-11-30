// 临时诊断 v8（用完即删）：详情页那 28 行是按什么选的？抓多页能否覆盖发布集？耗时多少？
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';
const UA = { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' };
const grab = async (url) => {
  const t0 = Date.now();
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  const text = await res.text();
  return { status: res.status, text, flight: flightFrom(text), ms: Date.now() - t0 };
};

const lb = await grab(LB_URL);
const base = ['"initialModels":', '"models":']
  .flatMap((k) => arraysUnder(lb.flight, k))
  .find((a) => a?.[0] && 'modelCreatorName' in a[0]);
const byName = new Map();
for (const r of base) if (r && r.name) byName.set(r.name, r);

const slugs = ['claude-sonnet-5-5', 'qwen3-5-omni-plus', 'deepseek-v4-1-flash', 'gemini-3-5-pro', 'grok-5'];
const union = new Set();
for (const s of slugs) {
  const d = await grab(`https://artificialanalysis.ai/models/${s}`);
  if (d.status !== 200) { console.log(`${s}: HTTP ${d.status} (${d.ms}ms)`); continue; }
  const arr = arraysUnder(d.flight, '"initialModels":').find((a) => a?.[0] && 'gpqa' in a[0]) || [];
  const withDom = arr.filter((r) => r.capabilities && Object.keys(r.capabilities).length).length;
  const names = arr.map((r) => r.name);
  for (const n of names) union.add(n);
  const creators = [...new Set(arr.map((r) => (byName.get(r.name) || {}).modelCreatorName).filter(Boolean))];
  console.log(`\n${s}: ${d.status} ${d.ms}ms  ${(d.text.length / 1024).toFixed(0)}KB  行=${arr.length} 带领域=${withDom}`);
  console.log('  含厂商:', creators.join(', '));
  console.log('  前 6 个名字:', names.slice(0, 6).join(' | '));
}
console.log('\n多页并集 =', union.size, '个模型（发布集 113）');

// 并发耗时估算
const targets = base.filter((r) => r.release && r.release.slug).map((r) => r.release.slug).slice(0, 12);
const t0 = Date.now();
await Promise.all(targets.map((s) => grab(`https://artificialanalysis.ai/models/${s}`).catch(() => null)));
console.log(`12 个详情页并发（不设上限）耗时 ${Date.now() - t0}ms`);
