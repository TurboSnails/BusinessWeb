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
      row('S1：持有过去一年最强的 3 个板块', S1.cand, true),
      row('S2：按 3、6、12 个月涨幅平均，持有最强 3 个', S2.cand, true),
      row('11 个板块等权', S1.ew),
      row('大盘', S1.mkt),
    ],
    note: `2011 年以后 S1 年化 ${pct(S1.post2011.cagr)}，大盘 ${pct(S1.post2011.mktCagr)}；年化略高，但波动更大，按夏普反而低 ${Math.abs(S1.dS.mktPost2011).toFixed(3)}。`,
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
  const pick = ['C1', 'M13', '现行', '报告项 E1', '全程持有']
  const rows = pick.flatMap(p => {
    const r = mf.rows.find(x => x.label.startsWith(p))
    return r ? [{ label: r.label, cagr: r['年化'], mdd: r['最大回撤'], sharpe: r['夏普'], self: p === 'C1' }] : []
  })
  return {
    window: '1987–2026 年，每月调仓',
    rows,
    note: 'C1 建立在 v2.2 × 1.3（要借钱）之上；不借钱的 E1 只是报告项。增量主要在 2010 年以前，之后每年只多约 0.34 个百分点。',
  }
}

function refillOverview(): Overview {
  const m = r2.main
  const r = (label: string, s: { cagr: number; mdd: number; sharpe: number }, self = false): OverviewRow =>
    ({ label, cagr: pctPts(s.cagr), mdd: pctPts(s.mdd), sharpe: n2(s.sharpe), self })
  return {
    window: `${r2.window.start} 至 ${r2.window.end}，每月调仓，不借钱`,
    rows: [
      r('R2：谷底回补 + 管理期货补位', m.R2, true),
      r('R1：只做谷底回补（不通过）', m.R1),
      r('现行 + 管理期货补位、不回补', m.E1),
      r('现行（v2.2，不借钱）', m.B),
      r('一直持有标普', m.H),
    ],
    note: `2010 年以后 R2 年化 ${pctPts(m.R2.post2010)}，现行 ${pctPts(m.B.post2010)}，一直持有标普 ${pctPts(m.H.post2010)}：最近 16 年仍跑不赢持有。`,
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
  const r = (label: string, x: { cagr: number; mdd: number; sharpe: number }, self = false): OverviewRow =>
    ({ label, cagr: pctPts(x.cagr), mdd: pctPts(x.mdd), sharpe: x.sharpe.toFixed(2), self })
  return {
    window: `指数 ${m.C1.window.join(' 至 ')}（每年扣 0.60% 费用）；ETF ${m.C2.window.join(' 至 ')}（实盘价格，全部在指数发布后）`,
    rows: [
      r('中证港股通高股息全收益', m.C1, true),
      r('恒指含息（同期）', m.H),
      r('3110 恒生高股息率 ETF（实盘）', m.C2, true),
      r('盈富 2800（同期）', m.H2),
    ],
    note: '超额主要来自 2021–2023 年恒指里科技、内房暴跌那几年；3110 在 2014–2020 年只比盈富多 0.09 个百分点，几乎打平。',
  }
}

function threeMarketOverview(): Overview {
  const m = tms.main
  const r = (label: string, x: { cagr: number; mdd: number; sharpe: number }, self = false): OverviewRow =>
    ({ label, cagr: pctPts(x.cagr), mdd: pctPts(x.mdd), sharpe: x.sharpe.toFixed(2), self })
  return {
    window: `${tms.window.join(' 至 ')}，人民币计，月末调仓，扣基金费与调仓成本`,
    rows: [
      r('C1：按票数比例定 A 股、港股仓位', m.C1, true),
      r('C2：多数票全进全出（不通过）', m.C2),
      r('固定 43 / 36 / 21', m.B),
      r('同平均仓位恒定（A 78% / 港 79%）', m.K1),
    ],
    note: '余量很薄：只比同平均仓位多 0.14 个百分点；好处大半来自 2008；2020 年起少亏也少赚。',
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
