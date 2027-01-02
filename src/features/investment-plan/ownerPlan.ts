// 作者按策略管理的那部分钱怎么分（2026-12-22 采用，docs/research/full-rebacktest-2026-12-22/RESULTS.md，登记簿 L-157）。
// 不含现有个股持仓（ownerPortfolio.ts）；还没有按它下单。比例每年第一个交易日恢复一次。
// 历史数字是人民币日净值。realCost 计入转债分批成交的估算成本，并扣减红利低波早年的打新收益。
export interface PlanPart { id: string; name: string; pct: number; how: string; rule?: string }

export const CBOND_COUNT = 20
export const CBOND_SWITCH_DAYS = 3
export const CBOND_SCHEDULE = `原规则在每月最后一个交易日收盘后选出最便宜的 ${CBOND_COUNT} 只，模拟换仓窗口为下月前 ${CBOND_SWITCH_DAYS} 个交易日。`
export const OWNER_PLAN_AS_OF = '2026-12-22'
export const OWNER_PLAN: readonly PlanPart[] = [
  { id: 'us-hold', name: '标普 500，一直持有', pct: 40, how: '买指数基金，涨跌都不动。' },
  { id: 'us-refill', name: '美股，按月调整', pct: 40, how: '原方案用第①条定股票比例，管理期货最多占这部分的 15%，第③条触发时模拟全配股票。', rule: 'rule-refill' },
  { id: 'cbond', name: '便宜的可转债', pct: 10, how: CBOND_SCHEDULE, rule: 'rule-cbond' },
  { id: 'cn-lowvol', name: '红利低波基金（512890）', pct: 5, how: '一直持有。' },
  { id: 'cn-broad', name: 'A 股四只指数基金', pct: 5, how: '按第④条的信号买卖，没买时放货币基金。', rule: 'rule-broad' },
]

export const MONTHLY_SHARE = OWNER_PLAN.find(p => p.id === 'us-refill')!.pct

// 输入来源见 full-rebacktest-2026-12-22 的 manager/portfolio.py、audit/repro/cross_final.py 和 us/run_b.py。
export const PLAN_SHORT_WINDOW_NOTE = '2020 年窗口自 2019 年 12 月 31 日起算，使用 80% 美股、10% 转债和 10% A 股。规则③中的管理期货到 2020 年 12 月仍用 AQR 模拟，2021 年 1 月起改用 DBMF 和 KMLM 的基金历史收益。A 股部分用 L-152 合成净值代表红利低波与四宽基。仅凭这些净值无法核实五部分各自的实际成交和结算。'
export const PLAN_LONG_WINDOWS_NOTE = '2006、2010、2016 年起的三个窗口用 80% 美股和 20% A 股历史代理，无转债。红利低波早期用指数发布前的回填数据。2008 年跌幅来自单独的历史压力测试。'

/** 过线：年化多出的 > 回撤加深的，且年化最多少 1 个百分点。hold = 同市场同比例一直持有 */
export interface PlanWindow { from: string; note: string; plan: [number, number]; hold: [number, number]; realCost: [number, number]; noExcess: [number, number] }
export const PLAN_WINDOWS: readonly PlanWindow[] = [
  { from: '2006 年', note: 'A 股用代理，无转债', plan: [11.54, -37.6], hold: [11.06, -57.4], realCost: [0.25, -19.6], noExcess: [0.17, -12.3] },
  { from: '2010 年', note: '同上', plan: [11.69, -27.4], hold: [11.79, -29.4], realCost: [-0.32, -2.0], noExcess: [-0.83, -0.4] },
  { from: '2016 年', note: '同上', plan: [12.05, -27.4], hold: [12.55, -29.4], realCost: [-0.71, -2.0], noExcess: [-0.91, -0.4] },
  { from: '2020 年', note: '含转债、仍有模拟与合成数据', plan: [11.71, -26.7], hold: [11.51, -28.4], realCost: [-0.05, -1.6], noExcess: [-1.13, -0.4] },
]

export const planPass = ([dR, dD]: readonly [number, number]): boolean => dR > dD && dR >= -1

/** 按月调整的那 40% 本月拆成什么：股票 / 管理期货 / 现金（占整笔钱的 %） */
export function refillSplit(w: { eq: number; mf: number; cash: number }): string {
  const fmt = (n: number): string => `${Number((n * MONTHLY_SHARE).toFixed(1))}%`
  return [
    `${fmt(w.eq)} 买标普 500`,
    w.mf > 0 ? `${fmt(w.mf / 2)} 买 DBMF，${fmt(w.mf / 2)} 买 KMLM（后两个是管理期货基金）` : '',
    w.cash > 0 ? `${fmt(w.cash)} 留作现金` : '',
  ].filter(Boolean).join('，')
}
