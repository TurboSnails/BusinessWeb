import { describe, expect, it } from 'vitest';
import { cybPlan, hsPlan, type PlanBar } from '../../../src/lib/plan-trades';
import { styleRatio } from '../../../src/lib/chart-indicators';
import { alertKeys, alertPhaseOf, groupLabelOf, groupTitle, planStatuses, buildPlanAlert, closeHeader, currentHolding, formatMessage, marketSymbol, mergeLive, PLAN_GROUPS, todayActions, type GroupResult } from './plan-alert';

const day = (i: number) => { const d = new Date(Date.UTC(2024, 0, 1)); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); };
/** 带周期波动的价格序列，足以产生多次金叉死叉 */
const series = (n: number, phase = 0): PlanBar[] => Array.from({ length: n }, (_, i) => {
  const close = 1 + 0.2 * Math.sin((i + phase) / 9) + 0.08 * Math.sin((i + phase) / 2.3) + i * 0.001;
  return { date: day(i), open: close * 0.995, high: close * 1.01, low: close * 0.99, close };
});
const allBull = (bars: PlanBar[]) => bars.map(bar => ({ date: bar.date, bull: true }));

describe('alertPhaseOf', () => {
  it('只在 UTC 06:45 / 07:15 触发', () => {
    expect(alertPhaseOf(Date.UTC(2026, 10, 16, 6, 45))).toBe('pre');
    expect(alertPhaseOf(Date.UTC(2026, 10, 16, 7, 15))).toBe('close');
    expect(alertPhaseOf(Date.UTC(2026, 10, 16, 7, 0))).toBeUndefined();
    expect(alertPhaseOf(Date.UTC(2026, 10, 16, 7, 45))).toBeUndefined();
  });
});

describe('marketSymbol', () => {
  it('ETF 按首位判断沪深，指数保留前缀', () => {
    expect(marketSymbol('510880')).toBe('sh510880');
    expect(marketSymbol('159915')).toBe('sz159915');
    expect(marketSymbol('588200')).toBe('sh588200');
    expect(marketSymbol('sh000300')).toBe('sh000300');
  });
});

describe('mergeLive', () => {
  const bars = series(3);
  it('同日更新收盘与高低', () => {
    const merged = mergeLive(bars, { date: bars[2].date, price: 9, open: 1, high: 9.5, low: 0.5 }, bars[2].date);
    expect(merged.at(-1)).toMatchObject({ date: bars[2].date, close: 9, high: 9.5, low: 0.5, open: bars[2].open });
  });
  it('今天还没有日线时追加', () => {
    const merged = mergeLive(bars, { date: day(3), price: 2, open: 1.9, high: 2.1, low: 1.8 }, day(3));
    expect(merged).toHaveLength(4);
    expect(merged.at(-1)).toEqual({ date: day(3), open: 1.9, high: 2.1, low: 1.8, close: 2 });
  });
  it('报价不是今天时不合并', () => {
    expect(mergeLive(bars, { date: day(2), price: 2, open: 1.9, high: 2.1, low: 1.8 }, day(3))).toBe(bars);
  });
});

describe('todayActions 与详情页规则引擎一致', () => {
  for (const [name, plan] of [['沪深300择时', hsPlan], ['创业板择时', cybPlan]] as const) {
    it(`${name}：每天的提醒等于引擎在当天的挂单与收盘卖出`, () => {
      const bars = series(400);
      let buys = 0, sells = 0;
      for (let t = 150; t < bars.length; t++) {
        const window = bars.slice(0, t + 1), today = bars[t].date, points = allBull(window);
        const run = (b: PlanBar[]) => plan(b, points);
        const actions = todayActions(window, today, run);
        const result = run(window);
        const expectBuy = result.pendingBuy?.signalDate === today;
        const expectSellClose = result.signals.some(s => s.side === 'sell' && s.date === today && s.signalDate === today);
        expect(actions.some(a => a.action === 'buy-next-open')).toBe(expectBuy);
        expect(actions.some(a => a.action === 'sell-today-close')).toBe(expectSellClose);
        // 次日开盘卖出（T+1 顺延）由下一天的引擎结果核对
        const next = run(bars.slice(0, t + 2));
        const expectSellNext = t + 1 < bars.length && next.signals.some(s => s.side === 'sell' && s.date === bars[t + 1].date && s.signalDate === today);
        expect(actions.some(a => a.action === 'sell-next-open')).toBe(expectSellNext);
        buys += +expectBuy; sells += +expectSellClose;
      }
      expect(buys).toBeGreaterThan(3);
      expect(sells).toBeGreaterThan(3);
    });
  }
  it('卖出信号带本笔买入日、买入价和按今日收盘计的盈亏，买入信号不带', () => {
    const bars = series(400);
    let checked = 0;
    for (let t = 150; t < bars.length; t++) {
      const window = bars.slice(0, t + 1), today = bars[t].date, run = (b: PlanBar[]) => hsPlan(b, allBull(b));
      for (const action of todayActions(window, today, run)) {
        if (action.action === 'buy-next-open') { expect(action.ret).toBeUndefined(); continue; }
        const signals = run(window).signals, buy = [...signals].reverse().find(s => s.side === 'buy' && s.date <= today)!;
        expect(action).toMatchObject({ buyDate: buy.date, buyPrice: buy.price });
        expect(action.ret).toBeCloseTo(window.at(-1)!.close / buy.price - 1, 12);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(3);
  });
  it('最后一根不是今天时不给信号', () => {
    const bars = series(300);
    expect(todayActions(bars, day(400), b => hsPlan(b, allBull(b)))).toEqual([]);
  });
});

describe('formatMessage', () => {
  const group = PLAN_GROUPS[0];
  const holding = { code: '159819', name: '人工智能ETF易方达', buyDate: '2026-11-05', buyPrice: 1.2, ret: 0.05321 };
  it('没有信号也给出三段（14:45 每天都发，确认服务正常）', () => {
    const results: GroupResult[] = [{ group, alerts: [], failed: [], holdings: [{ ...holding, group: '创业板择时优选' }] }, { group: PLAN_GROUPS[1], alerts: [], failed: [], holdings: [] }];
    expect(formatMessage(results, 'pre', '2026-11-18')).toBe('择时提醒 11-18 14:45\n\n🟢 买入\n无\n\n🔴 卖出\n无\n\n📌 持有\n「创业板择时优选」\n1.159819 人工智能ETF易方达 +5.32%（11-05买入 1.200）');
    expect(formatMessage([{ group, alerts: [], failed: [] }], 'pre', '2026-11-18')).toBe('择时提醒 11-18 14:45\n\n🟢 买入\n无\n\n🔴 卖出\n无\n\n📌 持有\n无');
  });
  it('首行可加说明', () => {
    expect(formatMessage([{ group, alerts: [], failed: [] }], 'close', '2026-11-18', '⚠️ 信号与 14:45 不同，以此为准').split('\n').slice(0, 2).join('|')).toBe('择时提醒 11-18 15:15|⚠️ 信号与 14:45 不同，以此为准');
  });
  it('每段按时点分块、块内按分组编号，卖出带盈亏', () => {
    const A = '创业板择时优选', B = '沪深300择时优选';
    const results: GroupResult[] = [
      { group, failed: ['159869'], holdings: [{ ...holding, ret: -0.0312, group: A }], alerts: [
        { code: '159819', name: '人工智能ETF易方达', action: 'buy-next-open', reason: '金叉', price: 1.2346, group: A },
        { code: '512760', name: '芯片ETF国泰', action: 'sell-next-open', reason: '死叉', price: 2, group: A, buyDate: '2026-11-17', buyPrice: 2, ret: 0 },
        { code: '159998', name: '计算机ETF天弘', action: 'sell-today-close', reason: '熊市破10日线', price: 1.1, group: A, buyDate: '2026-11-10', buyPrice: 1, ret: 0.1 },
      ] },
      { group: PLAN_GROUPS[1], failed: [], holdings: [], alerts: [{ code: '512670', name: '国防ETF鹏华', action: 'sell-today-close', reason: '死叉', price: 0.67, group: B, buyDate: '2026-11-06', buyPrice: 0.7, ret: 0.67 / 0.7 - 1 }] },
    ];
    expect(formatMessage(results, 'close', '2026-11-18')).toBe([
      '择时提醒 11-18 15:15', '',
      '🟢 买入', '明日开盘', `「${A}」`, '1.159819 人工智能ETF易方达（金叉，收盘 1.235）', '',
      '🔴 卖出', '今日收盘（已触发）',
      `「${A}」`, '1.159998 计算机ETF天弘（熊市破10日线，收盘 1.100，盈亏 +10.00%（11-10买入 1.000））', '',
      `「${B}」`, '1.512670 国防ETF鹏华（死叉，收盘 0.670，盈亏 -4.29%（11-06买入 0.700））', '',
      '明日开盘', `「${A}」`, '1.512760 芯片ETF国泰（死叉，收盘 2.000，盈亏 +0.00%（11-17买入 2.000））', '',
      '📌 持有', `「${A}」`, '1.159819 人工智能ETF易方达 -3.12%（11-05买入 1.200）', '',
      '⚠️ 取数失败：159869',
    ].join('\n'));
    expect(formatMessage(results, 'pre', '2026-11-18')).toContain('今日尾盘\n「创业板择时优选」\n1.159998');
    expect(alertKeys(results)).toBe('buy-next-open:159819,sell-next-open:512760,sell-today-close:159998,sell-today-close:512670');
  });
});

describe('行业观察池（创业板择时待选 / 沪深300择时待选）', () => {
  it('观察池按各自方案分进两个组，代码不与优选组重复', () => {
    const watch = PLAN_GROUPS.filter(group => group.watch);
    expect(watch.map(group => group.key)).toEqual(['cyb', 'hs']);
    expect(watch.map(group => group.title)).toEqual(['创业板择时待选', '沪深300择时待选']);
    expect(watch.map(group => group.catalogId)).toEqual(['g-catalog-watch-cyb', 'g-catalog-watch-hs']);
    expect(watch.flatMap(group => group.items).length).toBe(12);
    expect(watch.find(group => group.key === 'hs')!.items.map(item => item.code)).toContain('512880');
    const main = new Set(PLAN_GROUPS.filter(group => !group.watch).flatMap(group => group.items.map(item => item.code)));
    for (const item of watch.flatMap(group => group.items)) expect(main.has(item.code)).toBe(false);
  });
  it('信号与持仓标所属分组，手动选的方案再标方案名', () => {
    const group = PLAN_GROUPS.find(item => item.watch)!;
    const text = formatMessage([{ group, failed: [], alerts: [{ code: '516520', name: '智能驾驶ETF', action: 'buy-next-open', reason: '金叉', price: 1, watch: true, group: '创业板择时待选' }],
      holdings: [{ code: '512400', name: '有色金属ETF', buyDate: '2026-11-05', buyPrice: 1, ret: 0.01, group: '自选', tag: '纯MACD' }] }], 'pre', '2026-11-18');
    expect(text).toContain('明日开盘\n「创业板择时待选」\n1.516520 智能驾驶ETF（金叉，现价 1.000）');
    expect(text).toContain('「自选」［纯MACD］\n1.512400 有色金属ETF +1.00%');
  });
  it('groupLabelOf：按数据文件查所属分组，都不在为自选', () => {
    for (const group of PLAN_GROUPS) expect(groupLabelOf(group.items[0].code)).toContain(group.title);
    expect(groupLabelOf('000000')).toBe('自选');
  });
  it('复盘页改过名的清单分组用新名字，其他保持默认', () => {
    const watch = PLAN_GROUPS.find(group => group.watch)!;
    expect(groupLabelOf(watch.items[0].code, { 'g-catalog-watch-cyb': '我的观察池' })).toBe('我的观察池');
    const cyb = PLAN_GROUPS[0];
    expect(groupLabelOf(cyb.items[0].code, { 'g-catalog-watch-cyb': '我的观察池' })).toContain('创业板择时优选');
    expect(groupTitle(cyb, { 'g-catalog-macd-good': 'A组' })).toBe('A组');
    expect(groupTitle(cyb, { 'g-catalog-macd-good': '  ' })).toBe('创业板择时优选');
  });
});

describe('planStatuses', () => {
  it('卖出 > 买入 > 持有 > 空仓，取数失败单独标', () => {
    const group = { ...PLAN_GROUPS[0], items: [{ code: '000001', name: 'A' }, { code: '000002', name: 'B' }, { code: '000003', name: 'C' }, { code: '000004', name: 'D' }, { code: '000005', name: 'E' }] };
    const statuses = planStatuses([{ group, bull: true, failed: ['000005'], alerts: [
      { code: '000001', name: 'A', action: 'sell-today-close', reason: '死叉', price: 1 },
      { code: '000002', name: 'B', action: 'buy-next-open', reason: '金叉', price: 2 },
    ], holdings: [{ code: '000001', name: 'A', buyDate: '2026-11-01', buyPrice: 1, ret: 0.1 }, { code: '000003', name: 'C', buyDate: '2026-11-02', buyPrice: 3, ret: -0.02 }] }]);
    expect(statuses.map(status => status.state)).toEqual(['sell', 'buy', 'hold', 'empty', 'failed']);
    expect(statuses[2]).toMatchObject({ plan: 'cyb', bull: true, buyDate: '2026-11-02', ret: -0.02 });
  });
});

describe('closeHeader', () => {
  it('收盘信号与 14:45 一致时不加说明', () => expect(closeHeader('buy-next-open:1', 'buy-next-open:1')).toBeUndefined());
  it('都没信号也算一致', () => expect(closeHeader('', '')).toBeUndefined());
  it('不一致时发并说明', () => expect(closeHeader('', 'sell-today-close:512670')).toBe('⚠️ 信号与 14:45 不同，以此为准'));
  it('14:45 没发出时发收盘确认', () => expect(closeHeader('', undefined)).toBe('（14:45 未发出）'));
});

describe('currentHolding 与规则引擎一致', () => {
  it('持有时给出最后一笔买入与按最新收盘的涨跌，空仓时为空', () => {
    const bars = series(400);
    let held = 0;
    for (let t = 150; t < bars.length; t++) {
      const window = bars.slice(0, t + 1), run = (b: PlanBar[]) => hsPlan(b, allBull(b)), result = run(window);
      const holding = currentHolding(window, run);
      expect(!!holding).toBe(result.holding);
      if (holding) {
        held++;
        const buy = result.signals.at(-1)!;
        expect(holding).toEqual({ buyDate: buy.date, buyPrice: buy.price, ret: window.at(-1)!.close / buy.price - 1 });
      }
    }
    expect(held).toBeGreaterThan(20);
  });
});

describe('buildPlanAlert', () => {
  it('红利 ETF 报价不是今天时视为非交易日', async () => {
    const result = await buildPlanAlert({ today: '2026-11-15', loadBars: async () => series(300), loadQuotes: async () => new Map([['sh510880', { date: '2026-11-13', price: 1, open: 1, high: 1, low: 1 }]]) }, 'close');
    expect(result.tradingDay).toBe(false);
  });
  it('交易日按每只日线算两组信号，择时比值来自对应的两只', async () => {
    const bars = series(400), today = bars.at(-1)!.date;
    const loaded: string[] = [];
    const result = await buildPlanAlert({ today, loadBars: async symbol => { loaded.push(symbol); return bars; }, loadQuotes: async () => new Map() }, 'close');
    expect(result.tradingDay).toBe(true);
    expect(loaded).toEqual(expect.arrayContaining(['sz159915', 'sh510880', 'sh000300', 'sh512760', 'sz159755']));
    // 比值恒为 1 → 均线相等、bull=false（熊市）：两组都不开新仓
    expect(styleRatio(bars, bars).at(-1)!.bull).toBe(false);
    if (!result.tradingDay) return;
    expect(result.results.flatMap(r => r.alerts).filter(a => a.action === 'buy-next-open')).toEqual([]);
  });
});

describe('择时比值用按分红比例复权（L-095 第 8.4 节，原为后复权）', () => {
  it('创业板、红利 ETF 按比例复权（tr）取数，指数与买卖标的仍用前复权；比值 ETF 不与买卖标的重叠', async () => {
    const { RATIO_TR_SYMBOLS } = await import('./plan-alert');
    expect([...RATIO_TR_SYMBOLS].sort()).toEqual(['sh510880', 'sz159915']);
    for (const group of PLAN_GROUPS) for (const item of group.items) expect(RATIO_TR_SYMBOLS.has(marketSymbol(item.code))).toBe(false);
    const asked: string[] = [];
    await buildPlanAlert({ today: '2026-11-13', loadBars: async (symbol, fq) => { asked.push(`${symbol}:${fq ?? 'qfq'}`); return []; }, loadQuotes: async () => new Map() }, 'close');
    expect(asked).toContain('sh510880:tr');
    expect(asked).toContain('sz159915:tr');
    expect(asked).toContain('sh000300:qfq');
    expect(asked.filter(entry => entry.endsWith(':tr'))).toHaveLength(2);
    expect(asked.some(entry => entry.endsWith(':hfq'))).toBe(false);
  });
  it('比例复权日线按涨跌幅并入实时价', async () => {
    const { mergeLiveByChange } = await import('./plan-alert');
    const bars = [{ date: '2026-11-12', open: 4, high: 4, low: 4, close: 4 }];
    const quote = { date: '2026-11-13', price: 3.1, open: 3, high: 3.2, low: 3, changePercent: 2.5 };
    const merged = mergeLiveByChange(bars, quote, '2026-11-13');
    expect(merged.at(-1)!.close).toBeCloseTo(4.1);
    expect(mergeLiveByChange(merged, { ...quote, changePercent: -1 }, '2026-11-13').at(-1)!.close).toBeCloseTo(3.96);
    expect(mergeLiveByChange(bars, { ...quote, changePercent: undefined }, '2026-11-13')).toBe(bars);
  });
});

describe('手动选择提醒方案', async () => {
  const { defaultAlertPlan, effectiveGroups, evaluateGroups } = await import('./plan-alert');
  const codesOf = (groups: ReturnType<typeof effectiveGroups>, key?: string) => groups.filter(group => !key || group.key === key).flatMap(group => group.items.map(item => item.code));
  const a = PLAN_GROUPS[0].items[0].code, b = PLAN_GROUPS[1].items.find(item => !PLAN_GROUPS[0].items.some(x => x.code === item.code))!.code;
  const watch = PLAN_GROUPS.find(group => group.watch)!;
  it('默认：A 组创业板、B 组沪深300、观察池按各自方案，其他不提醒', () => {
    expect(defaultAlertPlan(a)).toBe('cyb');
    expect(defaultAlertPlan(b)).toBe('hs');
    expect(defaultAlertPlan(watch.items[0].code)).toBe(watch.key);
    expect(defaultAlertPlan('999999')).toBe('none');
  });
  it('不传选择时与默认分组一致，同一标的只出现一次', () => {
    const codes = codesOf(effectiveGroups());
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(codes)).toEqual(new Set(PLAN_GROUPS.flatMap(group => group.items.map(item => item.code))));
  });
  it('改方案后从原分组移到手动分组，关掉的不再提醒，新增的标的加入', () => {
    const groups = effectiveGroups([
      { code: a, name: 'A', plan: 'macd' },
      { code: b, name: 'B', plan: 'none' },
      { code: '159999', name: '新标的', plan: 'hs' },
    ]);
    const codes = codesOf(groups);
    expect(codes.filter(code => code === a)).toHaveLength(1);
    expect(codesOf(groups, 'macd')).toEqual([a]);
    expect(codes).not.toContain(b);
    expect(groups.find(group => group.items.some(item => item.code === '159999'))).toMatchObject({ key: 'hs', title: '手动选择', tag: '沪深300择时' });
  });
  it('选回默认方案等于没改', () => {
    expect(codesOf(effectiveGroups([{ code: a, name: 'A', plan: 'cyb' }]), 'cyb')).toContain(a);
  });
  it('纯MACD 分组不需要择时数据', () => {
    const bars = series(400), today = bars.at(-1)!.date;
    const [result] = evaluateGroups(new Map([[marketSymbol(a), bars]]), today, [{ key: 'macd', title: '手动选择', timing: '不择时', items: [{ code: a, name: 'A' }], tag: '纯MACD' }]);
    expect(result.failed).toEqual([]);
    expect(result.bull).toBeUndefined();
  });
});

describe('按分组重排后的默认方案', async () => {
  const { DEFAULT_PLAN_OVERRIDES, defaultAlertPlan, effectiveGroups } = await import('./plan-alert');
  it('默认按所在分组提醒，不再需要人工默认', () => {
    expect(DEFAULT_PLAN_OVERRIDES).toEqual({});
    expect(defaultAlertPlan('512760')).toBe('cyb');
    expect(defaultAlertPlan('159819')).toBe('hs');
    expect(defaultAlertPlan('159967')).toBe('hs');
    expect(defaultAlertPlan('588200')).toBe('cyb');
    expect(defaultAlertPlan('159967')).toBe('hs');
    expect(defaultAlertPlan('512720')).toBe('cyb');
    expect(defaultAlertPlan('515980')).toBe('hs');
    const groups = effectiveGroups();
    for (const code of ['159967', '159819']) {
      const hits = groups.filter(group => group.items.some(item => item.code === code));
      expect(hits).toHaveLength(1);
      expect(hits[0].key).toBe('hs');
    }
  });
  it('详情页手动选择优先于分组默认', () => {
    const groups = effectiveGroups([{ code: '159967', name: '创业板成长', plan: 'cyb' }]);
    expect(groups.find(group => group.items.some(item => item.code === '159967'))!.key).toBe('cyb');
    expect(effectiveGroups([{ code: '512720', name: 'x', plan: 'none' }]).some(group => group.items.some(item => item.code === '512720'))).toBe(false);
  });
});

describe('择时日线缓存', () => {
  it('14:00 / 14:15 / 14:30 预取，其他时刻不预取', async () => {
    const { isPlanWarmTime } = await import('./plan-alert');
    const at = (hm: string) => Date.parse(`2026-11-18T${hm}:00+08:00`);
    expect(['14:00', '14:15', '14:30'].map(hm => isPlanWarmTime(at(hm)))).toEqual([true, true, true]);
    expect(['13:45', '14:45', '15:15'].map(hm => isPlanWarmTime(at(hm)))).toEqual([false, false, false]);
  });
  it('有今天的实时报价时可用缓存（fresh=false），没有报价的才要求现取', async () => {
    const today = '2026-11-18', asked: string[] = [];
    await buildPlanAlert({
      today, loadBars: async (symbol, _fq, options) => { asked.push(`${symbol}:${options?.fresh ? 'fresh' : 'cache'}`); return []; },
      loadQuotes: async symbols => new Map(symbols.filter(symbol => symbol !== 'sh512480').map(symbol => [symbol, { date: today, price: 1, open: 1, high: 1, low: 1 }])),
    }, 'close');
    expect(asked).toContain('sh512480:fresh');
    expect(asked).toContain('sh510880:cache');
    expect(asked.filter(entry => entry.endsWith(':fresh'))).toEqual(['sh512480:fresh']);
  });
});
