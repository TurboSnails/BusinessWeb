// 【本站改动，L-095 第 8.4 节】按分红比例复权的择时日线：「不复权 + 前复权」两份日线合成，算法是主仓库
// scripts/lib/proportional-adjust.mjs 的同一份文件（行情代理 adjust=tr、/lab/etf-signal-plans、影子运行共用），这里只做薄封装。
// 为什么不用 hfq：腾讯后复权是「加法」（早年价格加上之前的累计分红），前复权是「减法」，百分比收益都失真；
// 分红多的红利 ETF 510880 失真最大，「创业板 ÷ 红利」「沪深300 ÷ 红利」择时比值跟着偏移（2026 年有 6 / 8 天牛熊读数相反）。
// 见 docs/research/etf-adjust-audit-2026-11-30/INTEGRATION.md 第 8 节与 FIX-NOTES.md。
import { proportionalAdjust } from '../../../../../scripts/lib/proportional-adjust.mjs';
import type { PlanBar } from '../../../src/lib/plan-trades';

type Ohlc = { open: number; close: number; high: number; low: number };
const rowsOf = (bars: Map<string, Ohlc>) => [...bars].map(([date, bar]) => ({ date, open: bar.open, close: bar.close, high: bar.high, low: bar.low }));

/**
 * 不复权 + 前复权 → 按分红比例复权日线（升序，最后一天 = 不复权价）。
 * 只取近两年多一页（腾讯单页 ≤ 640 根）时最后一天之后没有事件，前复权末日 = 不复权，不需要分页续接的 endFactor。
 * 腾讯前复权有时比不复权晚一根（见 index.ts offsetsOf）：前复权还没有的最新几根按不复权价接上（末日比例复权 = 不复权，尺度一致）。
 */
export function trBarsOf(raw: Map<string, Ohlc>, qfq: Map<string, Ohlc>): PlanBar[] {
  if (!raw.size) return [];
  const { bars } = proportionalAdjust(rowsOf(raw), rowsOf(qfq));
  if (!bars.length) throw new Error('前复权日线为空，无法合成按分红比例复权');
  const last = bars.at(-1)!, scale = last.close / raw.get(last.date)!.close;
  const tail = rowsOf(raw).filter(bar => bar.date > last.date).sort((a, b) => a.date.localeCompare(b.date))
    .map(bar => ({ date: bar.date, open: bar.open * scale, close: bar.close * scale, high: bar.high * scale, low: bar.low * scale }));
  return [...bars, ...tail];
}
