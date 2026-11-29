// Sync AI model rankings from Artificial Analysis.
// Two pages are required: the leaderboard carries vendor attribution, a model
// detail page embeds the full per-model metric set (cost per task, capabilities).
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flightFrom, arraysUnder } from './lib-flight.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// ⚠️ 输出路径支持环境变量覆盖：云函数里只有 /tmp 可写，本机则写进 data/。
//    这样同一个脚本能被「本机 CLI」和「云函数子进程」两处复用，不用维护两份实现。
const OUT = process.env.OUT_JSON || join(ROOT, 'data', 'rankings.json');
const LB_URL = 'https://artificialanalysis.ai/leaderboards/models';

// 🔴 2026-11-17：主源又改版 —— 列表项不再有 `slug`，改成了 UUID 形态的 `id`；
//    同时把原本只在**详情页**才有的指标（price1mInputTokens / intelligenceIndex …）
//    直接并进了列表页数据。
//    ⇒ ① 唯一键统一走 keyOf()；② 列表页已含详情指标时**不再请求详情页**。
//    ⚠️ 判据必须是"字段存在"而不是"slug 存不存在" —— 上一轮就是被"旧 key 还在"骗过（见下面 main 的注释）。
const keyOf = (r) => (r && (r.slug || r.id)) || null;
const SCHEMA_VERSION = 2;

const CN_CREATORS = new Set([
  'alibaba', 'deepseek', 'z ai', 'zhipu', 'kimi', 'moonshot', 'minimax', 'xiaomi',
  'stepfun', 'step', 'tencent', 'hunyuan', 'baidu', 'ernie', 'bytedance seed',
  'bytedance', 'doubao', 'longcat', 'china mobile', 'inclusionai', 'nanbeige',
  'kwai kat', '01.ai', 'sensetime', 'iflytek', 'modelbest', 'skywork', 'petals',
]);

const BENCHMARKS = [
  ['gpqa', 'GPQA Diamond'],
  ['hle', 'HLE'],
  ['lcr', 'LiveCodeBench'],
  ['scicode', 'SciCode'],
  ['mmmuPro', 'MMMU-Pro'],
  ['terminalBench40', 'Terminal-Bench'],
  ['tau2', 'τ²-Bench'],
  ['tauBanking', 'τ-Banking'],
  ['ifbench', 'IFBench'],
  ['critpt', 'CritPT'],
];

const DOMAINS = [
  ['engineering', '工程'],
  ['financeAndAccounting', '金融会计'],
  ['legal', '法律'],
  ['healthcareAndMedical', '医疗健康'],
  ['economics', '经济'],
  ['strategyAndOps', '战略运营'],
];

// The source's domain scores answer "which jobs can it do" and cover only a
// minority of models, so a second radar built from the benchmarks answers the
// developer question ("how strong at coding / agents"). Grouping is ours, not
// AA's, hence it ships as its own labelled metric instead of replacing 能力分.
const BENCH_GROUPS = [
  ['编程', ['LiveCodeBench', 'SciCode']],
  ['数学推理', ['GPQA Diamond', 'HLE']],
  ['Agent 任务', ['Terminal-Bench', 'τ²-Bench', 'τ-Banking']],
  ['指令遵循', ['IFBench']],
  ['多模态', ['MMMU-Pro']],
  ['自我批判', ['CritPT']],
];

// Each label needs a one-line plain-Chinese gloss: the names are acronyms and
// a reader picking a model cannot tell an agent benchmark from a code one.
// Ships in meta so the mini program renders the same explanations.
const BENCHMARK_NOTES = {
  'GPQA Diamond': '研究生水平的理科选择题（物理/化学/生物），由领域专家出题，靠真推理而非记忆答案。',
  HLE: "Humanity's Last Exam：跨学科极限难题集，连人类专家正确率也很低，用来探模型上限。",
  LiveCodeBench: '持续更新的编程竞赛真题，写出可通过测试用例的代码；新题为模型没见过，抗数据污染。',
  SciCode: '科研编程题：把一个科学问题拆成若干子步骤依次实现，前一步出错会连带后续全部失分。',
  'MMMU-Pro': '大学级多模态题集，图文与图表都要读懂，另去掉部分选项防止蒙对。',
  'Terminal-Bench': '在真实终端环境里执行命令完成任务（脚本、调试、系统操作），只看最终结果对不对。',
  'τ²-Bench': '客服/业务场景的 Agent 评测：需按规则多次调用工具，检查结束后业务状态是否正确。',
  'τ-Banking': '银行业务版本：流程与合规规则更严格，考察长链路操作里的规则遵循与容错。',
  IFBench: '指令遵循：输出必须同时满足一批可程序化校验的硬性要求，如格式、长度、必含内容。',
  CritPT: '自我批判：给出一段有缺陷的代码，模型要主动找出问题，衡量"知道自己不知道"的能力。',
};

// 斩杀线页的口径注释。每行一句，页面折叠注释与口径说明弹窗共用同一份文案，
// {fx} / {basis} 由前端按当前汇率与当前价格口径替换。
const KILL_LINE_NOTES = [
  '斩杀线：阶梯状的帕累托前沿，线上的模型不存在「更便宜且能力更强」的对手。',
  '斩杀判定：只要有另一个模型 价格 ≤ 它 且 能力分 ≥ 它，就落进线下方「更贵且更弱」区。',
  '分档视图（默认）：被斩杀的模型按价格归入对数档位，每档只画一个圆点，圆点钉在该档能力最高的模型上；旁边数字＝该档模型数，竖线＝这一档被斩杀模型的能力区间。',
  '逐点视图：把每个被斩杀模型按真实报价与分数单独画出，位置精确，但上百个点在手机上会明显拥挤。',
  '线上模型永远单独画出并把名字标在点上，不参与合并，所以前沿始终看得清。',
  '点集只随范围切换：本页始终用当前范围的整张能力榜全集，搜索词与厂商筛选只影响高亮，不减少点位。',
  '横轴：当前价格口径的每 100 万 token 报价，对数刻度；上行美元，下行按 {fx} 折算的人民币。',
  '当前口径：{basis}。',
  '纵轴：能力分，即 Artificial Analysis 智能指数（多基准加权、每 24 小时重算）。',
  '0 价开源：源站报价为 $0 的托管开源模型钉在轴最左端（逐点视图里画成 ◆），并按 0 价参与判定与分档——对数轴画不下 0。',
  '与性价比榜的分工：性价比是「能力 ÷ 每任务成本」的除法排序，斩杀线只看支配关系，所以最贵的旗舰也能在线上。',
  '每任务成本没有作为横轴：该口径只有部分模型有值，作图会丢掉大半样本；要看划算程度请切上面的性价比榜。',
  '用法：点档位圆点看这一档挤了哪些模型、各自报价（美元＋人民币）与被谁斩杀；点线上金点看该模型的全部价格并进详情页。',
];

const CREATOR_CN = {
  'alibaba': '阿里巴巴 · 通义千问',
  'deepseek': '深度求索',
  'z ai': '智谱',
  'kimi': '月之暗面',
  'minimax': '稀宇科技',
  'xiaomi': '小米',
  'stepfun': '阶跃星辰',
  'tencent': '腾讯',
  'baidu': '百度',
  'bytedance seed': '字节跳动',
  'longcat': '美团',
  'china mobile': '中国移动',
  'inclusionai': '蚂蚁',
  'nanbeige': '智能超参数',
  'kwai kat': '快手',
  'openai': 'OpenAI',
  'anthropic': 'Anthropic',
  'google': 'Google',
  'meta': 'Meta',
};

// Product names on AA are Latin-only, so the Chinese name users actually type
// (混元 for Hy3, 文心 for ERNIE …) has to come from a table, not from the vendor.
const NAME_ALIAS_CN = [
  [/hunyuan|\bhy\d/i, ['混元']],
  [/ernie/i, ['文心', '文心一言']],
  [/qwen/i, ['通义', '通义千问']],
  [/glm/i, ['智谱']],
  [/\bdoubao\b|seed/i, ['豆包']],
  [/minimax/i, ['海螺']],
  [/kimi/i, ['月之暗面']],
  [/deepseek/i, ['深度求索']],
  [/mimo/i, ['小米']],
  [/step\s?\d|^step\b/i, ['阶跃']],
  [/longcat/i, ['猫问']],
  [/telechat|skywork/i, ['天工']],
];

const aliasesOf = (name) => NAME_ALIAS_CN.filter(([re]) => re.test(name)).flatMap(([, a]) => a);

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * 带**超时 + 重试**的 fetch。
 *
 * ⚠️ 为什么必须有：这个脚本要跑在无人值守的定时任务里（本机计划任务 / 云函数 / CI）。
 *    裸 `fetch` 没有超时 ⇒ 一次挂住的连接就能把整轮卡住，而定时任务只会显示"还在跑"，
 *    **既不报错也不发数据** —— 静默挂起比直接报错更难发现。
 *    实测一次整轮只要 ~7 秒（含 600+ 个模型详情页），所以 20 秒超时 + 3 次退避重试
 *    对正常情况毫无影响，只在真出问题时救场。
 */
async function fetchRetry(url, { tries = 3, timeoutMs = 20000, as = 'text' } = {}) {
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (model-rankings sync)' }, signal: ac.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'json' ? res.json() : res.text();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i < tries) await new Promise((r) => setTimeout(r, 800 * i));   // 退避 0.8s / 1.6s
    }
  }
  throw new Error(`${url} 重试 ${tries} 次仍失败：${lastErr && lastErr.message}`);
}

async function getFlight(url) {
  const flight = flightFrom(await fetchRetry(url));
  if (!flight.length) throw new Error(`${url} -> no RSC payload (page layout changed)`);
  return flight;
}

const isCn = (creator = '') => CN_CREATORS.has(creator.trim().toLowerCase());

const FX_SOURCES = [
  { url: 'https://api.frankfurter.app/latest?from=USD&to=CNY', name: 'frankfurter.app (ECB 参考汇率)', pick: (j) => [j?.rates?.CNY, j?.date] },
  { url: 'https://open.er-api.com/v6/latest/USD', name: 'open.er-api.com', pick: (j) => [j?.rates?.CNY, j?.time_last_update_utc ? new Date(j.time_last_update_utc).toISOString().slice(0, 10) : null] },
];
const FX_FALLBACK = 7.1;

async function getFx() {
  for (const src of FX_SOURCES) {
    try {
      const [rate, date] = src.pick(await fetchRetry(src.url, { as: 'json', tries: 2, timeoutMs: 10000 }));
      if (typeof rate === 'number' && rate > 0) {
        return { usdCny: Number(rate.toFixed(4)), rateDate: date ?? null, source: src.name, failed: false };
      }
      throw new Error('响应中缺少 rates.CNY');
    } catch (err) {
      console.warn(`[sync] WARN fx ${src.name}: ${err.message}`);
    }
  }
  // A carried-over recent rate beats the built-in constant, and every consumer
  // (web + mini program) still shows the rate date.
  try {
    const prev = JSON.parse(readFileSync(OUT, 'utf8')).meta?.fx;
    if (prev?.usdCny > 0) {
      console.warn(`[sync] fx 沿用上次的汇率 ${prev.usdCny}（${prev.rateDate ?? '日期未知'}）`);
      return { usdCny: prev.usdCny, rateDate: prev.rateDate ?? null, source: `${prev.source}（沿用，本次抓取失败）`, failed: true };
    }
  } catch { /* 首次运行时没有历史文件 */ }
  return { usdCny: FX_FALLBACK, rateDate: null, source: '内置常量（实时汇率抓取失败）', failed: true };
}

function buildModel(base, extra, fx) {
  const cny = (v) => (v == null ? null : Number((v * fx.usdCny).toFixed(4)));
  const q = (v, d) => (v == null ? null : Number(v.toFixed(d)));
  const score = q(num(extra?.intelligenceIndex ?? base.intelligenceIndex), 2);
  const input = q(num(extra?.price1mInputTokens ?? base.price1mInputTokens), 4);
  const output = q(num(extra?.price1mOutputTokens ?? base.price1mOutputTokens), 4);
  // 🔴 2026-11-17：主源把每任务成本并进列表页，且**形态从对象变成纯数字**：
  //    老版是 { cost: { total } }，新版直接是 0.7806… ⇒ 两种都要认，
  //    只认对象形态会让性价比榜全空（实测 all_value=0）。
  const cptRaw = extra?.intelligenceIndexCostPerTask ?? base.intelligenceIndexCostPerTask;
  const cptVal = cptRaw && typeof cptRaw === 'object' ? cptRaw.cost && cptRaw.cost.total : cptRaw;
  const costPerTask = q(num(cptVal), 5);
  const blended = q(num(extra?.price1mBlended0To3To1)
    ?? (input != null && output != null ? (3 * input + output) / 4 : null), 4);

  const benchmarks = {};
  for (const [key, label] of BENCHMARKS) {
    const v = num(extra?.[key]);
    if (v != null) benchmarks[label] = q(v, 4);
  }
  const domains = {};
  for (const [key, label] of DOMAINS) {
    const v = num(extra?.capabilities?.[key]);
    if (v != null) domains[label] = q(v, 2);
  }
  const groups = {};
  for (const [label, keys] of BENCH_GROUPS) {
    const vals = keys.map((k) => benchmarks[k]).filter((v) => v != null);
    if (vals.length) groups[label] = q(vals.reduce((a, b) => a + b, 0) / vals.length, 4);
  }

  return {
    // ⚠️ 输出字段名保持 slug（客户端与搜索索引都按它取值），值可能是新版 UUID id
    slug: keyOf(base),
    name: base.name,
    displayName: (base.shortName || base.name).replace(/\s*\([^)]*\)\s*$/, '').trim(),
    aliases: aliasesOf(base.shortName || base.name),
    variant: (base.name.match(/\(([^)]+)\)\s*$/) ?? [])[1] ?? null,
    creator: base.modelCreatorName ?? 'Unknown',
    creatorCn: CREATOR_CN[(base.modelCreatorName ?? '').trim().toLowerCase()] ?? null,
    region: isCn(base.modelCreatorName) ? 'cn' : 'overseas',
    logo: base.modelCreatorLogo ?? null,
    color: base.modelCreatorColor ?? null,
    isReasoning: Boolean(base.isReasoning),
    isOpenWeights: Boolean(base.isOpenWeights ?? extra?.isOpenWeights),
    contextWindowTokens: num(base.contextWindowTokens ?? extra?.contextWindowTokens),
    releaseDate: extra?.releaseDate ?? null,
    releaseGroup: extra?.release?.slug ?? extra?.release?.name ?? base.slug,
    speedTokensPerSecond: num(extra?.medianOutputTokensPerSecond ?? extra?.timescaleData?.medianOutputSpeed),
    capability: {
      score,
      isEstimated: Boolean(extra?.intelligenceIndexIsEstimated ?? base.intelligenceIndexIsEstimated),
      benchmarks,
      domains,
      groups,
      omniscience: num(extra?.omniscience),
      hallucinationRate: num(extra?.omniscienceHallucinationRate),
    },
    price: (() => {
      const cacheHit = q(num(extra?.cacheHitPrice ?? base.cacheHitPrice), 4);
      // 🔴 2026-10-14：原来这里还有 `per: 1_000_000`（价格的**分母**，每个模型恒定同一个值）。
      //    摘掉它的依据是**实测**，不是猜：小程序侧 31 个会被打进包的源文件里
      //    对它**零引用**（探针 `scripts/probe-model-fields.cjs` 扫出来的），
      //    纯属爬虫侧的记账字段；而它占了 183 × 约 14 字节 ≈ 2.5 KB（整包 1.5%）。
      //    ⚠️ 客户端不读它 ⇒ 删了不影响任何显示。
      //       将来若有页面要写"每百万 token 单价"，直接把单位写进文案，
      //       **别再把这个常量搬回来**（搬回来就又占一份体积，且仍然没人读）。
      return {
        input, output, cacheHit, blended3To1: blended,
        cny: { input: cny(input), output: cny(output), cacheHit: cny(cacheHit), blended3To1: cny(blended) },
      };
    })(),
    costPerTask,
    costPerTaskCny: cny(costPerTask),
    valueScore: score != null && costPerTask != null && costPerTask > 0 ? score / costPerTask : null,
  };
}

function dedupeByRelease(models, metric) {
  const best = new Map();
  for (const m of models) {
    const key = m.releaseGroup || m.slug;
    const cur = best.get(key);
    if (!cur || (metric(m) ?? -1) > (metric(cur) ?? -1)) best.set(key, m);
  }
  return [...best.values()];
}

function board(models, pick) {
  const ranked = models
    .map((m) => ({ m, v: pick(m) }))
    .filter((x) => x.v != null)
    .sort((a, b) => b.v - a.v);
  // Boards stay a thin index; full model objects live once in `models`.
  return ranked.map((x, i) => ({ slug: x.m.slug, rank: i + 1, value: Number(x.v.toFixed(x.v > 100 ? 0 : 4)) }));
}

const byScore = (m) => m.capability.score;
const byValue = (m) => m.valueScore;

async function main() {
  const lbFlight = await getFlight(LB_URL);
  // 🔴 2026-10-18：主源改版，数组 key 从 `"models":` 变成 **`"initialModels":`**。
  //
  //    病历：这一天线上数据停在 10-17 09:03 再没更新 —— 主源报
  //    `leaderboard: vendor array not found`，而个人版读不到云函数日志，
  //    所以故障一直静默。本机手动跑才暴露。
  //
  //    ⚠️ **坑在于旧 key 没消失**：`"models":` 现在还能命中，但内容是
  //    **只有 3 个字段的精简数组**（slug / name / releaseSlug），
  //    不含 `modelCreatorName` ⇒ 判据找不到就抛错。
  //    如果只把 key 换成 `"initialModels":`，哪天它又变回来/变别的名，还会再挂一次。
  //
  //    ⇒ 两个 key **都试**，靠 `modelCreatorName` 判据挑出真正的那个数组：
  //        · 精简数组没有这个字段，会被过滤掉；
  //        · 顺序上把新的放前面（优先用新结构）。
  //    📌 判据必须是**字段**而不是"数组存不存在" —— 这次就是被"旧 key 还在"骗住的。
  const base = ['"initialModels":', '"models":']
    .flatMap((key) => arraysUnder(lbFlight, key))
    .find((a) => a?.[0] && 'modelCreatorName' in a[0]);
  if (!base) throw new Error('leaderboard: vendor array not found'
    + '（已试 "initialModels": 与 "models":，都没有含 modelCreatorName 的数组）');

  const pick = base.find((r) => keyOf(r) && !r.deprecated) ?? base.find((r) => keyOf(r));
  if (!pick) throw new Error('leaderboard: no usable slug/id for detail page');
  const detailUrl = `https://artificialanalysis.ai/models/${keyOf(pick)}`;

  // 🔴 2026-11-17：列表页已自带详情指标 ⇒ 跳过详情页请求（少一次网络，也不会因它挂掉）
  const inlineDetail = !!base[0] && 'price1mInputTokens' in base[0] && 'intelligenceIndex' in base[0];
  let extras = new Map();
  let degraded = null;
  if (inlineDetail) {
    console.log('[sync] 列表页已含详情指标，跳过详情页');
  } else try {
    const dtFlight = await getFlight(detailUrl);
    const full = arraysUnder(dtFlight, '"models":').find((a) => a?.[0] && 'price1mBlended0To3To1' in a[0]);
    if (!full) throw new Error('metric array not found');
    for (const r of full) {
      const k = keyOf(r);
      if (k && !extras.has(k)) extras.set(k, r);
    }
  } catch (err) {
    degraded = `详情页抓取失败（${err.message}），本轮无每任务成本，性价比榜回退为按单价口径`;
    console.warn('[sync] WARN', degraded);
  }

  const fx = await getFx();

  const scored = base
    .filter((r) => keyOf(r) && r.name)
    // ⚠️ inlineDetail 时 extra 传 r 自身：buildModel 里全是 `extra?.X ?? base.X`，
    //    取到同一份就够了；详情页那份仍是老的"覆盖 base"语义。
    .map((r) => ({ r, extra: inlineDetail ? r : extras.get(keyOf(r)) }))
    .filter(({ extra }) => extra?.deprecated !== true && !extra?.deprecatedTo)
    .map(({ r, extra }) => buildModel(r, extra, fx))
    .filter((m) => m.capability.score != null);

  // A ranking for model selection only makes sense for models you can actually
  // call and pay for; weight-only releases carry no API price.
  const joined = scored.filter((m) => m.price.input != null && m.price.output != null);

  const pools = {
    all: joined,
    domestic: joined.filter((m) => m.region === 'cn'),
    overseas: joined.filter((m) => m.region === 'overseas'),
  };
  // Capability boards: one row per model series, strongest reasoning effort.
  const capability = Object.fromEntries(Object.entries(pools).map(([k, p]) => [k, dedupeByRelease(p, byScore)]));

  // Value boards: take each series' most cost-efficient effort rather than the
  // most expensive one, then gate out series far below the board's frontier —
  // otherwise near-free small models win on a tiny denominator. The gate is
  // relative (half the top score) so it tracks the frontier instead of rotting.
  const gate = Object.fromEntries(Object.entries(capability).map(([k, p]) => [k, Math.max(...p.map(byScore)) / 2]));

  const boards = {};
  for (const k of Object.keys(pools)) {
    const priced = pools[k].filter((m) => m.valueScore != null);
    boards[`${k}_capability`] = board(capability[k], byScore);
    boards[`${k}_value`] = board(dedupeByRelease(priced.filter((m) => m.capability.score >= gate[k]), byValue), byValue);
    boards[`${k}_value_all`] = board(dedupeByRelease(priced, byValue), byValue);
  }

  // 🔴 2026-10-21 改（用户拍板）：**只发"上过榜"的模型**。
  //
  //    原策略是"搜索要覆盖每个可报价的变体"（下面那句注释的原文），于是 173 个模型里有
  //    **45 个从来没进过任何一张榜**。它们不是杂鱼 —— 恰恰是**同一模型的其它推理档位**
  //    （`dedupeByRelease` 每系列只留最强的那一档上榜）：GPT-6 Luna ×3、Claude Haiku 5.5 ×3、
  //    Gemma 4 各尺寸…… 实测这 45 个**全部**有**同名兄弟**在榜上 ⇒
  //    ① 删了不会有任何系列搜不到（同名那条还在）；
  //    ② 反而是去掉了一批"名字一模一样"的重复搜索结果；
  //    ③ 省下约 45 KB（rankings.json 171 KB），随包和每日那份都变小。
  //
  //    ⚠️ 判据用**榜上出现过的 slug**，不是"同名"—— 谁能代表一个系列由 `boards` 说了算，
  //       这里不再发明第二套口径。
  //    ⚠️ `boards` 为空时（源站改版/降级）**不许过滤**，否则会把整份模型表清空。
  const boardSlugs = new Set(Object.values(boards).flat().map((b) => b.slug));
  const keep = boardSlugs.size ? joined.filter((m) => boardSlugs.has(m.slug)) : joined;
  const droppedUnboarded = joined.length - keep.length;
  if (droppedUnboarded > 0) {
    console.log(`[sync] 未上榜模型 ${droppedUnboarded} 个不发（同名兄弟仍在榜，搜索不受影响）`);
  }
  const models = keep.map(({ name, logo, color, releaseGroup, speedTokensPerSecond, ...pub }) => ({
    ...pub,
    capability: {
      score: pub.capability.score,
      benchmarks: pub.capability.benchmarks,
      domains: pub.capability.domains,
      groups: pub.capability.groups,
    },
  }));

  const out = {
    meta: {
      schemaVersion: SCHEMA_VERSION,
      source: 'Artificial Analysis',
      sourceUrls: [LB_URL, detailUrl],
      fetchedAt: new Date().toISOString(),
      fx: { usdCny: fx.usdCny, rateDate: fx.rateDate, source: fx.source },
      benchGroups: BENCH_GROUPS.map(([label, keys]) => ({ label, benchmarks: keys })),
      domainAxes: DOMAINS.map(([, label]) => label),
      benchmarkNotes: BENCHMARK_NOTES,
      methodology: {
        killLineNotes: KILL_LINE_NOTES,
        killLine:
          KILL_LINE_NOTES.join('') + '该口径参考本地项目 llm-price-kill-line 的 computeFrontier 实现，但价格与能力分全部由本站同步脚本独立重算，两个项目不共用报价数据。',
        radar:
          '详情页有两张雷达图，半径都是分数的绝对刻度（0–100），虚线多边形是全样本同轴最高分，因此形状不会被放大。能力雷达图由本站按基准分组：编程＝LiveCodeBench＋SciCode，数学推理＝GPQA Diamond＋HLE，Agent 任务＝Terminal-Bench＋τ²-Bench＋τ-Banking，指令遵循＝IFBench，多模态＝MMMU-Pro，自我批判＝CritPT，组内取所覆盖基准的算术平均，属本站口径、非 Artificial Analysis 官方分。领域能力雷达图直接采用源站的分行业能力域，但只有部分模型有完整 6 个领域数据。',
        capability:
          '能力分直接采用 Artificial Analysis Intelligence Index。该指数由 GPQA、HLE、LiveCodeBench、SciCode、Terminal-Bench、τ²-Bench、MMMU-Pro 等多个基准加权合成，每 24 小时重算。本榜单不自建权重，避免主观加权导致结果无法追溯。',
        value:
          '性价比分 = 能力分 ÷ 完成一次智能指数评测任务的实际美元成本。该成本已按 input/output/reasoning/cache 命中加权，相比直接除以单价，不会低估输出很长的推理模型。该分值是相对指标，换成人民币计价只会整体等比缩放，排名不变。',
        boards:
          '总榜为中外模型同池排名；国内榜按厂商归属筛选（阿里、DeepSeek、智谱、月之暗面、MiniMax、小米、阶跃、腾讯、百度、字节等）；国外榜为其余厂商。三张榜各自独立计算准入线。',
        valueGate:
          '性价比榜默认只纳入能力分不低于该榜最高分 50% 的模型。不加此限定时，近乎免费的小参数模型会因分母极小而霸榜，失去选型参考价值。阈值随前沿自动漂移，不写死分数。',
        admission:
          '上榜前提：模型未被标记废弃，且官方 API 有可查的输入/输出单价。仅放出开源权重、没有服务定价的版本不参与排名。',
        currency:
          '美元为源站原始口径，人民币按同步时抓取的美/中间价折算，仅便于预算感知，实际账单以厂商结算货币与当日汇率为准。',
      },
      valueGate: Object.fromEntries(Object.entries(gate).map(([k, v]) => [k, Number(v.toFixed(2))])),
      counts: {
        scraped: base.length,
        excludedNoPrice: scored.length - joined.length,
        // ⚠️ `variants` = **可报价变体数**（抓取口径，跟发不发无关）。
        //    `models`   = **实际下发的模型数**（发布口径，2026-10-22 起 = 上过榜的那些）。
        //    🔴 这两个数从 2026-10-21 起**不再相等**（那天开始不再下发"从不上榜"的模型）——
        //       云端闸门原来拿 `models.length` 去比 `prev.counts.variants`，
        //       于是 10-22 08:30 那趟直接判"条数变化超过 10%（173 → 126）"把发布拦下了。
        //       ⇒ 抓取是否歪了要看 `scraped`；发布集是否异常缩小要看 `models`，别混用。
        variants: joined.length,
        models: 0,   // 下面立刻补上（要等 `models` 数组过滤完才知道）
        all: capability.all.length,
        domestic: capability.domestic.length,
        overseas: capability.overseas.length,
        withCostPerTask: joined.filter((m) => m.costPerTask != null).length,
      },
      degraded: [degraded, fx.failed ? '实时汇率抓取失败，人民币价格为内置常量估算' : null].filter(Boolean).join('；') || null,
    },
    models,
    boards,
  };
  out.meta.counts.models = models.length;   // 见上面 counts 里那段说明

  mkdirSync(dirname(OUT), { recursive: true });
  const tmp = `${OUT}.tmp`;
  writeFileSync(tmp, JSON.stringify(out, null, 2));
  renameSync(tmp, OUT);
  console.log(`[sync] ok  scraped=${out.meta.counts.scraped} variants=${out.meta.counts.variants} all=${out.meta.counts.all} cn=${out.meta.counts.domestic} overseas=${out.meta.counts.overseas} costPerTask=${out.meta.counts.withCostPerTask}`);
  console.log(`[sync] fx 1USD=${fx.usdCny}CNY (${fx.rateDate ?? 'fallback'}) | gate ` + Object.entries(out.meta.valueGate).map(([k, v]) => `${k}=${v}`).join(' '));
  console.log(`[sync] boards ` + Object.entries(out.boards).map(([k, v]) => `${k}=${v.length}`).join(' '));
  console.log(`[sync] wrote ${OUT}`);
}

main().catch((err) => {
  console.error('[sync] FAILED:', err.message);
  process.exitCode = 1;
});
