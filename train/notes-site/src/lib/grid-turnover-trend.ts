const PAGE_SIZE = 640;
const ENDPOINTS = [
  'https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get',
  'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/newfqkline/get',
];

type Kline = unknown[];
type KlineResponse = { data?: Record<string, { qfqday?: Kline[]; day?: Kline[] }> };
/** amount：当日原始值（换手率 %，或成交量万手）；weighted：加权累加值。 */
export type TurnoverTrendPoint = { amount: number; weighted: number };

async function turnoverPage(symbol: string, from: string, to: string): Promise<Kline[]> {
  const param = new URLSearchParams({ param: [symbol, 'day', from, to, PAGE_SIZE, 'qfq'].join(',') });
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(`${endpoint}?${param}`, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) continue;
      const payload: KlineResponse = await response.json();
      const data = payload.data?.[symbol];
      const rows = data?.qfqday ?? data?.day;
      if (Array.isArray(rows)) return rows;
    } catch { /* 同源备用接口 */ }
  }
  throw new Error('日线换手率暂时无法获取');
}

/**
 * 腾讯扩展日线第 8 项是换手率（%）= 成交量 ÷ 流通份额（等于成交额 ÷ 流通市值），份额拆分 / 合并不影响。
 * 腾讯没有流通份额的早期日子给 0.00，与空值一样不记。
 */
export async function fetchDailyTurnoverRates(symbol: string, from: string, through: string): Promise<Map<string, number>> {
  if (!/^(sh|sz)\d{6}$/.test(symbol)) throw new Error('不支持的行情代码');
  const rates = new Map<string, number>();
  let to = through;
  while (to >= from) {
    const rows = await turnoverPage(symbol, from, to);
    const first = rows[0]?.[0];
    if (rows.length && (typeof first !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(first) || first > to)) {
      throw new Error('日线日期异常');
    }
    for (const row of rows) {
      const date = row[0], raw = row[7];
      const rate = (typeof raw === 'string' && raw.trim()) || typeof raw === 'number' ? Number(raw) : NaN;
      if (typeof date === 'string' && date >= from && date <= to && Number.isFinite(rate) && rate > 0) rates.set(date, rate);
    }
    if (rows.length < PAGE_SIZE || typeof first !== 'string' || first <= from) break;
    const previous = new Date(`${first}T00:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    to = previous.toISOString().slice(0, 10);
  }
  return rates;
}

/** 日线成交量（手）换算万手，供成交量加权趋势用；liveDate 为盘中未收盘的当天，不计入（与换手率只用收盘日一致）。 */
export function dailyVolumes(bars: readonly { date: string; volume?: number }[], liveDate?: string): Map<string, number> {
  const volumes = new Map<string, number>();
  for (const { date, volume } of bars) {
    if (date === liveDate || volume === undefined || !Number.isFinite(volume) || volume <= 0) continue;
    volumes.set(date, volume / 10000);
  }
  return volumes;
}

/** 换手率 / 成交量的加权递推，缺值时断开。每段首日加权值等于 11 倍当日额，其后以 10/11 衰减。 */
export function turnoverTrend(bars: readonly { date: string }[], amounts: ReadonlyMap<string, number>): Map<string, TurnoverTrendPoint> {
  const points = new Map<string, TurnoverTrendPoint>();
  let previous: number | undefined;
  for (const { date } of bars) {
    const amount = amounts.get(date);
    if (amount === undefined || !Number.isFinite(amount) || amount <= 0) {
      previous = undefined;
      continue;
    }
    const weighted: number = previous === undefined ? 11 * amount : amount + (10 / 11) * previous;
    points.set(date, { amount, weighted });
    previous = weighted;
  }
  return points;
}
