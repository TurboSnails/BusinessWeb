// 2026-12-22 从头重测（docs/research/full-rebacktest-2026-12-22/RESULTS.md，登记簿 L-157）后的更正。
// objective-rescore.json 是 L-142 当时的记录，不改；页面读数统一在 objective-rescore.ts 里用这里的数字覆盖。
// 只收「数字或过线标签变了」的写法：回撤改按日净值、成交晚于信号、基准改成真正的一直持有。原研究的结论一条不改。
import type { ObjStatus } from './objective-rescore'

export const RECHECK_AS_OF = '2026-12-22'
export const RECHECK_LEDGER = 'L-157'

export interface Recheck {
  study: string
  key: string
  window: [string, string]
  cagr: number
  mdd: number
  hold: { label: string; cagr: number; mdd: number }
  dR: number
  dD: number
  status: ObjStatus
  /** 对第二对照（现行 v2.2）重算的结果；没有第二对照的不填 */
  comparison?: { label: string; cagr: number; mdd: number; dR: number; dD: number; pass: boolean }
  /** 改了什么，一句话 */
  why: string
}

const SPX = { label: 'S&P 500 持有 (H)', cagr: 11.42, mdd: -55.25 }
const V22 = { label: '现行 v2.2 (B)', cagr: 10.18, mdd: -32.88 }
const US_MARKET = { label: '美国市场（Ken French）', cagr: 12.27, mdd: -50.33 }

export const RECHECKS: readonly Recheck[] = [
  { study: 'L-078', key: 'R2', window: ['1987-01', '2026-05'], cagr: 12.28, mdd: -32.81, hold: SPX, dR: 0.86, dD: -22.44, status: 'pass', comparison: { ...V22, dR: 2.1, dD: -0.07, pass: true }, why: '回撤原来只看月末，改按日净值' },
  { study: 'L-078', key: 'R1', window: ['1987-01', '2026-05'], cagr: 11.14, mdd: -32.88, hold: SPX, dR: -0.28, dD: -22.37, status: 'pass', comparison: { ...V22, dR: 0.96, dD: 0, pass: true }, why: '同上' },
  { study: 'L-077', key: 'K1', window: ['1987-01', '2026-05'], cagr: 11.67, mdd: -37.15, hold: SPX, dR: 0.25, dD: -18.1, status: 'pass', comparison: { ...V22, dR: 1.49, dD: 4.27, pass: false }, why: '回撤原来只看月末，改按日净值' },
  { study: 'L-077', key: 'K2', window: ['1987-01', '2026-05'], cagr: 12.86, mdd: -37.08, hold: SPX, dR: 1.44, dD: -18.17, status: 'pass', comparison: { ...V22, dR: 2.68, dD: 4.2, pass: false }, why: '回撤原来只看月末，改按日净值后比现行 v2.2 深 4.2 个百分点' },
  { study: 'L-093', key: 'C1', window: ['2018-01', '2026-11'], cagr: 12.22, mdd: -22.61, hold: { label: '持有中证转债指数', cagr: 4.78, mdd: -21.85 }, dR: 7.44, dD: 0.76, status: 'pass', why: '入选资格改用当时已公告的日期' },
  { study: 'L-098', key: 'C1', window: ['2014-11', '2026-11'], cagr: 10.83, mdd: -41.01, hold: { label: '恒指含息(H)', cagr: 2.81, mdd: -49.78 }, dR: 8.02, dD: -8.77, status: 'pass', why: '起止改到交易日，回撤改按日净值' },
  { study: 'L-098', key: 'C2', window: ['2014-04', '2026-11'], cagr: 8.02, mdd: -34.85, hold: { label: '盈富2800(H2)', cagr: 3.38, mdd: -49.32 }, dR: 4.64, dD: -14.47, status: 'pass', why: '起止改到交易日，回撤改按日净值' },
  { study: 'L-117', key: 'C1', window: ['2007-04', '2026-10'], cagr: 6.36, mdd: -47.44, hold: { label: '被动三地组合 (B)', cagr: 6.74, mdd: -60.86 }, dR: -0.38, dD: -13.42, status: 'pass', why: '信号和成交原来用同一个月末收盘价，改为次月第一个交易日成交' },
  { study: 'L-039', key: 'K1', window: ['2012-03', '2026-11'], cagr: 86.97, mdd: -72.63, hold: { label: '一直持有 BTC', cagr: 89.74, mdd: -84.85 }, dR: -2.77, dD: -12.22, status: 'guard', why: '原对照只有约 92% 仓位，换成真正的一直持有，并用全段数据' },
  { study: 'L-034', key: 'C1', window: ['1978-01', '2025-12'], cagr: 12.5, mdd: -53.88, hold: US_MARKET, dR: 0.23, dD: 3.55, status: 'fail', why: '对照由 14 国等权换成美国市场' },
  { study: 'L-036', key: 'T2', window: ['1978-01', '2025-12'], cagr: 9.34, mdd: -12.72, hold: US_MARKET, dR: -2.93, dD: -37.61, status: 'guard', why: '对照由四类资产等权换成美国市场' },
]

export const recheckOf = (study: string, key: string): Recheck | undefined => RECHECKS.find(r => r.study === study && r.key === key)

/** 研究页、策略汇总里跟在原文后面的更正；原文保留当时写法 */
export const RECHECK_NOTES: Record<string, string> = {
  'L-007': '重写引擎、次月第一个交易日成交并扣成本，年化 10.12%、最大回撤 −33.0%（2020 年），标普 11.02% / −55.3%，年化少 0.90 个百分点，几乎贴着护栏。2008 年那次最深约 −21%。',
  'L-078': 'R2 按日净值年化 12.28%、最大回撤 −32.8%（2020 年），标普 11.42% / −55.3%；上文的 −20.55% 只看月末，写浅了。去掉「续持」条件后年化 11.73%，只比标普多 0.31。2010 年以后仍跑不赢标普。',
  'L-077': 'K2 按日净值年化 12.86%、最大回撤 −37.1%（2020 年），标普 11.42% / −55.3%；上文的 −22.26% 只看月末，写浅了。换成买得到的 9 只板块 ETF，2000 年以来 8.78% / −29.4%。',
  'L-098': '按日净值：指数年化 10.83%、最大回撤 −41.0%，恒指含息 2.81% / −49.8%；3110 是 8.02% / −34.9%，盈富 3.38% / −49.3%。换成境内 ETF，长期预期约 7.8%–8.3%。2024 年 9 月以来和恒指基本打平。',
  'L-117': '改为次月第一个交易日成交、回撤按日净值，C1 年化 6.36%、最大回撤 −47.4%，固定比例 6.74% / −60.9%。年化由略多变成少 0.38 个百分点；回撤仍浅约 13 个百分点。C2 同样重算后只是字面过线：它几乎不离场，和同平均仓位比仍不过，标签不改。',
  'L-093': '入选资格改用当时已公告的日期，双低原样年化 12.22%、最大回撤 −22.6%。月末后分两三天换完，实际预期约 10.8%–11.2%；2022 年以来每年只有约 3%。',
  'L-004': '「年化多 1.22 个百分点」不成立：那是两个中位数相减。逐个指数比较，年化差的中位数是 −0.15 个百分点（次日成交）。四只宽基合用时，牛熊比值的分母用中证红利指数是 4.81% / −24.1%，用红利 ETF 是 7.93% / −19.1%，结果对分母很敏感。',
  'L-152': '扣掉 512890 早年的打新收益，长期预期写 8% 左右，不写 10% 以上。红利低波指数 2014 年以前是发布前回填，不作依据。',
  'L-047': '补上复牌日漏算的涨跌后，C1 年化 10.94%、最大回撤 −57.4%，一直持有 11.26% / −70.4%。原结论不变。',
  'L-039': '原对照「持有 BTC」只有约 92% 仓位。换成真正的一直持有：2012-03 至 2026-11 年化 86.97% / −72.6%，持有 89.74% / −84.9%，每年少赚 2.77 个百分点，被护栏挡住。',
  'L-034': 'C1 换成和美国市场比：年化多 0.23、回撤深 3.55 个百分点，不过线。',
  'L-036': 'T2 换成和美国市场比：年化少 2.93 个百分点，被护栏挡住。',
  'L-102': '「过线」是对同权重一直持有说的；和人民币计的标普 500 比，不过线。',
  'L-106': '「过线」是对同权重一直持有说的；和人民币计的标普 500 比，不过线。',
}
