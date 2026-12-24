// 通过检验页「回测总览」：每个页签一张小表，数字直接取各研究的页面数据（与详情里的表同源），不另算。
import sector from './data/sector-rotation.json'
import tilt from './data/defensive-tilt.json'
import style from './data/style-rotation.json'
import mf from './data/managed-futures.json'
import r2 from './data/strategy-optimize-r2.json'
import rot from './data/etf-rotation-cn.json'
import cal from './data/calendar-cn.json'
import hkd from './data/hk-dividend.json'
import tms from './data/three-market-sizing.json'

import { RECHECK_AS_OF, recheckOf } from './data/rebacktest'

export interface OverviewRow {
  label: string
  cagr: string
  mdd: string
  sharpe: string
  /** 本页签的策略本身（高亮） */
  self?: boolean
}

export interface Overview {
  window: string
  rows: OverviewRow[]
  note: string
}

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}%`
const pctPts = (v: number): string => pct(v / 100)
const n2 = (v: number): string => v.toFixed(2)
const n3 = (v: number): string => v.toFixed(3)

type Stats = { cagr: number; maxDd: number; sharpe: number }
const row = (label: string, s: Stats, self = false, sharpe = n3): OverviewRow => ({ label, cagr: pct(s.cagr), mdd: pct(s.maxDd), sharpe: sharpe(s.sharpe), self })

function sectorOverview(): Overview {
  const { S1, S2 } = sector.main
  return {
    window: '1927–2026 年，每月调仓，扣成本',
    rows: [
      row('买过去一年最强的 3 个行业', S1.cand, true),
      row('改看 3、6、12 个月平均，买最强 3 个', S2.cand, true),
      row('11 个行业平均买', S1.ew),
      row('大盘', S1.mkt),
    ],
    note: `2011 年以后每年 ${pct(S1.post2011.cagr)}，大盘 ${pct(S1.post2011.mktCagr)}：看着略高，但晃得更厉害；这是用行业指数算的，换成真能买到的基金反而比大盘少。`,
  }
}

function tiltOverview(): Overview {
  const { main } = tilt.P2
  return {
    window: '1934–1972 年（规则没见过的数据），每月调仓',
    rows: [
      row('股票部分 30% 放低波十行业', main.S, true),
      row('同等波动的大盘', main.Mstar),
      row('大盘', tilt.market),
    ],
    note: `每年换手约 ${tilt.P2.turnoverPerYear.toFixed(2)} 倍；同等波动下大跌合并跌幅比 ${main.L.toFixed(2)}，也就是大跌时并没有少跌。`,
  }
}

function styleOverview(): Overview {
  const d = style.markets.dxus
  const u = style.markets.us
  const pd = style.posthoc.dxus
  const pu = style.posthoc.us
  return {
    window: `除美国外发达市场 ${style.windows.dxus.join(' 至 ')}（主检验）；美国 ${style.windows.us.join(' 至 ')}`,
    rows: [
      row('海外 · R1 选最强 3 条', d.R1, true),
      row('海外 · R2 每个因子选强的一边', d.R2, true),
      row('海外 · 一直持有五条正向风格（事后补算）', pd.static),
      row('海外 · 10 条等权', d.B0),
      row('海外 · 大盘', d.MKT),
      row('美国 · R1', u.R1, true),
      row('美国 · R2', u.R2, true),
      row('美国 · 一直持有五条正向风格（事后补算）', pu.static),
      row('美国 · 大盘', u.MKT),
    ],
    note: `锁箱新数据（2023-11 至 2026-09）：R2「${style.confirm.verdicts.R2.verdict}」，R1「${style.confirm.verdicts.R1.verdict}」。`,
  }
}

function mfOverview(): Overview {
  const pick = { C1: '股票放大到 1.3 倍 + 管理期货', M13: '股票放大到 1.3 倍', 现行: '只按月调，不借钱', '报告项 E1': '不借钱 + 管理期货', 全程持有: '一直拿大盘' }
  const rows = Object.entries(pick).flatMap(([p, label]) => {
    const r = mf.rows.find(x => x.label.startsWith(p))
    return r ? [{ label, cagr: r['年化'], mdd: r['最大回撤'], sharpe: r['夏普'], self: p === 'C1' }] : []
  })
  return {
    window: '1987–2026 年，每月调仓',
    rows,
    note: '加管理期货多赚的主要在 2010 年以前，之后每年只多约 0.34 个百分点。跌幅只看月末，按天算会更深。',
  }
}

/** 2026-12-22 重算过的研究一律用重算后的年化和回撤（按每天的净值），夏普仍是原研究的 */
type YearDrop = { cagr: number; mdd: number }
const redone = (study: string, key: string) => {
  const x = recheckOf(study, key)
  if (!x) throw new Error(`通过检验：找不到 ${study} ${key} 的重算结果`)
  return x
}
const again = (label: string, x: YearDrop, sharpe: number, self = false): OverviewRow =>
  ({ label, cagr: pctPts(x.cagr), mdd: pctPts(x.mdd), sharpe: n2(sharpe), self })
const REDONE = `跌幅按每天算，${RECHECK_AS_OF} 重算过；下面研究正文里的旧数字只看月末，会浅一些。`

function refillOverview(): Overview {
  const m = r2.main
  const R2 = redone('L-078', 'R2'), R1 = redone('L-078', 'R1')
  if (!R2.comparison) throw new Error('通过检验：L-078 R2 缺现行对照')
  return {
    window: `${r2.window.start} 至 ${r2.window.end}，每月调仓，不借钱`,
    rows: [
      again('大跌后补满 + 管理期货', R2, m.R2.sharpe, true),
      again('只做大跌后补满（没通过）', R1, m.R1.sharpe),
      again('只按月调', R2.comparison, m.B.sharpe),
      again('一直拿标普 500', R2.hold, m.H.sharpe),
    ],
    note: `2010 年以后它每年 ${pctPts(m.R2.post2010)}，只按月调 ${pctPts(m.B.post2010)}，一直拿标普 ${pctPts(m.H.post2010)}：最近 16 年还是比不过一直拿着。${REDONE}`,
  }
}

function rotationOverview(): Overview {
  const m = rot.main
  const r = (label: string, x: { cagr: number; mdd: number; sharpe: number }, self = false): OverviewRow =>
    ({ label, cagr: pctPts(x.cagr), mdd: pctPts(x.mdd), sharpe: x.sharpe.toFixed(2), self })
  const s15 = rot.segments.find(x => x.key === 'since2015')
  return {
    window: `${rot.window.start} 至 ${rot.window.end}，每日收盘出信号、次日收盘换仓，每次换仓 0.2% 成本；ETF 上市前用指数代理`,
    rows: [
      r('社区原样：每天挑 25 日走势最强的一只', m.C1, true),
      r('文献版：每月按 12 个月动量挑（部分成立）', m.C2),
      r('五只等权，每月调回', m.EW5),
      r('朋友 ETF 择时（沪深 300）', m.F),
      r('一直持有沪深 300 全收益', m.H),
    ],
    note: s15 ? `2015 年起社区原样 ${pctPts(s15.C1.cagr)}、持有沪深 300 ${pctPts(s15.H.cagr)}；2023 年起对五只等权的领先缩到约 4 个百分点。` : '',
  }
}

function calendarCnOverview(): Overview {
  const pick = ['C1', 'Bavg', 'H', 'C2']
  const rows = pick.flatMap(k => {
    const x = cal.main.find(r => r.key === k)
    return x ? [{ label: x.label, cagr: pctPts(x.cagr), mdd: pctPts(x.mdd), sharpe: x.sharpe.toFixed(3), self: k === 'C1' }] : []
  })
  const p = (k: string) => cal.periods.find(r => r.key === k)
  const r6 = p('r6'); const y20 = p('y2020')
  return {
    window: `${cal.window.start} 至 ${cal.window.end}，沪深 300 全收益，每年 5 月第一个交易日减到一半、11 月第一个交易日补回`,
    rows,
    note: r6 && y20 ? `2015 年起五月卖出 ${pctPts(r6.C1.cagr)}、回撤 ${pctPts(r6.C1.mdd)}，持有 ${pctPts(r6.H.cagr)} / ${pctPts(r6.H.mdd)}；2020 年起 ${pctPts(y20.C1.cagr)} 对 ${pctPts(y20.H.cagr)}，收益已不占优，只剩回撤浅。` : '',
  }
}

function hkDividendOverview(): Overview {
  const m = hkd.main
  const C1 = redone('L-098', 'C1'), C2 = redone('L-098', 'C2')
  return {
    window: `指数 ${C1.window.join(' 至 ')}（每年扣 0.60% 费用）；ETF ${C2.window.join(' 至 ')}（真实价格）`,
    rows: [
      again('港股高股息指数', C1, m.C1.sharpe, true),
      again('恒生指数（同期）', C1.hold, m.H.sharpe),
      again('能买到的高股息 ETF（3110）', C2, m.C2.sharpe, true),
      again('恒生指数 ETF（2800，同期）', C2.hold, m.H2.sharpe),
    ],
    note: `多赚的主要来自 2021–2023 年恒指里科技、内房大跌那几年；2014–2020 年几乎打平。${REDONE}`,
  }
}

function threeMarketOverview(): Overview {
  const m = tms.main
  const C1 = redone('L-117', 'C1')
  return {
    window: `${C1.window.join(' 至 ')}，人民币计，每月调一次，扣掉费用`,
    rows: [
      again('A 股、港股看条件定几成', C1, m.C1.sharpe, true),
      again('比例不变（美 43 / A 36 / 港 21）', C1.hold, m.B.sharpe),
    ],
    note: `每年反而少赚 ${Math.abs(C1.dR).toFixed(2)} 个百分点，换来少跌；好处大半来自 2008 年。${REDONE}`,
  }
}

export const VERIFIED_OVERVIEW = {
  sector: sectorOverview,
  tilt: tiltOverview,
  style: styleOverview,
  mf: mfOverview,
  refill: refillOverview,
  'etf-rotation': rotationOverview,
  'calendar-cn': calendarCnOverview,
  'hk-dividend': hkDividendOverview,
  'three-market': threeMarketOverview,
} as const
