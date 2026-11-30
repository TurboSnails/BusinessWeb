// 复盘页两组回测优选（创业板择时优选、沪深300择时优选）的买卖点 → Telegram 提醒。
// 买卖规则与详情页标注完全一致（复用 plan-trades.ts）：
// - 创业板择时优选：Y1 = 创业板÷红利 择时 + B+KD10（金叉 / 站上10日线 次日开盘买；死叉 / 熊市破10日线 当日收盘卖）。
// - 沪深300择时优选：只认金叉 = 沪深300÷红利 择时牛市金叉次日开盘买、熊市不开新仓、死叉当日收盘卖。
// 每个交易日两次（由 index.ts 的盘中 15 分钟定时任务在对应时刻调用）：
// - pre   北京 14:45：用实时价当作今日收盘估算，不论有没有信号都发（买入 / 卖出 / 持有三段），顺带确认服务正常；
// - close 北京 15:15：按真实收盘重算，每天都发（持仓盈亏按收盘价）；与 14:45 信号不同时第二行注明。
// 同一交易日同一时段只发一次（plan_alert_log）。
// 每条信号与持仓后标所属分组（［创业板择时优选］/［沪深300择时优选］/［创业板择时待选］/［沪深300择时待选］，都不在的标［自选］）；
// 复盘页给这三个清单分组改过名（已上传云端）时用改后的名字。
// 行业观察池（只看信号的行业 ETF）也一起提醒，按各自方案；取数排在最后，请求预算不够时只影响观察池。
import macdGood from '../../../../src/data/etfMacdGood.json';
import hs300Timing from '../../../../src/data/etfHs300Timing.json';
import watchPool from '../../../../src/data/etfWatchPool.json';
import { cybPlan, hsPlan, macdPlan, type PlanBar, type PlanResult } from '../../../src/lib/plan-trades';
import { H1_CODES, R2_CODES, styleRatio } from '../../../src/lib/chart-indicators';

export type AlertPhase = 'pre' | 'close';
export type AlertAction = 'sell-today-close' | 'buy-next-open' | 'sell-next-open';
/** 卖出信号带本笔买入日、买入价与按发消息时价格（盘中为实时价）计的盈亏。 */
export type PlanAlert = { code: string; name: string; action: AlertAction; reason: string; price: number; watch?: boolean; tag?: string; group?: string; buyDate?: string; buyPrice?: number; ret?: number };
export type Quote = { price: number; open: number; high: number; low: number; date: string; changePercent?: number };
export type AlertPlan = 'cyb' | 'hs' | 'macd';
/** catalogId：复盘页对应清单分组的 id，用来取用户改过的分组名 */
export type GroupDef = { key: AlertPlan; title: string; timing: string; items: { code: string; name: string }[]; watch?: boolean; tag?: string; catalogId?: string };
/** 复盘页清单分组 id → 用户当前的分组名 */
export type GroupNames = Record<string, string>;

export const PLAN_GROUPS: GroupDef[] = [
  { key: 'cyb', title: '创业板择时优选', catalogId: 'g-catalog-macd-good', timing: '创业板÷红利', items: macdGood.items.map(({ code, name }) => ({ code, name })) },
  { key: 'hs', title: '沪深300择时优选', catalogId: 'g-catalog-hs300-timing', timing: '沪深300÷红利', items: hs300Timing.items.map(({ code, name }) => ({ code, name })) },
  ...(['cyb', 'hs'] as const).map(key => ({
    key, title: key === 'cyb' ? '创业板择时待选' : '沪深300择时待选', catalogId: key === 'cyb' ? 'g-catalog-watch-cyb' : 'g-catalog-watch-hs', timing: key === 'cyb' ? '创业板÷红利' : '沪深300÷红利', watch: true,
    items: watchPool.items.filter(item => item.plan === key).map(({ code, name }) => ({ code, name })),
  })),
];

/** 详情页手动选的提醒方案：每个标的一条，none = 不提醒。没有记录的标的按 defaultAlertPlan。 */
export type AlertChoice = { code: string; name: string; plan: AlertPlan | 'none' };
const PLAN_TIMING: Record<AlertPlan, string> = { cyb: '创业板÷红利', hs: '沪深300÷红利', macd: '不择时' };
const PLAN_TAG: Record<AlertPlan, string> = { cyb: '创业板择时', hs: '沪深300择时', macd: '纯MACD' };

/** 没手动改过时的提醒方案：A / B / 行业观察池按所在分组的回测最优方案（排在前面的分组优先），其他标的不提醒。 */
/** 标的所属的分组名（可能同时在多个分组），都不在时为「自选」。 */
export const groupTitle = (group: GroupDef, names: GroupNames = {}) => (group.catalogId && names[group.catalogId]?.trim()) || group.title;

export function groupLabelOf(code: string, names: GroupNames = {}): string {
  const titles = [...new Set(PLAN_GROUPS.filter(group => group.items.some(item => item.code === code)).map(group => groupTitle(group, names)))];
  return titles.length ? titles.join('/') : '自选';
}

/**
 * 人工改定的默认提醒方案（优先于所在分组的方案），目前为空。
 * 2026-11-18 曾把 159967、512720 设为沪深300择时；同日分组规则改为「累计年化和逐年平均都更高的方案决定分组」，
 * 两只已移入沪深300择时优选，按所在分组提醒即可。
 */
export const DEFAULT_PLAN_OVERRIDES: Record<string, AlertPlan> = {};

export function defaultAlertPlan(code: string): AlertPlan | 'none' {
  return DEFAULT_PLAN_OVERRIDES[code] ?? PLAN_GROUPS.find(group => group.items.some(item => item.code === code))?.key ?? 'none';
}

/**
 * 实际提醒的分组：默认分组里去掉手动改过方案或关掉的标的（同一标的只留排在前面的分组），
 * 手动选了非默认方案的标的放进「手动选择」分组，消息里标［方案名］。每个标的最多一个方案。
 */
export function effectiveGroups(manual: AlertChoice[] = []): GroupDef[] {
  // 人工改定的默认方案当作一条选择，详情页手动选过的以手动为准
  const nameOf = (code: string) => PLAN_GROUPS.flatMap(group => group.items).find(item => item.code === code)?.name ?? code;
  const choices = [...Object.entries(DEFAULT_PLAN_OVERRIDES).filter(([code]) => !manual.some(choice => choice.code === code)).map(([code, plan]) => ({ code, name: nameOf(code), plan })), ...manual];
  const chosen = new Map(choices.map(choice => [choice.code, choice]));
  const seen = new Set<string>();
  const groups: GroupDef[] = PLAN_GROUPS.map(group => ({ ...group, items: group.items.filter(item => {
    if (seen.has(item.code)) return false;
    seen.add(item.code);
    const choice = chosen.get(item.code);
    return !choice || choice.plan === group.key;
  }) }));
  const kept = new Set(groups.flatMap(group => group.items.map(item => item.code)));
  for (const key of ['cyb', 'hs', 'macd'] as const) {
    const items = choices.filter(choice => choice.plan === key && !kept.has(choice.code)).map(({ code, name }) => ({ code, name }));
    if (items.length) groups.push({ key, title: '手动选择', timing: PLAN_TIMING[key], items, tag: PLAN_TAG[key] });
  }
  return groups.filter(group => group.items.length);
}

/** 盘中 15 分钟任务里只有这两个时刻发提醒：UTC 06:45 = 北京 14:45，UTC 07:15 = 北京 15:15。 */
export const alertPhaseOf = (scheduledTime: number): AlertPhase | undefined => {
  const time = new Date(scheduledTime), hm = time.getUTCHours() * 60 + time.getUTCMinutes();
  return hm === 6 * 60 + 45 ? 'pre' : hm === 7 * 60 + 15 ? 'close' : undefined;
};
/** 北京 14:00 / 14:15 / 14:30 三轮预取择时提醒要用的历史日线存进缓存（单次调用子请求有限，这三轮不更新复盘指标）。 */
export const isPlanWarmTime = (scheduledTime: number) => {
  const time = new Date(scheduledTime), hm = time.getUTCHours() * 60 + time.getUTCMinutes();
  return hm === 6 * 60 || hm === 6 * 60 + 15 || hm === 6 * 60 + 30;
};

/** 行情代码：ETF 按首位判断沪深，已带前缀的（指数 sh000300）原样使用。 */
export const marketSymbol = (code: string) => /^(sh|sz)\d{6}$/.test(code) ? code : `${/^[569]/.test(code) ? 'sh' : 'sz'}${code}`;

/**
 * 择时比值里的 ETF（创业板 159915、红利 510880）取按分红比例复权日线（fq = 'tr'，不复权 + 前复权合成，见 tr-bars.ts）。
 * 【本站改动，L-095 第 8.4 节，2026-11-30】原为腾讯后复权（hfq）：后复权是「加法」复权（早年价格加上之前的累计分红），
 * 与前复权的「减法」一样会扭曲百分比收益，分红多的红利 ETF 失真最大，2026 年里沪深300 / 创业板择时各有 6 / 8 天牛熊与比例复权相反。
 * 指数（sh000300）没有分红，不涉及复权。这些代码不能同时是买卖标的（标的买卖点、成交价仍用前复权，与实际成交价可比）。
 */
export const RATIO_TR_SYMBOLS = new Set([R2_CODES, H1_CODES].flatMap(codes => [codes.growth, codes.defensive]).filter(code => !/^(sh|sz)/.test(code)).map(marketSymbol));

/** 比例复权日线并入实时报价：报价是不复权价格，按当日涨跌幅换算（除息日涨跌幅以除息参考价计，等于含息收益）；没有涨跌幅时不并入。 */
export function mergeLiveByChange(bars: PlanBar[], quote: Quote | undefined, today: string): PlanBar[] {
  if (!quote || quote.date !== today || quote.changePercent === undefined || !bars.length) return bars;
  const last = bars.at(-1)!;
  const base = last.date === today ? bars.at(-2) : last.date < today ? last : undefined;
  if (!base) return bars;
  const close = base.close * (1 + quote.changePercent / 100);
  if (last.date === today) return [...bars.slice(0, -1), { ...last, close, high: Math.max(last.high, close), low: Math.min(last.low, close) }];
  return [...bars, { date: today, open: close, high: close, low: close, close }];
}

/** 实时报价并入日线：同日则更新收盘/高/低，晚于最后一根则追加；只合并今天的报价。 */
export function mergeLive(bars: PlanBar[], quote: Quote | undefined, today: string): PlanBar[] {
  if (!quote || quote.date !== today || !(quote.price > 0)) return bars;
  const last = bars.at(-1);
  if (last?.date === today) return [...bars.slice(0, -1), { ...last, close: quote.price, high: Math.max(last.high, quote.high), low: Math.min(last.low, quote.low) }];
  if (last && last.date > today) return bars;
  return [...bars, { date: today, open: quote.open > 0 ? quote.open : quote.price, high: quote.high, low: quote.low, close: quote.price }];
}

const NEXT = '9999-12-31';

/**
 * 今天这根K线触发的动作。在最后补一根假想的「下一交易日」K线（开收高低都等于今日收盘），
 * 这样规则引擎里挂起的次日开盘买 / 卖（含 T+1 顺延卖出）都会落到这根K线上，统一识别。
 * 最后一根不是今天（停牌、数据未更新）时不给信号。
 */
export function todayActions(bars: PlanBar[], today: string, run: (bars: PlanBar[]) => PlanResult): Omit<PlanAlert, 'code' | 'name'>[] {
  const last = bars.at(-1);
  if (!last || last.date !== today) return [];
  const result = run([...bars, { date: NEXT, open: last.close, high: last.close, low: last.close, close: last.close }]);
  return result.signals.flatMap((signal, index): Omit<PlanAlert, 'code' | 'name'>[] => {
    if (signal.signalDate !== today) return [];
    // 卖出：本笔买入是前一个信号；盈亏按今日收盘（盘中为实时价）计，明日开盘卖出的也先按这个价估
    const buy = result.signals[index - 1];
    const trade = signal.side === 'sell' && buy?.side === 'buy' && buy.price > 0 ? { buyDate: buy.date, buyPrice: buy.price, ret: last.close / buy.price - 1 } : {};
    if (signal.date === today && signal.side === 'sell') return [{ action: 'sell-today-close' as const, reason: signal.reason, price: last.close, ...trade }];
    if (signal.date === NEXT) return [{ action: signal.side === 'buy' ? 'buy-next-open' as const : 'sell-next-open' as const, reason: signal.reason, price: last.close, ...trade }];
    return [];
  });
}

/** 按规则当前持有的一笔：买入日、买入价（开盘）、按最新价（盘中为实时价）计的涨跌。 */
export type Holding = { code: string; name: string; buyDate: string; buyPrice: number; ret: number; watch?: boolean; tag?: string; group?: string };
export type GroupResult = { group: GroupDef; bull?: boolean; alerts: PlanAlert[]; failed: string[]; holdings?: Holding[] };

/** 规则引擎在最后一根K线结束时仍持有的一笔；今日收盘已卖出的不算持有。 */
export function currentHolding(bars: PlanBar[], run: (bars: PlanBar[]) => PlanResult): Omit<Holding, 'code' | 'name'> | undefined {
  const last = bars.at(-1);
  if (!last) return undefined;
  const result = run(bars), buy = result.signals.at(-1);
  if (!result.holding || buy?.side !== 'buy' || !(buy.price > 0)) return undefined;
  return { buyDate: buy.date, buyPrice: buy.price, ret: last.close / buy.price - 1 };
}

/** bars：按行情代码给出前复权日线（已并入实时价）；缺失的代码记为取数失败。 */
export function evaluateGroups(barsOf: Map<string, PlanBar[]>, today: string, groups: GroupDef[] = PLAN_GROUPS, names: GroupNames = {}): GroupResult[] {
  const ratio = (codes: { growth: string; defensive: string }) => {
    const growth = barsOf.get(marketSymbol(codes.growth)), defensive = barsOf.get(marketSymbol(codes.defensive));
    return growth && defensive ? styleRatio(growth, defensive) : undefined;
  };
  const ratios = { cyb: ratio(R2_CODES), hs: ratio(H1_CODES) };
  return groups.map(group => {
    const points = group.key === 'macd' ? undefined : ratios[group.key];
    if (group.key !== 'macd' && !points?.length) return { group, alerts: [], failed: [`${group.timing} 择时数据`] };
    const lastPoint = points?.at(-1);
    const bull = lastPoint && lastPoint.date === today && lastPoint.bull !== null ? lastPoint.bull : undefined;
    const run = (bars: PlanBar[]) => group.key === 'cyb' ? cybPlan(bars, points!) : group.key === 'hs' ? hsPlan(bars, points!) : macdPlan(bars);
    const alerts: PlanAlert[] = [], failed: string[] = [], holdings: Holding[] = [];
    for (const item of group.items) {
      const bars = barsOf.get(marketSymbol(item.code));
      if (!bars?.length) { failed.push(item.code); continue; }
      // 手动选择的分组按标的本来所在的分组标注，默认分组直接用组名
      const watch = { ...(group.watch ? { watch: true } : {}), ...(group.tag ? { tag: group.tag } : {}), group: group.tag ? groupLabelOf(item.code, names) : groupTitle(group, names) };
      for (const action of todayActions(bars, today, run)) alerts.push({ code: item.code, name: item.name, ...action, ...watch });
      const holding = currentHolding(bars, run);
      if (holding) holdings.push({ code: item.code, name: item.name, ...holding, ...watch });
    }
    return { group, bull, alerts, failed, holdings };
  });
}

/** 动作时点：卖出分今日尾盘 / 今日收盘已触发 / 明日开盘（T+1 顺延），买入都是明日开盘。 */
const WHEN_TEXT: Record<AlertPhase, Record<AlertAction, string>> = {
  pre: { 'sell-today-close': '今日尾盘', 'buy-next-open': '明日开盘', 'sell-next-open': '明日开盘' },
  close: { 'sell-today-close': '今日收盘（已触发）', 'buy-next-open': '明日开盘', 'sell-next-open': '明日开盘' },
};

const pct = (ret: number) => `${ret >= 0 ? '+' : ''}${(ret * 100).toFixed(2)}%`;

/**
 * 不分择时分组，只分「买入 / 卖出 / 持有」三段；盘中预估由「今日尾盘 / 现价」区分。
 * 是否发送由 shouldSend 决定；header 为可选的首行（如收盘更正）。
 */
export function formatMessage(results: GroupResult[], phase: AlertPhase, today: string, header?: string): string {
  const alerts = results.flatMap(result => result.alerts), holdings = results.flatMap(result => result.holdings ?? []);
  const failed = [...new Set(results.flatMap(result => result.failed))];
  const priceLabel = phase === 'pre' ? '现价' : '收盘';
  const groupOf = (item: { group?: string; tag?: string }) => `「${item.group ?? '自选'}」${item.tag ? `［${item.tag}］` : ''}`;
  const tradeText = (alert: PlanAlert) => alert.ret === undefined || alert.buyPrice === undefined || !alert.buyDate ? '' : `，盈亏 ${pct(alert.ret)}（${alert.buyDate.slice(5)}买入 ${alert.buyPrice.toFixed(3)}）`;
  const actionLine = (alert: PlanAlert) => `${alert.code} ${alert.name}（${alert.reason}，${priceLabel} ${alert.price.toFixed(3)}${tradeText(alert)}）`;
  const holdingLine = (h: Holding) => `${h.code} ${h.name} ${pct(h.ret)}（${h.buyDate.slice(5)}买入 ${h.buyPrice.toFixed(3)}）`;
  /** 按分组归类（分组按首次出现的顺序，即 PLAN_GROUPS 顺序），组内编号；组与组之间空一行。 */
  const byGroup = <T extends { group?: string; tag?: string }>(items: T[], line: (item: T) => string) => {
    const groups = new Map<string, T[]>();
    for (const item of items) groups.set(groupOf(item), [...(groups.get(groupOf(item)) ?? []), item]);
    return [...groups].map(([name, list]) => [name, ...list.map((item, i) => `${i + 1}.${line(item)}`)].join('\n')).join('\n\n');
  };
  /** 一段：标题下按时点（今日收盘 / 今日尾盘 / 明日开盘）分块，块内再按分组；没有内容写「无」。 */
  const section = (title: string, blocks: { when?: string; body: string }[]) => {
    const shown = blocks.filter(block => block.body);
    return shown.length ? `${title}\n${shown.map(block => block.when ? `${block.when}\n${block.body}` : block.body).join('\n\n')}` : `${title}\n无`;
  };
  const sells = alerts.filter(alert => alert.action !== 'buy-next-open');
  const parts = [
    section('🟢 买入', [{ when: WHEN_TEXT[phase]['buy-next-open'], body: byGroup(alerts.filter(alert => alert.action === 'buy-next-open'), actionLine) }]),
    section('🔴 卖出', (['sell-today-close', 'sell-next-open'] as const).map(action => ({ when: WHEN_TEXT[phase][action], body: byGroup(sells.filter(alert => alert.action === action), actionLine) }))),
    section('📌 持有', [{ body: byGroup(holdings, holdingLine) }]),
  ];
  if (failed.length) parts.push(`⚠️ 取数失败：${failed.join('、')}`);
  // 首行写日期与时段，避免内容相近的几天消息混在一起
  const title = `择时提醒 ${today.slice(5)} ${phase === 'pre' ? '14:45' : '15:15'}${header ? `\n${header}` : ''}`;
  return [title, ...parts].join('\n\n');
}

/** 复盘页「择时持仓」列：每个有提醒方案的标的在当前择时条件下的状态。 */
export type PlanState = 'hold' | 'buy' | 'sell' | 'empty' | 'failed';
export type PlanStatus = { code: string; name: string; plan: AlertPlan; state: PlanState; group?: string; bull?: boolean; action?: AlertAction; reason?: string; price?: number; buyDate?: string; buyPrice?: number; ret?: number };

/** 按标的汇总：有卖出信号 > 有买入信号 > 持有 > 空仓；取数失败的标 failed。 */
export function planStatuses(results: GroupResult[]): PlanStatus[] {
  const statuses: PlanStatus[] = [];
  for (const { group, bull, alerts, failed, holdings = [] } of results) {
    for (const item of group.items) {
      const base = { code: item.code, name: item.name, plan: group.key, ...(bull === undefined ? {} : { bull }) };
      if (failed.includes(item.code)) { statuses.push({ ...base, state: 'failed' }); continue; }
      const mine = alerts.filter(alert => alert.code === item.code), sell = mine.find(alert => alert.action !== 'buy-next-open'), buy = mine.find(alert => alert.action === 'buy-next-open');
      const holding = holdings.find(h => h.code === item.code), signal = sell ?? buy, label = signal?.group ?? holding?.group;
      statuses.push({
        ...base, state: sell ? 'sell' : buy ? 'buy' : holding ? 'hold' : 'empty', ...(label ? { group: label } : {}),
        ...(signal ? { action: signal.action, reason: signal.reason, price: signal.price } : {}),
        ...(holding ? { buyDate: holding.buyDate, buyPrice: holding.buyPrice, ret: holding.ret } : {}),
      });
    }
  }
  return statuses;
}

/** 买卖信号的指纹（动作+代码），用来比较 14:45 预估与收盘结果是否一致。 */
export const alertKeys = (results: GroupResult[]) => results.flatMap(result => result.alerts.map(alert => `${alert.action}:${alert.code}`)).sort().join(',');

/**
 * 14:45 与 15:15 每个交易日都发（15:15 按收盘价更新持仓盈亏）；
 * 15:15 的信号与 14:45 不同、或 14:45 没发出时，返回第二行说明，否则 undefined。
 */
export function closeHeader(keys: string, preKeys: string | undefined): string | undefined {
  if (preKeys === undefined) return '（14:45 未发出）';
  return keys === preKeys ? undefined : '⚠️ 信号与 14:45 不同，以此为准';
}

/** 腾讯实时报价（GBK），一次请求多只；指数用带前缀的代码请求。 */
export async function fetchLiveQuotes(symbols: string[]): Promise<Map<string, Quote>> {
  const response = await fetch(`https://qt.gtimg.cn/q=${symbols.join(',')}`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`实时报价 HTTP ${response.status}`);
  const text = new TextDecoder('gbk').decode(await response.arrayBuffer());
  const quotes = new Map<string, Quote>();
  for (const match of text.matchAll(/v_((?:sh|sz)\d{6})="([^"]*)"/g)) {
    const fields = match[2].split('~'), stamp = fields[30] ?? '';
    const quote: Quote = { price: Number(fields[3]), open: Number(fields[5]), high: Number(fields[33]), low: Number(fields[34]), date: `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}` };
    if (fields[32]?.trim() && Number.isFinite(Number(fields[32]))) quote.changePercent = Number(fields[32]);
    if (stamp.length >= 8 && quote.price > 0 && quote.high > 0 && quote.low > 0) quotes.set(match[1], quote);
  }
  return quotes;
}

export async function sendTelegram(token: string, chatId: string, text: string) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Telegram HTTP ${response.status}: ${await response.text()}`);
}

export const allSymbols = (groups: GroupDef[] = PLAN_GROUPS) => [...new Set([
  ...[R2_CODES, H1_CODES].flatMap(codes => [codes.growth, codes.defensive]),
  ...groups.flatMap(group => group.items.map(item => item.code)),
].map(marketSymbol))];

/** 择时日线口径：qfq = 前复权（买卖标的、指数），tr = 按分红比例复权（择时比值里的 ETF）。 */
export type PlanFq = 'qfq' | 'tr';

export type AlertDeps = {
  today: string;
  /** 取某行情代码近两年多的日线（升序）；默认前复权，择时比值里的 ETF 传 'tr' 取按分红比例复权。 */
  loadBars: (symbol: string, fq?: PlanFq, options?: { fresh?: boolean }) => Promise<PlanBar[]>;
  loadQuotes?: (symbols: string[]) => Promise<Map<string, Quote>>;
  /** 详情页的手动选择；不传按默认分组。 */
  choices?: AlertChoice[];
  /** 复盘页清单分组的当前名称；不传用默认名。 */
  groupNames?: GroupNames;
};

/** 取数并算出两组的信号与消息正文；今天不是交易日（红利 ETF 报价日期不是今天）时 tradingDay 为 false。 */
export async function buildPlanAlert({ today, loadBars, loadQuotes = fetchLiveQuotes, choices, groupNames }: AlertDeps, phase: AlertPhase) {
  const groups = effectiveGroups(choices);
  const symbols = allSymbols(groups);
  const quotes = await loadQuotes(symbols).catch(error => { console.error('择时提醒：实时报价失败', error); return new Map<string, Quote>(); });
  const anchor = quotes.get(marketSymbol(R2_CODES.defensive));
  if (anchor && anchor.date !== today) return { tradingDay: false as const };
  const barsOf = new Map<string, PlanBar[]>();
  for (const symbol of symbols) {
    try {
      // 有实时报价时可以用缓存的历史日线（今天这根由报价补上）；没有报价时要现取，才有今天的K线
      const fresh = { fresh: quotes.get(symbol)?.date !== today };
      barsOf.set(symbol, RATIO_TR_SYMBOLS.has(symbol)
        ? mergeLiveByChange(await loadBars(symbol, 'tr', fresh), quotes.get(symbol), today)
        : mergeLive(await loadBars(symbol, 'qfq', fresh), quotes.get(symbol), today));
    } catch (error) {
      console.error('择时提醒：日线失败', symbol, error);
      if (error instanceof Error && error.message === 'BUDGET') break;
    }
  }
  // 报价失败时用日线最后一根判断是否交易日
  if (!anchor && barsOf.get(marketSymbol(R2_CODES.defensive))?.at(-1)?.date !== today) return { tradingDay: false as const };
  const results = evaluateGroups(barsOf, today, groups, groupNames);
  return { tradingDay: true as const, results, keys: alertKeys(results), text: formatMessage(results, phase, today) };
}
