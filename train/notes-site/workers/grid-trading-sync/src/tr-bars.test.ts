import { afterEach, describe, expect, it, vi } from 'vitest';
import { trBarsOf } from './tr-bars';
import { Budget, planBars, resetTencentCooldown } from './index';

// 一次分红的小样本：第 EX 天除息，每份分红 D = 0.5（不复权价在除息日按 前收 − 0.5 起算）。
// 腾讯前复权 = 减法（除息日之前的价格减 0.5），后复权 = 加法（除息日及之后的价格加 0.5）。
const EX = 20, D = 0.5;
const day = (i: number) => { const d = new Date(Date.UTC(2026, 8, 1)); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); };
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const closes = Array.from({ length: 40 }, (_, i) => r3(10 + 0.6 * Math.sin(i / 3) + 0.25 * Math.sin(i / 1.7) + 0.01 * i - (i >= EX ? D : 0)));
const bar = (close: number) => ({ open: r3(close * 0.998), close, high: r3(close * 1.01), low: r3(close * 0.99) });
const shift = (b: { open: number; close: number; high: number; low: number }, x: number) => ({ open: r3(b.open + x), close: r3(b.close + x), high: r3(b.high + x), low: r3(b.low + x) });
const raw = new Map(closes.map((c, i) => [day(i), { ...bar(c), volume: 1 }]));
const qfq = new Map([...raw].map(([date, b], i) => [date, { ...(i < EX ? shift(b, -D) : b), volume: 1 }]));
const hfq = new Map([...raw].map(([date, b], i) => [date, { ...(i >= EX ? shift(b, D) : b), volume: 1 }]));
const ret = (s: { close: number }[], i: number) => s[i].close / s[i - 1].close - 1;

describe('trBarsOf：不复权 + 前复权 → 按分红比例复权', () => {
  const tr = trBarsOf(raw, qfq), h = [...hfq.values()], q = [...qfq.values()];
  it('最后一天 = 不复权价；除息日收益 = 含息收益 (C + D) / C前 − 1', () => {
    expect(tr).toHaveLength(40);
    expect(tr.at(-1)!.close).toBeCloseTo(closes.at(-1)!, 6);
    expect(ret(tr, EX)).toBeCloseTo((closes[EX] + D) / closes[EX - 1] - 1, 6);
  });
  it('平常日子收益 = 不复权收益；前复权（减法）在除息前、后复权（加法）在除息后都与之不同', () => {
    for (const i of [5, 10, EX - 1, EX + 1, 30, 39]) expect(ret(tr, i)).toBeCloseTo(closes[i] / closes[i - 1] - 1, 6);
    // 后复权：除息之后每天的百分比收益被「+0.5」稀释
    expect(Math.abs(ret(h, EX + 3) - ret(tr, EX + 3))).toBeGreaterThan(1e-4);
    // 前复权：除息之前每天的百分比收益被「−0.5」放大
    expect(Math.abs(ret(q, 5) - ret(tr, 5))).toBeGreaterThan(1e-4);
    // 累计收益：比例复权 = 逐日含息收益连乘，与后复权不同
    const total = (s: { close: number }[]) => s.at(-1)!.close / s[0].close;
    expect(total(tr)).toBeCloseTo((closes.at(-1)! / closes[0]) * ((closes[EX] + D) / closes[EX]), 6);
    expect(Math.abs(total(h) - total(tr))).toBeGreaterThan(5e-4);
  });
  it('前复权比不复权晚一根时，最新一根按不复权价接上；前复权为空时报错而不是静默退回不复权', () => {
    const late = new Map([...qfq].slice(0, -1));
    const out = trBarsOf(raw, late);
    expect(out).toHaveLength(40);
    expect(out.at(-1)!.close).toBeCloseTo(closes.at(-1)!, 6);
    expect(ret(out, EX)).toBeCloseTo((closes[EX] + D) / closes[EX - 1] - 1, 6);
    expect(() => trBarsOf(raw, new Map())).toThrow(/前复权日线为空/);
    expect(trBarsOf(new Map(), qfq)).toEqual([]);
  });
});

describe('planBars(tr)：取不复权与前复权两份合成', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); resetTencentCooldown(); });
  it('对红利 ETF 发两次日线请求（不复权 + qfq），返回比例复权序列', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(`${day(39)}T08:00:00Z`));
    resetTencentCooldown();
    const rows = (m: Map<string, { open: number; close: number; high: number; low: number; volume: number }>) => [...m].map(([date, b]) => [date, String(b.open), String(b.close), String(b.high), String(b.low), '1']);
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      const node = url.endsWith(',qfq') ? { qfqday: rows(qfq) } : { day: rows(raw) };
      return new Response(JSON.stringify({ data: { sh510880: node } }));
    }));
    const bars = await planBars(new Budget(48))('sh510880', 'tr');
    expect(urls).toHaveLength(2);
    expect(urls.some(url => url.endsWith(',640,'))).toBe(true);
    expect(urls.some(url => url.endsWith(',640,qfq'))).toBe(true);
    expect(urls.some(url => url.includes('hfq'))).toBe(false);
    expect(bars.at(-1)!.close).toBeCloseTo(closes.at(-1)!, 6);
    expect(ret(bars, EX)).toBeCloseTo((closes[EX] + D) / closes[EX - 1] - 1, 6);
  });
});
