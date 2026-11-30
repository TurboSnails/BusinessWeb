// 部署：推送到 main 后由 .github/workflows/worker-deploy.yml 自动发布，不需要在本机执行 wrangler deploy。
import { parseTencentQuoteBody, symbolOf } from './tencent-quote';
import { isTechnicalFresh, type ReviewCandle } from '../../../src/lib/review-technical';
import { readTechnicalSnapshots, refreshTechnicalSnapshot, saveTechnicalSnapshot } from './review-store';
import { isEtfReviewMeta, mergeMeta, type EtfReviewMeta } from '../../../src/lib/etf-review-meta';
import { alertPhaseOf, allSymbols, buildPlanAlert, closeHeader, defaultAlertPlan, effectiveGroups, formatMessage, isPlanWarmTime, planStatuses, RATIO_TR_SYMBOLS, sendTelegram, type AlertChoice, type AlertPhase, type GroupNames, type PlanFq } from './plan-alert';
import { trBarsOf } from './tr-bars';
import type { PlanBar } from '../../../src/lib/plan-trades';

export interface Env { DB: D1Database; GITHUB_DISPATCH_TOKEN?: string; TELEGRAM_BOT_TOKEN?: string; TELEGRAM_CHAT_ID?: string }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' },
});

async function ensureMetaHistory(env: Env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS review_meta_history (
    owner_hash TEXT NOT NULL, record_id TEXT NOT NULL, version TEXT NOT NULL,
    payload TEXT NOT NULL, archived_at INTEGER NOT NULL,
    PRIMARY KEY (owner_hash, record_id, version))`).run();
}

async function archiveMeta(env: Env, owner: string, recordId: string, payload: string, now: number) {
  await ensureMetaHistory(env);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  const version = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare('INSERT INTO review_meta_history (owner_hash, record_id, version, payload, archived_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(owner, recordId, version, payload, now).run();
  await env.DB.prepare(`DELETE FROM review_meta_history WHERE owner_hash = ?1 AND record_id = ?2 AND version NOT IN
    (SELECT version FROM review_meta_history WHERE owner_hash = ?1 AND record_id = ?2 ORDER BY archived_at DESC LIMIT 20)`).bind(owner, recordId).run();
}

async function saveMergedMeta(env: Env, owner: string, incoming: EtfReviewMeta, now: number) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await env.DB.prepare('SELECT payload FROM records WHERE owner_hash = ? AND record_id = ?').bind(owner, incoming.id).first<{ payload: string }>();
    const previous = existing ? JSON.parse(existing.payload) : null;
    const merged = isEtfReviewMeta(previous) ? mergeMeta(previous, incoming) : incoming;
    if (existing) await archiveMeta(env, owner, incoming.id, existing.payload, now);
    // 比较读取时的完整版本；另一设备先写入时重新读取并合并，避免并发覆盖。
    const result = await env.DB.prepare(`INSERT INTO records (owner_hash, record_id, payload, updated_at) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT (owner_hash, record_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
      WHERE records.payload IS ?5`).bind(owner, incoming.id, JSON.stringify(merged), now, existing?.payload ?? null).run();
    if (result.meta.changes) return result;
  }
  throw new Error('复盘数据正在被其他页面更新，请重试同步；本机数据已保留');
}

async function ownerHash(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')?.trim();
  if (!token || token.length < 16) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

const fullSymbolOf = (code: string) => `${symbolOf(code)}${code}`;

/** 已保存记录里出现过的标的代码（去重）。传入 owner 时只取该密钥名下的记录，否则取全部（定时任务用）。 */
export async function trackedCodes(env: Env, owner?: string) {
  const scope = owner ? 'AND r.owner_hash = ?1' : '';
  const sql = `SELECT DISTINCT code FROM (
    SELECT json_extract(r.payload, '$.row.code') AS code FROM records r
      WHERE COALESCE(json_extract(r.payload, '$.deleted'), 0) = 0 ${scope}
    UNION ALL
    SELECT json_extract(w.value, '$.code') AS code FROM records r, json_each(r.payload, '$.watchlist') w
      WHERE json_extract(r.payload, '$.kind') = 'etf-review-meta' ${scope}
  )`;
  const statement = owner ? env.DB.prepare(sql).bind(owner) : env.DB.prepare(sql);
  const { results } = await statement.all<{ code: string | null }>();
  return results.map(row => row.code?.trim() ?? '').filter(code => /^\d{6}$/.test(code));
}

const beijingToday = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
const addDays = (date: string, days: number) => { const day = new Date(`${date}T00:00:00Z`); day.setUTCDate(day.getUTCDate() + days); return day.toISOString().slice(0, 10); };
const compact = (date: string) => date.replaceAll('-', '');

type DailyBar = { open: number; close: number; high: number; low: number; volume: number };

// 免费版 Worker 单次调用最多 50 次 fetch 子请求（D1 查询不计入）。日K 抓取按预算计数，超出时抛出 BUDGET，剩余标的留到下一次触发。
const FETCH_LIMIT = 48;
export class Budget { used = 0; constructor(private limit: number) {} take() { if (++this.used > this.limit) throw new Error('BUDGET'); } }
const premiumFetches = (codeCount: number) => Math.ceil(codeCount / 40);
/** 日K 可用请求数：扣除分钟线、溢价，以及本次调用已用掉的请求（如 CLS）。 */
export const dailyFetchBudget = (codeCount: number, usedFetches = 0) =>
  Math.max(0, FETCH_LIMIT - usedFetches - codeCount - premiumFetches(codeCount));
/** 本次调用可抓分钟线的标的数：扣除溢价和已用掉的请求（如 CLS）。 */
export const minuteFetchBudget = (codeCount: number, usedFetches = 0) =>
  Math.min(codeCount, Math.max(0, FETCH_LIMIT - usedFetches - premiumFetches(codeCount)));
/** 按最久没有成功同步的顺序取前 limit 个，从未成功的最优先；配额不够一次抓完时，所有标的轮流得到更新。 */
export const pickMinuteCodes = (codes: string[], lastSuccess: Map<string, number>, limit: number) =>
  [...codes].sort((a, b) => (lastSuccess.get(a) ?? 0) - (lastSuccess.get(b) ?? 0)).slice(0, limit);
/** CLS 单次可处理的天数：每天 3 次请求，另有 1 次取交易日；为分钟线和溢价留足配额，且始终刷新最近 2 日。 */
export const clsDayLimit = (codeCount: number) =>
  Math.min(8, Math.max(2, Math.floor((FETCH_LIMIT - codeCount - premiumFetches(codeCount) - 1) / 3)));
// 前复权偏移的比较容差：价格最小变动单位是 0.001，小于一半即视为没有变化。
const OFFSET_TOLERANCE = 5e-4;

// 腾讯行情在 Cloudflare 出口可能被限流（HTTP 501）；整段失败后冷却一段时间，期间直接走东方财富，避免白白消耗子请求预算。
let tencentDownUntil = 0;
/** 仅测试用：清除腾讯冷却状态。 */
export const resetTencentCooldown = () => { tencentDownUntil = 0; tencentEndpoints = [...TENCENT_ENDPOINTS]; };
// 腾讯三个入口：某个入口取到数据后排到最前，后面的标的先试它。否则首个入口被拒时每只都要多花一个子请求，
// 择时提醒 35 只左右就会把预算用完，后面的标的全记成取数失败。
const TENCENT_ENDPOINTS = ['https://ifzq.gtimg.cn/appstock/app/fqkline/get', 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/fqkline/get', 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get'];
let tencentEndpoints = [...TENCENT_ENDPOINTS];
const TENCENT_COOLDOWN_MS = 5 * 60_000;
/** 东方财富日 K：secid 市场前缀 1=沪、0=深，fqt 1=前复权、0=未复权，beg/end 为 YYYYMMDD，一次返回整段。 */
export const eastmoneyUrl = (symbol: string, begin: string, end: string, fq: 'qfq' | 'hfq' | '') =>
  `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${symbol.startsWith('sh') ? 1 : 0}.${symbol.slice(2)}&klt=101&fqt=${fq === 'hfq' ? 2 : fq ? 1 : 0}&beg=${compact(begin)}&end=${compact(end)}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56`;
/** klines 每行 "日期,开,收,高,低,量"，与腾讯的行格式一致；丢弃日期格式不对或列数不足的行。 */
export const parseEastmoneyKlines = (klines: unknown): string[][] => Array.isArray(klines)
  ? klines.map(line => String(line).split(',')).filter(parts => parts.length >= 6 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0]))
  : [];

/**
 * 日K（date → 开收高低量）。单次最多 640 根，起始日较早时从 end 向前分页，最多 6 页。
 * fq 为 'qfq' 时取前复权，否则为未复权。接口每行为 [日期, 开, 收, 高, 低, 量]。
 */
export async function dailyBars(symbol: string, begin: string, fq: 'qfq' | 'hfq' | '', budget: Budget): Promise<Map<string, DailyBar>> {
  const bars = new Map<string, DailyBar>();
  let end = beijingToday();
  for (let page = 0; page < 6; page++) {
    let data: { qfqday?: string[][]; hfqday?: string[][]; day?: string[][] } | undefined;
    let full = false; // 备用源按起止日一次返回整段，不需要继续分页。
    const reasons: string[] = [];
    if (Date.now() < tencentDownUntil) reasons.push('腾讯入口近期被拒，暂跳过');
    else for (const endpoint of [...tencentEndpoints]) {
      budget.take();
      try {
        const response = await fetch(`${endpoint}?param=${symbol},day,${begin},${end},640,${fq}`, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) { reasons.push(`${new URL(endpoint).hostname} HTTP ${response.status}`); continue; }
        data = (await response.json<{ data?: Record<string, { qfqday?: string[][]; hfqday?: string[][]; day?: string[][] }> }>()).data?.[symbol];
        if (data) { if (tencentEndpoints[0] !== endpoint) tencentEndpoints = [endpoint, ...tencentEndpoints.filter(item => item !== endpoint)]; break; }
        reasons.push(`${new URL(endpoint).hostname} 无 ${symbol} 数据`);
      } catch (error) { reasons.push(`${new URL(endpoint).hostname} ${error instanceof Error ? error.message : String(error)}`); /* 拦截页、超时或无效 JSON 时切换备用入口。 */ }
    }
    if (!data) {
      // 腾讯全部失败（如 Cloudflare 出口被限流返回 501）时改用东方财富，字段与腾讯一致：[日期, 开, 收, 高, 低, 量]。
      // 东方财富并发时偶尔断连/520，失败后等 1 秒再试一次。
      for (let attempt = 0; attempt < 2 && !data; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, 1000));
        budget.take();
        try {
          const response = await fetch(eastmoneyUrl(symbol, begin, end, fq), { signal: AbortSignal.timeout(15000) });
          if (!response.ok) { reasons.push(`push2his.eastmoney.com HTTP ${response.status}`); continue; }
          const payload = await response.json<{ data?: { klines?: unknown } | null }>();
          if (!payload.data) { reasons.push(`push2his.eastmoney.com 无 ${symbol} 数据`); break; }
          const rows = parseEastmoneyKlines(payload.data.klines);
          data = { qfqday: rows, hfqday: rows, day: rows }; full = true; tencentDownUntil = Date.now() + TENCENT_COOLDOWN_MS;
        } catch (error) { reasons.push(`push2his.eastmoney.com ${error instanceof Error ? error.message : String(error)}`); }
      }
    }
    if (!data) throw new Error(`历史行情入口均不可用（${reasons.join('；') || '无响应'}）`);
    const batch = (fq ? data?.[`${fq}day`] ?? data?.day : data?.day) ?? [];
    if (!batch.length) break;
    for (const row of batch) {
      const [open, close, high, low, volume] = row.slice(1, 6).map(Number);
      if ([open, close, high, low, volume].every(Number.isFinite)) bars.set(row[0], { open, close, high, low, volume });
    }
    if (full || batch[0][0] <= begin || batch.length < 640) break;
    end = addDays(batch[0][0], -1);
  }
  return bars;
}

/** 回填起点：该标的所有已保存记录的最早建仓日，与“四年前 1 月 1 日”取较早者。 */
async function backfillStart(env: Env, code: string) {
  const row = await env.DB.prepare("SELECT MIN(json_extract(payload, '$.row.date')) AS date FROM records WHERE json_extract(payload, '$.row.code') = ?").bind(code).first<{ date: string | null }>();
  const fourYearsAgo = `${Number(beijingToday().slice(0, 4)) - 4}-01-01`;
  return row?.date && /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date < fourYearsAgo ? row.date : fourYearsAgo;
}

/** 分块写入（每条语句的绑定参数有大小限制），json_each 批量 upsert。 */
async function upsertRows(env: Env, sql: string, code: string, rows: unknown[][]) {
  for (let index = 0; index < rows.length; index += 400) await env.DB.prepare(sql).bind(code, JSON.stringify(rows.slice(index, index + 400))).run();
}
const writeDaily = (env: Env, code: string, bars: Map<string, DailyBar>) => upsertRows(env,
  `INSERT INTO daily_bars (code, date, open, close, high, low, volume)
   SELECT ?1, value->>0, value->>1, value->>2, value->>3, value->>4, value->>5 FROM json_each(?2) WHERE true
   ON CONFLICT (code, date) DO UPDATE SET open = excluded.open, close = excluded.close, high = excluded.high, low = excluded.low, volume = excluded.volume
   WHERE daily_bars.open IS NOT excluded.open OR daily_bars.close IS NOT excluded.close OR daily_bars.high IS NOT excluded.high OR daily_bars.low IS NOT excluded.low OR daily_bars.volume IS NOT excluded.volume`,
  code, [...bars].map(([date, bar]) => [compact(date), bar.open, bar.close, bar.high, bar.low, bar.volume]));
const writeOffsets = (env: Env, code: string, offsets: Map<string, number>) => upsertRows(env,
  `INSERT INTO daily_offsets (code, date, offset) SELECT ?1, value->>0, value->>1 FROM json_each(?2) WHERE true
   ON CONFLICT (code, date) DO UPDATE SET offset = excluded.offset WHERE daily_offsets.offset IS NOT excluded.offset`, code, [...offsets]);

/** 偏移 = 未复权收盘价 − 前复权收盘价（日期键为 YYYYMMDD，保留 6 位小数）。 */
const offsetsOf = (raw: Map<string, { close: number }>, adjusted: Map<string, { close: number }>) => {
  const latestAdjusted = [...adjusted.keys()].sort().at(-1);
  // 腾讯前复权序列有时晚于原始日K一根；最新尚未进入复权序列的K线以当期原价为基准，偏移为0。
  // 只补序列末端，不把中间缺口误当作零偏移；下一轮复权数据到齐后会覆盖重算。
  return new Map([...raw].filter(([date]) => adjusted.has(date) || (latestAdjusted && date > latestAdjusted)).map(([date, bar]) =>
    [compact(date), adjusted.has(date) ? Math.round((bar.close - adjusted.get(date)!.close) * 1e6) / 1e6 : 0]));
};

/** 该标的是否需要（重新）回填：从未回填过，或已保存记录里出现了比已回填起点更早的建仓日。 */
async function needsBackfill(env: Env, code: string) {
  const meta = await env.DB.prepare('SELECT backfilled_from AS date FROM daily_meta WHERE code = ?').bind(code).first<{ date: string }>();
  return !meta || (await backfillStart(env, code)) < meta.date;
}

/**
 * 同步某标的的日K 与前复权偏移：
 * - 需要回填时：从回填起点整段下载未复权与前复权日K，写入全部日K 与偏移；
 * - 否则只取最近 30 天，覆盖写入未复权日K；若这 30 天重新算出的偏移与库中不一致（除权除息），
 *   则整段重新下载前复权日K、用库里已有的未复权收盘价重算全部偏移（未复权日K 历史不变，无需重下）。
 */
async function syncDaily(env: Env, code: string, budget: Budget) {
  const symbol = fullSymbolOf(code);
  if (await needsBackfill(env, code)) {
    const start = await backfillStart(env, code);
    const [raw, adjusted] = [await dailyBars(symbol, start, '', budget), await dailyBars(symbol, start, 'qfq', budget)];
    if (!raw.size || !adjusted.size) throw new Error('日线或前复权数据为空');
    await writeDaily(env, code, raw);
    await writeOffsets(env, code, offsetsOf(raw, adjusted));
    await env.DB.prepare('INSERT OR REPLACE INTO daily_meta (code, backfilled_from) VALUES (?, ?)').bind(code, start).run();
    return;
  }
  const begin = addDays(beijingToday(), -30);
  const [raw, adjusted] = [await dailyBars(symbol, begin, '', budget), await dailyBars(symbol, begin, 'qfq', budget)];
  if (!raw.size || !adjusted.size) throw new Error('日线或前复权数据为空');
  await writeDaily(env, code, raw);
  const recent = offsetsOf(raw, adjusted);
  const { results: stored } = await env.DB.prepare('SELECT date, offset FROM daily_offsets WHERE code = ? AND date >= ?').bind(code, compact(begin)).all<{ date: string; offset: number }>();
  const storedByDate = new Map(stored.map(row => [row.date, row.offset]));
  const changed = [...recent].some(([date, offset]) => storedByDate.has(date) && Math.abs(storedByDate.get(date)! - offset) > OFFSET_TOLERANCE);
  if (!changed) { await writeOffsets(env, code, recent); return; }
  // 发生除权除息：整段重算偏移。
  const meta = await env.DB.prepare('SELECT backfilled_from AS date FROM daily_meta WHERE code = ?').bind(code).first<{ date: string }>();
  const fullAdjusted = await dailyBars(symbol, meta!.date, 'qfq', budget);
  const { results: rawRows } = await env.DB.prepare('SELECT date, close FROM daily_bars WHERE code = ?').bind(code).all<{ date: string; close: number }>();
  const rawByDate = new Map(rawRows.map(row => [`${row.date.slice(0, 4)}-${row.date.slice(4, 6)}-${row.date.slice(6, 8)}`, { close: row.close }]));
  await writeOffsets(env, code, offsetsOf(rawByDate, fullAdjusted));
}

async function storedReviewCandles(env: Env, code: string): Promise<ReviewCandle[]> {
  const begin = `${Number(beijingToday().slice(0, 4)) - 4}0101`;
  const { results } = await env.DB.prepare(`SELECT
    substr(b.date, 1, 4) || '-' || substr(b.date, 5, 2) || '-' || substr(b.date, 7, 2) AS date,
    b.open - o.offset AS open, b.close - o.offset AS close, b.high - o.offset AS high, b.low - o.offset AS low
    FROM daily_bars b JOIN daily_offsets o ON o.code = b.code AND o.date = b.date
    WHERE b.code = ? AND b.date >= ? ORDER BY b.date`).bind(code, begin).all<ReviewCandle>();
  return results;
}

async function refreshReviewCode(env: Env, code: string, budget = new Budget(FETCH_LIMIT)) {
  return refreshTechnicalSnapshot(env.DB, code, async () => {
    await syncDaily(env, code, budget);
    return storedReviewCandles(env, code);
  });
}

const DAILY_ANALYSIS_DISPATCH = 'https://api.github.com/repos/danielmoorelumestory/BusinessWeb/actions/workflows/daily-analysis-snapshot.yml/dispatches';

/** GitHub 的定时任务可能延迟数小时，由盘中 15 分钟任务在北京时间 15:45（UTC 07:45）这一轮准点触发。 */
export const shouldTriggerDailyAnalysis = (scheduledTime: number) => {
  const time = new Date(scheduledTime);
  return time.getUTCHours() === 7 && time.getUTCMinutes() === 45;
};

/** 需要 GITHUB_DISPATCH_TOKEN（仅含本仓库 Actions 写权限）；未配置时跳过，失败不影响指标更新。 */
export async function triggerDailyAnalysis(env: Env) {
  if (!env.GITHUB_DISPATCH_TOKEN) return;
  try {
    const response = await fetch(DAILY_ANALYSIS_DISPATCH, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'user-agent': 'grid-trading-sync-worker',
        'x-github-api-version': '2022-11-28',
      },
      body: JSON.stringify({ ref: 'main' }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) console.error('每日分析触发失败', response.status, await response.text());
  } catch (error) {
    console.error('每日分析触发异常', error);
  }
}

/**
 * 择时提醒用的日线：约 900 个自然日（腾讯单页 640 根内），足够 MACD/KDJ 收敛与持仓状态同步。
 * fq = 'tr'（择时比值里的 ETF）：取不复权与前复权两份，按分红比例复权合成（【本站改动，L-095 第 8.4 节】原为 hfq 后复权，见 tr-bars.ts）。
 */
export const planBars = (budget: Budget) => async (symbol: string, fq: PlanFq = 'qfq'): Promise<PlanBar[]> => {
  const begin = addDays(beijingToday(), -900);
  if (fq === 'tr') return trBarsOf(await dailyBars(symbol, begin, '', budget), await dailyBars(symbol, begin, 'qfq', budget));
  const bars = await dailyBars(symbol, begin, fq, budget);
  return [...bars].map(([date, bar]) => ({ date, open: bar.open, high: bar.high, low: bar.low, close: bar.close })).sort((a, b) => a.date.localeCompare(b.date));
};

/**
 * 择时提醒的历史日线缓存：每个行情代码 + 复权方式一行，只存今天以前的K线（今天这根由实时报价补）。
 * 35 只左右的标的每只取一次日线就贴着单次调用的子请求上限，接口偶尔被拒、重试几次后面的就全取不到；
 * 改成 14:00–14:30 分三轮预取进缓存，14:45 / 15:15 与「重新获取」直接读缓存，只取缺的。
 */
const PLAN_BARS_TABLE = 'CREATE TABLE IF NOT EXISTS plan_bars (symbol TEXT NOT NULL, fq TEXT NOT NULL, fetched TEXT NOT NULL, bars TEXT NOT NULL, PRIMARY KEY (symbol, fq))';
async function readPlanBarsCache(env: Env, today: string): Promise<Map<string, PlanBar[]>> {
  await env.DB.prepare(PLAN_BARS_TABLE).run();
  const { results } = await env.DB.prepare('SELECT symbol, fq, bars FROM plan_bars WHERE fetched = ?').bind(today).all<{ symbol: string; fq: string; bars: string }>();
  return new Map(results.map(row => [`${row.symbol}:${row.fq}`, JSON.parse(row.bars) as PlanBar[]]));
}
async function writePlanBars(env: Env, symbol: string, fq: string, today: string, bars: PlanBar[]) {
  await env.DB.prepare(`INSERT INTO plan_bars (symbol, fq, fetched, bars) VALUES (?, ?, ?, ?)
    ON CONFLICT (symbol, fq) DO UPDATE SET fetched = excluded.fetched, bars = excluded.bars`).bind(symbol, fq, today, JSON.stringify(bars.filter(bar => bar.date < today))).run();
}
/** 先读今天取过的缓存（只到昨天），缺的现取并写回；fresh 时现取（要今天的K线）。 */
async function cachedPlanBars(env: Env, budget: Budget) {
  const today = beijingToday(), cache = await readPlanBarsCache(env, today), load = planBars(budget);
  // 缓存键带复权方式：改成 tr 后不会读到部署前写入的 hfq 行
  return async (symbol: string, fq: PlanFq = 'qfq', options: { fresh?: boolean } = {}) => {
    const hit = cache.get(`${symbol}:${fq}`);
    if (hit?.length && !options.fresh) return hit;
    const bars = await load(symbol, fq);
    try { await writePlanBars(env, symbol, fq, today, bars); } catch (error) { console.error('择时日线缓存写入失败', symbol, error); }
    return bars;
  };
}
/** 预取：按当前提醒方案涉及的行情代码，把今天还没缓存的取进来；预算用完就停，下一轮接着取。 */
export async function warmPlanBars(env: Env) {
  const today = beijingToday(), cache = await readPlanBarsCache(env, today), budget = new Budget(FETCH_LIMIT - 4);
  const symbols = allSymbols(effectiveGroups(await readAlertChoices(env)));
  let fetched = 0, failed = 0;
  for (const symbol of symbols) {
    const fq: PlanFq = RATIO_TR_SYMBOLS.has(symbol) ? 'tr' : 'qfq';
    if (cache.get(`${symbol}:${fq}`)?.length) continue;
    try { await writePlanBars(env, symbol, fq, today, await planBars(budget)(symbol, fq)); fetched++; } catch (error) {
      failed++; console.error('择时日线预取失败', symbol, error);
      if (error instanceof Error && error.message === 'BUDGET') break;
    }
  }
  console.log('择时日线预取', { total: symbols.length, cached: symbols.length - fetched - failed, fetched, failed });
}

/** 详情页手动选的 Telegram 提醒方案（全局一份，每个标的一行）。 */
async function readAlertChoices(env: Env): Promise<AlertChoice[]> {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS plan_alert_choice (code TEXT PRIMARY KEY, name TEXT NOT NULL, plan TEXT NOT NULL, updated_at INTEGER NOT NULL)').run();
  const { results } = await env.DB.prepare('SELECT code, name, plan FROM plan_alert_choice').all<AlertChoice>();
  return results.filter(choice => ['cyb', 'hs', 'macd', 'none'].includes(choice.plan));
}

/** 复盘页（已上传云端）清单分组的当前名称：取最近更新的一份复盘数据；读不到时用默认名。 */
async function readGroupNames(env: Env): Promise<GroupNames> {
  try {
    const row = await env.DB.prepare(`SELECT payload FROM records WHERE json_extract(payload, '$.kind') = 'etf-review-meta' ORDER BY updated_at DESC LIMIT 1`).first<{ payload: string }>();
    const meta = row ? JSON.parse(row.payload) as Partial<EtfReviewMeta> : undefined;
    return Object.fromEntries((meta?.groups ?? []).filter(group => group?.id?.startsWith('g-catalog-') && group.name?.trim()).map(group => [group.id, group.name.trim()]));
  } catch (error) {
    console.error('择时提醒：读取分组名失败', error);
    return {};
  }
}

/** 复盘页「择时持仓」列：保存最近一次择时提醒算出的各标的状态（只留一份）。 */
const PLAN_STATUS_TABLE = 'CREATE TABLE IF NOT EXISTS plan_status (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)';
async function savePlanStatus(env: Env, date: string, phase: AlertPhase, results: Parameters<typeof planStatuses>[0]) {
  try {
    await env.DB.prepare(PLAN_STATUS_TABLE).run();
    const payload = JSON.stringify({ date, phase, updatedAt: Date.now(), statuses: planStatuses(results) });
    await env.DB.prepare(`INSERT INTO plan_status (id, payload, updated_at) VALUES ('latest', ?, ?)
      ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`).bind(payload, Date.now()).run();
  } catch (error) { console.error('择时持仓：保存失败', error); }
}

/** 择时买卖提醒：14:45、15:15 每个交易日都发；15:15 信号与 14:45 不同时注明。同一交易日同一时段只发一次。 */
export async function runPlanAlert(env: Env, phase: AlertPhase) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) { console.log('择时提醒：未配置 TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID，跳过'); return; }
  const today = beijingToday();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS plan_alert_log (date TEXT NOT NULL, phase TEXT NOT NULL, sent_at INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (date, phase))').run();
  if (await env.DB.prepare('SELECT 1 AS hit FROM plan_alert_log WHERE date = ? AND phase = ?').bind(today, phase).first()) return;
  const alert = await buildPlanAlert({ today, loadBars: await cachedPlanBars(env, new Budget(FETCH_LIMIT - 4)), choices: await readAlertChoices(env), groupNames: await readGroupNames(env) }, phase);
  if (!alert.tradingDay) { console.log('择时提醒：非交易日，跳过', today); return; }
  await savePlanStatus(env, today, phase, alert.results);
  console.log('择时提醒', phase, JSON.stringify(alert.results.map(result => ({ group: result.group.title, alerts: result.alerts, failed: result.failed }))));
  let text = alert.text;
  if (phase === 'close') {
    // text 列存 {keys, text}；旧格式（纯文本）按「14:45 已发、信号未知」处理，视为不同
    const pre = await env.DB.prepare("SELECT text FROM plan_alert_log WHERE date = ? AND phase = 'pre'").bind(today).first<{ text: string }>();
    let preKeys: string | undefined;
    if (pre) { try { preKeys = String(JSON.parse(pre.text).keys ?? ''); } catch { preKeys = '?'; } }
    const header = closeHeader(alert.keys, preKeys);
    text = formatMessage(alert.results, phase, today, header);
  }
  await sendTelegram(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID, text);
  await env.DB.prepare('INSERT OR IGNORE INTO plan_alert_log (date, phase, sent_at, text) VALUES (?, ?, ?, ?)').bind(today, phase, Date.now(), JSON.stringify({ keys: alert.keys, text })).run();
}

async function syncReviewTechnical(env: Env) {
  const codes = await trackedCodes(env);
  const saved = await readTechnicalSnapshots(env.DB, codes);
  const pending = codes.filter(code => !isTechnicalFresh(saved[code])).sort((a, b) => (saved[a]?.updatedAt ?? 0) - (saved[b]?.updatedAt ?? 0));
  const budget = new Budget(FETCH_LIMIT);
  for (const code of pending) {
    try { await refreshReviewCode(env, code, budget); } catch (error) {
      if (error instanceof Error && error.message === 'BUDGET') break;
      console.error('复盘指标更新失败', code, error);
    }
  }
}

/**
 * 抓取并保存某个标的的 1 分钟线。接口一次最多返回最近 640 根（约 2.7 个交易日），所以每个交易日多次抓取、窗口互相重叠，
 * 单次失败会被后一次补上。用一条 INSERT ... json_each ... ON CONFLICT DO UPDATE 批量写入：同一分钟后抓到的值覆盖先前的值
 * （盘中抓到的最后一根可能还没走完），不会产生重复行；只有值真的变了才写入（D1 免费版每天最多写 10 万行，重复写同样的值也算）。
 */
async function syncMinuteBars(env: Env, code: string) {
  const symbol = fullSymbolOf(code);
  const response = await fetch(`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},m1,,640`);
  if (!response.ok) throw new Error(`${code} 行情接口返回 ${response.status}`);
  const payload = await response.json<{ data?: Record<string, { m1?: unknown[][] }> }>();
  const bars = (payload.data?.[symbol]?.m1 ?? []).map(bar => [String(bar[0]), Number(bar[1]), Number(bar[2]), Number(bar[3]), Number(bar[4]), Number(bar[5])])
    .filter(bar => /^\d{12}$/.test(bar[0] as string) && bar.slice(1).every(value => Number.isFinite(value)));
  if (!bars.length) return { fetched: 0, firstTs: null, lastTs: null };
  await env.DB.prepare(
    `INSERT INTO minute_bars (code, ts, open, close, high, low, volume)
     SELECT ?1, value->>0, value->>1, value->>2, value->>3, value->>4, value->>5 FROM json_each(?2) WHERE true
     ON CONFLICT (code, ts) DO UPDATE SET open = excluded.open, close = excluded.close, high = excluded.high, low = excluded.low, volume = excluded.volume
     WHERE minute_bars.open IS NOT excluded.open OR minute_bars.close IS NOT excluded.close OR minute_bars.high IS NOT excluded.high OR minute_bars.low IS NOT excluded.low OR minute_bars.volume IS NOT excluded.volume`,
  ).bind(code, JSON.stringify(bars)).run();
  return { fetched: bars.length, firstTs: bars[0][0] as string, lastTs: bars.at(-1)![0] as string };
}

/**
 * 一次完整的抓取流程（定时任务与手动补抓共用），分两步：
 * 1. 按配额轮流抓分钟线（最久没同步的优先），为每个抓取的标的写一条 sync_log（单个失败只记日志，不影响其余标的）；
 * 2. 逐个标的同步日K 与前复权偏移。日K 阶段失败不算抓取失败（分钟线已入库），只把原因追加到该标的日志的 error 里；
 *    子请求预算用完时（首次回填多个标的）停止，剩余标的留到下一次触发，分钟线优先保证。
 */
export async function ensureEtfPremiumsTable(env: Env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS etf_premiums (
      code TEXT NOT NULL,
      date TEXT NOT NULL,
      premium_rate REAL NOT NULL,
      reference_nav REAL,
      price REAL,
      fetched_at INTEGER NOT NULL,
      PRIMARY KEY (code, date)
    ) WITHOUT ROWID`,
  ).run();
}

export async function syncPremiums(env: Env, codes: string[]): Promise<{ ok: number; skipped: number; failed: number }> {
  await ensureEtfPremiumsTable(env);
  const unique = [...new Set(codes.filter(code => /^\d{6}$/.test(code)))];
  let ok = 0;
  let failed = 0;
  const fetchedAt = Date.now();
  for (let index = 0; index < unique.length; index += 40) {
    const batch = unique.slice(index, index + 40);
    try {
      const response = await fetch(`https://qt.gtimg.cn/q=${batch.map(code => symbolOf(code) + code).join(',')}`);
      if (!response.ok) {
        failed += batch.length;
        continue;
      }
      const rows = parseTencentQuoteBody(await response.arrayBuffer());
      for (const row of rows) {
        await env.DB.prepare(
          `INSERT INTO etf_premiums (code, date, premium_rate, reference_nav, price, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (code, date) DO UPDATE SET
             premium_rate = excluded.premium_rate,
             reference_nav = excluded.reference_nav,
             price = excluded.price,
             fetched_at = excluded.fetched_at`,
        ).bind(row.code, row.date, row.premiumRate, row.referenceNav ?? null, row.price, fetchedAt).run();
        ok++;
      }
    } catch (error) {
      failed += batch.length;
      console.error('溢价抓取失败', error);
    }
  }
  return { ok, skipped: unique.length - ok, failed };
}

export async function runSync(env: Env, trigger: 'cron' | 'manual', codes: string[], usedFetches = 0) {
  const runAt = Date.now(), summary = { ok: 0, failed: 0 };
  // 溢价只有当天能取到，错过无法回填，而且每 40 个标的只需 1 次请求，所以排在最前，避免被分钟线和日K耗尽 fetch 配额。
  try {
    const premium = await syncPremiums(env, codes);
    console.log('ETF 溢价同步', premium);
  } catch (error) {
    console.error('ETF 溢价同步异常', error);
  }
  const { results: synced } = await env.DB.prepare('SELECT code, MAX(run_at) AS last FROM sync_log WHERE ok = 1 GROUP BY code').all<{ code: string; last: number }>();
  const lastSuccess = new Map(synced.map(row => [row.code, row.last]));
  const minuteCodes = pickMinuteCodes(codes, lastSuccess, minuteFetchBudget(codes.length, usedFetches));
  for (const code of minuteCodes) {
    let result = { fetched: 0, firstTs: null as string | null, lastTs: null as string | null }, ok = 1, error: string | null = null;
    try {
      result = await syncMinuteBars(env, code);
    } catch (fetchError) {
      ok = 0; error = fetchError instanceof Error ? fetchError.message : String(fetchError);
      console.error('分钟线抓取失败', code, fetchError);
    }
    summary[ok ? 'ok' : 'failed']++;
    try {
      await env.DB.prepare('INSERT INTO sync_log (run_at, trigger, code, ok, fetched, first_ts, last_ts, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(runAt, trigger, code, ok, result.fetched, result.firstTs, result.lastTs, error).run();
    } catch (logError) { console.error('写入 sync_log 失败', code, logError); }
  }
  // 分钟线阶段每个标的已用掉 1 次 fetch，日K 预算要扣除；按“日K 最近更新最久远”的顺序处理，保证预算有限时每个标的轮流得到更新。
  const budget = new Budget(dailyFetchBudget(codes.length, usedFetches));
  const { results: latest } = await env.DB.prepare('SELECT code, MAX(date) AS date FROM daily_bars GROUP BY code').all<{ code: string; date: string }>();
  const latestByCode = new Map(latest.map(row => [row.code, row.date]));
  const ordered = [...codes].sort((a, b) => (latestByCode.get(a) ?? '').localeCompare(latestByCode.get(b) ?? ''));
  const note = (code: string, text: string) => env.DB.prepare("UPDATE sync_log SET error = CASE WHEN error IS NULL THEN ?1 ELSE error || '；' || ?1 END WHERE run_at = ?2 AND code = ?3 AND trigger = ?4")
    .bind(text, runAt, code, trigger).run().catch(() => undefined);
  for (const [index, code] of ordered.entries()) {
    try {
      await syncDaily(env, code, budget);
      await saveTechnicalSnapshot(env.DB, code, await storedReviewCandles(env, code));
    } catch (dailyError) {
      const message = dailyError instanceof Error ? dailyError.message : String(dailyError);
      if (message === 'BUDGET') { await note(code, '日K 同步因请求预算用尽，留待下次触发'); for (const rest of ordered.slice(index + 1)) await note(rest, '日K 同步留待下次触发'); break; }
      console.error('日K 同步失败', code, dailyError);
      await note(code, `日K 同步失败：${message}`);
    }
  }
  return { runAt, trigger, codes: codes.length, minuteCodes: minuteCodes.length, ...summary };
}

const FULL_DAY_BARS = 241; // 9:30—11:30、13:00—15:00，含 9:30 与 15:00 两端各一根
const STALE_AFTER_MS = 4 * 24 * 3600_000; // 连续超过 4 天没有成功抓取，认为定时任务异常（周末加休市不会误报：休市期间抓取仍然成功）

/**
 * 分钟线健康状态：GET /minute/status?code=510300。
 * - gaps：最近 30 天内、已收盘的交易日（以日K 偏移表为准）里分钟线不足 241 根的日期。最早一天的分钟线从抓取窗口中途开始，天然不完整，不判为缺口；
 *   当天 15:10 前尚未收盘也不判。停牌日也会出现在这里，由前端提示“可能为停牌”。
 * - lastSuccessAt / lastFailure：来自 sync_log；stale：超过 4 天没有成功抓取。
 */
async function readMinuteStatus(env: Env, url: URL) {
  const code = url.searchParams.get('code') ?? '';
  if (!/^\d{6}$/.test(code)) return json({ error: '请提供 6 位标的代码 code。' }, 400);
  const now = new Date(Date.now() + 8 * 3600_000), today = now.toISOString().slice(0, 10).replaceAll('-', '');
  const closed = now.getUTCHours() * 60 + now.getUTCMinutes() >= 15 * 60 + 10;
  const lastDay = closed ? today : new Date(now.getTime() - 24 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '');
  const since = new Date(now.getTime() - 30 * 24 * 3600_000).toISOString().slice(0, 10).replaceAll('-', '');
  const earliest = await env.DB.prepare('SELECT MIN(substr(ts, 1, 8)) AS day FROM minute_bars WHERE code = ?').bind(code).first<{ day: string | null }>();
  const { results: gaps } = earliest?.day ? await env.DB.prepare(
    `SELECT o.date AS date, COALESCE(c.n, 0) AS bars, ?5 - COALESCE(c.n, 0) AS missing
     FROM daily_offsets o LEFT JOIN (SELECT substr(ts, 1, 8) AS d, COUNT(*) AS n FROM minute_bars WHERE code = ?1 GROUP BY d) c ON c.d = o.date
     WHERE o.code = ?1 AND o.date >= ?2 AND o.date > ?3 AND o.date <= ?4 AND COALESCE(c.n, 0) < ?5 ORDER BY o.date`,
  ).bind(code, since, earliest.day, lastDay, FULL_DAY_BARS).all<{ date: string; bars: number; missing: number }>() : { results: [] };
  const success = await env.DB.prepare('SELECT MAX(run_at) AS at FROM sync_log WHERE code = ? AND ok = 1').bind(code).first<{ at: number | null }>();
  const failure = await env.DB.prepare('SELECT run_at AS at, error FROM sync_log WHERE code = ? AND ok = 0 ORDER BY run_at DESC LIMIT 1').bind(code).first<{ at: number; error: string | null }>();
  const lastSuccessAt = success?.at ?? null;
  return json({ code, lastSuccessAt, lastFailure: failure ?? null, stale: lastSuccessAt !== null && Date.now() - lastSuccessAt > STALE_AFTER_MS, gaps });
}

/** 读取分钟线：GET /minute?code=510300&from=20260929&to=20261002&adjust=qfq（from/to 为 YYYYMMDD，含两端，可省略）。 */
async function readMinuteBars(env: Env, url: URL) {
  const code = url.searchParams.get('code') ?? '';
  if (!/^\d{6}$/.test(code)) return json({ error: '请提供 6 位标的代码 code。' }, 400);
  const from = (url.searchParams.get('from') ?? '00000000').replace(/\D/g, '').padEnd(12, '0'), to = (url.searchParams.get('to') ?? '99999999').replace(/\D/g, '').padEnd(12, '9');
  // adjust=qfq（默认）返回前复权价：未复权价 − 当日偏移；adjust=none 返回未复权原值。没有偏移记录的日期按未复权返回。
  const adjusted = url.searchParams.get('adjust') !== 'none';
  const { results } = await env.DB.prepare(
    adjusted
      ? `SELECT m.ts, m.open - COALESCE(o.offset, 0) AS open, m.close - COALESCE(o.offset, 0) AS close, m.high - COALESCE(o.offset, 0) AS high, m.low - COALESCE(o.offset, 0) AS low, m.volume
         FROM minute_bars m LEFT JOIN daily_offsets o ON o.code = m.code AND o.date = substr(m.ts, 1, 8)
         WHERE m.code = ? AND m.ts >= ? AND m.ts <= ? ORDER BY m.ts`
      : 'SELECT ts, open, close, high, low, volume FROM minute_bars WHERE code = ? AND ts >= ? AND ts <= ? ORDER BY ts',
  ).bind(code, from, to).all();
  return json({ code, adjust: adjusted ? 'qfq' : 'none', count: results.length, bars: results });
}

/**
 * 读取日K：GET /daily?code=510300&from=2025-01-02&to=2026-10-03&adjust=qfq（from/to 可用 YYYY-MM-DD 或 YYYYMMDD，可省略）。
 * adjust=qfq（默认）返回前复权价（未复权价 − 当日偏移，没有偏移的日期按未复权返回），adjust=none 返回原值。
 * 若该代码属于请求密钥名下已保存的记录、且云端还没回填（或出现了更早的建仓日），先按需回填再返回；其他代码绝不触发写入。
 * coveredFrom 是已回填到的起点，前端据此判断“最早一根日K 晚于起点”是标的上市较晚、还是数据不全。
 */
async function readDailyBars(env: Env, owner: string, url: URL) {
  const code = url.searchParams.get('code') ?? '';
  if (!/^\d{6}$/.test(code)) return json({ error: '请提供 6 位标的代码 code。' }, 400);
  const from = (url.searchParams.get('from') ?? '').replace(/\D/g, '') || '00000000', to = (url.searchParams.get('to') ?? '').replace(/\D/g, '') || '99999999';
  const adjusted = url.searchParams.get('adjust') !== 'none';
  if ((await trackedCodes(env, owner)).includes(code) && await needsBackfill(env, code)) {
    try { await syncDaily(env, code, new Budget(FETCH_LIMIT - 4)); } catch (error) { console.error('按需回填失败', code, error); }
  }
  const dateText = "substr(b.date, 1, 4) || '-' || substr(b.date, 5, 2) || '-' || substr(b.date, 7, 2)";
  const { results } = await env.DB.prepare(adjusted
    ? `SELECT ${dateText} AS date, b.open - COALESCE(o.offset, 0) AS open, b.close - COALESCE(o.offset, 0) AS close, b.high - COALESCE(o.offset, 0) AS high, b.low - COALESCE(o.offset, 0) AS low, b.volume
       FROM daily_bars b LEFT JOIN daily_offsets o ON o.code = b.code AND o.date = b.date WHERE b.code = ? AND b.date >= ? AND b.date <= ? ORDER BY b.date`
    : `SELECT ${dateText} AS date, b.open, b.close, b.high, b.low, b.volume FROM daily_bars b WHERE b.code = ? AND b.date >= ? AND b.date <= ? ORDER BY b.date`,
  ).bind(code, from, to).all();
  const meta = await env.DB.prepare('SELECT backfilled_from AS date FROM daily_meta WHERE code = ?').bind(code).first<{ date: string }>();
  return json({ code, adjust: adjusted ? 'qfq' : 'none', coveredFrom: meta?.date ?? null, count: results.length, bars: results });
}

export async function readPremiums(env: Env, url: URL) {
  await ensureEtfPremiumsTable(env);
  const codes = [...new Set(
    (url.searchParams.get('codes') ?? '').split(',').map(code => code.trim()).filter(code => /^\d{6}$/.test(code)),
  )].slice(0, 50);
  if (!codes.length) return json({ premiums: [] });
  const from = (url.searchParams.get('from') ?? '').replace(/\D/g, '') || '00000000';
  const to = (url.searchParams.get('to') ?? '').replace(/\D/g, '') || '99999999';
  const dateText = "substr(date, 1, 4) || '-' || substr(date, 5, 2) || '-' || substr(date, 7, 2)";
  const { results } = await env.DB.prepare(
    `SELECT code, ${dateText} AS date, premium_rate AS premiumRate, reference_nav AS referenceNav, price
     FROM etf_premiums WHERE code IN (${codes.map(() => '?').join(',')})
       AND date >= ? AND date <= ? ORDER BY code, date`,
  ).bind(...codes, from, to).all();
  return json({ premiums: results });
}

/**
 * 近四年前复权最高/最低价：GET /daily/extremes?codes=601318,159901（一次最多 50 个）。
 * 窗口为“今年及前四个自然年”（今年 2026 年则从 2022-01-01 起），前复权价 = 价格 − 当日偏移，最低价排除 ≤ 0 的值。
 * 只返回该密钥名下已保存且已回填（有 daily_meta）的标的，不触发任何抓取或写入；其余标的不出现在结果里，由前端回退。
 */
/**
 * 读取分析笔记的结论：GET /analysis?codes=516650,159865（一次最多 50 个）。
 * 数据由 scripts/sync-note-analysis.mjs 从 public/notes 的「结论速览」写入 note_analysis；没有数据的代码不出现在结果里。
 * 表还没创建时返回空结果而不是报错，便于先部署 Worker、后入库。
 */
async function readAnalysis(env: Env, url: URL) {
  const codes = [...new Set((url.searchParams.get('codes') ?? '').split(',').map(code => code.trim()).filter(code => /^\d{6}$/.test(code)))].slice(0, 50);
  if (!codes.length) return json({ analysis: {} });
  try {
    const { results } = await env.DB.prepare(
      `SELECT code, slug, title, as_of AS asOf, short_judgment AS short, mid_judgment AS mid FROM note_analysis WHERE code IN (${codes.map(() => '?').join(',')})`,
    ).bind(...codes).all<{ code: string; slug: string; title: string; asOf: string; short: string; mid: string }>();
    return json({ analysis: Object.fromEntries(results.map(row => [row.code, { slug: row.slug, title: row.title, asOf: row.asOf, short: row.short, mid: row.mid }])) });
  } catch {
    return json({ analysis: {} });
  }
}

async function readExtremes(env: Env, owner: string, url: URL) {
  const requested = [...new Set((url.searchParams.get('codes') ?? '').split(',').map(code => code.trim()).filter(code => /^\d{6}$/.test(code)))].slice(0, 50);
  const from = `${Number(beijingToday().slice(0, 4)) - 4}-01-01`;
  const owned = new Set(await trackedCodes(env, owner));
  const codes = requested.filter(code => owned.has(code));
  if (!codes.length) return json({ window: { from }, extremes: {} });
  const marks = codes.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT b.code AS code, MAX(b.high - COALESCE(o.offset, 0)) AS high,
            MIN(CASE WHEN b.low - COALESCE(o.offset, 0) > 0 THEN b.low - COALESCE(o.offset, 0) END) AS low, MAX(b.date) AS last
     FROM daily_bars b LEFT JOIN daily_offsets o ON o.code = b.code AND o.date = b.date
     WHERE b.code IN (${marks}) AND b.code IN (SELECT code FROM daily_meta) AND b.date >= ?
     GROUP BY b.code`,
  ).bind(...codes, compact(from)).all<{ code: string; high: number; low: number | null; last: string }>();
  const extremes: Record<string, { high: number; low: number; to: string }> = {};
  const tick = (value: number) => Math.round(value * 1000) / 1000; // 价格最小变动单位 0.001，去掉浮点减法的尾数
  for (const row of results) if (row.low !== null) extremes[row.code] = { high: tick(row.high), low: tick(row.low), to: `${row.last.slice(0, 4)}-${row.last.slice(4, 6)}-${row.last.slice(6, 8)}` };
  return json({ window: { from }, extremes });
}

const CLS_HOSTS = new Set(['api3.cls.cn', 'x-quote.cls.cn']);

// 只给本站页面用，防止被当成公共代理；Origin 可伪造，这里只挡顺手滥用。
function clsOriginAllowed(origin: string | null) {
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
    // businessweb-c0u.pages.dev 是 BusinessWeb 在 Cloudflare Pages 上的正式地址，其预览部署为 <hash>.businessweb-c0u.pages.dev
    return protocol === 'https:' && (hostname === 'danielmoorelumestory.github.io' || hostname.endsWith('.vercel.app') || hostname === 'businessweb-c0u.pages.dev' || hostname.endsWith('.businessweb-c0u.pages.dev'));
  } catch {
    return false;
  }
}

/**
 * 边缘缓存时长（秒）与缓存键。up_down_analysis 的 sign 每次签名都变，缓存键去掉 sign；
 * 历史交易日数据不再变化，缓存一天；当天盘中数据只缓存一分钟。
 */
function clsCachePolicy(target: URL): { ttl: number; key: string } {
  const key = new URL(target);
  if (target.hostname === 'api3.cls.cn') return { ttl: 240, key: key.href };
  if (target.pathname.endsWith('/range_trading_days')) return { ttl: 600, key: key.href };
  if (target.pathname.endsWith('/up_down_analysis')) {
    key.searchParams.delete('sign');
    const date = target.searchParams.get('date') ?? '';
    return { ttl: date && date < compact(beijingToday()) ? 86400 : 60, key: key.href };
  }
  return { ttl: 0, key: key.href };
}

/** 浏览器端拉财联社：静态站无法直连，只允许转发 CLS 两个域名。 */
async function proxyCls(request: Request, url: URL, ctx: ExecutionContext): Promise<Response> {
  const origin = request.headers.get('origin');
  const cors = { 'access-control-allow-origin': origin ?? '*', vary: 'Origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: { ...cors, 'access-control-allow-methods': 'GET, OPTIONS' } });
  }
  if (request.method !== 'GET') return json({ error: '不支持的请求方法。' }, 405);
  if (!clsOriginAllowed(origin)) return json({ error: '来源不允许。' }, 403);
  const target = url.searchParams.get('url');
  if (!target) return json({ error: '缺少 url 参数。' }, 400);
  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return json({ error: 'url 无效。' }, 400);
  }
  if (parsed.protocol !== 'https:' || !CLS_HOSTS.has(parsed.hostname)) return json({ error: '目标主机不允许。' }, 403);

  const { ttl, key } = clsCachePolicy(parsed);
  const cacheKey = new Request(key);
  const cache = caches.default;
  if (ttl > 0) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, { status: hit.status, headers: { ...Object.fromEntries(hit.headers), ...cors, 'x-cls-cache': 'HIT' } });
  }

  const upstream = await fetch(parsed.href, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; note-site/1)', Referer: 'https://www.cls.cn/' },
  });
  const body = await upstream.text();
  const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
  if (ttl > 0 && upstream.ok) {
    // CLS 出错时也返回 200，只缓存业务成功的响应
    let ok = false;
    try {
      const data = JSON.parse(body) as { code?: number; errno?: number };
      ok = data.code === 200 || data.errno === 0;
    } catch {}
    if (ok) {
      ctx.waitUntil(cache.put(cacheKey, new Response(body, { headers: { 'content-type': contentType, 'cache-control': `public, max-age=${ttl}` } })));
    }
  }
  return new Response(body, { status: upstream.status, headers: { 'content-type': contentType, ...cors, 'x-cls-cache': 'MISS' } });
}

const CLS_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; note-site/1)', Referer: 'https://www.cls.cn/' };

async function clsFetchJson(url: string) {
  const response = await fetch(url, { headers: CLS_HEADERS });
  if (!response.ok) throw new Error(`CLS HTTP ${response.status}`);
  return response.json() as Promise<Record<string, unknown>>;
}

async function clsSignature(targetUrl: string) {
  const sdk = `https://api3.cls.cn/v2/js/sdk/cls?url=${encodeURIComponent(targetUrl)}`;
  const body = await clsFetchJson(sdk) as { errno?: number; msg?: string; data?: { signature?: string } };
  if (body.errno !== 0 || !body.data?.signature) throw new Error(body.msg || '获取 CLS 签名失败');
  return body.data.signature;
}

async function clsTradingDays(startDate: string, endDate: string) {
  const url = `https://x-quote.cls.cn/v2/quote/a/stock/range_trading_days?start_date=${startDate}&end_date=${endDate}`;
  const body = await clsFetchJson(url) as { code?: number; msg?: string; data?: string[] };
  if (body.code !== 200 || !Array.isArray(body.data)) throw new Error(body.msg || '获取交易日失败');
  return body.data.map(day => day.replaceAll('-', ''));
}

async function ensureClsPlateTable(env: Env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS cls_plate_day (
      date TEXT NOT NULL,
      up_limit INTEGER NOT NULL,
      payload TEXT NOT NULL,
      fetched_at INTEGER NOT NULL,
      PRIMARY KEY (date, up_limit)
    ) WITHOUT ROWID`,
  ).run();
}

async function storeClsPlateDay(env: Env, date: string, upLimit: 0 | 1, signature: string) {
  const target = `https://x-quote.cls.cn/v2/quote/a/plate/up_down_analysis?up_limit=${upLimit}&date=${date}`;
  const body = await clsFetchJson(`${target}&sign=${signature}`) as { code?: number; msg?: string; data?: unknown };
  if (body.code !== 200 || !body.data) throw new Error(body.msg || '板块数据失败');
  await env.DB.prepare(
    `INSERT INTO cls_plate_day (date, up_limit, payload, fetched_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(date, up_limit) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`,
  ).bind(date, upLimit, JSON.stringify(body.data), Date.now()).run();
}

/**
 * 收盘后缓存财联社板块涨跌：最近 lookback 个交易日。
 * 最近 2 日每次强制刷新；更早的只补缺。单次最多 maxDays 天 × 2 种 up_limit，控制子请求预算。
 */
async function syncClsPlates(env: Env, { lookback = 20, maxDays = 8 } = {}) {
  await ensureClsPlateTable(env);
  const end = beijingToday();
  const start = addDays(end, -45);
  const days = (await clsTradingDays(start, end)).slice(0, lookback);
  if (!days.length) return { days: 0, todo: 0, stored: 0, errors: [] as string[], fetches: 1 };

  const { results: existing } = await env.DB.prepare(
    'SELECT date, up_limit FROM cls_plate_day WHERE date >= ?',
  ).bind(days.at(-1)!).all<{ date: string; up_limit: number }>();
  const have = new Set(existing.map(row => `${row.date}:${row.up_limit}`));

  const force = new Set(days.slice(0, 2));
  const todo: string[] = [];
  for (const date of days) {
    const missing = !have.has(`${date}:0`) || !have.has(`${date}:1`);
    if (force.has(date) || missing) todo.push(date);
    if (todo.length >= maxDays) break;
  }

  let stored = 0;
  const errors: string[] = [];
  for (const date of todo) {
    try {
      const base = `https://x-quote.cls.cn/v2/quote/a/plate/up_down_analysis?up_limit=1&date=${date}`;
      const signature = await clsSignature(base);
      await storeClsPlateDay(env, date, 1, signature);
      await storeClsPlateDay(env, date, 0, signature);
      stored += 2;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${date}: ${message}`);
      console.error('CLS 板块同步失败', date, error);
    }
  }
  return { days: days.length, todo: todo.length, stored, errors, fetches: 1 + todo.length * 3 };
}

async function readClsPlateDay(env: Env, request: Request, url: URL) {
  const origin = request.headers.get('origin');
  const cors = { 'access-control-allow-origin': origin ?? '*', vary: 'Origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: { ...cors, 'access-control-allow-methods': 'GET, OPTIONS' } });
  }
  if (!clsOriginAllowed(origin)) return json({ error: '来源不允许。' }, 403);
  const date = (url.searchParams.get('date') ?? '').replaceAll('-', '');
  const upLimit = Number(url.searchParams.get('up_limit') ?? '1');
  if (!/^\d{8}$/.test(date) || (upLimit !== 0 && upLimit !== 1)) return json({ error: '参数无效。' }, 400);
  await ensureClsPlateTable(env);
  const row = await env.DB.prepare('SELECT payload, fetched_at FROM cls_plate_day WHERE date = ? AND up_limit = ?')
    .bind(date, upLimit).first<{ payload: string; fetched_at: number }>();
  if (!row) return json({ error: '无缓存', code: 404 }, 404);
  return new Response(JSON.stringify({ code: 200, data: JSON.parse(row.payload), fetched_at: row.fetched_at, source: 'd1' }), {
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors },
  });
}

async function listClsPlateDays(env: Env, request: Request) {
  const origin = request.headers.get('origin');
  const cors = { 'access-control-allow-origin': origin ?? '*', vary: 'Origin' };
  if (!clsOriginAllowed(origin)) return json({ error: '来源不允许。' }, 403);
  await ensureClsPlateTable(env);
  const { results } = await env.DB.prepare(
    'SELECT date, up_limit, fetched_at FROM cls_plate_day ORDER BY date DESC, up_limit DESC LIMIT 120',
  ).all<{ date: string; up_limit: number; fetched_at: number }>();
  return new Response(JSON.stringify({ code: 200, data: results }), {
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors },
  });
}

/** 批量读取：?dates=20261009,20261008&up_limit=1 → { data: { [date]: { data, fetched_at } } } */
async function readClsPlateDays(env: Env, request: Request, url: URL) {
  const origin = request.headers.get('origin');
  const cors = { 'access-control-allow-origin': origin ?? '*', vary: 'Origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { headers: { ...cors, 'access-control-allow-methods': 'GET, OPTIONS' } });
  }
  if (!clsOriginAllowed(origin)) return json({ error: '来源不允许。' }, 403);
  const upLimit = Number(url.searchParams.get('up_limit') ?? '1');
  const dates = (url.searchParams.get('dates') ?? '')
    .split(',')
    .map(d => d.replaceAll('-', '').trim())
    .filter(d => /^\d{8}$/.test(d))
    .slice(0, 40);
  if (!dates.length || (upLimit !== 0 && upLimit !== 1)) return json({ error: '参数无效。' }, 400);
  await ensureClsPlateTable(env);
  const placeholders = dates.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT date, payload, fetched_at FROM cls_plate_day WHERE up_limit = ? AND date IN (${placeholders})`,
  ).bind(upLimit, ...dates).all<{ date: string; payload: string; fetched_at: number }>();
  const data: Record<string, { data: unknown; fetched_at: number }> = {};
  for (const row of results) data[row.date] = { data: JSON.parse(row.payload), fetched_at: row.fetched_at };
  return new Response(JSON.stringify({ code: 200, data }), {
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors },
  });
}

export default {
  // 定时任务（见 wrangler.jsonc 的 triggers.crons）：每个交易日 15:10、16:00 与次日 09:00。
  // 先缓存 CLS 板块涨跌（股市 lab），再抓网格标的分钟线 / 日K。
  async scheduled(controller, env) {
    // 只按「分 时」识别三次行情同步，不依赖星期字段的写法（Cloudflare 可能改写它）
    if (!/^(10 7|0 8|0 1) /.test(controller.cron)) {
      if (shouldTriggerDailyAnalysis(controller.scheduledTime)) await triggerDailyAnalysis(env);
      // 北京 14:45 / 15:15 这两轮改发择时买卖提醒（单次调用子请求有限，这两轮不再更新复盘指标，下一轮补上）。
      const phase = alertPhaseOf(controller.scheduledTime);
      if (phase) {
        try { await runPlanAlert(env, phase); } catch (error) { console.error('择时提醒失败', phase, error); }
        return;
      }
      if (isPlanWarmTime(controller.scheduledTime)) {
        try { await warmPlanBars(env); } catch (error) { console.error('择时日线预取失败', error); }
        return;
      }
      await syncReviewTechnical(env);
      return;
    }
    const codes = await trackedCodes(env);
    let clsFetches = 1;
    try {
      const plate = await syncClsPlates(env, { maxDays: clsDayLimit(codes.length) });
      clsFetches = plate.fetches;
      console.log('CLS 板块同步', plate);
    } catch (error) {
      console.error('CLS 板块同步异常', error);
    }
    await runSync(env, 'cron', codes, clsFetches);
  },
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/cls') return proxyCls(request, url, ctx);
    if (url.pathname === '/stock/plate') return readClsPlateDay(env, request, url);
    if (url.pathname === '/stock/plates') return readClsPlateDays(env, request, url);
    if (url.pathname === '/stock/plate/dates' && request.method === 'GET') return listClsPlateDays(env, request);
    if (url.pathname === '/stock/sync' && (request.method === 'POST' || request.method === 'OPTIONS')) {
      const origin = request.headers.get('origin');
      const cors = { 'access-control-allow-origin': origin ?? '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type', vary: 'Origin' };
      if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
      if (!clsOriginAllowed(origin)) return json({ error: '来源不允许。' }, 403);
      // 浏览器可触发补拉；10 分钟冷却，避免被刷爆 CLS 配额。带网格同步密钥时可跳过冷却并加大回填。
      const owner = await ownerHash(request);
      await ensureClsPlateTable(env);
      if (!owner) {
        const latest = await env.DB.prepare('SELECT MAX(fetched_at) AS t FROM cls_plate_day').first<{ t: number | null }>();
        if (latest?.t && Date.now() - latest.t < 10 * 60_000) {
          return new Response(JSON.stringify({ ok: true, skipped: 'cooldown', fetched_at: latest.t }), {
            headers: { 'content-type': 'application/json; charset=utf-8', ...cors },
          });
        }
      }
      const lookback = Math.min(40, Math.max(1, Number(url.searchParams.get('days') ?? (owner ? '20' : '12')) || 12));
      const maxDays = Math.min(owner ? 20 : 8, Math.max(1, Number(url.searchParams.get('max') ?? String(Math.min(8, lookback))) || 8));
      const result = await syncClsPlates(env, { lookback, maxDays });
      return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });
    }
    if (request.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, PUT, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type' } });
    const owner = await ownerHash(request);
    if (!owner) return json({ error: '请提供至少 16 位同步密钥。' }, 401);
    if (request.method === 'GET' && url.pathname === '/review/backups') {
      await ensureMetaHistory(env);
      const { results } = await env.DB.prepare('SELECT payload, archived_at FROM review_meta_history WHERE owner_hash = ? ORDER BY archived_at DESC LIMIT 20').bind(owner).all<{ payload: string; archived_at: number }>();
      return json({ backups: results.map(row => ({ savedAt: new Date(row.archived_at).toISOString(), meta: JSON.parse(row.payload) })) });
    }
    if (url.pathname === '/review/technical' && request.method === 'GET') {
      const codes = [...new Set((url.searchParams.get('codes') ?? '').split(',').map(code => code.trim()))];
      if (!codes.length || codes.length > 50 || codes.some(code => !/^\d{6}$/.test(code))) return json({ error: '请提供 1 至 50 个有效代码。' }, 400);
      const records = await readTechnicalSnapshots(env.DB, codes);
      return json({ records, stale: codes.filter(code => !isTechnicalFresh(records[code])) });
    }
    if (url.pathname === '/review/technical' && request.method === 'POST') {
      const code = (url.searchParams.get('code') ?? '').trim();
      if (!/^\d{6}$/.test(code)) return json({ error: '请提供有效代码。' }, 400);
      try { return json(await refreshReviewCode(env, code)); } catch (error) {
        return json({ error: `更新失败，保留原指标：${error instanceof Error ? error.message : String(error)}` }, 502);
      }
    }
    // 预览择时提醒（不发送）：?phase=pre|close
    if (request.method === 'GET' && url.pathname === '/plan-alert/preview') {
      const phase: AlertPhase = url.searchParams.get('phase') === 'pre' ? 'pre' : 'close';
      const alert = await buildPlanAlert({ today: beijingToday(), loadBars: await cachedPlanBars(env, new Budget(FETCH_LIMIT - 4)), choices: await readAlertChoices(env), groupNames: await readGroupNames(env) }, phase);
      if (alert.tradingDay) await savePlanStatus(env, beijingToday(), phase, alert.results);
      return json(alert);
    }
    // 复盘页「择时持仓」列：最近一次择时提醒（或预览）算出的各标的状态
    if (request.method === 'GET' && url.pathname === '/plan-alert/status') {
      await env.DB.prepare(PLAN_STATUS_TABLE).run();
      const row = await env.DB.prepare(`SELECT payload FROM plan_status WHERE id = 'latest'`).first<{ payload: string }>();
      return json(row ? JSON.parse(row.payload) : { statuses: [] });
    }
    // 某标的的 Telegram 提醒方案：GET ?code= 返回当前生效方案与默认方案；PUT {code,name,plan} 改选（plan=none 关闭）。
    if (url.pathname === '/plan-alert/choice' && (request.method === 'GET' || request.method === 'PUT')) {
      if (request.method === 'GET') {
        const code = (url.searchParams.get('code') ?? '').trim();
        if (!/^\d{6}$/.test(code)) return json({ error: '请提供有效代码。' }, 400);
        const choice = (await readAlertChoices(env)).find(item => item.code === code);
        const fallback = defaultAlertPlan(code);
        return json({ code, plan: choice?.plan ?? fallback, default: fallback, manual: !!choice });
      }
      const body = await request.json().catch(() => null) as Partial<AlertChoice> | null;
      const code = String(body?.code ?? '').trim(), plan = String(body?.plan ?? ''), name = String(body?.name ?? '').trim().slice(0, 40) || code;
      if (!/^\d{6}$/.test(code) || !['cyb', 'hs', 'macd', 'none'].includes(plan)) return json({ error: '参数无效。' }, 400);
      await readAlertChoices(env);
      if (plan === defaultAlertPlan(code)) await env.DB.prepare('DELETE FROM plan_alert_choice WHERE code = ?').bind(code).run();
      else await env.DB.prepare(`INSERT INTO plan_alert_choice (code, name, plan, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (code) DO UPDATE SET name = excluded.name, plan = excluded.plan, updated_at = excluded.updated_at`).bind(code, name, plan, Date.now()).run();
      return json({ code, plan, default: defaultAlertPlan(code), manual: plan !== defaultAlertPlan(code) });
    }
    if (request.method === 'GET' && url.pathname === '/minute') return readMinuteBars(env, url);
    if (request.method === 'GET' && url.pathname === '/daily/extremes') return readExtremes(env, owner, url);
    if (request.method === 'GET' && url.pathname === '/analysis') return readAnalysis(env, url);
    if (request.method === 'GET' && url.pathname === '/daily') return readDailyBars(env, owner, url);
    if (request.method === 'GET' && url.pathname === '/premium') return readPremiums(env, url);
    if (request.method === 'GET' && url.pathname === '/minute/status') return readMinuteStatus(env, url);
    // 手动补抓：详情页可指定当前标的，避免该标的尚未写入 records 时漏抓；未指定时兼容旧客户端，抓该密钥下全部标的。
    if (request.method === 'POST' && url.pathname === '/minute/sync') {
      const code = (url.searchParams.get('code') ?? '').trim();
      if (code && !/^\d{6}$/.test(code)) return json({ error: '标的代码格式无效。' }, 400);
      return json(await runSync(env, 'manual', code ? [code] : await trackedCodes(env, owner)));
    }
    if (request.method === 'GET') {
      const { results } = await env.DB.prepare('SELECT payload FROM records WHERE owner_hash = ? ORDER BY updated_at DESC').bind(owner).all<{ payload: string }>();
      return json({ records: results.map(row => JSON.parse(row.payload)) });
    }
    if (request.method === 'PUT') {
      const body = await request.json<{ records?: unknown[] }>();
      if (!Array.isArray(body.records) || body.records.length > 200) return json({ error: '记录格式无效或超过 200 条。' }, 400);
      const records = body.records.filter((record): record is { id: string } => typeof record === 'object' && record !== null && typeof (record as { id?: unknown }).id === 'string');
      if (records.length !== body.records.length) return json({ error: '记录缺少 id。' }, 400);
      const now = Date.now();
      // 按记录 upsert：只有传入版本的更新时间（缺省用保存时间）不早于云端现有版本才写入，较旧的被忽略；不再整表删除，
      // 避免另一台设备刚写入的新版本被一次过期的整份上传覆盖。ISO 时间字符串的字典序即时间先后，相等时覆盖（幂等）。
      const version = (column: string) => `COALESCE(json_extract(${column}, '$.updatedAt'), json_extract(${column}, '$.savedAt'), '')`;
      const upsert = `INSERT INTO records (owner_hash, record_id, payload, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (owner_hash, record_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
        WHERE ${version('excluded.payload')} >= ${version('records.payload')}`;
      try {
        const metaResults = new Map<number, D1Result>();
        // 即使旧页面上传了整份旧分组，也按字段保留云端已有的新标的、笔记和分组。
        for (let index = 0; index < records.length; index++) {
          if (!isEtfReviewMeta(records[index])) continue;
          metaResults.set(index, await saveMergedMeta(env, owner, records[index] as EtfReviewMeta, now));
        }
        const ordinary = records.filter((_, index) => !metaResults.has(index));
        const ordinaryResults = ordinary.length ? await env.DB.batch(ordinary.map(record => env.DB.prepare(upsert).bind(owner, record.id, JSON.stringify(record), now))) : [];
        let cursor = 0;
        const results = records.map((_, index) => metaResults.get(index) ?? ordinaryResults[cursor++]);
        const skipped = records.filter((_, index) => results[index].meta.changes === 0).map(record => record.id);
        // 墓碑（删除标记）客户端只保留 180 天，之后不再上传；服务端同样在写入后清理过期的，避免永久残留。
        const expired = new Date(now - 180 * 24 * 3600_000).toISOString();
        await env.DB.prepare("DELETE FROM records WHERE owner_hash = ? AND json_extract(payload, '$.deleted') = 1 AND " + version('payload') + ' < ?').bind(owner, expired).run();
        return json({ records: records.length, updatedAt: now, skipped });
      } catch (error) {
        console.error('写入记录失败', error);
        return json({ error: `写入记录失败：${error instanceof Error ? error.message : String(error)}` }, 500);
      }
    }
    return json({ error: '不支持的请求方法。' }, 405);
  },
} satisfies ExportedHandler<Env>;
