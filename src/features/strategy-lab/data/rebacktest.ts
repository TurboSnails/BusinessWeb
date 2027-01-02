// 2026-12-22 从头重测（docs/research/full-rebacktest-2026-12-22/RESULTS.md，登记簿 L-157）后的更正。
// objective-rescore.json 是 L-142 当时的记录，不改；页面读数统一在 objective-rescore.ts 里用这里的数字覆盖。
// 只收「数字或过线标签变了」的写法：回撤改按日净值、成交晚于信号、基准改成真正的一直持有。原研究的结论一条不改。
import daily from './verified-daily.json'
import type { ObjStatus, Comparison } from './objective-rescore'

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
  crisis2008?: number
  comparison?: Comparison
  /** 改了什么，一句话 */
  why: string
}

const SPX = 'S&P 500 持有 (H)'
const US_MARKET = { label: '美国市场（Ken French）', cagr: 12.27, mdd: -50.33 }

const points = (n: number) => Number((n * 100).toFixed(2))
const performance = (s: { cagr: number; mdd: number }) => ({ cagr: points(s.cagr), mdd: points(s.mdd) })

// 差值、门槛和危机段均沿用报告值，避免两端先舍入造成偏差。
function dailyReview(id: keyof typeof daily, label: string, why: string): Recheck {
  const raw = daily[id]
  const [study, key] = id === 'SPEC-CAP80' ? [id, 'cap80'] : id === 'L-007/v2.2' ? ['L-007', 'v22'] : id.split('/')
  const second = (b: typeof daily['L-078/R2']['v22'], label: string, kind: Comparison['kind']): Comparison =>
    ({ label, kind, ...performance(b), dR: points(b.d_cagr), dD: points(b.d_mdd), pass: b.pass })
  return {
    study, key, window: [raw.window[0].slice(0, 7), raw.window[1].slice(0, 7)],
    ...performance(raw.strategy), hold: { label, ...performance(raw.benchmark) },
    dR: points(raw.d_cagr), dD: points(raw.d_mdd),
    status: raw.pass ? 'pass' : raw.d_cagr > raw.d_mdd ? 'guard' : 'fail',
    crisis2008: raw.crisis2008 == null ? undefined : points(raw.crisis2008),
    why,
    comparison: 'v22' in raw ? second(raw.v22, '同期 v2.2（次月首日，单边 0.05%）', 'rule')
      : 'sameExposure' in raw ? second(raw.sameExposure, '同平均仓位恒定持有', 'exposure')
      : 'equalWeight' in raw ? second(raw.equalWeight, '五类等权（每月调回）', 'equalWeight')
      : undefined,
  }
}

export const RECHECKS: readonly Recheck[] = [
  dailyReview('L-007/v2.2', '标普500', '次月第 3 个交易日收盘成交，计单边 0.10% 成本'),
  dailyReview('SPEC-CAP80', '标普500', '同期 v2.2 目标仓位乘 0.8，沿用第 3 个交易日成交和相同成本'),
  dailyReview('L-077/K1', SPX, '回撤改按日净值，对同期 v2.2 未过线'),
  dailyReview('L-077/K2', SPX, '按日净值比同期 v2.2 多跌 4.20 个百分点'),
  dailyReview('L-078/R2', SPX, '回撤原来只看月末，改按日净值'),
  dailyReview('L-078/R1', SPX, '回撤原来只看月末，改按日净值'),
  dailyReview('L-092/C1', '沪深300持有(H)', '按原资产池与日频基准重测，换池复核未通过'),
  dailyReview('L-092/C2', '沪深300持有(H)', '月度轮动按日净值重测'),
  dailyReview('L-096/C1', '一直持有沪深 300 全收益', '按交易日执行，按日净值重测'),
  dailyReview('L-096/C2', '一直持有沪深 300 全收益', '春节换仓按日净值重测'),
  dailyReview('L-098/C1', '恒指含息(H)', '起止改到交易日，回撤改按日净值'),
  dailyReview('L-098/C2', '盈富2800(H2)', '起止改到交易日，回撤改按日净值'),
  dailyReview('L-117/C1', '被动三地组合 (B)', '信号用月末收盘价，改为次月 A 股与港股共同开市的首日成交'),
  dailyReview('L-117/C2', '被动三地组合 (B)', '对固定组合字面过线，但对同平均仓位未过线，按 L-157 保留原标签'),
  { study: 'L-093', key: 'C1', window: ['2018-01', '2026-11'], cagr: 12.22, mdd: -22.61, hold: { label: '持有中证转债指数', cagr: 4.78, mdd: -21.85 }, dR: 7.44, dD: 0.76, status: 'pass', why: '入选资格改用当时已公告的日期' },
  { study: 'L-039', key: 'K1', window: ['2012-03', '2026-11'], cagr: 86.97, mdd: -72.63, hold: { label: '一直持有 BTC', cagr: 89.74, mdd: -84.85 }, dR: -2.77, dD: -12.22, status: 'guard', why: '原对照只有约 92% 仓位，换成真正的一直持有，并用全段数据' },
  { study: 'L-034', key: 'C1', window: ['1978-01', '2025-12'], cagr: 12.5, mdd: -53.88, hold: US_MARKET, dR: 0.23, dD: 3.55, status: 'fail', why: '对照由 14 国等权换成美国市场' },
  { study: 'L-036', key: 'T2', window: ['1978-01', '2025-12'], cagr: 9.34, mdd: -12.72, hold: US_MARKET, dR: -2.93, dD: -37.61, status: 'guard', why: '对照由四类资产等权换成美国市场' },
]

export const recheckOf = (study: string, key: string): Recheck | undefined => RECHECKS.find(r => r.study === study && r.key === key)

/** 研究页、策略汇总里跟在原文后面的更正；原文保留当时写法 */
export const RECHECK_NOTES: Record<string, string> = {
  'SPEC-CAP80': '以 v2.2 目标仓位乘 0.8，按日净值年化 9.08%、最大回撤 −26.69%，对标普年化少 1.94 个百分点，仍被护栏挡住。',
  'L-007': '重测按次月第 3 个交易日收盘成交，扣单边 0.10% 成本，年化 10.12%、最大回撤 −33.0%（2020 年），标普 11.02% / −55.3%，年化少 0.90 个百分点，几乎贴着护栏。2008 年那次最深约 −21%。',
  'L-078': 'R2 按日净值年化 12.28%、最大回撤 −32.8%（2020 年），标普 11.42% / −55.3%；上文的 −20.55% 只看月末，写浅了。去掉「续持」条件后年化 11.73%，只比标普多 0.31。2010 年以后仍跑不赢标普。',
  'L-077': 'K2 按日净值年化 12.86%、最大回撤 −37.1%（2020 年），标普 11.42% / −55.3%；上文的 −22.26% 只看月末，写浅了。换成买得到的 9 只板块 ETF，2000 年以来 8.78% / −29.4%。',
  'L-092': '原池 C1 按日净值重测，年化 25.73%、最大回撤 −38.35%。ETF 上市前使用指数代理。L-099 换池未过，不据此推广。',
  'L-096': '五月减半 C1 按日净值重测，年化 9.46%、最大回撤 −55.20%。2020 年起年化低于持有。春节换仓 C2 年化 11.06%、最大回撤 −71.85%，原判仍为部分成立。',
  'L-098': '按日净值：指数年化 10.83%、最大回撤 −41.0%，恒指含息 2.81% / −49.8%；3110 是 8.02% / −34.9%，盈富 3.38% / −49.3%。2024 年 9 月以来，四只境内跟踪 ETF 与人民币计恒指全收益基本打平。',
  'L-117': '改为次月 A 股与港股共同开市的首日成交、回撤按日净值，C1 年化 6.36%、最大回撤 −47.4%，固定比例 6.74% / −60.9%。年化由略多变成少 0.38 个百分点；回撤仍浅约 13 个百分点。C2 同样重算后只是字面过线：它几乎不离场，和同平均仓位比仍不过，标签不改。',
  'L-093': '入选资格改用当时已公告的日期，双低原样年化 12.22%、最大回撤 −22.6%。月末后分两三天换完，实际预期约 10.8%–11.2%；2022 年以来每年只有约 3%。',
  'L-004': '「年化多 1.22 个百分点」不成立：那是两个中位数相减。逐个指数比较，年化差的中位数是 −0.15 个百分点（次日成交）。四只宽基合用时，牛熊比值的分母用中证红利指数是 4.81% / −24.1%，用红利 ETF 是 7.93% / −19.1%，结果对分母很敏感。',
  'L-152': '扣掉 512890 早年的打新收益，长期预期写 8% 左右，不写 10% 以上。红利低波指数 2014 年以前是发布前回填，不作依据。',
  'L-047': '补上复牌日漏算的涨跌后，C1 年化 10.94%、最大回撤 −57.4%，一直持有 11.26% / −70.4%。原结论不变。',
  'L-039': '原对照「持有 BTC」只有约 92% 仓位。换成真正的一直持有：2012-03 至 2026-11 年化 86.97% / −72.6%，持有 89.74% / −84.9%，每年少赚 2.77 个百分点，被护栏挡住。',
  'L-034': 'C1 换成和美国市场比：年化多 0.23、回撤深 3.55 个百分点，不过线。',
  'L-036': 'T2 换成和美国市场比：年化少 2.93 个百分点，被护栏挡住。',
  'L-102': 'C1 对同权重持有过线。对人民币计标普 500，年化少 1.91 个百分点，回撤深 0.26 个百分点，未过线。',
  'L-106': 'C1、C2 对同权重持有过线。对人民币计标普 500，年化分别少 3.17、3.51 个百分点，均未过线。',
}
