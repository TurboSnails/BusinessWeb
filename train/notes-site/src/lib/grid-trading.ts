// 网格交易回测的共享逻辑：行情获取与缓存、网格计算、当前状态、记录存储与云同步、资金曲线绘制。
// 计算器、复盘列表、回测详情三个页面共用，避免同一套规则在多处各自维护。

import { type RatioPoint, BAND_HIGH, BAND_LOW, etfBand, isLiveBar, macdCrossPriceAt, macdEstimate, macdSeries, maCrossPriceAt, maEstimate } from './chart-indicators';
import { SYNC_ENDPOINT } from './endpoints';
import {
  type EtfReviewMeta,
  isEtfReviewMeta,
  mergeMeta,
  splitCloudItems,
} from './etf-review-meta';
import { noteKey, readMeta, writeMeta } from './etf-review';
// 【本站改动，L-095 第 8.4 节】按分红比例复权：主仓库共用的同一份实现（行情代理 adjust=tr、/lab/etf-signal-plans、提醒 Worker 都用它）。
import { proportionalAdjust } from '../../../../scripts/lib/proportional-adjust.mjs';
import { macdCloseSignals } from './macd-signals';
import { cybPlan, hsPlan, type PlanKey, type PlanResult, type PlanSignal } from './plan-trades';
import type { TurnoverTrendPoint } from './grid-turnover-trend';
import { B_STYLE, B_WINDOWS, bNoteLine, bWindowLine, type B20Series, type BWindow } from './grid-b20';

// volume：成交量（手），旧缓存或个别数据源缺失时为 undefined。
export type Candle = { date: string; open: number; close: number; high: number; low: number; volume?: number };
export type Trade = {
  // manual/id：手动添加的成交记录（详情页“添加记录”），其余为网格模拟成交。
  manual?: boolean; id?: string;
  date: string; side: string; price: number; amount: number; shares: number; capitalUsed?: number; pnl: number;
  quantity?: number; modelPrice?: number; modelAmount?: number; modelQuantity?: number;
};
export type EquityPoint = { date: string; current: number; positionValue: number; capitalUsed: number; pnl: number };
export type GridParams = {
  // initialShares：建仓数量（新版计算器填写）。有数量时建仓金额 = 数量 × 价格；旧记录没有该字段，按 initialAmount 折算数量。
  name: string; code: string; date: string; initialPrice: number; initialAmount: number; initialShares?: number;
  step: number; rebound: number; pullback: number; gridAmount: number;
};
export type GridResult = {
  range: string; current: number; lastTradeDate: string; lastTrade: number;
  nextBuy: number; nextSell: number; buyTrigger: number; sellTrigger: number; lowSince?: number; highSince?: number;
  pnl: number; value: number; realized: number; maxCapital: number; buys: number; sells: number;
  trades: Trade[]; series: EquityPoint[];
  // 当前持仓份额（含手动增删）。
  position?: number;
};
// 按成交日期记录手动修正的真实成交价/成交金额/成交份额；每个交易日最多一笔成交，建仓日即 row.date。
export type Overrides = Record<string, number>;
// 参数变更历史：截止 until（含）的交易日使用该段记录的旧参数，之后的交易日使用记录当前的参数。
// 这样修改网格参数或每格金额只影响之后的下一笔成交，不会改动此前已成交的记录。
// gridAmount 为可选，兼容金额尚不可编辑时保存的旧记录；缺省时使用该记录当前的每格金额。
export type ParamStage = { until: string; step: number; rebound: number; pullback: number; gridAmount?: number };
// 手动记录：真实发生但网格模拟没有的成交。金额、持仓、占用本金、盈亏由系统按价格和份额自动计算。
export type ManualTrade = { id: string; date: string; side: '买入' | '卖出'; price: number; shares: number };
// manual：手动添加的成交；removed：被删除的网格成交（按成交日期，建仓不可删除）。
// 手动增删叠加到总盈亏、持仓和占用本金上；已有成交行的成交本身不变，累计列（成交后持仓、当时占用本金、当时总盈亏）会叠加此前的增删。
// anchor：备份对比用的“续跑锚点”——备份日之后的第一个交易日，上次成交价重置为 price（备份时列表最上面一条的价格），
// 使纯网格续跑真正从备份点出发。
// resim：默认开启。列表里最新的一行不是模拟的最后一笔时（手动录入了更新的成交，或最新的网格成交被删除），
// 以它的成交价为锚点，其后的交易日按网格重新模拟；只针对最新一行，中间行的删除/录入不影响其他成交行。
// 备份快照与备份续跑传 false，保持备份时冻结的口径。
// skip：只在锚点之后生效，列出“当天视为没有成交”的日期（最新一行之后被删除过的成交日），内部使用。
export type Adjustments = { price?: Overrides; amount?: Overrides; shares?: Overrides; params?: ParamStage[]; manual?: ManualTrade[]; removed?: string[]; anchor?: { after: string; price: number }; resim?: boolean; skip?: string[] };

// 备份：冻结备份时刻的全部输入（参数、修正、手动增删、参数历史）和关键结果。
// 之后可用冻结的输入在最新行情上“纯网格续跑”，与当前（含手动微调）的实际数据对比收益。
export type Backup = {
  id: string; at: string;
  date: string; // 备份时最新交易日
  price: number; pnl: number; holding: number; position: number; capital: number; maxCapital: number;
  buys: number; sells: number; lastTrade: number; lastTradeDate: string;
  rules?: number; // 快照使用的计算规则版本，缺省为 1（旧规则）
  row: GridParams;
  priceOverrides?: Overrides; amountOverrides?: Overrides; sharesOverrides?: Overrides; paramHistory?: ParamStage[];
  manualTrades?: ManualTrade[]; removedTrades?: string[];
};
/** 价格区间（支撑或压力）：下沿、上沿与可选备注；上下沿相同表示一条价格线。 */
/** 区间强度：1 弱、2 中、3 强；缺省按 2（中）处理，所以旧记录无需迁移。 */
export type LevelStrength = 1 | 2 | 3;
export const DEFAULT_STRENGTH: LevelStrength = 2;
export type Level = { low: number; high: number; note?: string; strength?: LevelStrength };
const strengthOf = (value: unknown): LevelStrength => [1, 2, 3].includes(Number(value)) ? Number(value) as LevelStrength : DEFAULT_STRENGTH;
/** 支撑区间与压力区间，数量由用户增减（每侧最多 MAX_LEVELS 个，不含空项）。只用于显示，不参与回测。 */
export type Levels = { support: Level[]; resistance: Level[] };
export const MAX_LEVELS = 10;
export type LevelInput = { low: string; high: string; note: string; strength?: string };

/** 按设置面板的输入校验并规整：全空的行忽略；其余行必须同时填写上下沿、价格为大于 0 的数字、下沿不大于上沿；全部为空时返回 levels: undefined。 */
export function parseLevels(input: { support: LevelInput[]; resistance: LevelInput[] }): { levels?: Levels; error?: string } {
  const result: Levels = { support: [], resistance: [] };
  for (const [kind, prefix] of [['support', 'S'], ['resistance', 'R']] as const) {
    const rows = input[kind];
    if (rows.length > MAX_LEVELS) return { error: `每侧最多设置 ${MAX_LEVELS} 个区间` };
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index], name = `${prefix}${index + 1}`;
      const lowText = row.low.trim(), highText = row.high.trim();
      if (!lowText && !highText) continue; // 全空的行忽略（备注单独填写也忽略）
      if (!lowText || !highText) return { error: `${name} 需要同时填写下沿和上沿（只有一个价位时两个都填同一个价格）` };
      const low = Number(lowText), high = Number(highText);
      if (!(low > 0) || !(high > 0) || !Number.isFinite(low) || !Number.isFinite(high)) return { error: `${name} 的价格必须是大于 0 的数字` };
      if (low > high) return { error: `${name} 的下沿不能大于上沿` };
      const note = row.note.trim(), strength = strengthOf(row.strength);
      result[kind].push(note ? { low, high, note: note.slice(0, 30), strength } : { low, high, strength });
    }
  }
  return result.support.length || result.resistance.length ? { levels: result } : { levels: undefined };
}

/** 读取云端或本机记录里的区间时的容错：结构不对或数值不合法的项丢弃，超出上限的截断；兼容早期按固定 3 项（含 null）保存的格式。 */
export function normalizeLevels(raw: unknown): Levels | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const pick = (list: unknown): Level[] => (Array.isArray(list) ? list : []).flatMap((item: Partial<Level> | null): Level[] => {
    if (!item || !(Number(item.low) > 0) || !(Number(item.high) > 0) || Number(item.low) > Number(item.high)) return [];
    const strength = strengthOf(item.strength);
    return [item.note ? { low: Number(item.low), high: Number(item.high), note: String(item.note).slice(0, 30), strength } : { low: Number(item.low), high: Number(item.high), strength }];
  }).slice(0, MAX_LEVELS);
  const levels = { support: pick((raw as Levels).support), resistance: pick((raw as Levels).resistance) };
  return levels.support.length || levels.resistance.length ? levels : undefined;
}

/** 斐波那契：起点、终点（价格必填，日期可选）与要显示的延长线；回撤位固定显示。只用于显示，不参与回测。 */
export type FibPoint = { price: number; date?: string };
export const FIB_RETRACEMENTS = [0.236, 0.382, 0.5, 0.618, 0.786] as const;
export const FIB_EXTENSIONS = [1.272, 1.382, 1.618] as const;
export type Fib = { start: FibPoint; end: FibPoint; ext: number[] };
export type FibLine = { ratio: number; price: number; kind: 'retr' | 'ext' };
/** 叠加内容的显示开关；字段缺省时：手动区间显示，斐波那契在已配置时显示。 */
export type View = { levels?: boolean; fib?: boolean; grid?: boolean; fibActive?: string };
/** 一条记录可保存多组斐波那契（如「上涨波段」「近期下跌」），图中一次显示选中的一组。 */
export type FibSet = { id: string; name: string; fib: Fib };
export const MAX_FIB_SETS = 8;
export const MAX_FIB_NAME = 12;
export type FibInput = { startPrice: string; startDate?: string; endPrice: string; endDate?: string; ext: number[] };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const extOf = (list: unknown): number[] => FIB_EXTENSIONS.filter(item => Array.isArray(list) && list.map(Number).includes(item));

/** 校验面板输入：价格必须是大于 0 的数字且起终点不能相同；日期为空或 YYYY-MM-DD。 */
export function parseFib(input: FibInput): { fib?: Fib; error?: string } {
  const startText = input.startPrice.trim(), endText = input.endPrice.trim();
  if (!startText && !endText) return { fib: undefined };
  if (!startText || !endText) return { error: '斐波那契需要同时填写起点价格和终点价格' };
  const start = Number(startText), end = Number(endText);
  if (!(start > 0) || !(end > 0) || !Number.isFinite(start) || !Number.isFinite(end)) return { error: '起点、终点价格必须是大于 0 的数字' };
  if (start === end) return { error: '起点与终点价格不能相同' };
  const dates = [input.startDate?.trim() || undefined, input.endDate?.trim() || undefined];
  if (dates.some(date => date && !DATE_RE.test(date))) return { error: '日期格式应为 YYYY-MM-DD' };
  const point = (price: number, date?: string): FibPoint => date ? { price, date } : { price };
  return { fib: { start: point(start, dates[0]), end: point(end, dates[1]), ext: extOf(input.ext) } };
}

/** 读取云端或本机记录里的斐波那契设置时的容错：结构不对或价格不合法返回 undefined。 */
export function normalizeFib(raw: unknown): Fib | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const item = raw as Partial<Fib>;
  const point = (value: unknown): FibPoint | undefined => {
    const p = value as Partial<FibPoint> | null;
    if (!p || !(Number(p.price) > 0)) return undefined;
    return typeof p.date === 'string' && DATE_RE.test(p.date) ? { price: Number(p.price), date: p.date } : { price: Number(p.price) };
  };
  const start = point(item.start), end = point(item.end);
  if (!start || !end || start.price === end.price) return undefined;
  return { start, end, ext: extOf(item.ext) };
}

export function normalizeView(raw: unknown): View | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const item = raw as View, view: View = {};
  if (typeof item.levels === 'boolean') view.levels = item.levels;
  if (typeof item.fib === 'boolean') view.fib = item.fib;
  if (typeof item.grid === 'boolean') view.grid = item.grid;
  if (typeof item.fibActive === 'string' && item.fibActive) view.fibActive = item.fibActive.slice(0, 40);
  return Object.keys(view).length ? view : undefined;
}

/** 读取记录里的多组斐波那契；兼容早期只有单个 `fib` 字段的记录（作为一组「斐波那契 1」）。id 缺失或重复的项丢弃，超出上限截断。 */
export function normalizeFibSets(record: { fibs?: unknown; fib?: unknown }): FibSet[] {
  const sets: FibSet[] = [], seen = new Set<string>();
  if (Array.isArray(record.fibs)) {
    for (const item of record.fibs as Partial<FibSet>[]) {
      const fib = normalizeFib(item?.fib);
      if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id) || !fib) continue;
      seen.add(item.id);
      sets.push({ id: item.id.slice(0, 40), name: String(item.name ?? '').trim().slice(0, MAX_FIB_NAME) || `斐波那契 ${sets.length + 1}`, fib });
    }
  } else {
    const legacy = normalizeFib(record.fib);
    if (legacy) sets.push({ id: 'fib-1', name: '斐波那契 1', fib: legacy });
  }
  return sets.slice(0, MAX_FIB_SETS);
}

/** 回撤位 end − d×r，延长位 start + d×e（d = end − start）；上涨与下跌波段同一公式。 */
export function fibLines(fib: Fib): FibLine[] {
  const diff = fib.end.price - fib.start.price;
  return [
    ...FIB_RETRACEMENTS.map(ratio => ({ ratio, price: fib.end.price - diff * ratio, kind: 'retr' as const })),
    ...fib.ext.map(ratio => ({ ratio, price: fib.start.price + diff * ratio, kind: 'ext' as const })),
  ].filter(line => line.price > 0);
}

/**
 * 只给两个日期：自动判断哪个是高点、哪个是低点。两根 K 线按中间价 (高+低)/2 比较，较高的一根是高点、取它的最高价，
 * 另一根是低点、取它的最低价；时间靠前的是起点、靠后的是终点。日期不是交易日时取它之前最近的交易日（休市日属于上一个交易日）。
 */
export function fibFromDates(candles: Candle[], dateA: string, dateB: string): { fib?: Fib; error?: string } {
  if (!DATE_RE.test(dateA) || !DATE_RE.test(dateB)) return { error: '日期格式应为 YYYY-MM-DD' };
  if (dateA === dateB) return { error: '起点与终点不能是同一天' };
  const barOf = (date: string) => [...candles].reverse().find(bar => bar.date <= date);
  const [first, second] = dateA < dateB ? [dateA, dateB] : [dateB, dateA];
  const a = barOf(first), b = barOf(second);
  if (!a || !b) return { error: `${!a ? first : second} 早于已有行情的第一天，没有可用的K线` };
  if (a.date === b.date) return { error: '两个日期落在同一个交易日，请选不同的交易日' };
  const mid = (bar: Candle) => (bar.high + bar.low) / 2;
  if (mid(a) === mid(b)) return { error: '两根K线的价格位置相同，无法判断高低点，请手动输入价格' };
  const aIsHigh = mid(a) > mid(b);
  const start: FibPoint = aIsHigh ? { price: a.high, date: a.date } : { price: a.low, date: a.date };
  const end: FibPoint = aIsHigh ? { price: b.low, date: b.date } : { price: b.high, date: b.date };
  return { fib: { start, end, ext: [...FIB_EXTENSIONS] } };
}

export type SavedRecord = {
  id: string; savedAt: string; updatedAt?: string;
  /** 价格图上的支撑/压力区间，只用于显示。 */
  levels?: Levels;
  /** 价格图上的斐波那契设置（fibs 多组；fib 是早期单组格式，只读兼容）与叠加内容显示开关，只用于显示。 */
  fibs?: FibSet[]; fib?: Fib; view?: View;
  /** 关注记录：行业 ETF 清单点进来、还没有添加网格的标的，只保存支撑压力与斐波那契；不参与回测，不出现在“复盘列表”里。 */
  watch?: true;
  priceOverrides?: Overrides; amountOverrides?: Overrides; sharesOverrides?: Overrides; paramHistory?: ParamStage[];
  manualTrades?: ManualTrade[]; removedTrades?: string[];
  // 已确认删除：removedTrades 里用户确认“就是要删除、不再提示”的日期，成交保持删除，只是不再出现在“恢复已删除”的待处理列表里。
  removedConfirmed?: string[];
  backups?: Backup[];
  row: GridParams & { id?: number };
  // 旧版本保存的结果可能缺少部分字段，读取时需做兼容。
  result: GridResult;
};
type Tombstone = { id: string; savedAt: string; updatedAt: string; deleted: true };
type CloudItem = SavedRecord | Tombstone | EtfReviewMeta;

export const RECORDS_KEY = 'grid-trading-saved-v1';
export const SYNC_KEY_STORAGE = 'grid-trading-sync-key-v1';
const DELETED_KEY = 'grid-trading-deleted-v1';
const EXTREMES_CACHE_PREFIX = 'grid-trading-extremes-v1:';
const CANDLE_CACHE_PREFIX = 'grid-trading-candles-v4:'; // v4 起带成交量
const QUOTE_CACHE_KEY = 'grid-trading-quotes-v1';
const QUOTE_TTL = 60 * 1000;
const TOMBSTONE_TTL = 180 * 24 * 3600 * 1000;
const FEE_RATE = 0.00015;
const STOCK_SELL_TAX_RATE = 0.0005;

// ---------- 通用工具 ----------

// 价格按 0.001 最小变动单位取整，避免 3.88 - 0.1 = 3.7800000000000002 这类浮点误差导致正好触及的价格被漏判。
export const tick = (value: number) => Math.round(value * 1000) / 1000;
// 交易日按北京时间计算，避免 UTC 零点前后把当天算成前一天。
export const marketToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
/** 中国 A 股连续竞价时段（9:30—11:30、13:00—15:00，北京时间）。节假日由报价日期是否为当天进一步兜底判断。 */
export const marketSessionOpen = () => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts();
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? '';
  const minutes = Number(value('hour')) * 60 + Number(value('minute'));
  return !['Sat', 'Sun'].includes(value('weekday')) && ((minutes >= 570 && minutes < 690) || (minutes >= 780 && minutes < 900));
};
export const isEtf = (code: string) => /^(5\d{5}|1[5-8]\d{4})$/.test(code.trim());
/** ETF 每笔买卖佣金按成交额万分之 1.5 计算，最低收取 ¥5；股票维持原比例佣金及卖出印花税口径。 */
// 计算规则版本：2 = 网格成交按（每格金额 − 交易费用）取整到 100 股整数倍；3 曾允许同日买卖，已取消；4 = 每个交易日最多成交一笔（买入优先）；5 = 反弹买入/回落卖出：跨日跟踪最低/最高点，跌破（突破）步长线后从极值反弹（回落）才成交，成交价为“极值 ± 反弹/回落”。
// 备份冻结的是当时按旧规则算出的快照，规则升级后需按新规则重算，否则与纯网格续跑无法对比。
export const RULES_VERSION = 5;
const LOT_SIZE = 100;
const commission = (code: string, amount: number) => isEtf(code) ? Math.max(5, amount * FEE_RATE) : amount * FEE_RATE;
// 上交所 ETF / 股票以 5、6、9 开头；其余按深交所处理。
/** 6 位代码按首位推断交易所；已带 sh/sz 前缀的（如指数 sh000300）原样使用。 */
export const symbolOf = (code: string) => /^(sh|sz)\d{6}$/.test(code.trim()) ? code.trim() : `${/^[569]/.test(code.trim()) ? 'sh' : 'sz'}${code.trim()}`;

const amountFormat = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatAmount = (value: number) => amountFormat.format(value);
export const formatMoney = (value: number) => `${value >= 0 ? '+' : '-'}¥${amountFormat.format(Math.abs(value))}`;
export const formatPrice = (value?: number) => typeof value === 'number' && Number.isFinite(value) ? value.toFixed(3) : '—';
export const formatPercent = (value: number) => `${value >= 0 ? '+' : ''}${(value * 100).toFixed(2)}%`;

function readJson<T>(key: string, fallback: T, storage: Storage = localStorage): T {
  try { const raw = storage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
}
/**
 * 清理所有可重新生成的缓存（日K、四年高低、报价），腾出浏览器存储额度。回测记录、同步密钥和删除标记不在清理范围内。
 */
export function evictCaches() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(CANDLE_CACHE_PREFIX) || key.startsWith(EXTREMES_CACHE_PREFIX)) localStorage.removeItem(key);
    sessionStorage.removeItem(QUOTE_CACHE_KEY);
  } catch { /* 存储不可用时无事可做 */ }
}
/** 写入失败（多半是额度已满）时先清理缓存再重试一次，仍失败就放弃——调用方写的多是缓存，不影响正确性。 */
function writeJson(key: string, value: unknown, storage: Storage = localStorage) {
  const text = JSON.stringify(value);
  try { storage.setItem(key, text); return; } catch { /* 额度不足或存储不可用 */ }
  evictCaches();
  try { storage.setItem(key, text); } catch { /* 放弃本次缓存 */ }
}

// ---------- 行情：日线缓存 + 批量实时报价 ----------

type CandleCache = { fetchedOn: string; from: string; candles: Candle[] };
const candleRequests = new Map<string, Promise<CandleCache>>();

// 旧版缓存按“代码 + 建仓日”分别保存，同一标的会重复下载；改为按代码缓存后清理旧键。
// v2 日线缓存没有开盘价，同样清理，页面会重新取数。
try { Object.keys(localStorage).filter(key => key.startsWith('grid-trading-market-cache-v1:') || (key.startsWith('grid-trading-candles-v2:') || key.startsWith('grid-trading-candles-v3:'))).forEach(key => localStorage.removeItem(key)); } catch { /* ignore */ }

async function downloadCandles(code: string, from: string, fq: 'qfq' | '' = 'qfq'): Promise<Candle[]> {
  const symbol = symbolOf(code);
  let end = marketToday(), lines: string[][] = [];
  // 前复权接口单次最多返回 640 根日线；起始日期较早时向前分段补齐。
  for (let page = 0; page < 20; page++) {
    let payload;
    // 主域名偶尔返回拦截页；腾讯财经代理提供相同的前复权数据格式。
    for (const endpoint of ['https://web.ifzq.gtimg.cn/appstock/app/fqkline/get', 'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/fqkline/get']) {
      try {
        const response = await fetch(`${endpoint}?param=${symbol},day,${from},${end},640,${fq}`, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) continue;
        const candidate = await response.json();
        if (!candidate.data?.[symbol]) continue;
        payload = candidate;
        break;
      } catch { /* 尝试同源数据的备用入口。 */ }
    }
    if (!payload) throw new Error('行情服务暂不可用');
    // 部分 ETF 的前复权接口以 day 返回日线，股票通常为 qfqday；fq 为空（不复权）时就是 day。
    const batch: string[][] = payload.data?.[symbol]?.[`${fq}day`] ?? payload.data?.[symbol]?.day ?? [];
    if (!batch.length) break;
    lines = [...batch, ...lines];
    const firstDate = batch[0][0];
    if (firstDate <= from || batch.length < 640) break;
    const previous = new Date(`${firstDate}T00:00:00Z`); previous.setUTCDate(previous.getUTCDate() - 1); end = previous.toISOString().slice(0, 10);
  }
  return [...new Map(lines.map(line => [line[0], line])).values()]
    .map(line => ({ date: line[0], open: Number(line[1]), close: Number(line[2]), high: Number(line[3]), low: Number(line[4]), ...(Number.isFinite(Number(line[5])) && line[5] !== undefined ? { volume: Number(line[5]) } : {}) }))
    .filter(candle => candle.date >= from && Number.isFinite(candle.close))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** 云端日K最后一根早于“今天往前这么多天”就视为定时任务停摆，不再采用，回退直连行情。 */
const CLOUD_MAX_STALE_DAYS = 5;
const daysBefore = (date: string, days: number) => { const day = new Date(`${date}T00:00:00Z`); day.setUTCDate(day.getUTCDate() - days); return day.toISOString().slice(0, 10); };

/**
 * 读取某代码自 begin 起的前复权日线。缓存按自然日有效：当天已取过且起点覆盖所需起点就直接复用（周末、节假日也不会反复下载）。
 * 优先从云端读取；云端日K由收盘后的定时任务写入，盘中或非交易日最后一根是上一个交易日，这种情况照常采用云端数据，
 * 当天这一根由调用方用 mergeQuote（实时报价）补齐，不再整段重新下载；只有云端不可用、起点没覆盖、或最后一根过旧（超过 5 天）才直连腾讯。
 * 前复权会因分红改写历史价格，所以不做增量拼接；同一代码的多条记录共享同一份缓存，并发请求合并为一次。
 */
export async function getCandles(code: string, begin: string, { force = false } = {}): Promise<Candle[]> {
  const key = `${CANDLE_CACHE_PREFIX}${code.trim()}`, today = marketToday();
  const cached = readJson<CandleCache | null>(key, null);
  if (!force && cached && cached.from <= begin && cached.candles.length && cached.fetchedOn === today) return cached.candles.filter(candle => candle.date >= begin);
  // 同一代码取所有请求中最早的起始日，保证缓存能覆盖各条记录。
  const from = cached && cached.from < begin ? cached.from : begin;
  let request = candleRequests.get(key);
  if (!request) {
    request = (fetchDailyBars(code.trim(), from).then(async cloud => {
      const fresh = !!cloud?.length && cloud.at(-1)!.date >= daysBefore(today, CLOUD_MAX_STALE_DAYS);
      return fresh ? cloud! : downloadCandles(code, from);
    })).then(candles => {
      const entry = { fetchedOn: today, from, candles };
      if (candles.length) writeJson(key, entry);
      return entry;
    }).finally(() => candleRequests.delete(key));
    candleRequests.set(key, request);
  }
  const entry = await request;
  return entry.candles.filter(candle => candle.date >= begin);
}

/**
 * 直连行情接口取近四年（今年及前四个自然年，如 2026 年取 2022-01-01 起）的最高价与最低价，用于估算当前价离历史高低点还有多少格。
 * 不下载日线：接口的年线只返回最新一根，改用月线（四年不到 60 根）取各月最高/最低；结果按代码缓存，每个交易日只查询一次。
 */
export async function getFourYearExtremes(code: string): Promise<{ high: number; low: number } | undefined> {
  const symbol = symbolOf(code), today = marketToday(), key = `${EXTREMES_CACHE_PREFIX}${code.trim()}`;
  const cached = readJson<{ fetchedOn: string; high: number; low: number } | null>(key, null);
  if (cached?.fetchedOn === today) return { high: cached.high, low: cached.low };
  const begin = `${Number(today.slice(0, 4)) - 4}-01-01`;
  const response = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},month,${begin},${today},640,qfq`, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('行情服务暂不可用');
  const payload = await response.json();
  const bars: string[][] = payload.data?.[symbol]?.qfqmonth ?? payload.data?.[symbol]?.month ?? [];
  const highs = bars.map(bar => Number(bar[3])).filter(Number.isFinite), lows = bars.map(bar => Number(bar[4])).filter(value => Number.isFinite(value) && value > 0);
  if (!highs.length || !lows.length) return undefined;
  const range = { high: Math.max(...highs), low: Math.min(...lows) };
  writeJson(key, { fetchedOn: today, ...range });
  return range;
}

export type Quote = { code: string; name: string; price: number; high: number; low: number; date: string; open?: number; volume?: number; changePercent?: number; premiumRate?: number; referenceNav?: number };

/** 批量获取实时报价：多只标的合并为一次请求；结果在本会话内缓存 60 秒，页面间切换不重复请求。 */
export async function fetchQuotes(codes: string[]): Promise<Map<string, Quote>> {
  const unique = [...new Set(codes.map(code => code.trim()).filter(code => /^(sh|sz)?\d{6}$/.test(code)))];
  const cache = readJson<Record<string, { at: number; quote: Quote }>>(QUOTE_CACHE_KEY, {}, sessionStorage);
  const result = new Map<string, Quote>();
  const missing = unique.filter(code => {
    const hit = cache[code];
    if (hit && Date.now() - hit.at < QUOTE_TTL) { result.set(code, hit.quote); return false; }
    return true;
  });
  if (!missing.length) return result;
  try {
    const response = await fetch(`https://qt.gtimg.cn/q=${missing.map(symbolOf).join(',')}`);
    // 报价文本为 GBK 编码，Response.text() 按 UTF-8 解码会让中文名称变成乱码。
    const text = new TextDecoder('gbk').decode(await response.arrayBuffer());
    for (const match of text.matchAll(/v_(sh|sz)(\d{6})="([^"]*)"/g)) {
      const fields = match[3].split('~'), stamp = fields[30] ?? '';
      // 带前缀请求的（指数）按带前缀的代码返回，其余按 6 位代码
      const code = missing.includes(`${match[1]}${match[2]}`) ? `${match[1]}${match[2]}` : match[2];
      const quote: Quote = { code, name: fields[1]?.trim() ?? '', price: Number(fields[3]), open: Number(fields[5]), high: Number(fields[33]), low: Number(fields[34]), date: `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}` };
      if (fields[32]?.trim() && Number.isFinite(Number(fields[32]))) quote.changePercent = Number(fields[32]);
      if (fields[6]?.trim() && Number(fields[6]) >= 0) quote.volume = Number(fields[6]); // 当日累计成交量（手）
      // ETF 专属字段：77 为行情源折溢价率（百分数），78 为对应参考净值。
      // 空字段不能按 Number('') 当成零溢价，股票的同位置字段也不套用。
      if (fields[61]?.trim() === 'ETF' && fields[77]?.trim() && Number.isFinite(Number(fields[77])) && Number(fields[78]) > 0) {
        quote.premiumRate = Number(fields[77]);
        quote.referenceNav = Number(fields[78]);
      }
      // 停牌或未开盘时报价可能为 0，此时不参与合并。
      if (!(quote.price > 0 && quote.high > 0 && quote.low > 0) || stamp.length < 8) continue;
      result.set(quote.code, quote);
      cache[quote.code] = { at: Date.now(), quote };
    }
    writeJson(QUOTE_CACHE_KEY, cache, sessionStorage);
  } catch { /* 实时报价失败时仅使用日线 */ }
  return result;
}

/**
 * 按分红比例复权日线（择时比值与方案回测的收益统计用）。【本站改动，L-095 第 8.4 节，2026-11-30】原为 getHfqCandles（腾讯后复权）。
 * 腾讯前复权是「减法」（早年价格减去之后的累计分红）、后复权是「加法」（加上之前的累计分红），百分比收益都失真，
 * 分红多的红利 ETF（510880）最明显：择时比值 2026 年有 6 / 8 天牛熊读数与比例复权相反，单只 ETF 全历史年化 / 卡玛普遍变动。
 * 做法：取不复权与前复权两份（各自按 640 根向前分页取全段），用 proportionalAdjust 合成；最后一天 = 不复权价。
 * 只用于算收益（年化、回撤、卡玛、择时比值），网格价位、成交价、K 线显示仍用 getCandles（前复权），与实际成交价可比。
 * 按自然日缓存，不走云端（云端只存不复权 + 前复权偏移，且只回填到近四年）；缓存键用新前缀 tr:，不会读到旧的 hfq 缓存。
 */
const trRequests = new Map<string, Promise<Candle[]>>();
export async function getTrCandles(code: string, begin: string): Promise<Candle[]> {
  const key = `${CANDLE_CACHE_PREFIX}tr:${code.trim()}`, today = marketToday();
  const cached = readJson<CandleCache | null>(key, null);
  if (cached && cached.from <= begin && cached.candles.length && cached.fetchedOn === today) return cached.candles.filter(candle => candle.date >= begin);
  let request = trRequests.get(key);
  if (!request) {
    request = Promise.all([downloadCandles(code, begin, ''), downloadCandles(code, begin, 'qfq')]).then(([raw, qfq]) => {
      const adjusted: Candle[] = proportionalAdjust(raw, qfq).bars;
      if (raw.length && !adjusted.length) throw new Error('前复权日线为空，无法合成按分红比例复权');
      // 前复权有时比不复权晚一根：最新几根按不复权价接上（比例复权最后一天 = 不复权价，尺度一致）
      const last = adjusted.at(-1)?.date ?? '';
      const candles = [...adjusted, ...raw.filter(candle => candle.date > last).map(({ date, open, close, high, low }) => ({ date, open, close, high, low }))];
      if (candles.length) writeJson(key, { fetchedOn: today, from: begin, candles });
      return candles;
    }).finally(() => trRequests.delete(key));
    trRequests.set(key, request);
  }
  return (await request).filter(candle => candle.date >= begin);
}

// 旧的后复权缓存（getHfqCandles，已换成 getTrCandles）不再读取，清掉腾出存储额度。
try { Object.keys(localStorage).filter(key => key.startsWith(`${CANDLE_CACHE_PREFIX}hfq:`)).forEach(key => localStorage.removeItem(key)); } catch { /* ignore */ }

/** 比例复权日线并入实时报价：报价是不复权价格，按当日涨跌幅换算到比例复权口径（除息日涨跌幅以除息参考价计，即含息收益）；没有涨跌幅时不并入。 */
export function mergeQuoteByChange(candles: Candle[], quote?: Quote): Candle[] {
  if (!quote || quote.changePercent === undefined || !candles.length) return candles;
  const index = candles.findIndex(candle => candle.date === quote.date);
  const base = index >= 0 ? candles[index - 1] : quote.date > candles.at(-1)!.date ? candles.at(-1) : undefined;
  if (!base) return candles;
  const close = base.close * (1 + quote.changePercent / 100);
  if (index >= 0) {
    const merged = [...candles], previous = candles[index];
    merged[index] = { ...previous, close, high: Math.max(previous.high, close), low: Math.min(previous.low, close) };
    return merged;
  }
  return [...candles, { date: quote.date, open: close, close, high: close, low: close }];
}

/** 用实时报价补齐当日 K 线：已有当日日线则合并高低价，否则追加一根。 */
export function mergeQuote(candles: Candle[], quote?: Quote): Candle[] {
  if (!quote) return candles;
  const index = candles.findIndex(candle => candle.date === quote.date);
  if (index >= 0) {
    const merged = [...candles], previous = candles[index];
    merged[index] = { date: quote.date, open: previous.open, close: quote.price, high: Math.max(previous.high, quote.high), low: Math.min(previous.low, quote.low), ...(quote.volume !== undefined || previous.volume !== undefined ? { volume: Math.max(quote.volume ?? 0, previous.volume ?? 0) } : {}) };
    return merged;
  }
  return !candles.length || quote.date > candles.at(-1)!.date ? [...candles, { date: quote.date, open: quote.open && quote.open > 0 ? quote.open : quote.price, close: quote.price, high: quote.high, low: quote.low, ...(quote.volume !== undefined ? { volume: quote.volume } : {}) }] : candles;
}

// ---------- 网格计算 ----------

export const adjustmentsOf = (record: SavedRecord): Adjustments => ({ price: record.priceOverrides, amount: record.amountOverrides, shares: record.sharesOverrides, params: record.paramHistory, manual: record.manualTrades, removed: record.removedTrades });

/**
 * 修改网格参数或每格金额。
 * - 还没有任何网格买卖成交（只有建仓）：等同于修改这条记录的初始设置，整段历史按新参数重算，不保留旧参数。
 * - 已有网格成交：把改动前的参数记为一段截止到 until 的历史，新参数只对 until 之后的交易日生效。
 *   until 取上次成交日与昨天中较晚者——建仓及此前的成交不变，改动前已经过去的交易日也不会被新参数重新触发，
 *   当天已经发生的成交同样不受影响。同一天多次修改共用同一段历史（保留最初的旧参数）。
 */
export function withParamChange(record: SavedRecord, patch: Partial<Pick<GridParams, 'step' | 'rebound' | 'pullback' | 'gridAmount'>>): SavedRecord {
  const { step, rebound, pullback, gridAmount } = record.row;
  const hasGridTrades = (record.result.trades ?? []).some(trade => trade.side !== '建仓' && !trade.manual);
  if (!hasGridTrades) return { ...record, row: { ...record.row, ...patch }, paramHistory: undefined, updatedAt: new Date().toISOString() };
  const lastTradeDate = record.result.lastTradeDate ?? record.result.trades?.at(-1)?.date ?? record.row.date;
  const yesterday = new Date(`${marketToday()}T00:00:00Z`); yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const until = [lastTradeDate, yesterday.toISOString().slice(0, 10)].sort().at(-1)!;
  const history = record.paramHistory ?? [];
  // 同一天再次修改时保留最初的旧值；旧版本留下的历史段没有 gridAmount，首次修改金额时补上它。
  const paramHistory = history.some(stage => stage.until === until)
    ? history.map(stage => stage.until === until && stage.gridAmount === undefined && patch.gridAmount !== undefined ? { ...stage, gridAmount } : stage)
    : [...history, { until, step, rebound, pullback, gridAmount }].sort((a, b) => a.until.localeCompare(b.until));
  return { ...record, row: { ...record.row, ...patch }, paramHistory, updatedAt: new Date().toISOString() };
}

/**
 * 按日线模拟网格：反弹买入、回落卖出。
 * 自上次成交（或续跑锚点）起跨日跟踪最低价/最高价：最低价跌到“上次成交价 − 步长”以下后，某天最高价 ≥ 最低点 + 反弹，
 * 就按“最低点 + 反弹”买入；最高价涨到“上次成交价 + 步长”以上后，某天最低价 ≤ 最高点 − 回落，就按“最高点 − 回落”卖出。
 * 成交价限制在当日最低价与最高价之间；成交后清空跟踪，每个交易日最多一笔，同日两侧都满足时买入优先。
 * 日线看不出当天先低后高还是先高后低，反弹/回落按“当日最高价/最低价是否到达”的宽松口径判断。
 * 有手动修正时按真实成交价/金额/份额成交，成交价同时作为后续网格基准；model* 记录原计算值。
 */
function simulateGrid(row: GridParams, candles: Candle[], adjustments: Adjustments): GridResult {
  const taxRate = isEtf(row.code) ? 0 : STOCK_SELL_TAX_RATE;
  const pick = (map: Overrides | undefined, date: string) => {
    const value = map?.[date];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
  };
  const fillPrice = (date: string, modelPrice: number) => {
    const value = pick(adjustments.price, date);
    return value === undefined ? { price: modelPrice } : { price: value, modelPrice };
  };
  // 份额修正优先：金额 = 份额 × 成交价；否则按修正金额反推份额。
  const fillAmount = (date: string, modelAmount: number, price: number) => {
    const quantity = pick(adjustments.shares, date);
    if (quantity !== undefined) return { amount: quantity * price, quantity, modelAmount, modelQuantity: modelAmount / price };
    const amount = pick(adjustments.amount, date);
    return amount === undefined ? { amount: modelAmount, quantity: modelAmount / price } : { amount, quantity: amount / price, modelAmount };
  };
  // 网格成交量：预算 = 每格金额 − 交易费用，按成交价折算后向下取整到 100 股整数倍；预算不足一手则为 0（不成交）。
  // 例：每格 10000、手续费 5、价格 10 → (10000 − 5) ÷ 10 = 999.5 → 900 股，成交金额 9000，手续费 5。
  const lotQuantity = (price: number, gridAmount: number) => Math.floor((gridAmount - commission(row.code, gridAmount)) / price / LOT_SIZE + 1e-9) * LOT_SIZE;
  // 网格成交的份额/金额：只改价格时份额不变（金额随价格变化）；份额修正优先，其次按修正金额反推份额。
  const fillLot = (date: string, modelQuantity: number, modelPrice: number, price: number) => {
    const quantity = pick(adjustments.shares, date);
    if (quantity !== undefined) return { amount: quantity * price, quantity, modelAmount: modelQuantity * modelPrice, modelQuantity };
    const amount = pick(adjustments.amount, date);
    return amount === undefined ? { amount: modelQuantity * price, quantity: modelQuantity } : { amount, quantity: amount / price, modelAmount: modelQuantity * modelPrice };
  };
  const opening = fillPrice(row.date, row.initialPrice);
  // 建仓：有初始数量时按“数量 × 价格”算金额（只修正价格时数量不变）；旧记录按初始金额折算数量。
  const openingFill = row.initialShares !== undefined ? fillLot(row.date, row.initialShares, row.initialPrice, opening.price) : fillAmount(row.date, row.initialAmount, opening.price);
  const openingAmount = openingFill.amount;
  const openingFee = commission(row.code, openingAmount);
  let cash = -openingFee, shares = openingFill.quantity, cost = openingAmount + openingFee, capitalUsed = openingAmount, maxCapital = capitalUsed;
  let lastTrade = opening.price, lastTradeDate = row.date, realized = 0, buys = 0, sells = 0;
  let anchored = !adjustments.anchor;
  const skipAfterAnchor = new Set(adjustments.anchor ? adjustments.skip ?? [] : []);
  // 接口在非交易日会从下一交易日开始返回；该首个实际交易日视为建仓日，建仓当笔总盈亏按其收盘价结算。
  const openingCandle = candles.find(candle => candle.date >= row.date), openingDay = openingCandle?.date;
  const trades: Trade[] = [{ date: row.date, side: '建仓', ...opening, ...openingFill, shares, capitalUsed, pnl: cash + shares * (openingCandle?.close ?? opening.price) - openingAmount }];
  const series: EquityPoint[] = [];
  // 当日适用的参数：取第一个截止日不早于当日的历史段，否则用当前参数。
  const stages = adjustments.params ?? [];
  const paramsAt = (date: string) => stages.find(stage => date <= stage.until) ?? row;
  const buy = (date: string, modelPrice: number, gridAmount: number) => {
    const fill = fillPrice(date, modelPrice), tradePrice = fill.price;
    const amountFill = fillLot(date, lotQuantity(modelPrice, gridAmount), modelPrice, tradePrice);
    if (!(amountFill.quantity > 0)) return false; // 每格金额买不起一手，不成交
    const amount = amountFill.amount, fee = commission(row.code, amount);
    shares += amountFill.quantity; cost += amount + fee; cash -= amount + fee; capitalUsed += amount; maxCapital = Math.max(maxCapital, capitalUsed);
    lastTrade = tradePrice; lastTradeDate = date; buys++;
    trades.push({ date, side: '买入', ...fill, ...amountFill, shares, capitalUsed, pnl: cash + shares * tradePrice - openingAmount });
    return true;
  };
  const sell = (date: string, modelPrice: number, gridAmount: number) => {
    const fill = fillPrice(date, modelPrice), tradePrice = fill.price;
    // 持仓不足一次成交的份额时按实际持仓全部卖出；修正后的卖出份额同样不能超过当前全部持仓。
    const amountFill = fillLot(date, Math.min(shares, lotQuantity(modelPrice, gridAmount)), modelPrice, tradePrice), quantity = Math.min(shares, amountFill.quantity);
    if (quantity > 0) {
      const proceeds = quantity * tradePrice, netProceeds = proceeds - commission(row.code, proceeds) - proceeds * taxRate, unitCost = cost / shares;
      shares -= quantity; cash += netProceeds; capitalUsed -= proceeds; realized += netProceeds - quantity * unitCost; cost -= quantity * unitCost;
      lastTrade = tradePrice; lastTradeDate = date; sells++;
      trades.push({ date, side: '卖出', ...fill, ...amountFill, amount: proceeds, quantity, shares, capitalUsed, pnl: cash + shares * tradePrice - openingAmount });
    }
    return quantity > 0; // 没有持仓可卖时不成交
  };
  // 自上次成交（或续跑锚点）起的最低价/最高价，成交入账后清空。
  let runLow: number | undefined, runHigh: number | undefined;
  for (const candle of candles) {
    // 建仓日只按建仓价建立初始仓位，不读取当日高低价，也不触发网格。
    if (candle.date !== openingDay) {
      // 续跑锚点：备份日之后的第一个交易日起，以备份时最上面一条的价格为上次成交价，并重新累计最低/最高价。
      if (!anchored && candle.date > adjustments.anchor!.after) { lastTrade = adjustments.anchor!.price; anchored = true; runLow = runHigh = undefined; }
      const params = paramsAt(candle.date), gridAmount = params.gridAmount ?? row.gridAmount, low = tick(candle.low), high = tick(candle.high);
      runLow = Math.min(runLow ?? low, low); runHigh = Math.max(runHigh ?? high, high);
      const buyArmed = runLow <= tick(lastTrade - params.step), sellArmed = runHigh >= tick(lastTrade + params.step);
      const buyTrigger = tick(runLow + params.rebound), sellTrigger = tick(runHigh - params.pullback);
      const within = (price: number) => tick(Math.min(high, Math.max(low, price)));
      // 一根日线不能得知先后顺序；同日两侧均满足时沿用买入优先、每日最多一笔的保守约定。
      // 锚点之后用户删除过成交的日期视为“当天没有成交”，上次成交价保持不变，网格从此前的真实成交继续（价格仍计入极值）。
      let traded = false;
      if (anchored && skipAfterAnchor.has(candle.date)) { /* 不成交 */ }
      else if (buyArmed && high >= buyTrigger) traded = buy(candle.date, within(buyTrigger), gridAmount);
      else if (sellArmed && low <= sellTrigger) traded = sell(candle.date, within(sellTrigger), gridAmount);
      if (traded) runLow = runHigh = undefined;
    }
    series.push({ date: candle.date, current: candle.close, positionValue: shares * candle.close, capitalUsed, pnl: cash + shares * candle.close - openingAmount });
  }
  // 锚点之后没有更晚的交易日：锚点价格就是当前的上次成交价。
  if (!anchored) lastTrade = adjustments.anchor!.price;
  const current = candles.at(-1)?.close ?? opening.price, value = cash + shares * current;
  // 已跌破（突破）步长线、等待反弹（回落）时，预计下次买入（卖出）价是“最低点 + 反弹”（“最高点 − 回落”）；否则是步长线 ± 反弹/回落。
  const lowSince = runLow !== undefined && runLow <= tick(lastTrade - row.step) ? runLow : undefined;
  const highSince = runHigh !== undefined && runHigh >= tick(lastTrade + row.step) ? runHigh : undefined;
  const nextBuy = lowSince !== undefined ? tick(lowSince + row.rebound) : tick(lastTrade - row.step + row.rebound);
  const nextSell = highSince !== undefined ? tick(highSince - row.pullback) : tick(lastTrade + row.step - row.pullback);
  return {
    range: candles.length ? `${candles[0].date} ～ ${candles.at(-1)!.date}` : row.date,
    current, lastTradeDate, lastTrade, nextBuy, nextSell, buyTrigger: nextBuy, sellTrigger: nextSell, lowSince, highSince,
    pnl: value - openingAmount, value, realized, maxCapital, buys, sells, trades, series, position: shares,
  };
}

/**
 * 当前持仓市值 = 持仓份额 × 当前价。注意 result.value 是“现金流累计 + 持仓市值”的总资产净值，不能当作持仓市值；
 * 早期保存的记录没有 position，用资金曲线最后一天的持仓市值（同样是份额 × 收盘价）兜底。
 */
export const holdingValue = (result: GridResult) =>
  typeof result.position === 'number' ? result.position * result.current : (result.series?.at(-1)?.positionValue ?? 0);

/** 备份当前数据：冻结输入与关键结果，不含逐日曲线与成交明细（对比时用冻结的输入重新计算）。 */
export function createBackup(record: SavedRecord): Backup {
  const { result, row } = record, last = result.series?.at(-1);
  return {
    id: crypto.randomUUID(), at: new Date().toISOString(), date: last?.date ?? marketToday(),
    price: result.current, pnl: result.pnl, holding: holdingValue(result), position: result.position ?? 0,
    capital: last?.capitalUsed ?? 0, maxCapital: result.maxCapital, buys: result.buys, sells: result.sells,
    lastTrade: result.lastTrade, lastTradeDate: result.lastTradeDate, rules: RULES_VERSION,
    row: { name: row.name, code: row.code, date: row.date, initialPrice: row.initialPrice, initialAmount: row.initialAmount, initialShares: row.initialShares, step: row.step, rebound: row.rebound, pullback: row.pullback, gridAmount: row.gridAmount },
    priceOverrides: record.priceOverrides, amountOverrides: record.amountOverrides, sharesOverrides: record.sharesOverrides, paramHistory: record.paramHistory,
    manualTrades: record.manualTrades, removedTrades: record.removedTrades,
  };
}

/** 纯网格续跑：用备份时冻结的输入在最新行情上重算，备份日之后完全按网格买卖（不含之后的手动微调），从备份时最上面一条的价格出发。 */
export function replayBackup(backup: Backup, candles: Candle[]): GridResult {
  return calculateGrid(backup.row, candles, { ...backupAdjustments(backup), anchor: { after: backup.date, price: backup.lastTrade } });
}

const backupAdjustments = (backup: Backup): Adjustments => ({
  price: backup.priceOverrides, amount: backup.amountOverrides, shares: backup.sharesOverrides, params: backup.paramHistory,
  manual: backup.manualTrades, removed: backup.removedTrades, resim: false, // 备份是冻结的快照，不随新口径变化
});

/**
 * 备份日及之前的成交被修正后，按修正后的数据重算“备份时”的快照（总盈亏、持仓、占用本金、上次成交价等），
 * 让对比表的“备份时”列与备份视图保持一致；上次成交价同时是纯网格续跑的起点。
 */
export function refreshBackupSnapshot(backup: Backup, candles: Candle[]): Backup {
  const result = calculateGrid(backup.row, candles.filter(candle => candle.date <= backup.date), backupAdjustments(backup));
  return {
    ...backup, price: result.current, pnl: result.pnl, holding: holdingValue(result), position: result.position ?? 0,
    capital: result.series.at(-1)?.capitalUsed ?? backup.capital, maxCapital: result.maxCapital, buys: result.buys, sells: result.sells,
    lastTrade: result.lastTrade, lastTradeDate: result.lastTradeDate, rules: RULES_VERSION,
  };
}

/** 备份的快照是按旧规则算的：按当前规则重算并返回新备份；已是最新规则则返回 undefined。 */
export function upgradeBackup(backup: Backup, candles: Candle[]): Backup | undefined {
  return (backup.rules ?? 1) < RULES_VERSION ? refreshBackupSnapshot(backup, candles) : undefined;
}

/** 建仓的实际价格与金额：详情页修正过建仓成交后以修正值为准，否则为创建时填写的设置值。 */
export function openingOf(record: SavedRecord): { price: number; amount: number } {
  const opening = record.result.trades?.find(trade => trade.side === '建仓');
  return { price: opening?.price ?? record.row.initialPrice, amount: opening?.amount ?? record.row.initialAmount };
}

/**
 * 网格模拟 + 手动增删叠加。
 * 只针对列表最上面（最新）的一行重新计算，中间行的增删不影响其他成交行（只扣减/追加它们自己的影响）。
 * 叠加后如果最新一行不是模拟的最后一笔——手动录入了更新的成交，或删掉了最新的网格成交——
 * 就以它的成交价为锚点，其后的交易日按网格重新模拟；它之后被删除过的成交日视为“当天没有成交”（当时它们都是最后一行）。
 * 这样“预计下次买卖价”已被触及时，列表里也会有对应的成交，与备份续跑的口径一致。
 */
export function calculateGrid(row: GridParams, candles: Candle[], adjustments: Adjustments = {}): GridResult {
  const base = simulateGrid(row, candles, adjustments), ledger = applyLedger(row, base, adjustments);
  if (adjustments.resim === false || adjustments.anchor) return ledger;
  const top = ledger.trades.at(-1)!;
  if (!top.manual && top.date === base.lastTradeDate) return ledger;
  const resumed = simulateGrid(row, candles, { ...adjustments, anchor: { after: top.date, price: top.price }, skip: adjustments.removed });
  return applyLedger(row, resumed, adjustments, true);
}

/**
 * 叠加手动增删的成交：
 * - 只影响总盈亏、持仓、占用本金、最多使用本金与资金曲线；已有成交行的成交本身（日期、价格、份额）保持模拟结果不变，
 *   但它们的累计列（成交后持仓、当时占用本金、当时总盈亏）会叠加此前的手动增删。
 * - 手动记录自身的成交后持仓、占用本金、当时盈亏，按“模拟结果在该日的状态 + 此前所有增删的累计影响”自动算出。
 * - 只有位于列表最上面（最新）的一条决定下一格买卖价的基准：新增了更新的记录，或删掉了最新的成交，才改变上次成交价；
 *   calculateGrid 会以最新一行为锚点把其后的交易日按网格重新模拟，本函数只负责叠加。
 */
function applyLedger(row: GridParams, base: GridResult, adjustments: Adjustments, anchoredOnTop = false): GridResult {
  const manual = adjustments.manual ?? [], removed = new Set(adjustments.removed ?? []);
  const gridRemoved = base.trades.filter((trade, index) => index > 0 && !trade.manual && removed.has(trade.date));
  if (!manual.length && !gridRemoved.length) return base;
  const taxRate = isEtf(row.code) ? 0 : STOCK_SELL_TAX_RATE;
  const openingAmount = base.trades[0].amount;
  // 一笔成交对现金、持仓、占用本金的影响；sign = -1 表示撤销这笔成交。
  const effect = (side: string, amount: number, quantity: number, sign: 1 | -1) => {
    const buy = side === '买入';
    return {
      ds: (buy ? quantity : -quantity) * sign,
      dcash: (buy ? -amount - commission(row.code, amount) : amount - commission(row.code, amount) - amount * taxRate) * sign,
      dcap: (buy ? amount : -amount) * sign,
      dbuys: (buy ? 1 : 0) * sign, dsells: (buy ? 0 : 1) * sign,
    };
  };
  type Change = ReturnType<typeof effect> & { date: string; order: number; seq: number; manual?: ManualTrade };
  const changes: Change[] = [];
  gridRemoved.forEach(trade => changes.push({ ...effect(trade.side, trade.amount, trade.quantity ?? trade.amount / trade.price, -1), date: trade.date, order: 0, seq: changes.length }));
  manual.forEach(item => changes.push({ ...effect(item.side, item.price * item.shares, item.shares, 1), date: item.date, order: 1, seq: changes.length, manual: item }));
  changes.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || a.seq - b.seq);

  // 模拟结果在某日的状态：取当日或此前最后一笔模拟成交的持仓、占用本金与现金。
  const baseAt = (date: string) => {
    let index = 0;
    base.trades.forEach((trade, i) => { if (trade.date <= date) index = i; });
    const trade = base.trades[index];
    return { shares: trade.shares, capitalUsed: trade.capitalUsed ?? 0, cash: index === 0 ? -commission(row.code, openingAmount) : trade.pnl + openingAmount - trade.shares * trade.price };
  };
  const manualRows: Trade[] = [];
  let cumulative = { ds: 0, dcash: 0, dcap: 0 };
  for (const change of changes) {
    cumulative = { ds: cumulative.ds + change.ds, dcash: cumulative.dcash + change.dcash, dcap: cumulative.dcap + change.dcap };
    const item = change.manual;
    if (!item) continue;
    const start = baseAt(item.date), sharesAfter = start.shares + cumulative.ds;
    manualRows.push({
      manual: true, id: item.id, date: item.date, side: item.side, price: item.price, amount: item.price * item.shares, quantity: item.shares,
      shares: sharesAfter, capitalUsed: start.capitalUsed + cumulative.dcap,
      pnl: start.cash + cumulative.dcash + sharesAfter * item.price - openingAmount,
    });
  }
  // 模拟成交行：成交本身（日期、价格、份额）不变，但“成交后持仓 / 当时占用本金 / 当时总盈亏”是累计值，
  // 要叠加此前（日期更早）的手动增删，否则排在手动成交之后的网格成交会显示成“没有这笔手动成交”的数字。
  // 当日盈亏按成交价估值，与手动行、资金曲线的算法一致。
  const gridRows = base.trades.filter((trade, index) => index === 0 || !removed.has(trade.date)).map(trade => {
    const earlier = changes.filter(change => change.date < trade.date);
    if (!earlier.length) return trade;
    const ds = earlier.reduce((sum, change) => sum + change.ds, 0), dcash = earlier.reduce((sum, change) => sum + change.dcash, 0), dcap = earlier.reduce((sum, change) => sum + change.dcap, 0);
    return { ...trade, shares: trade.shares + ds, capitalUsed: (trade.capitalUsed ?? 0) + dcap, pnl: trade.pnl + dcash + ds * trade.price };
  });
  // 列表按日期排序：同一天模拟成交在前、手动记录在后。
  const trades = [...gridRows, ...manualRows].sort((a, b) => a.date.localeCompare(b.date));

  const total = changes.reduce((sum, change) => ({ ds: sum.ds + change.ds, dcash: sum.dcash + change.dcash, dbuys: sum.dbuys + change.dbuys, dsells: sum.dsells + change.dsells }), { ds: 0, dcash: 0, dbuys: 0, dsells: 0 });
  // 曲线：自增删当日起逐日叠加累计影响。
  let pointer = 0, run = { ds: 0, dcash: 0, dcap: 0 };
  const series = base.series.map(point => {
    while (pointer < changes.length && changes[pointer].date <= point.date) {
      run = { ds: run.ds + changes[pointer].ds, dcash: run.dcash + changes[pointer].dcash, dcap: run.dcap + changes[pointer].dcap };
      pointer++;
    }
    return { ...point, positionValue: point.positionValue + run.ds * point.current, capitalUsed: point.capitalUsed + run.dcap, pnl: point.pnl + run.dcash + run.ds * point.current };
  });
  const delta = total.dcash + total.ds * base.current;

  // 下一格基准：列表最上面一条不是模拟的最后一笔时，以它的成交价为上次成交价。
  const top = trades.at(-1)!;
  const topIsBaseLast = !top.manual && top.date === base.lastTradeDate;
  const lastTrade = topIsBaseLast ? base.lastTrade : top.price, lastTradeDate = topIsBaseLast ? base.lastTradeDate : top.date;
  // 模拟已经就是从最新一行出发（它是模拟最后一笔，或已以它为锚点重新模拟）时，沿用模拟里跟踪到的极值与预计买卖价；
  // 否则（备份口径、最新一行是手动成交且没有重新模拟）按“上次成交价 ∓ 步长 ± 反弹/回落”估算。
  const fromSimulation = topIsBaseLast || anchoredOnTop;
  const nextBuy = fromSimulation ? base.nextBuy : tick(lastTrade - row.step + row.rebound), nextSell = fromSimulation ? base.nextSell : tick(lastTrade + row.step - row.pullback);
  return {
    ...base, trades, series, lastTrade, lastTradeDate, nextBuy, nextSell, buyTrigger: nextBuy, sellTrigger: nextSell,
    lowSince: fromSimulation ? base.lowSince : undefined, highSince: fromSimulation ? base.highSince : undefined,
    pnl: base.pnl + delta, value: base.value + delta, position: (base.position ?? 0) + total.ds,
    maxCapital: Math.max(...series.map(point => point.capitalUsed)),
    buys: base.buys + total.dbuys, sells: base.sells + total.dsells,
  };
}

// ---------- 当前状态 ----------

export type GridStatus = { tone: 'buy' | 'sell' | 'idle'; reached: boolean; label: string; detail: string; gap: number };

/**
 * 当前状态：显示现价离下一笔买入/卖出价较近的一侧及差距。
 * 已跌破（突破）步长线、等待反弹（回落）时显示“待反弹”（“待回落”），差距是现价到“最低点 + 反弹”（“最高点 − 回落”）的距离；
 * 还没到步长线时显示“距买入价/卖出价”，差距是现价到“步长线 ± 反弹/回落”的距离。
 */
export function gridStatus(record: SavedRecord): GridStatus | null {
  const { result } = record, current = result.current;
  if (!(current > 0)) return null;
  const buyGap = (result.nextBuy - current) / current, sellGap = (result.nextSell - current) / current;
  const buyArmed = result.lowSince !== undefined, sellArmed = result.highSince !== undefined;
  const candidates: GridStatus[] = [
    { tone: 'buy', reached: buyArmed, label: buyArmed ? '待反弹' : '距买入价', detail: formatPercent(buyGap), gap: buyGap },
    { tone: 'sell', reached: sellArmed, label: sellArmed ? '待回落' : '距卖出价', detail: formatPercent(sellGap), gap: sellGap },
  ];
  return candidates.sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))[0];
}

// ---------- 记录存储 ----------

export const readRecords = () => readJson<SavedRecord[]>(RECORDS_KEY, []);
/** 真正添加了网格的记录（不含关注记录）。 */
export const readGridRecords = () => readRecords().filter(item => !item.watch && !isEtfReviewMeta(item));
export const watchIdOf = (code: string) => `watch-${code.trim()}`;
/** 新建关注记录：没有网格，row/result 只是占位；row.date 取一年前，作为曲线默认起点。 */
export function newWatchRecord(code: string, name: string, today: string): SavedRecord {
  const begin = new Date(`${today}T00:00:00Z`); begin.setUTCFullYear(begin.getUTCFullYear() - 1);
  return {
    id: watchIdOf(code), savedAt: new Date().toISOString(), watch: true,
    row: { name: name || code, code: code.trim(), date: begin.toISOString().slice(0, 10), initialPrice: 0, initialAmount: 0, step: 0, rebound: 0, pullback: 0, gridAmount: 0 },
    result: { range: '', current: 0, lastTradeDate: '', lastTrade: 0, nextBuy: NaN, nextSell: NaN, buyTrigger: 0, sellTrigger: 0, pnl: 0, value: 0, realized: 0, maxCapital: 0, buys: 0, sells: 0, trades: [], series: [] },
  };
}
/** 本机里这个代码最合适的记录：优先有网格的（取最近修改的），其次关注记录。 */
export function recordByCode(code: string): SavedRecord | undefined {
  const same = readRecords().filter(item => item.row.code.trim() === code.trim());
  const latest = (list: SavedRecord[]) => [...list].sort((a, b) => stamp(b) - stamp(a))[0];
  return latest(same.filter(item => !item.watch)) ?? latest(same);
}
/** 保存回测记录：记录优先于缓存，额度已满时先清理缓存再重试一次；仍失败则抛出，由调用方处理，不静默丢数据。 */
export const writeRecords = (records: SavedRecord[]) => {
  const text = JSON.stringify(records);
  try { localStorage.setItem(RECORDS_KEY, text); } catch { evictCaches(); localStorage.setItem(RECORDS_KEY, text); }
};
/** 只替换指定记录，读取最新列表后再写，避免覆盖其它页面同时做的修改。 */
export function saveRecord(record: SavedRecord) {
  const records = readRecords();
  writeRecords(records.some(item => item.id === record.id) ? records.map(item => item.id === record.id ? record : item) : [record, ...records]);
}

/** 用最新行情重算一条记录（沿用其手动修正）；行情不可用时返回原记录。不改 updatedAt，不影响云同步的新旧判断。 */
export async function refreshRecord(record: SavedRecord, quotes?: Map<string, Quote>): Promise<SavedRecord> {
  const candles = await getCandles(record.row.code, record.row.date);
  const quote = (quotes ?? await fetchQuotes([record.row.code])).get(record.row.code.trim());
  const merged = mergeQuote(candles, quote);
  if (!merged.length) return record;
  return { ...record, result: calculateGrid(record.row, merged, adjustmentsOf(record)) };
}

/** 批量刷新：所有标的的实时报价合并为一次请求，日线按代码共享缓存。单条失败时保留原结果。 */
export async function refreshRecords(records: SavedRecord[]): Promise<SavedRecord[]> {
  const quotes = await fetchQuotes(records.map(record => record.row.code));
  const outcomes = await Promise.allSettled(records.map(record => refreshRecord(record, quotes)));
  return outcomes.map((outcome, index) => outcome.status === 'fulfilled' ? outcome.value : records[index]);
}

// ---------- 云同步 ----------

const stamp = (item: { updatedAt?: string; savedAt: string }) => new Date(item.updatedAt ?? item.savedAt).valueOf();
const isTombstone = (item: CloudItem): item is Tombstone => (item as Tombstone).deleted === true;
export const readSyncKey = () => (localStorage.getItem(SYNC_KEY_STORAGE) ?? '').trim();

async function cloudRequest(token: string, body?: unknown): Promise<CloudItem[]> {
  const response = await fetch(SYNC_ENDPOINT, {
    method: body ? 'PUT' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(body ? '写入云端记录失败' : '读取云端记录失败');
  return body ? [] : ((await response.json()).records ?? []) as CloudItem[];
}

/**
 * 从云端读取已保存的前复权日K（Worker 每个交易日收盘后更新）。返回 null 表示云端不可用或数据不能直接采用：
 * 没有同步密钥、请求失败/超时、没有数据，或云端回填的起点晚于所需起点（说明还没回填到那么早）。
 * 最早一根日K 晚于 from 本身不算问题——标的可能上市较晚，只要 coveredFrom 已覆盖 from 即可。
 */
async function fetchDailyBars(code: string, from: string): Promise<Candle[] | null> {
  const token = readSyncKey();
  if (token.length < 16) return null;
  try {
    const response = await fetch(`${SYNC_ENDPOINT}/daily?code=${encodeURIComponent(code)}&from=${from}&adjust=qfq`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) return null;
    const payload = await response.json() as { coveredFrom: string | null; bars: { date: string; open?: number; close: number; high: number; low: number; volume?: number }[] };
    if (!payload.bars?.length || !payload.coveredFrom || payload.coveredFrom > from) return null;
    return payload.bars.map(bar => ({ date: bar.date, open: Number.isFinite(bar.open) ? bar.open! : bar.close, close: bar.close, high: bar.high, low: bar.low, ...(Number.isFinite(bar.volume) ? { volume: bar.volume } : {}) }));
  } catch { return null; }
}

/** 分析笔记里的结论（短期、中期最终判断），由 scripts/sync-note-analysis.mjs 写入云端。 */
export type NoteAnalysis = { slug: string; title: string; asOf: string; short: string; mid: string };

/**
 * 从云端读取多个标的的分析结论。没有同步密钥、请求失败/超时、或旧版 Worker 没有这个接口时返回空结果，
 * 调用方显示“—”即可，不影响其余功能；没有对应笔记的标的不在结果里。
 */
export async function fetchNoteAnalysis(codes: string[]): Promise<Map<string, NoteAnalysis>> {
  const result = new Map<string, NoteAnalysis>();
  const token = readSyncKey();
  const unique = [...new Set(codes.map(code => code.trim()).filter(code => /^\d{6}$/.test(code)))].slice(0, 50);
  if (token.length < 16 || !unique.length) return result;
  try {
    const response = await fetch(`${SYNC_ENDPOINT}/analysis?codes=${unique.join(',')}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) return result;
    const payload = await response.json() as { analysis?: Record<string, Partial<NoteAnalysis>> };
    for (const [code, item] of Object.entries(payload.analysis ?? {})) {
      if (item && typeof item.slug === 'string' && typeof item.short === 'string' && typeof item.mid === 'string') {
        result.set(code, { slug: item.slug, title: String(item.title ?? ''), asOf: String(item.asOf ?? ''), short: item.short, mid: item.mid });
      }
    }
  } catch { /* 云端不可用时显示“—” */ }
  return result;
}

export type CloudPremium = { rate: number; referenceNav?: number; quoteDate: string };

/**
 * 读取云端历史 ETF 折溢价，按与每日笔记一致的 code|date 键返回。
 * 没有同步密钥、请求失败或返回无效数据时返回空 Map，不阻断复盘页其余内容。
 */
export async function fetchCloudPremiums(codes: string[], from: string, to?: string): Promise<Map<string, CloudPremium>> {
  const result = new Map<string, CloudPremium>();
  const token = readSyncKey();
  const unique = [...new Set(codes.map(code => code.trim()).filter(code => /^\d{6}$/.test(code)))];
  if (token.length < 16 || !unique.length) return result;
  for (let index = 0; index < unique.length; index += 50) {
    const batch = unique.slice(index, index + 50);
    try {
      const range = `codes=${batch.join(',')}&from=${encodeURIComponent(from)}${to ? `&to=${encodeURIComponent(to)}` : ''}`;
      const response = await fetch(`${SYNC_ENDPOINT}/premium?${range}`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) continue;
      const payload = await response.json() as {
        premiums?: { code?: unknown; date?: unknown; premiumRate?: unknown; referenceNav?: unknown }[];
      };
      for (const row of payload.premiums ?? []) {
        const code = String(row.code ?? ''), date = String(row.date ?? ''), rate = Number(row.premiumRate);
        if (!batch.includes(code) || !DATE_RE.test(date) || !Number.isFinite(rate)) continue;
        const referenceNav = Number(row.referenceNav);
        result.set(noteKey(code, date), {
          rate,
          ...(Number.isFinite(referenceNav) && referenceNav > 0 ? { referenceNav } : {}),
          quoteDate: date,
        });
      }
    } catch { /* 单批云端不可用时保留其他批次结果 */ }
  }
  return result;
}

/**
 * 一次从云端读取多个标的的四年前复权最高/最低价（由云端日K 聚合）。没有同步密钥、请求失败/超时、或旧版 Worker 没有这个接口时返回空结果；
 * 云端没有的标的（未回填、未保存）不在结果里，调用方对它们回退到 getFourYearExtremes 直连。
 */
export async function fetchCloudExtremes(codes: string[]): Promise<Map<string, { high: number; low: number }>> {
  const result = new Map<string, { high: number; low: number }>();
  const token = readSyncKey();
  if (token.length < 16 || !codes.length) return result;
  try {
    const response = await fetch(`${SYNC_ENDPOINT}/daily/extremes?codes=${codes.join(',')}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) return result;
    const payload = await response.json() as { extremes?: Record<string, { high: number; low: number }> };
    for (const [code, range] of Object.entries(payload.extremes ?? {})) if (Number.isFinite(range.high) && Number.isFinite(range.low)) result.set(code, { high: range.high, low: range.low });
  } catch { /* 云端不可用时由调用方回退直连 */ }
  return result;
}

export type MinuteBar = { ts: string; open: number; close: number; high: number; low: number; volume: number };

/** 从云端读取已同步的 1 分钟线（Worker 每个交易日收盘后抓取）。from/to 为 YYYYMMDD，adjust 默认前复权。 */
export async function fetchMinuteBars(code: string, from: string, to: string, adjust: 'qfq' | 'none' = 'qfq'): Promise<MinuteBar[]> {
  const token = readSyncKey();
  if (token.length < 16) throw new Error('请先在「ETF 复盘」或「网格列表」页填写同步密钥。');
  const response = await fetch(`${SYNC_ENDPOINT}/minute?code=${encodeURIComponent(code)}&from=${from}&to=${to}&adjust=${adjust}`, {
    headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(response.status === 401 ? '同步密钥无效。' : '读取分钟线失败。');
  return ((await response.json()).bars ?? []) as MinuteBar[];
}

/**
 * 直连读取行情源最新 640 根分钟线，用作云端尚未写入当天数据时的兜底。
 * 行情源返回未复权价格；调用方若已有云端前复权数据，可用同一时间点的价差换算当天数据。
 */
export async function fetchLatestMinuteBars(code: string): Promise<MinuteBar[]> {
  const symbol = symbolOf(code);
  const response = await fetch(`https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${symbol},m1,,640`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('读取当天分钟线失败。');
  const payload = await response.json() as { data?: Record<string, { m1?: unknown[][] }> };
  return (payload.data?.[symbol]?.m1 ?? []).map(bar => ({
    ts: String(bar[0]), open: Number(bar[1]), close: Number(bar[2]), high: Number(bar[3]), low: Number(bar[4]), volume: Number(bar[5]),
  })).filter(bar => /^\d{12}$/.test(bar.ts) && [bar.open, bar.close, bar.high, bar.low, bar.volume].every(Number.isFinite));
}

/** 当天分钟线尚未入库时，按当前详情页标的手动补抓一次。 */
export async function syncMinuteBars(code: string): Promise<void> {
  const token = readSyncKey();
  if (token.length < 16) throw new Error('请先在「ETF 复盘」或「网格列表」页填写同步密钥。');
  const response = await fetch(`${SYNC_ENDPOINT}/minute/sync?code=${encodeURIComponent(code.trim())}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('补取当天分钟线失败。');
}

export type MinuteStatus = {
  lastSuccessAt: number | null; lastFailure: { at: number; error: string | null } | null; stale: boolean;
  gaps: { date: string; bars: number; missing: number }[];
};

/** 读取分钟线健康状态：最近成功/失败的抓取、是否长时间没有成功抓取，以及最近 30 天内的缺口日期。 */
export async function fetchMinuteStatus(code: string): Promise<MinuteStatus> {
  const token = readSyncKey();
  if (token.length < 16) throw new Error('缺少同步密钥');
  const response = await fetch(`${SYNC_ENDPOINT}/minute/status?code=${encodeURIComponent(code)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('读取分钟线状态失败');
  return await response.json() as MinuteStatus;
}

/** 删除记录：写入删除标记（墓碑），同步时让其它设备上的同一记录也被删除，避免被云端旧数据“复活”。 */
export function removeRecords(ids: string[]) {
  const now = new Date().toISOString(), deleted = readJson<Record<string, string>>(DELETED_KEY, {});
  for (const id of ids) deleted[id] = now;
  writeJson(DELETED_KEY, deleted);
  writeRecords(readRecords().filter(item => !ids.includes(item.id)));
}

/** 全量同步：本机记录、本机删除标记与云端合并，同一 id 以修改/删除时间较新者为准，结果同时写回云端和本机。 */
export async function syncAll(token: string): Promise<SavedRecord[]> {
  let localMetaBefore: EtfReviewMeta | null = null;
  try { localMetaBefore = readMeta(); } catch { /* 元数据存储不可用时仍继续同步网格记录 */ }
  const remote = await cloudRequest(token);
  // 请求期间其他标签或用户可能继续编辑，合并时重新读取，不能只使用请求前的快照。
  try { localMetaBefore = mergeMeta(localMetaBefore, readMeta()); } catch { /* 保留已经读取的本机版本。 */ }
  const tombstones: Tombstone[] = Object.entries(readJson<Record<string, string>>(DELETED_KEY, {})).map(([id, at]) => ({ id, savedAt: at, updatedAt: at, deleted: true }));
  const merged = new Map<string, CloudItem>();
  for (const item of [...readRecords(), ...tombstones, ...remote]) {
    const previous = merged.get(item.id);
    if (!previous || stamp(item) >= stamp(previous)) merged.set(item.id, item);
  }
  const values = [...merged.values()];
  const split = splitCloudItems(values);
  const records = split.records as SavedRecord[];
  const mergedMeta = localMetaBefore || split.meta ? mergeMeta(localMetaBefore, split.meta) : null;
  if (mergedMeta) {
    try { writeMeta(mergedMeta); } catch { /* 元数据写入失败不应阻断网格记录同步 */ }
  }
  // 墓碑保留 180 天，足够其它设备同步到删除；过期后清理，避免占满云端 200 条上限。
  const alive = (split.tombstones as Tombstone[]).filter(item => Date.now() - stamp(item) < TOMBSTONE_TTL);
  await cloudRequest(token, { records: [...records, ...alive, ...(mergedMeta ? [mergedMeta] : [])] });
  writeRecords(records);
  writeJson(DELETED_KEY, Object.fromEntries(alive.map(item => [item.id, item.updatedAt])));
  return records;
}

/** 单向上传本机快照。云端保留合并保护，本机记录完全不变，不先拉取云端。 */
export async function uploadAll(token: string): Promise<{ uploaded: number; skipped: string[] }> {
  const tombstones: Tombstone[] = Object.entries(readJson<Record<string, string>>(DELETED_KEY, {}))
    .filter(([, at]) => Date.now() - Date.parse(at) < TOMBSTONE_TTL)
    .map(([id, at]) => ({ id, savedAt: at, updatedAt: at, deleted: true }));
  const records = [...readRecords(), ...tombstones, readMeta()];
  const response = await fetch(SYNC_ENDPOINT, {
    method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ records }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('上传失败，本机数据未改变');
  const result = await response.json() as { skipped?: string[] };
  return { uploaded: records.length, skipped: result.skipped ?? [] };
}

/** 单向拉取：只读云端，安全合并到本机，不执行任何云端写入。 */
export async function pullAll(token: string): Promise<SavedRecord[]> {
  const remote = await cloudRequest(token);
  const localMeta = readMeta();
  const tombstones: Tombstone[] = Object.entries(readJson<Record<string, string>>(DELETED_KEY, {})).map(([id, at]) => ({ id, savedAt: at, updatedAt: at, deleted: true }));
  const merged = new Map<string, CloudItem>();
  for (const item of [...readRecords(), ...tombstones, ...remote]) {
    const previous = merged.get(item.id);
    if (!previous || stamp(item) >= stamp(previous)) merged.set(item.id, item);
  }
  const split = splitCloudItems([...merged.values()]);
  const meta = mergeMeta(localMeta, split.meta);
  const records = split.records as SavedRecord[];
  const alive = (split.tombstones as Tombstone[]).filter(item => Date.now() - stamp(item) < TOMBSTONE_TTL);
  writeMeta(meta);
  writeRecords(records);
  writeJson(DELETED_KEY, Object.fromEntries(alive.map(item => [item.id, item.updatedAt])));
  return records;
}

/** 读取云端里这条记录；云端版本比本机新（修改时间更晚）时返回云端版本，否则（没有同步密钥、读取失败、云端没有或不比本机新）返回 undefined。不写本机，由调用方决定。 */
export async function pullRecord(id: string): Promise<SavedRecord | undefined> {
  const token = readSyncKey();
  if (token.length < 16) return undefined;
  try {
    const remote = (await cloudRequest(token)).find(item => item.id === id);
    if (!remote || isTombstone(remote) || isEtfReviewMeta(remote)) return undefined;
    const local = readRecords().find(item => item.id === id);
    return !local || stamp(remote) > stamp(local) ? remote : undefined;
  } catch { return undefined; }
}

/** 云端里这个代码的记录（优先有网格的，取最近修改的，其次关注记录）；没有同步密钥、读取失败或没有时返回 undefined。不写本机。 */
export async function pullByCode(code: string): Promise<SavedRecord | undefined> {
  const token = readSyncKey();
  if (token.length < 16) return undefined;
  try {
    const same = (await cloudRequest(token)).filter((item): item is SavedRecord => !isTombstone(item) && !isEtfReviewMeta(item) && item.row?.code?.trim() === code.trim());
    const latest = (list: SavedRecord[]) => [...list].sort((a, b) => stamp(b) - stamp(a))[0];
    return latest(same.filter(item => !item.watch)) ?? latest(same);
  } catch { return undefined; }
}

/** 只把一条记录合并进云端（云端版本更新时不覆盖）；返回需要提示的失败信息，成功时为空字符串。what 是提示里对本次改动的称呼。 */
export async function pushCloudPayload(item: { id: string; updatedAt?: string; savedAt: string }, what: string): Promise<string> {
  const token = readSyncKey();
  if (token.length < 16) return `${what}已保存到本机；尚未设置同步密钥，未同步到云端。`;
  try {
    const remote = await cloudRequest(token);
    const existing = remote.find(remoteItem => remoteItem.id === item.id);
    if (existing && stamp(existing) > stamp(item)) return `云端有更新的版本，本次${what}未上传，请到「ETF 复盘」或「网格列表」页手动同步。`;
    await cloudRequest(token, { records: existing ? remote.map(remoteItem => remoteItem.id === item.id ? item : remoteItem) : [item, ...remote] });
    return '';
  } catch {
    return `${what}已保存到本机，但同步云端失败，请稍后在「ETF 复盘」或「网格列表」页手动同步。`;
  }
}

export async function pushRecord(record: SavedRecord, what = '修正'): Promise<string> {
  return pushCloudPayload(record, what);
}

// ---------- 资金曲线 ----------

/**
 * 屏蔽复制：页面内容不可选中，复制/剪切、右键菜单、移动端长按菜单和拖拽都被拦截。
 * 输入框仍可正常输入和粘贴；同步密钥和 data-allow-copy 区域允许复制。
 * 注意：前端屏蔽只能降低随手复制的可能，挡不住查看源码、开发者工具或截图。
 */
export function blockCopy() {
  if (typeof document === 'undefined' || document.documentElement.classList.contains('no-copy')) return;
  document.documentElement.classList.add('no-copy');
  const style = document.createElement('style');
  style.textContent = '.no-copy, .no-copy * { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }'
    + '.no-copy input, .no-copy textarea, .no-copy select { -webkit-user-select: text; user-select: text; }'
    + '.no-copy [data-allow-copy], .no-copy [data-allow-copy] * { -webkit-user-select: text; user-select: text; -webkit-touch-callout: default; }';
  document.head.append(style);
  const closest = (target: EventTarget | null, selector: string) => (target instanceof Element ? target : null)?.closest(selector) ?? null;
  const inField = (target: EventTarget | null) => !!closest(target, 'input, textarea, select');
  const keyField = (target: EventTarget | null) => !!closest(target, '#sync-key');
  const allowCopy = (target: EventTarget | null) => !!closest(target, '[data-allow-copy]');
  for (const type of ['copy', 'cut']) document.addEventListener(type, event => { if (!keyField(event.target) && !allowCopy(event.target)) event.preventDefault(); }, true);
  for (const type of ['contextmenu', 'selectstart', 'dragstart']) document.addEventListener(type, event => { if (!inField(event.target) && !allowCopy(event.target)) event.preventDefault(); }, true);
}

/**
 * 图表按容器实际宽度绘制（最大 920），文字保持原始大小；窄屏（手机）时收紧左右留白，无需横向滚动，
 * 这样手指横向拖动才能一直用于十字光标。容器尺寸变化（如旋转屏幕）时自动重绘。
 */
const resizeObservers = new WeakMap<SVGSVGElement, ResizeObserver>();
function chartWidthOf(svg: SVGSVGElement) { return Math.max(320, Math.min(920, Math.round(svg.parentElement?.clientWidth || 920))); }
function watchResize(svg: SVGSVGElement, width: number, draw: () => void) {
  resizeObservers.get(svg)?.disconnect();
  if (!svg.parentElement || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => { if (Math.abs(chartWidthOf(svg) - width) > 8) draw(); });
  observer.observe(svg.parentElement);
  resizeObservers.set(svg, observer);
}

/**
 * 移动端触摸加固：长按不弹出复制/选择菜单（禁用文字选中与系统长按菜单，并拦截 contextmenu），
 * 竖向滑动仍然滚动页面（touch-action: pan-y），手指按下即显示十字光标、左右拖动跟随。
 */
function hardenTouch(svg: SVGSVGElement) {
  for (const [name, value] of [['user-select', 'none'], ['-webkit-user-select', 'none'], ['-webkit-touch-callout', 'none'], ['-webkit-tap-highlight-color', 'transparent'], ['touch-action', 'pan-y']]) svg.style.setProperty(name, value);
  svg.oncontextmenu = event => { event.preventDefault(); return false; };
}

/**
 * 绘制走势图，分上下两张图并共用同一条时间轴：
 * 上图“价格”（日K线：红涨绿跌，加预计买入/卖出价与步长线），下图“资金”（持仓市值、占用本金阶梯线、总盈亏）。
 * 各自有边框、标题和纵轴，不再把两套刻度叠在一起；十字光标与备份点竖线同时穿过两张图。
 * 时间轴以 candles（显示用日线）为准，可通过 range 截取区间；区间可以早于建仓日，此时建仓前只有K线、资金线留空。
 * 资金数值始终是回测的累计值，区间只决定显示哪些日期。
 */
// macdTrades：在日K上标 MACD收盘卖策略的买卖点（金叉次日开盘买、死叉当日收盘卖），调用方需传入上市以来的日线。
// kd10Trades：创业板择时买卖点（择时 + B+KD10，见 plan-trades.ts / kd10-signals.ts），择时用 ratioPoints.r2，需上市以来的日线。
// 返回本次画出的买卖方案（供页面在图下方统计盈亏）。
// r2：创业板择时（研究中的 R2：创业板 ÷ 红利，与其 20 日均线比较）；h1：沪深300择时（研究中的 H1：沪深300 指数 ÷ 红利）。
// 各自在 MACD 上方单独一张副图，熊市（偏防守）日期同时在 K 线图铺底色（创业板灰、沪深300蓝）；数据由调用方经 ratioPoints 传入。
// h1Trades：沪深300择时买卖点（择时牛市金叉次日开盘买、熊市不开新仓、死叉当日收盘卖），见 plan-trades.ts。
export type ChartIndicators = { macd?: boolean; band?: boolean; ma10?: boolean; ma20?: boolean; macdTrades?: boolean; kd10Trades?: boolean; volume?: boolean; turnoverTrend?: boolean; b20?: boolean; b55?: boolean; b120?: boolean; r2?: boolean; h1?: boolean; h1Trades?: boolean };
export type RatioPanels = { r2?: RatioPoint[]; h1?: RatioPoint[] };
const RATIO_PANELS = [
  { key: 'r2', name: '创业板择时', label: '创业板 ÷ 红利', shadeColor: '#94a3b8', shadeName: '灰底' },
  { key: 'h1', name: '沪深300择时', label: '沪深300 ÷ 红利', shadeColor: '#60a5fa', shadeName: '蓝底' },
] as const;

export function renderEquityChart(svg: SVGSVGElement, series: EquityPoint[], nextBuy: number | undefined, nextSell: number | undefined, trades: Trade[] = [], marker?: { date: string; label: string }, gridStep?: { down: number; up: number }, candles: Candle[] = [], range?: { from?: string; to?: string }, levels?: Levels, fib?: Fib, showGrid = true, indicators: ChartIndicators = {}, ratioPoints: RatioPanels = {}, turnover?: ReadonlyMap<string, TurnoverTrendPoint>, b20?: B20Series): PlanResult[] {
  const bars = candles.filter(candle => (!range?.from || candle.date >= range.from) && (!range?.to || candle.date <= range.to));
  // 没有网格的关注记录：series 为空、不画预计买卖线，只显示K线与叠加内容。
  const noGrid = !series.length && !showGrid;
  if (!noGrid && (!series.length || !Number.isFinite(nextBuy) || !Number.isFinite(nextSell))) { svg.innerHTML = '<text x="460" y="150" text-anchor="middle" fill="#94a3b8" font-size="13">暂无完整曲线数据</text>'; return []; }
  if (!bars.length) { svg.innerHTML = '<text x="460" y="150" text-anchor="middle" fill="#94a3b8" font-size="13">所选区间内没有行情数据</text>'; return []; }
  const buyLevel = nextBuy ?? NaN, sellLevel = nextSell ?? NaN;
  const width = chartWidthOf(svg), compact = width < 600, left = compact ? 56 : 62, right = compact ? 70 : 70, chartWidth = width - left - right;
  watchResize(svg, width, () => renderEquityChart(svg, series, nextBuy, nextSell, trades, marker, gridStep, candles, range, levels, fib, showGrid, indicators, ratioPoints, turnover, b20));
  // 副图（MACD、波段顶底）夹在价格图与资金图之间；指标用全部已取日线计算（含区间之前的预热数据），只显示区间内的部分。
  const offset = Math.max(0, candles.indexOf(bars[0]));
  const closesAll = candles.map(candle => candle.close);
  // 10 / 20 日均线：用全部已取日线计算，区间开头也有值（调用方会多取一段预热日线）；不足 n 根时为空。
  const maOf = (n: number) => closesAll.map((_, i) => i >= n - 1 ? closesAll.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n : null);
  const ma10 = indicators.ma10 ? maOf(10) : undefined, ma20 = indicators.ma20 ? maOf(20) : undefined;
  // 临界价线不随 MACD / 10 日线开关隐藏：详情页左上角浮层始终给出这两个价，图上也始终画线对应。
  const macdEst = candles.length && bars.at(-1) === candles.at(-1) ? macdEstimate(candles, isLiveBar(candles.at(-1)!.date)) : undefined;
  const ma10Est = candles.length && bars.at(-1) === candles.at(-1) ? maEstimate(candles, 10, isLiveBar(candles.at(-1)!.date)) : undefined;
  const macd = indicators.macd ? macdSeries(closesAll) : undefined, band = indicators.band ? etfBand(closesAll) : undefined;
  const panelHeight = compact ? 72 : 90, panelGap = 30;
  const priceTop = 30, priceHeight = compact ? 220 : 280;
  // 成交量副图紧贴价格图下方；区间内没有任何成交量数据（旧缓存、数据源缺失）时不画。
  const showVolume = !!indicators.volume && bars.some(bar => Number.isFinite(bar.volume)), volumeHeight = compact ? 50 : 64;
  const volumeTop = priceTop + priceHeight + 26;
  const turnoverPoints = indicators.turnoverTrend && turnover ? bars.map(bar => turnover.get(bar.date)) : [];
  const turnoverValues = turnoverPoints.flatMap(point => point ? [point.weighted] : []);
  const showTurnover = turnoverValues.length > 0;
  const turnoverTop = (showVolume ? volumeTop + volumeHeight : priceTop + priceHeight) + panelGap;
  // 申赎篮子宽度 B20 / B55 / B120：只有调用方传入已核验快照（目前仅 159593）时才画，排在成交额加权趋势之后；
  // 三个周期同一副图、同一 0–100% 刻度，各自开关；按日期对齐 K 线，缺失断线。
  const bShown = b20 ? B_WINDOWS.filter(n => indicators[`b${n}`] && b20.periods.has(n)) : [];
  const bPoints = new Map(bShown.map(n => [n, bars.map(bar => b20!.periods.get(n)!.points.get(bar.date))]));
  const bWindows = bShown.filter(n => bPoints.get(n)!.some(Boolean));
  const showB20 = bWindows.length > 0;
  const b20Top = turnoverTop + (showTurnover ? panelHeight + panelGap : 0);
  // 风格比值按日期对齐到显示中的日线，排在成交量、成交额加权趋势和 B20 下方。
  let ratioTop = b20Top + (showB20 ? panelHeight + panelGap : 0);
  const ratios = RATIO_PANELS.flatMap(panel => {
    const byDate = new Map((ratioPoints[panel.key] ?? []).map(point => [point.date, point]));
    if (!indicators[panel.key] || !bars.some(bar => byDate.has(bar.date))) return [];
    const top = ratioTop; ratioTop += panelHeight + panelGap;
    return [{ ...panel, top, points: bars.map(bar => byDate.get(bar.date)) }];
  });
  const macdTop = ratioTop, bandTop = macdTop + (macd ? panelHeight + panelGap : 0);
  const indicatorBottom = band ? bandTop + panelHeight : macd ? macdTop + panelHeight : ratioTop - panelGap;
  const moneyTop = indicatorBottom + 38, moneyHeight = noGrid ? 0 : 150, plotBottom = noGrid ? indicatorBottom : moneyTop + moneyHeight, height = plotBottom + 30;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  hardenTouch(svg);
  const count = bars.length, slot = chartWidth / count;
  // 供页面的拖动 / 缩放手势把指针位置换算成日线根数（viewBox 坐标）。
  Object.assign(svg.dataset, { plotLeft: String(left), plotWidth: String(chartWidth), plotCount: String(count), viewWidth: String(width) });
  const seriesByDate = new Map(series.map(point => [point.date, point]));
  const points = bars.map(bar => seriesByDate.get(bar.date)); // 建仓日之前为 undefined
  const visible = points.filter((point): point is EquityPoint => !!point);
  // 资金：始终包含 0 轴；价格：包含K线最高/最低价与预计买卖价。
  const values = visible.flatMap(point => [point.positionValue, point.capitalUsed, point.pnl]);
  const min = Math.min(0, ...values), max = Math.max(0, ...values), span = max - min || 1, yMin = min - span * .06, yMax = max + span * .06;
  // 预计买卖线隐藏时不再参与纵轴范围。
  // 显示中的均线也纳入纵轴，避免区间开头均线远离K线时画出图外。
  const maShown = [ma10, ma20].flatMap(ma => ma ? bars.map((_, index) => ma[offset + index]).filter((v): v is number => v !== null) : []);
  const barMin = Math.min(...bars.map(bar => bar.low), ...(showGrid ? [buyLevel] : []), ...maShown), barMax = Math.max(...bars.map(bar => bar.high), ...(showGrid ? [sellLevel] : []), ...maShown);
  // 支撑/压力区间：与“K线与买卖价范围向两侧各扩 15%”有重叠的纳入纵轴（只取窗口内的部分，超出的裁剪），完全在窗口外的不撑大纵轴，改在边缘用箭头提示。
  const zoneWindow = (barMax - barMin || Math.max(barMax * .02, .01)) * .15, windowLow = barMin - zoneWindow, windowHigh = barMax + zoneWindow;
  const zones = (['support', 'resistance'] as const).flatMap(kind => (levels?.[kind] ?? []).map((level, index) => ({ kind, name: `${kind === 'support' ? 'S' : 'R'}${index + 1}`, index, ...level })));
  const zonesIn = zones.filter(zone => zone.high >= windowLow && zone.low <= windowHigh);
  const zonesAbove = zones.filter(zone => zone.low > windowHigh), zonesBelow = zones.filter(zone => zone.high < windowLow);
  // 斐波那契位同理：窗口内的纳入纵轴，窗口外的在边缘提示。
  const fibAll = fib ? fibLines(fib) : [];
  const fibIn = fibAll.filter(line => line.price >= windowLow && line.price <= windowHigh);
  const fibAbove = fibAll.filter(line => line.price > windowHigh), fibBelow = fibAll.filter(line => line.price < windowLow);
  // 纵轴范围纳入两条临界价线，缩放到短区间时也画得出来。
  const estPrices = [macdEst?.price, ma10Est?.price].filter((price): price is number => price !== undefined && Number.isFinite(price) && price > 0);
  const priceMinRaw = Math.min(barMin, ...zonesIn.map(zone => Math.max(zone.low, windowLow)), ...fibIn.map(line => line.price), ...estPrices), priceMaxRaw = Math.max(barMax, ...zonesIn.map(zone => Math.min(zone.high, windowHigh)), ...fibIn.map(line => line.price), ...estPrices);
  const priceSpan = priceMaxRaw - priceMinRaw || Math.max(priceMaxRaw * .02, .01), priceMin = priceMinRaw - priceSpan * .08, priceMax = priceMaxRaw + priceSpan * .08;
  const x = (index: number) => left + (index + .5) * slot; // K线居中于各自的槽位
  const y = (value: number) => moneyTop + (yMax - value) / (yMax - yMin) * moneyHeight;
  const priceY = (value: number) => priceTop + (priceMax - value) / (priceMax - priceMin) * priceHeight;
  // 资金线只在有回测数据的日期上画（建仓日起连续）。
  const firstIndex = points.findIndex(Boolean);
  const path = (valueOf: (point: EquityPoint) => number) => points.map((point, index) => point ? `${index === firstIndex ? 'M' : 'L'}${x(index).toFixed(1)},${y(valueOf(point)).toFixed(1)}` : '').join('');
  // 占用本金只在成交日跳变：先沿上一日数值水平延伸，到成交日再竖直跳到新值（阶梯线）。
  const capitalPath = points.map((point, index) => point ? (index === firstIndex ? `M${x(index).toFixed(1)},${y(point.capitalUsed).toFixed(1)}` : `H${x(index).toFixed(1)}V${y(point.capitalUsed).toFixed(1)}`) : '').join('');
  // 简约风格：不画方框，只留很淡的横向网格线和每张图的底线；标题与刻度统一用中性灰。
  const frame = (top: number, h: number) => `<line x1="${left}" x2="${width - right}" y1="${top + h}" y2="${top + h}" stroke="#e2e8f0"/>`;
  // key：带 key 的标题悬停时换成该日对应数据（成交量、MACD 等显示在各自图的左上角），移开后恢复说明文字。
  const title = (top: number, text: string, color: string, key?: string) => `<text${key ? ` class="ptitle-${key}"` : ''} x="${left}" y="${top - 10}" fill="${color}" font-size="11" font-weight="600">${text}</text>`;
  // skipY：与 0 轴太近的刻度标签不画，避免和“0”标签重叠。
  const ticks = (lo: number, hi: number, top: number, h: number, format: (value: number) => string, color: string, skipY?: number) => Array.from({ length: 4 }, (_, index) => {
    const value = lo + (hi - lo) * index / 3, yy = top + (hi - value) / (hi - lo) * h;
    if (skipY !== undefined && Math.abs(yy - skipY) < 12) return `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="#f1f5f9"/>`;
    return `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="#f1f5f9"/><text x="${left - 8}" y="${yy + 4}" text-anchor="end" fill="${color}" font-size="10">${format(value)}</text>`;
  }).join('');
  // 0 轴：实线、深色，并在纵轴上标出“0”，盈亏正负一目了然。
  const zero = `<line x1="${left}" x2="${width - right}" y1="${y(0)}" y2="${y(0)}" stroke="#475569" stroke-width="1.3"/><text x="${left - 8}" y="${y(0) + 4}" text-anchor="end" fill="#334155" font-size="10" font-weight="700">0</text>`;
  const level = (value: number, color: string, label: string) => `<line x1="${left}" x2="${width - right}" y1="${priceY(value)}" y2="${priceY(value)}" stroke="${color}" stroke-width="1" stroke-dasharray="4 3"/><text x="${width - right + 8}" y="${priceY(value) + 4}" fill="${color}" font-size="10" font-weight="500">${label} ${value.toFixed(3)}</text>`;
  // 步长线：从预计买入价向下、预计卖出价向上，按“步长 − 反弹/回落”的间距逐格延伸，直到覆盖区间内的最低/最高价。
  const lowPrice = Math.min(...bars.map(bar => bar.low)), highPrice = Math.max(...bars.map(bar => bar.high));
  const stepLines = (from: number, gap: number, dir: 1 | -1, limit: number, color: string) => {
    if (!(gap > 0) || !Number.isFinite(gap)) return '';
    const pixelGap = gap / (priceMax - priceMin) * priceHeight;
    if (pixelGap < 3) return ''; // 过密时不画，避免糊成一片
    let out = '';
    for (let k = 1, value = from + dir * gap; k <= 80 && (dir < 0 ? value >= limit - gap * .5 : value <= limit + gap * .5); k++, value = from + dir * gap * (k)) {
      const yy = priceY(value);
      if (yy < priceTop || yy > priceTop + priceHeight) continue;
      out += `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="${color}" stroke-width=".8" stroke-dasharray="2 4" opacity=".7"/>`;
    }
    return out;
  };
  const ZONE_COLORS = { support: ['#0d9488', '#0f766e'], resistance: ['#ea580c', '#c2410c'] } as const; // [填充/线, 文字]
  // 强度（弱/中/强）用三种视觉量一起表达：填充透明度、边线宽度与虚实、标签星级
  const STRENGTH_FILL = [.07, .15, .26], STRENGTH_EDGE = [.6, .9, 1.6], STRENGTH_LINE = [1, 1.4, 2.2], STRENGTH_STARS = ['★☆☆', '★★☆', '★★★'];
  const strengthIndex = (zone: { strength?: LevelStrength }) => (zone.strength ?? DEFAULT_STRENGTH) - 1;
  const zoneText = (zone: { name: string; low: number; high: number; note?: string; strength?: LevelStrength }) => `${zone.name} ${STRENGTH_STARS[strengthIndex(zone)]} ${zone.low === zone.high ? zone.low.toFixed(3) : `${zone.low.toFixed(3)}~${zone.high.toFixed(3)}`}${zone.note ? ` ${zone.note}` : ''}`;
  const priceBottom = priceTop + priceHeight;
  const zoneBands = zonesIn.map(zone => {
    const [color] = ZONE_COLORS[zone.kind], top = Math.max(priceTop, priceY(Math.min(zone.high, priceMax))), bottom = Math.min(priceBottom, priceY(Math.max(zone.low, priceMin)));
    if (zone.low === zone.high) return `<line x1="${left}" x2="${width - right}" y1="${top.toFixed(1)}" y2="${top.toFixed(1)}" stroke="${color}" stroke-width="${STRENGTH_LINE[strengthIndex(zone)]}" opacity=".85"/>`;
    return `<rect x="${left}" y="${top.toFixed(1)}" width="${chartWidth}" height="${Math.max(1, bottom - top).toFixed(1)}" fill="${color}" fill-opacity="${STRENGTH_FILL[strengthIndex(zone)]}"/>`
      + [top, bottom].map(yy => `<line x1="${left}" x2="${width - right}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${color}" stroke-width="${STRENGTH_EDGE[strengthIndex(zone)]}" opacity="${[.4, .6, .9][strengthIndex(zone)]}"${strengthIndex(zone) === 0 ? ' stroke-dasharray="3 3"' : ''}/>`).join('');
  }).join('');
  // 标签靠左、垂直方向居中在色带内（右侧留给买/卖标签）；色带或价格线太窄、装不下一行字时画在上方；仍重叠的依次下移 11px 避让。窄屏（手机）不带备注，避免超出图宽。
  let lastLabelY = -Infinity;
  const zoneLabels = [...zonesIn].sort((a, b) => b.high - a.high).map(zone => {
    const [, textColor] = ZONE_COLORS[zone.kind], top = Math.max(priceTop, priceY(Math.min(zone.high, priceMax))), bottom = Math.min(priceBottom, priceY(Math.max(zone.low, priceMin)));
    let yy = bottom - top >= 12 ? (top + bottom) / 2 + 3 : top - 3; // 9px 字体的基线比垂直中心低约 3px
    yy = Math.max(yy, lastLabelY + 11, priceTop + 8); lastLabelY = yy;
    return `<text x="${left + 6}" y="${yy.toFixed(1)}" fill="${textColor}" font-size="9" font-weight="600">${zoneText(compact ? { ...zone, note: undefined } : zone)}</text>`;
  }).join('');
  // 完全在价格范围之外的区间：在价格图上/下边缘用箭头与编号提示（靠右，避开左侧标签与备份点标注）。
  const edgeNote = (list: typeof zones, above: boolean) => [...list].sort((a, b) => above ? a.low - b.low : b.high - a.high).map((zone, order) =>
    `<text x="${width - right - 6}" y="${above ? priceTop + 10 + order * 11 : priceBottom - 4 - order * 11}" text-anchor="end" fill="${ZONE_COLORS[zone.kind][1]}" font-size="9" font-weight="600">${above ? '▲' : '▼'} ${zoneText(zone)}</text>`).join('');
  const zoneEdges = edgeNote(zonesAbove, true) + edgeNote(zonesBelow, false);
  // 斐波那契：细虚线（回撤紫、延长玫红）+ 靠右的「比例 价格」标签，与手动色带区分；标签从上到下依次避让 10px。
  const FIB_COLORS = { retr: '#7c3aed', ext: '#db2777' } as const;
  const fibText = (line: FibLine) => `${line.kind === 'ext' ? '延' : '回'} ${line.ratio} ${line.price.toFixed(3)}`;
  let lastFibY = -Infinity;
  const fibSvg = [...fibIn].sort((a, b) => b.price - a.price).map(line => {
    const yy = priceY(line.price), color = FIB_COLORS[line.kind];
    const labelY = Math.max(yy - 2, lastFibY + 10, priceTop + 8); lastFibY = labelY;
    return `<line x1="${left}" x2="${width - right}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${color}" stroke-width="1" stroke-dasharray="${line.kind === 'ext' ? '6 3' : '2 3'}" opacity=".85"/>`
      + `<text x="${width - right - 4}" y="${labelY.toFixed(1)}" text-anchor="end" fill="${color}" font-size="9" font-weight="600">${fibText(line)}</text>`;
  }).join('');
  const fibEdge = (list: FibLine[], above: boolean) => [...list].sort((a, b) => above ? a.price - b.price : b.price - a.price).map((line, order) =>
    `<text x="${left + 6}" y="${above ? priceTop + 10 + order * 11 : priceBottom - 4 - order * 11}" fill="${FIB_COLORS[line.kind]}" font-size="9" font-weight="600">${above ? '▲' : '▼'} ${fibText(line)}</text>`).join('');
  // 起终点在区间内时各画一个小圆点标记。
  const fibAnchors = fib ? [fib.start, fib.end].map((point, order) => {
    const index = point.date ? bars.findIndex(bar => bar.date === point.date) : -1;
    return index >= 0 && point.price >= priceMin && point.price <= priceMax ? `<circle cx="${x(index).toFixed(1)}" cy="${priceY(point.price).toFixed(1)}" r="3.5" fill="#fff" stroke="#7c3aed" stroke-width="1.6"><title>${order ? '终点' : '起点'} ${point.price.toFixed(3)}</title></circle>` : '';
  }).join('') : '';
  const BUY_COLOR = '#2563eb', SELL_COLOR = '#9333ea', UP_COLOR = '#ef4444', DOWN_COLOR = '#16a34a'; // K线红涨绿跌，买卖线避开红绿
  const stepSvg = gridStep && showGrid ? stepLines(buyLevel, gridStep.down, -1, lowPrice, BUY_COLOR) + stepLines(sellLevel, gridStep.up, 1, highPrice, SELL_COLOR) : '';
  const labels = [0, Math.floor((count - 1) / 2), count - 1].map((index, order) => `<text x="${x(index)}" y="${plotBottom + 18}" text-anchor="${count > 1 ? (order === 0 ? 'start' : order === 2 ? 'end' : 'middle') : 'middle'}" fill="#94a3b8" font-size="10">${bars[index].date}</text>`).join('');
  // K线：影线 + 实体，收盘不低于开盘为红；实体至少 1px，开盘等于收盘时仍可见。
  const bodyWidth = Math.max(1, Math.min(14, slot * .62));
  const candleSvg = bars.map((bar, index) => {
    const color = bar.close >= bar.open ? UP_COLOR : DOWN_COLOR, xx = x(index);
    const top = priceY(Math.max(bar.open, bar.close)), bottom = priceY(Math.min(bar.open, bar.close));
    return `<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${priceY(bar.high).toFixed(1)}" y2="${priceY(bar.low).toFixed(1)}" stroke="${color}" stroke-width="1"/>`
      + `<rect x="${(xx - bodyWidth / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bodyWidth.toFixed(1)}" height="${Math.max(1, bottom - top).toFixed(1)}" fill="${color}"/>`;
  }).join('');
  // MACD收盘卖买卖点：用全部已取日线计算（前 120 根只预热），买 ▲ 画在当日最低价下方，卖 ▼ 画在当日最高价上方；
  // 最后一根金叉、尚未成交时画空心 ▲ 表示下一交易日开盘待买。
  const macdTrades = indicators.macdTrades ? macdCloseSignals(candles) : undefined;
  const tradeName = '收盘卖策略';
  const TRADE_BUY = '#2563eb', TRADE_SELL = '#9333ea';
  const barIndexOf = new Map(bars.map((bar, index) => [bar.date, index]));
  const tradeSignalOf = new Map((macdTrades?.signals ?? []).map(signal => [signal.date, signal]));
  const triangle = (xx: number, yy: number, up: boolean, size: number) => `M${xx.toFixed(1)},${yy.toFixed(1)}l${-size},${(up ? 1 : -1) * size * 1.6}h${size * 2}z`;
  const markSize = Math.max(4.5, Math.min(6.5, slot * .5));
  const tradeMarkSvg = macdTrades ? macdTrades.signals.map(signal => {
    const index = barIndexOf.get(signal.date);
    if (index === undefined) return '';
    const bar = bars[index], buy = signal.side === 'buy';
    const tip = buy ? `MACD 金叉（${signal.signalDate}）次日开盘买 ${signal.price.toFixed(3)}` : signal.signalDate !== signal.date ? `MACD 死叉（${signal.signalDate}，买入当天不能卖）次日开盘卖 ${signal.price.toFixed(3)}` : `MACD 死叉当日收盘卖 ${signal.price.toFixed(3)}${signal.ret !== undefined ? ` · 本笔 ${formatPercent(signal.ret)}` : ''}`;
    return `<path d="${triangle(x(index), buy ? priceY(bar.low) + 4 : priceY(bar.high) - 4, buy, markSize)}" fill="${buy ? TRADE_BUY : TRADE_SELL}" stroke="#fff" stroke-width=".8"><title>${tip}</title></path>`;
  }).join('') + (macdTrades.pendingBuy && macdTrades.pendingBuy.signalDate === bars.at(-1)!.date
    ? `<path d="${triangle(x(count - 1), priceY(bars.at(-1)!.low) + 4, true, markSize)}" fill="#fff" stroke="${TRADE_BUY}" stroke-width="1.2"><title>MACD 金叉，下一交易日开盘待买</title></path>` : '') : '';
  // 两套波段方案（创业板择时 = 择时+B+KD10；沪深300择时 = 择时+只认金叉）：▲ 买画在最低价下方、▼ 卖画在最高价上方，
  // 比 MACD收盘卖的标记更靠外、两套之间再错开；买到卖画连线（赚红亏绿），价格图底部画持仓色带；最后一根产生买入信号时画空心 ▲。
  const plans = [...(indicators.kd10Trades ? [cybPlan(candles, ratioPoints.r2 ?? [])] : []), ...(indicators.h1Trades ? [hsPlan(candles, ratioPoints.h1 ?? [])] : [])];
  const PLAN_COLOR: Record<PlanKey, { buy: string; sell: string }> = { cyb: { buy: '#0d9488', sell: '#ea580c' }, hs: { buy: '#0284c7', sell: '#c026d3' }, macd: { buy: '#2563eb', sell: '#9333ea' } };
  const planSignalOf = new Map(plans.map(plan => [plan.key, new Map(plan.signals.map(signal => [signal.date, signal]))]));
  const planTip = (name: string, signal: PlanSignal) => signal.side === 'buy'
    ? `${name}：${signal.reason}（${signal.signalDate}）次日开盘买 ${signal.price.toFixed(3)}`
    : `${name}：${signal.reason}${signal.signalDate !== signal.date ? `（${signal.signalDate}，买入当天不能卖）次日开盘卖` : '当日收盘卖'} ${signal.price.toFixed(3)}${signal.ret !== undefined ? ` · 本笔 ${formatPercent(signal.ret)}` : ''}`;
  const planMarkSvg = plans.map((plan, order) => {
    const color = PLAN_COLOR[plan.key], gap = (macdTrades ? 14 : 4) + order * 11, bandY = priceBottom - 5 - order * 16;
    const first = bars[0].date, last = bars.at(-1)!.date, lastClose = bars.at(-1)!.close;
    const clampIndex = (date: string) => date < first ? 0 : date > last ? count - 1 : barIndexOf.get(date) ?? bars.findIndex(bar => bar.date >= date);
    let holds = '', labelEnd = -Infinity;
    for (let k = 0; k < plan.signals.length; k++) {
      const buy = plan.signals[k];
      if (buy.side !== 'buy' || buy.date > last) continue;
      const sell = plan.signals[k + 1]?.side === 'sell' ? plan.signals[k + 1] : undefined;
      if (sell && sell.date < first) continue;
      const from = clampIndex(buy.date), to = sell ? clampIndex(sell.date) : count - 1, sellPrice = sell ? sell.price : lastClose, ret = sellPrice / buy.price - 1;
      const holdColor = !sell ? color.buy : ret >= 0 ? '#dc2626' : '#16a34a';
      const tip = `${plan.name} 持仓 ${buy.date} → ${sell ? sell.date : '至今'}：${buy.price.toFixed(3)} → ${sellPrice.toFixed(3)}（${sell ? '本笔' : '浮动'} ${formatPercent(ret)}）`;
      const x1 = x(from), x2 = x(to);
      holds += `<g><title>${tip}</title><rect x="${(x1 - slot / 2).toFixed(1)}" y="${bandY}" width="${Math.max(2, x2 - x1 + slot).toFixed(1)}" height="5" fill="${holdColor}" opacity=".55"/>`
        + `<line x1="${x1.toFixed(1)}" y1="${priceY(buy.price).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${priceY(sellPrice).toFixed(1)}" stroke="${holdColor}" stroke-width="1.6" stroke-dasharray="${sell ? 'none' : '4 3'}" opacity=".85"/></g>`;
      // 每笔盈亏直接标在持仓色带上方；与前一个标签挤在一起时省略（放大后会显示，悬停色带仍可看）
      const text = `${ret >= 0 ? '+' : ''}${(ret * 100).toFixed(1)}%`, textWidth = text.length * 5.4, center = (x1 + x2) / 2;
      if (center - textWidth / 2 > labelEnd + 2) {
        labelEnd = center + textWidth / 2;
        holds += `<text x="${center.toFixed(1)}" y="${bandY - 2}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${holdColor === color.buy ? color.buy : ret >= 0 ? '#b91c1c' : '#15803d'}" stroke="#fff" stroke-width="2.5" paint-order="stroke" pointer-events="none">${text}</text>`;
      }
    }
    const marks = plan.signals.map(signal => {
      const index = barIndexOf.get(signal.date);
      if (index === undefined) return '';
      const bar = bars[index], buy = signal.side === 'buy';
      return `<path d="${triangle(x(index), buy ? priceY(bar.low) + gap : priceY(bar.high) - gap, buy, markSize)}" fill="${buy ? color.buy : color.sell}" stroke="#fff" stroke-width=".8"><title>${planTip(plan.name, signal)}</title></path>`;
    }).join('');
    const pending = plan.pendingBuy && plan.pendingBuy.signalDate === last
      ? `<path d="${triangle(x(count - 1), priceY(bars.at(-1)!.low) + gap, true, markSize)}" fill="#fff" stroke="${color.buy}" stroke-width="1.2"><title>${plan.name}：${plan.pendingBuy.reason}，下一交易日开盘待买</title></path>` : '';
    return holds + marks + pending;
  }).join('');
  // 备份点：在备份日画一条竖线（穿过两张图）并标注，便于区分备份时的数据与之后按网格续跑的走向；备份日不在区间内时不画。
  const markerIndex = marker && marker.date >= bars[0].date ? bars.findIndex(bar => bar.date >= marker.date) : -1;
  const markerSvg = marker && markerIndex >= 0
    ? `<line x1="${x(markerIndex)}" x2="${x(markerIndex)}" y1="${priceTop}" y2="${plotBottom}" stroke="#0ea5e9" stroke-width="1" stroke-dasharray="4 3"/><text x="${x(markerIndex) + (markerIndex > count * .8 ? -5 : 5)}" y="${priceTop + 11}" text-anchor="${markerIndex > count * .8 ? 'end' : 'start'}" fill="#0ea5e9" font-size="10" font-weight="600">${marker.label}</text>` : '';
  const noMoney = visible.length ? '' : `<text x="${(left + width - right) / 2}" y="${moneyTop + moneyHeight / 2}" text-anchor="middle" fill="#94a3b8" font-size="12">${noGrid ? '还没有添加网格，没有资金数据' : '所选区间在建仓日之前，没有资金数据'}</text>`;
  const MACD_COLORS = { dif: '#2563eb', dea: '#f59e0b' };
  let macdSvg = '', macdLo = 0, macdHi = 1;
  const macdY = (value: number) => macdTop + (macdHi - value) / (macdHi - macdLo) * panelHeight;
  if (macd) {
    const idx = bars.map((_, index) => offset + index), vals = idx.flatMap(i => [macd.dif[i], macd.dea[i], macd.hist[i]]);
    const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), pad = (hi - lo || 1e-6) * .08; macdLo = lo - pad; macdHi = hi + pad;
    const histSvg = idx.map((i, index) => { const value = macd.hist[i], y0 = macdY(0), y1 = macdY(value); return `<rect x="${(x(index) - Math.max(.5, slot * .3)).toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${Math.max(1, slot * .6).toFixed(1)}" height="${Math.max(.5, Math.abs(y1 - y0)).toFixed(1)}" fill="${value >= 0 ? UP_COLOR : DOWN_COLOR}" opacity=".55"/>`; }).join('');
    const line = (arr: number[], color: string) => `<path d="${idx.map((i, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${macdY(arr[i]).toFixed(1)}`).join('')}" fill="none" stroke="${color}" stroke-width="1.1"/>`;
    // 金叉 / 死叉：收盘后 DIF 上穿 / 下穿 DEA 的那一天，在副图上标小三角
    const crosses = idx.map((i, index) => {
      if (i < 1) return '';
      const now = macd.dif[i] > macd.dea[i], before = macd.dif[i - 1] > macd.dea[i - 1];
      if (now === before) return '';
      const yy = macdY(macd.dif[i]), xx = x(index);
      return now ? `<path d="M${xx.toFixed(1)},${(yy + 2).toFixed(1)}l4,7h-8Z" fill="${UP_COLOR}"><title>金叉 ${bars[index].date}</title></path>` : `<path d="M${xx.toFixed(1)},${(yy - 2).toFixed(1)}l4,-7h-8Z" fill="${DOWN_COLOR}"><title>死叉 ${bars[index].date}</title></path>`;
    }).join('');
    // 只有区间末端就是最新一根时，才给出预估：盘中估今天收盘，收盘后估下一交易日
    const crossText = macdEst ? ` · ${macdEst.forToday ? '今日收盘' : '下一交易日'}${macdEst.bull ? '死叉' : '金叉'}价 ≈ ${macdEst.price.toFixed(3)}（较现价 ${((macdEst.price / macdEst.lastClose - 1) * 100).toFixed(2)}%）` : '';
    macdSvg = title(macdTop, `MACD(12,26,9) · DIF 蓝 / DEA 橙 / 柱 2×(DIF−DEA)${crossText}`, '#475569', 'macd') + frame(macdTop, panelHeight)
      + `<line x1="${left}" x2="${width - right}" y1="${macdY(0).toFixed(1)}" y2="${macdY(0).toFixed(1)}" stroke="#cbd5e1"/>` + histSvg + line(macd.dif, MACD_COLORS.dif) + line(macd.dea, MACD_COLORS.dea) + crosses
      + ticks(macdLo, macdHi, macdTop, panelHeight, value => value.toFixed(3), '#94a3b8');
  }
  let bandSvg = '';
  const bandY = (value: number) => bandTop + (100 - value) / 100 * panelHeight;
  if (band) {
    const vals = bars.map((_, index) => band[offset + index]);
    let d = '', pen = false;
    vals.forEach((value, index) => { if (value === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${bandY(value).toFixed(1)}`; pen = true; });
    // 同花顺画法：低于 30 从 30 画红柱到波段值，高于 70 从 70 画绿柱到波段值
    const sticks = vals.map((value, index) => {
      if (value === null || (value >= BAND_LOW && value <= BAND_HIGH)) return '';
      const from = value < BAND_LOW ? BAND_LOW : BAND_HIGH, y0 = bandY(from), y1 = bandY(value);
      return `<rect x="${(x(index) - Math.max(.5, slot * .3)).toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${Math.max(1, slot * .6).toFixed(1)}" height="${Math.max(.5, Math.abs(y1 - y0)).toFixed(1)}" fill="${value < BAND_LOW ? UP_COLOR : DOWN_COLOR}" opacity=".7"/>`;
    }).join('');
    const guide = (value: number, color: string) => `<line x1="${left}" x2="${width - right}" y1="${bandY(value)}" y2="${bandY(value)}" stroke="${color}" stroke-width="1" stroke-dasharray="4 3"/><text x="${left - 8}" y="${bandY(value) + 4}" text-anchor="end" fill="${color}" font-size="10">${value}</text>`;
    bandSvg = title(bandTop, '波段顶底（同花顺复现，13 日）· 低于 30 红柱 / 高于 70 绿柱', '#475569', 'band') + frame(bandTop, panelHeight)
      + guide(BAND_HIGH, DOWN_COLOR) + guide(BAND_LOW, UP_COLOR) + sticks + `<path d="${d}" fill="none" stroke="#334155" stroke-width="1.1"/>`;
  }
  // 偏防守（比值在 20 日均线下方）的日子：K 线图和比值副图都铺浅灰底；连续日期合并成一个矩形。
  const ratioSvg = ratios.map(({ key, name, label, top, points, shadeColor, shadeName }) => {
    const runs: [number, number][] = [];
    points.forEach((point, index) => { if (point && point.bull === false) { const last = runs.at(-1); if (last && last[1] === index - 1) last[1] = index; else runs.push([index, index]); } });
    const shade = (y0: number, h: number, opacity: number) => runs.map(([from, to]) => `<rect x="${(x(from) - slot / 2).toFixed(1)}" y="${y0}" width="${((to - from + 1) * slot).toFixed(2)}" height="${h}" fill="${shadeColor}" opacity="${opacity}"/>`).join('');
    const vals = points.flatMap(point => point ? [point.ratio, ...(point.ma === null ? [] : [point.ma])] : []);
    const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * .08 || hi * .01;
    const yLo = lo - pad, yHi = hi + pad, yOf = (value: number) => top + (yHi - value) / (yHi - yLo) * panelHeight;
    const line = (valueOf: (point: RatioPoint) => number | null, color: string, widthPx: number) => {
      let d = '', pen = false;
      points.forEach((point, index) => { const value = point ? valueOf(point) : null; if (value === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${yOf(value).toFixed(1)}`; pen = true; });
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${widthPx}" stroke-linejoin="round"/>`;
    };
    return shade(priceTop, priceHeight, .12) + title(top, `${name} · ${label}（深灰）/ 20 日均线（橙）· ${shadeName} = 偏防守，金叉不买`, '#475569', `ratio-${key}`) + frame(top, panelHeight)
      + shade(top, panelHeight, .14) + ticks(yLo, yHi, top, panelHeight, value => value.toFixed(3), '#94a3b8') + line(point => point.ma, '#d97706', 1.1) + line(point => point.ratio, '#334155', 1.2);
  }).join('');
  const MA10_COLOR = '#d97706', MA20_COLOR = '#0891b2';
  const maPath = (ma: (number | null)[] | undefined, color: string) => {
    if (!ma) return '';
    let d = '', pen = false;
    bars.forEach((_, index) => { const value = ma[offset + index]; if (value === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${priceY(value).toFixed(1)}`; pen = true; });
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.3" stroke-linejoin="round" opacity=".9"/>`;
  };
  const ma10Svg = maPath(ma10, MA10_COLOR) + maPath(ma20, MA20_COLOR);
  // MACD 预估价：在价格图上画灰色虚线，标「死叉价 / 金叉价」；超出价格图范围时不画
  const estSvg = macdEst && macdEst.price >= priceMin && macdEst.price <= priceMax
    ? `<line x1="${left}" x2="${width - right}" y1="${priceY(macdEst.price).toFixed(1)}" y2="${priceY(macdEst.price).toFixed(1)}" stroke="${macdEst.bull ? DOWN_COLOR : UP_COLOR}" stroke-width="1.2" stroke-dasharray="6 3" opacity=".9"/>` : '';
  // 10 日线预估价：橙色点线；两条线都不带文字，含义看详情页左上角浮层
  const ma10EstSvg = ma10Est && ma10Est.price >= priceMin && ma10Est.price <= priceMax
    ? `<line x1="${left}" x2="${width - right}" y1="${priceY(ma10Est.price).toFixed(1)}" y2="${priceY(ma10Est.price).toFixed(1)}" stroke="${MA10_COLOR}" stroke-width="1" stroke-dasharray="2 3" opacity=".9"/>` : '';
  // 成交量：柱子与K线同色（红涨绿跌），纵轴从 0 到区间最大量；单位手，≥1 万显示“万手”，≥1 亿显示“亿手”。
  const volumeText = (volume: number) => volume >= 1e8 ? `${(volume / 1e8).toFixed(2)}亿手` : volume >= 1e4 ? `${(volume / 1e4).toFixed(1)}万手` : `${Math.round(volume)}手`;
  const maxVolume = showVolume ? Math.max(1, ...bars.map(bar => bar.volume ?? 0)) : 1;
  const volumeY = (value: number) => volumeTop + volumeHeight - value / maxVolume * volumeHeight;
  const volumeSvg = showVolume ? title(volumeTop, `成交量（手）· 区间最大 ${volumeText(maxVolume)}`, '#475569', 'volume') + frame(volumeTop, volumeHeight)
    + `<line x1="${left}" x2="${width - right}" y1="${volumeTop}" y2="${volumeTop}" stroke="#f1f5f9"/><text x="${left - 8}" y="${volumeTop + 4}" text-anchor="end" fill="#94a3b8" font-size="10">${volumeText(maxVolume)}</text>`
    + bars.map((bar, index) => {
      if (!Number.isFinite(bar.volume)) return '';
      const top = volumeY(bar.volume!), barWidth = Math.max(1, Math.min(14, slot * .62));
      return `<rect x="${(x(index) - barWidth / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${Math.max(.5, volumeTop + volumeHeight - top).toFixed(1)}" fill="${bar.close >= bar.open ? UP_COLOR : DOWN_COLOR}" opacity=".75"/>`;
    }).join('') : '';
  let turnoverSvg = '';
  if (showTurnover) {
    const lo = Math.min(...turnoverValues), hi = Math.max(...turnoverValues);
    const pad = (hi - lo || hi) * .06;
    const yLo = Math.max(0, lo - pad), yHi = hi + pad;
    const yOf = (value: number) => turnoverTop + (yHi - value) / (yHi - yLo) * panelHeight;
    let line = '', dots = '';
    turnoverPoints.forEach((point, index) => {
      if (!point) return;
      const xx = x(index).toFixed(1), yy = yOf(point.weighted).toFixed(1);
      const before = turnoverPoints[index - 1];
      line += `${before ? 'L' : 'M'}${xx},${yy}`;
      if (!before && !turnoverPoints[index + 1]) dots += `<circle cx="${xx}" cy="${yy}" r="2" fill="#7e22ce"/>`;
    });
    turnoverSvg = title(turnoverTop, '成交额加权趋势（21 日，近似）· 亿元', '#7e22ce', 'turnover')
      + frame(turnoverTop, panelHeight) + ticks(yLo, yHi, turnoverTop, panelHeight, value => value.toFixed(2), '#94a3b8')
      + `<path class="turnover-trend-line" d="${line}" fill="none" stroke="#7e22ce" stroke-width="1.5" stroke-linejoin="round"/>` + dots;
  }
  let b20Svg = '';
  if (showB20) {
    const yOf = (value: number) => b20Top + (1 - value) * panelHeight;
    const grid = [0, .5, 1].map(value => `<line x1="${left}" x2="${width - right}" y1="${yOf(value)}" y2="${yOf(value)}" stroke="${value === .5 ? '#e2e8f0' : '#f1f5f9'}"${value === .5 ? ' stroke-dasharray="3 3"' : ''}/><text x="${left - 8}" y="${yOf(value) + 4}" text-anchor="end" fill="#94a3b8" font-size="10">${value * 100}%</text>`).join('');
    let lines = '';
    for (const n of bWindows) {
      const points = bPoints.get(n)!, style = B_STYLE[n];
      let line = '', dots = '';
      points.forEach((point, index) => {
        if (point?.value == null) return;
        const xx = x(index).toFixed(1), yy = yOf(point.value).toFixed(1);
        const before = points[index - 1]?.value != null, after = points[index + 1]?.value != null;
        line += `${before ? 'L' : 'M'}${xx},${yy}`;
        if (!before && !after) dots += `<circle class="b${n}-dot" cx="${xx}" cy="${yy}" r="2" fill="${style.color}"/>`;
      });
      lines += `<path class="b${n}-line" d="${line}" fill="none" stroke="${style.color}" stroke-width="${style.width}"${style.dash ? ` stroke-dasharray="${style.dash}"` : ''} stroke-linejoin="round"/>` + dots;
    }
    // 图例靠右：线型样本 + 周期名，只列出勾选且区间内有记录的周期
    const sample = compact ? 14 : 22, spacing = compact ? 7 : 10;
    let legendX = width - right, legend = '';
    for (const n of [...bWindows].reverse()) {
      const style = B_STYLE[n], label = `B${n}`, textWidth = label.length * 6.2;
      legendX -= textWidth;
      legend = `<text x="${legendX.toFixed(1)}" y="${b20Top - 10}" fill="${style.color}" font-size="10" font-weight="600">${label}</text>`
        + `<line x1="${(legendX - sample).toFixed(1)}" x2="${(legendX - 4).toFixed(1)}" y1="${b20Top - 13.5}" y2="${b20Top - 13.5}" stroke="${style.color}" stroke-width="2"${style.dash ? ` stroke-dasharray="${style.dash}"` : ''}/>` + legend;
      legendX -= sample + spacing;
    }
    const spans = bWindows.join("/");
    b20Svg = title(b20Top, compact ? '篮子宽度' : `申赎篮子宽度（收盘，前 ${spans} 日）· 0–100% · 截至 ${b20!.through}`, '#0f766e', 'b20')
      + `<g class="b-legend">${legend}</g>` + frame(b20Top, panelHeight) + grid + lines;
  }
  const tipLines = [...(noGrid ? ['date', 'open', 'low', 'change'] : ['date', 'trade', 'open', 'low', 'change']), ...(showTurnover ? ['turnover', 'turnover-ema'] : []), ...(showB20 ? [...bWindows.map(n => `b${n}`), 'b-note'] : []), ...(macdTrades ? ['mtrade'] : []), ...plans.map(plan => `plan-${plan.key}`)];
  svg.innerHTML = `<g>${title(priceTop, `价格（元）· 日K / 预计买卖价${ma10 ? ' / 10 日线（橙）' : ''}${ma20 ? ' / 20 日线（青）' : ''}${ratios.map(panel => ` / ${panel.shadeName} = ${panel.name}偏防守`).join('')}`, '#475569', 'price')}${frame(priceTop, priceHeight)}${ticks(priceMin, priceMax, priceTop, priceHeight, value => value.toFixed(3), '#94a3b8')}`
    + (noGrid ? '' : `${title(moneyTop, '资金（万元）· 持仓市值 / 占用本金 / 总盈亏', '#475569', 'money')}${frame(moneyTop, moneyHeight)}${ticks(yMin, yMax, moneyTop, moneyHeight, value => `${(value / 10000).toFixed(1)}万`, '#94a3b8', y(0))}${zero}${noMoney}`)
    + `${zoneBands}${showGrid ? `${stepSvg}${level(buyLevel, BUY_COLOR, '买')}${level(sellLevel, SELL_COLOR, '卖')}` : ''}${markerSvg}</g>`
    + volumeSvg + turnoverSvg + b20Svg + macdSvg + bandSvg + ratioSvg + candleSvg + ma10Svg + tradeMarkSvg + planMarkSvg + estSvg + ma10EstSvg + zoneLabels + zoneEdges + fibSvg + fibEdge(fibAbove, true) + fibEdge(fibBelow, false) + fibAnchors
    + (visible.length ? `<path d="${path(point => point.positionValue)}" fill="none" stroke="#3b82f6" stroke-width="1.2" stroke-linejoin="round"/><path d="${capitalPath}" fill="none" stroke="#f59e0b" stroke-width="1.2"/><path d="${path(point => point.pnl)}" fill="none" stroke="#f43f5e" stroke-width="1.2" stroke-linejoin="round"/>` : '') + labels
    + `<g class="chart-crosshair" visibility="hidden" pointer-events="none"><line class="crosshair-v" y1="${priceTop}" y2="${plotBottom}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/><line class="crosshair-h" x1="${left}" x2="${width - right}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>`
    + ['position:#3b82f6', 'capital:#f59e0b', 'profit:#f43f5e'].map(item => { const [name, color] = item.split(':'); return `<circle class="dot-${name}" r="3.5" fill="${color}" stroke="#fff" stroke-width="1.5"/>`; }).join('')
    + `<g class="chart-tooltip"><rect fill="#ffffff" fill-opacity=".97" stroke="#e2e8f0" rx="6"/>${tipLines.map((name, index) => `<text class="tip-${name}" x="10" y="${17 + index * 18}" fill="${index ? '#475569' : '#0f172a'}" font-size="10"${index ? '' : ' font-weight="700"'}/>`).join('')}</g></g>`
    + `<rect class="chart-hit-area" x="${left}" y="${priceTop}" width="${chartWidth}" height="${plotBottom - priceTop}" fill="transparent" style="cursor:crosshair;touch-action:pan-y"/>`;
  const crosshair = svg.querySelector('.chart-crosshair') as SVGGElement, tooltip = svg.querySelector('.chart-tooltip') as SVGGElement;
  const set = (selector: string, attrs: Record<string, number | string>) => { const el = svg.querySelector(selector)!; for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value)); };
  const setText = (name: string, text: string) => { const el = tooltip.querySelector(`.tip-${name}`); if (el) el.textContent = text; };
  const titleDefaults = new Map([...svg.querySelectorAll<SVGTextElement>('[class^="ptitle-"]')].map(el => [el, el.textContent ?? '']));
  const setTitle = (key: string, text: string) => { const el = svg.querySelector(`.ptitle-${key}`); if (el) el.textContent = text; };
  const resetTitles = () => { for (const [el, text] of titleDefaults) el.textContent = text; };
  const tradeByDate = new Map(trades.map(trade => [trade.date, trade]));
  const showPoint = (event: PointerEvent) => {
    const bounds = svg.getBoundingClientRect();
    const pointerX = (event.clientX - bounds.left) * width / bounds.width, pointerY = (event.clientY - bounds.top) * height / bounds.height;
    const index = Math.max(0, Math.min(count - 1, Math.floor((pointerX - left) / slot)));
    const bar = bars[index], point = points[index], xx = x(index), trade = tradeByDate.get(bar.date);
    const inPanel = (pointerY >= priceTop && pointerY <= priceTop + priceHeight) || (showVolume && pointerY >= volumeTop && pointerY <= volumeTop + volumeHeight) || (showTurnover && pointerY >= turnoverTop && pointerY <= turnoverTop + panelHeight) || (showB20 && pointerY >= b20Top && pointerY <= b20Top + panelHeight) || (!!macd && pointerY >= macdTop && pointerY <= macdTop + panelHeight) || (!!band && pointerY >= bandTop && pointerY <= bandTop + panelHeight) || ratios.some(panel => pointerY >= panel.top && pointerY <= panel.top + panelHeight) || (!noGrid && pointerY >= moneyTop && pointerY <= plotBottom);
    set('.crosshair-v', { x1: xx, x2: xx });
    set('.crosshair-h', { y1: pointerY, y2: pointerY, visibility: inPanel ? 'visible' : 'hidden' }); // 横向十字线只在两张图内显示
    for (const [name, valueOf] of [['position', (p: EquityPoint) => p.positionValue], ['capital', (p: EquityPoint) => p.capitalUsed], ['profit', (p: EquityPoint) => p.pnl]] as const) {
      set(`.dot-${name}`, point ? { cx: xx, cy: y(valueOf(point)), visibility: 'visible' } : { visibility: 'hidden' });
    }
    setText('date', bar.date);
    if (showTurnover) {
      const turnoverPoint = turnoverPoints[index];
      setText('turnover', turnoverPoint ? `加权累加 ${turnoverPoint.weighted.toFixed(2)} 亿元` : '当日无收盘成交额');
      setText('turnover-ema', turnoverPoint ? `日均 ${(turnoverPoint.weighted / 11).toFixed(2)} · 原始 ${turnoverPoint.amount.toFixed(2)} 亿元` : '');
    }
    if (showB20) {
      for (const n of bWindows) setText(`b${n}`, bWindowLine(b20!, n as BWindow, bar.date));
      setText('b-note', bNoteLine(b20!, bWindows, bar.date));
    }
    setText('trade', trade ? `成交  ${trade.side} ${trade.price.toFixed(3)} · ¥${formatAmount(trade.amount)}` : '成交  —');
    // 涨跌幅以前一交易日收盘价为基准（区间内第一根也取区间外的前一根）；没有前收时退回当日开盘价。
    const prevIndex = candles.findIndex(candle => candle.date === bar.date) - 1;
    const base = prevIndex >= 0 ? candles[prevIndex].close : bar.open;
    const pctOf = (value: number) => base > 0 ? `${value >= base ? '+' : ''}${((value / base - 1) * 100).toFixed(2)}%` : '—';
    setText('open', `开 ${bar.open.toFixed(3)} ${pctOf(bar.open)}   收 ${bar.close.toFixed(3)} ${pctOf(bar.close)}`);
    setText('low', `高 ${bar.high.toFixed(3)} ${pctOf(bar.high)}   低 ${bar.low.toFixed(3)} ${pctOf(bar.low)}`);
    const maText = (ma: (number | null)[] | undefined, n: number) => { if (!ma) return ''; const v = ma[offset + index]; return `   ${n}日线 ${v == null ? '—' : `${v.toFixed(3)}${bar.close >= v ? '↑' : '↓'}`}`; };
    setText('change', `涨幅 ${pctOf(bar.close)}   振幅 ${base > 0 ? ((bar.high - bar.low) / base * 100).toFixed(2) + '%' : '—'}`);
    let maCross = '';
    if (ma10) { const i = offset + index, p = maCrossPriceAt(closesAll, 10, i), v = ma10[i]; if (p !== undefined && v != null) maCross = ` · 收盘后预估：下一交易日收盘${bar.close >= v ? `低于 ${p.toFixed(3)} 跌破10日线` : `高于 ${p.toFixed(3)} 站上10日线`}`; }
    setTitle('price', `价格 ${bar.close.toFixed(3)}${maText(ma10, 10)}${maText(ma20, 20)}${maCross}`);
    if (macd) {
      const i = offset + index, p = macdCrossPriceAt(macd, i), bull = macd.dif[i] > macd.dea[i];
      setTitle('macd', `MACD  DIF ${macd.dif[i].toFixed(3)}  DEA ${macd.dea[i].toFixed(3)}  柱 ${macd.hist[i].toFixed(3)}  ${bull ? '多头' : '空头'}${p !== undefined && p > 0 ? ` · 收盘后预估：下一交易日收盘${bull ? `低于 ${p.toFixed(3)} 死叉` : `高于 ${p.toFixed(3)} 金叉`}` : ''}`);
    }
    if (showVolume) {
      // 量比：当日量 ÷ 前 5 日平均量（前面不足 5 根时不显示）
      const i = offset + index, previous = candles.slice(Math.max(0, i - 5), i).map(candle => candle.volume).filter((value): value is number => Number.isFinite(value));
      const ratio = bar.volume !== undefined && previous.length === 5 ? bar.volume / (previous.reduce((a, b) => a + b, 0) / 5) : undefined;
      setTitle('volume', bar.volume === undefined ? '成交量  —' : `成交量  ${volumeText(bar.volume)}${ratio !== undefined && Number.isFinite(ratio) ? `   量比(5日) ${ratio.toFixed(2)}` : ''}`);
    }
    for (const panel of ratios) { const point = panel.points[index]; setTitle(`ratio-${panel.key}`, point && point.ma !== null ? `${panel.name} 比值 ${point.ratio.toFixed(4)}  20日 ${point.ma.toFixed(4)}  ${point.bull ? '偏进攻' : '偏防守'}` : `${panel.name} 比值  —`); }
    if (band) { const value = band[offset + index]; setTitle('band', `波段顶底  ${value === null ? '—' : value.toFixed(3)}${value !== null && value < BAND_LOW ? '（低于 30）' : value !== null && value > BAND_HIGH ? '（高于 70）' : ''}`); }
    setTitle('money', point ? `资金 · 持仓市值 ¥${formatAmount(point.positionValue)}   占用本金 ¥${formatAmount(point.capitalUsed)}   总盈亏 ${formatMoney(point.pnl)}` : '资金 · 未建仓');
    const tradeSignal = tradeSignalOf.get(bar.date);
    setText('mtrade', tradeSignal ? (tradeSignal.side === 'buy' ? `${tradeName}  次日开盘买 ${tradeSignal.price.toFixed(3)}` : `${tradeName}  ${tradeSignal.signalDate !== tradeSignal.date ? 'T+1 开盘卖' : '收盘卖'} ${tradeSignal.price.toFixed(3)}${tradeSignal.ret !== undefined ? ` 本笔 ${formatPercent(tradeSignal.ret)}` : ''}`)
      : macdTrades?.pendingBuy?.signalDate === bar.date ? `${tradeName}  金叉，次日开盘待买` : `${tradeName}  —`);
    for (const plan of plans) {
      const signal = planSignalOf.get(plan.key)!.get(bar.date);
      setText(`plan-${plan.key}`, signal ? `${plan.name}  ${signal.reason}·${signal.side === 'buy' ? '次日开盘买' : signal.signalDate !== signal.date ? 'T+1 开盘卖' : '收盘卖'} ${signal.price.toFixed(3)}${signal.ret !== undefined ? ` 本笔 ${formatPercent(signal.ret)}` : ''}`
        : plan.pendingBuy?.signalDate === bar.date ? `${plan.name}  ${plan.pendingBuy.reason}，次日开盘待买` : `${plan.name}  —`);
    }
    const tooltipWidth = Math.min(width - 8, macdTrades || plans.length || showB20 ? 300 : 236), tooltipHeight = 18 * tipLines.length + 8;
    const tooltipX = Math.max(4, Math.min(width - tooltipWidth - 4, xx > width - right - tooltipWidth - 12 ? xx - tooltipWidth - 12 : xx + 12));
    const tooltipY = Math.max(priceTop, Math.min(plotBottom - tooltipHeight, pointerY - tooltipHeight / 2));
    tooltip.setAttribute('transform', `translate(${tooltipX},${tooltipY})`);
    set('.chart-tooltip rect', { width: tooltipWidth, height: tooltipHeight });
    crosshair.setAttribute('visibility', 'visible');
  };
  const hitArea = svg.querySelector('.chart-hit-area')!;
  hitArea.addEventListener('pointermove', event => showPoint(event as PointerEvent));
  hitArea.addEventListener('pointerdown', event => showPoint(event as PointerEvent)); // 触摸：按下即显示
  // 横向十字线单独设置过可见状态，父级隐藏时它不会跟着隐藏，需要一并收起。
  const hideCrosshair = () => { crosshair.setAttribute('visibility', 'hidden'); set('.crosshair-h', { visibility: 'hidden' }); resetTitles(); };
  hitArea.addEventListener('pointerleave', hideCrosshair);
  hitArea.addEventListener('pointercancel', hideCrosshair); // 触摸后转为页面滚动时收起
  return plans;
}

// ---------- 备份对比曲线 ----------

export type CompareMetric = 'pnl' | 'positionValue' | 'capitalUsed';

/**
 * 备份视图的对比曲线：同一指标下，纯网格续跑（实线）与当前数据含手动微调（虚线）两条走势，
 * 带备份点竖线；悬停时显示两者的值和差额（当前 − 纯网格）。
 */
export function renderCompareChart(svg: SVGSVGElement, pure: EquityPoint[], live: EquityPoint[], metric: CompareMetric, marker?: { date: string; label: string }) {
  if (!pure.length) { svg.innerHTML = '<text x="460" y="150" text-anchor="middle" fill="#94a3b8" font-size="13">暂无数据</text>'; return; }
  const liveByDate = new Map(live.map(point => [point.date, point]));
  const pureValues = pure.map(point => point[metric]), liveValues = pure.map(point => (liveByDate.get(point.date) ?? point)[metric]);
  const all = [...pureValues, ...liveValues];
  // 总盈亏始终包含 0 轴；持仓市值、占用本金按数据范围缩放，避免走势被压扁。
  const lo = metric === 'pnl' ? Math.min(0, ...all) : Math.min(...all), hi = metric === 'pnl' ? Math.max(0, ...all) : Math.max(...all);
  const span = hi - lo || Math.max(Math.abs(hi) * .02, 1), yMin = lo - span * .08, yMax = hi + span * .08;
  const width = chartWidthOf(svg), compact = width < 600, height = 300, left = compact ? 46 : 62, right = compact ? 16 : 24, top = 18, bottom = 38, chartWidth = width - left - right, chartHeight = height - top - bottom;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  watchResize(svg, width, () => renderCompareChart(svg, pure, live, metric, marker));
  const x = (index: number) => left + index / Math.max(1, pure.length - 1) * chartWidth;
  const y = (value: number) => top + (yMax - value) / (yMax - yMin) * chartHeight;
  const label = (value: number) => yMax - yMin < 20000 ? Math.round(value).toLocaleString('zh-CN') : `${(value / 10000).toFixed(1)}万`;
  const path = (values: number[]) => values.map((value, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join('');
  // 总盈亏的取值范围始终包含 0，一律画 0 轴；其他指标只在数值跨过 0 时才画。
  const zeroY = metric === 'pnl' || (lo < 0 && hi > 0) ? y(0) : undefined;
  const grid = Array.from({ length: 5 }, (_, index) => { const value = yMin + (yMax - yMin) * index / 4, yy = y(value); if (zeroY !== undefined && Math.abs(yy - zeroY) < 12) return `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="#f1f5f9"/>`; return `<line x1="${left}" x2="${width - right}" y1="${yy}" y2="${yy}" stroke="#f1f5f9"/><text x="${left - 8}" y="${yy + 4}" text-anchor="end" fill="#94a3b8" font-size="10">${label(value)}</text>`; }).join('');
  const zero = zeroY !== undefined ? `<line x1="${left}" x2="${width - right}" y1="${zeroY}" y2="${zeroY}" stroke="#475569" stroke-width="1.3"/><text x="${left - 8}" y="${zeroY + 4}" text-anchor="end" fill="#334155" font-size="10" font-weight="700">0</text>` : '';
  const labels = [0, Math.floor((pure.length - 1) / 2), pure.length - 1].map(index => `<text x="${x(index)}" y="${height - 12}" text-anchor="middle" fill="#94a3b8" font-size="10">${pure[index].date}</text>`).join('');
  const markerIndex = marker ? pure.findIndex(point => point.date >= marker.date) : -1;
  const markerSvg = marker && markerIndex >= 0
    ? `<line x1="${x(markerIndex)}" x2="${x(markerIndex)}" y1="${top}" y2="${height - bottom}" stroke="#0ea5e9" stroke-width="1" stroke-dasharray="4 3"/><text x="${x(markerIndex) + (markerIndex > pure.length * .8 ? -5 : 5)}" y="${top + 10}" text-anchor="${markerIndex > pure.length * .8 ? 'end' : 'start'}" fill="#0ea5e9" font-size="10" font-weight="600">${marker.label}</text>` : '';
  const format = metric === 'pnl' ? formatMoney : (value: number) => `¥${formatAmount(value)}`;
  const tipLines = ['date', 'pure', 'live', 'diff'];
  hardenTouch(svg);
  svg.innerHTML = `<g>${grid}${zero}${markerSvg}</g>`
    + `<path d="${path(pureValues)}" fill="none" stroke="#3b82f6" stroke-width="1.3" stroke-linejoin="round"/><path d="${path(liveValues)}" fill="none" stroke="#f97316" stroke-width="1.3" stroke-dasharray="5 3" stroke-linejoin="round"/>${labels}`
    + `<g class="cmp-crosshair" visibility="hidden" pointer-events="none"><line class="cmp-v" y1="${top}" y2="${height - bottom}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3 3"/>`
    + `<circle class="cmp-dot-pure" r="3.5" fill="#3b82f6" stroke="#fff" stroke-width="1.5"/><circle class="cmp-dot-live" r="3.5" fill="#f97316" stroke="#fff" stroke-width="1.5"/>`
    + `<g class="cmp-tip"><rect fill="#ffffff" fill-opacity=".97" stroke="#e2e8f0" rx="6"/>${tipLines.map((name, index) => `<text class="cmp-${name}" x="10" y="${17 + index * 18}" fill="${index ? '#475569' : '#0f172a'}" font-size="10"${index ? '' : ' font-weight="700"'}/>`).join('')}</g></g>`
    + `<rect class="cmp-hit" x="${left}" y="${top}" width="${chartWidth}" height="${chartHeight}" fill="transparent" style="cursor:crosshair;touch-action:pan-y"/>`;
  const crosshair = svg.querySelector('.cmp-crosshair') as SVGGElement, tip = svg.querySelector('.cmp-tip') as SVGGElement;
  const set = (selector: string, attrs: Record<string, number | string>) => { const el = svg.querySelector(selector)!; for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value)); };
  const setText = (name: string, text: string) => { tip.querySelector(`.cmp-${name}`)!.textContent = text; };
  const hit = svg.querySelector('.cmp-hit')!;
  const showPoint = (event: Event) => {
    const bounds = svg.getBoundingClientRect(), e = event as PointerEvent;
    const pointerX = (e.clientX - bounds.left) * width / bounds.width, pointerY = (e.clientY - bounds.top) * height / bounds.height;
    const index = Math.max(0, Math.min(pure.length - 1, Math.round((pointerX - left) / chartWidth * (pure.length - 1))));
    const xx = x(index), a = pureValues[index], b = liveValues[index];
    set('.cmp-v', { x1: xx, x2: xx });
    set('.cmp-dot-pure', { cx: xx, cy: y(a) }); set('.cmp-dot-live', { cx: xx, cy: y(b) });
    setText('date', pure[index].date + (marker && pure[index].date > marker.date ? '（备份后）' : ''));
    setText('pure', `纯网格  ${format(a)}`); setText('live', `当前    ${format(b)}`); setText('diff', `差额    ${metric === 'pnl' ? formatMoney(b - a) : `${b - a >= 0 ? '+' : '-'}¥${formatAmount(Math.abs(b - a))}`}`);
    const tipWidth = 200, tipHeight = 18 * tipLines.length + 8;
    tip.setAttribute('transform', `translate(${Math.max(4, Math.min(width - tipWidth - 4, xx > width - right - tipWidth - 12 ? xx - tipWidth - 12 : xx + 12))},${Math.max(top, Math.min(height - bottom - tipHeight, pointerY - tipHeight / 2))})`);
    set('.cmp-tip rect', { width: tipWidth, height: tipHeight });
    crosshair.setAttribute('visibility', 'visible');
  };
  const hideCrosshair = () => crosshair.setAttribute('visibility', 'hidden');
  hit.addEventListener('pointermove', showPoint);
  hit.addEventListener('pointerdown', showPoint);
  hit.addEventListener('pointerleave', hideCrosshair);
  hit.addEventListener('pointercancel', hideCrosshair);
}
