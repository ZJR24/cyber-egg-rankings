// 临时验证（用完即删）：在 runner 上用**真实的 sync-aa.mjs**跑一遍，写到临时路径，逐项核对产出
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const OUT = '/tmp/rankings-test.json';
const t0 = Date.now();
execFileSync(process.execPath, ['scripts/sync-aa.mjs'], {
  stdio: 'inherit', env: { ...process.env, OUT_JSON: OUT }, timeout: 300000,
});
console.log(`\n[verify] sync-aa.mjs 用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const d = JSON.parse(readFileSync(OUT, 'utf8'));
const ms = d.models || [];
const has = (m, k) => Object.keys((m.capability && m.capability[k]) || {}).length > 0;
const n = ms.length;
const cnt = (f) => ms.filter(f).length;

console.log('\n========== 产出核对 ==========');
console.log('meta.fetchedAt :', d.meta.fetchedAt);
console.log('meta.source    :', d.meta.source);
console.log('meta.degraded  :', JSON.stringify(d.meta.degraded));
console.log('counts         :', JSON.stringify(d.meta.counts));
console.log('completeness   :', JSON.stringify(d.meta.completeness));
console.log('\n模型数:', n);
console.log('  benchmarks 非空 :', cnt((m) => has(m, 'benchmarks')), '/', n);
console.log('  groups 非空     :', cnt((m) => has(m, 'groups')), '/', n);
console.log('  domains 非空    :', cnt((m) => has(m, 'domains')), '/', n);
console.log('  releaseDate     :', cnt((m) => m.releaseDate), '/', n);
console.log('  capability.score:', cnt((m) => m.capability.score != null), '/', n);
console.log('  price.input     :', cnt((m) => m.price && m.price.input != null), '/', n);

console.log('\n---------- 逐基准覆盖 ----------');
for (const label of Object.keys(d.meta.benchmarkNotes || {})) {
  console.log(`  ${label}: ${cnt((m) => m.capability.benchmarks[label] != null)}`);
}
console.log('\n---------- 六个雷达组 ----------');
for (const g of d.meta.benchGroups || []) {
  console.log(`  ${g.label}: ${cnt((m) => m.capability.groups[g.label] != null)}`);
}
const axes = (d.meta.benchGroups || []).map((g) => g.label);
for (const k of [6, 5, 4, 3]) {
  console.log(`  ≥${k} 轴可画: ${cnt((m) => axes.filter((a) => m.capability.groups[a] != null).length >= k)}`);
}

console.log('\n---------- 榜首与样例 ----------');
console.log('all_capability 前三:', (d.boards.all_capability || []).slice(0, 3).map((b) => `${b.slug.slice(0, 8)}#${b.rank}=${b.value}`).join(' '));
console.log('all_value 长度:', (d.boards.all_value || []).length);
const withRadar = ms.find((m) => axes.filter((a) => m.capability.groups[a] != null).length >= 5);
if (withRadar) console.log('\n五轴以上样例:', JSON.stringify({
  name: withRadar.displayName, score: withRadar.capability.score,
  groups: withRadar.capability.groups, domains: withRadar.capability.domains,
  releaseDate: withRadar.releaseDate,
}, null, 1));

// 断言
const fail = [];
if (!cnt((m) => has(m, 'benchmarks'))) fail.push('benchmarks 全空');
if (!cnt((m) => has(m, 'groups'))) fail.push('groups 全空');
if (!cnt((m) => has(m, 'domains'))) fail.push('domains 全空');
if (!cnt((m) => m.releaseDate)) fail.push('releaseDate 全空');
if (n < 40) fail.push('模型数 ' + n + ' < 40');
if (fail.length) { console.error('\n✗ 断言失败: ' + fail.join('; ')); process.exit(1); }
console.log('\n✓ 全部断言通过');
