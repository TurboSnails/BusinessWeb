// 通过检验页「回测总览」：优先用整套 L-157 日频结果，其他页签取原研究。
import sector from './data/sector-rotation.json'
import tilt from './data/defensive-tilt.json'
import style from './data/style-rotation.json'
import mf from './data/managed-futures.json'
import daily from './data/verified-daily.json'
import { RECHECK_AS_OF, RECHECK_LEDGER } from './data/rebacktest'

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
const n2 = (v: number): string => v.toFixed(2)
const n3 = (v: number): string => v.toFixed(3)

type Stats = { cagr: number; maxDd: number; sharpe: number }
const row = (label: string, s: Stats, self = false, sharpe = n3): OverviewRow => ({ label, cagr: pct(s.cagr), mdd: pct(s.maxDd), sharpe: sharpe(s.sharpe), self })

function sectorOverview(): Overview {
  const { S1, S2 } = sector.main
  return {
    window: '1927–2026 年，每月调仓，扣成本',
    rows: [
      row('S1 一年动量选 3 个行业，跳过最近一个月', S1.cand, true),
      row('S2 改看 3、6、12 个月平均，买最强 3 个', S2.cand),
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

// 数字均取同一份报告的同一窗口。完整研究保留预注册时的口径与判定。
type DailyStats = { cagr: number; mdd: number; sharpe: number }
const again = (label: string, s: DailyStats, self = false): OverviewRow =>
  ({ label, cagr: pct(s.cagr), mdd: pct(s.mdd), sharpe: n2(s.sharpe), self })
const period = (x: { window: string[] }) => x.window.join(' 至 ')
const REDONE = `${RECHECK_LEDGER} · ${RECHECK_AS_OF} 按日净值重测。完整研究保留当时的口径与原判。`

function refillOverview(): Overview {
  const r2 = daily['L-078/R2'], r1 = daily['L-078/R1'], b = daily['L-078/B']
  return {
    window: `${period(r2)}，每月调仓，不借钱`,
    rows: [
      again('R2 大跌后补满 + 管理期货', r2.strategy, true),
      again('R1 只做大跌后补满（原检验未通过）', r1.strategy),
      again('只按月调', b.strategy),
      again('一直拿标普 500', r2.benchmark),
    ],
    note: `2010 年起 R2 年化 ${pct(r2.since2010.cagr)}，只按月调 ${pct(b.since2010.cagr)}，标普 ${pct(r2.since2010.benchmark)}。${REDONE}`,
  }
}

function rotationOverview(): Overview {
  const c = daily['L-092/C1']
  return {
    window: `${period(c)}，原资产池，收盘出信号、次日收盘换仓。ETF 上市前用指数代理。`,
    rows: [
      again('C1 每天挑 25 日走势最强的一只', c.strategy, true),
      again('C2 每月按 12 个月动量挑（部分成立）', daily['L-092/C2'].strategy),
      again('五类等权，每月调回', c.equalWeight),
      again('一直持有沪深 300 全收益', c.benchmark),
    ],
    note: `L-099 保持规则不变，换用两组事先写定的资产池，均未达到原门槛。${REDONE}`,
  }
}

function calendarCnOverview(): Overview {
  const c = daily['L-096/C1']
  return {
    window: `${period(c)}，沪深 300 全收益，4 月末收盘减到一半、10 月末收盘补回，月末调回目标比例`,
    rows: [
      again('C1 五月卖出半仓', c.strategy, true),
      again('维持相同平均仓位', c.sameExposure),
      again('始终持有沪深 300 全收益', c.benchmark),
      again('C2 春节换仓（部分成立）', daily['L-096/C2'].strategy),
    ],
    note: `2020 年起 C1 年化 ${pct(c.since2020.cagr)}，持有 ${pct(c.since2020.benchmark)}，收益已不占优。${REDONE}`,
  }
}

function hkDividendOverview(): Overview {
  const c1 = daily['L-098/C1'], c2 = daily['L-098/C2']
  return {
    window: `指数 ${period(c1)}（每年扣 0.60% 费用），ETF ${period(c2)}（真实价格）`,
    rows: [
      again('C1 港股高股息指数', c1.strategy),
      again('恒生指数含息（同期）', c1.benchmark),
      again('C2 高股息 ETF（3110）', c2.strategy, true),
      again('恒生指数 ETF（2800，同期）', c2.benchmark),
    ],
    note: `评分对应 C2。多赚的主要来自 2021–2023 年，2014–2020 年几乎打平。${REDONE}`,
  }
}

function threeMarketOverview(): Overview {
  const c = daily['L-117/C1']
  return {
    window: `${period(c)}，人民币计，月末取信号，次月 A 股和港股共同开市的首日成交`,
    rows: [
      again('C1 A 股、港股看条件定几成', c.strategy, true),
      again('比例不变（美 43 / A 36 / 港 21）', c.benchmark),
      again('维持相同平均仓位', c.sameExposure),
    ],
    note: `对固定比例的年化少 ${Math.abs(c.d_cagr * 100).toFixed(2)} 个百分点，回撤改善主要来自 2008 年。${REDONE}`,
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
