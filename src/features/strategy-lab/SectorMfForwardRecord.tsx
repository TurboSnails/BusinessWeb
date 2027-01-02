import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { decisionIssueForDisplay } from '../strategy-health/decisions'

// L-141：L-077 K2「现行档位不变、股票部分换板块轮动、现金部分放一部分管理期货」前推记录
// （docs/research/l077k2-forward-2026-12-06/SPEC.md）。
// 数据由 scripts/l077k2-forward-record.mjs 每月初写入 public/data/l077k2-forward/l141.json，本组件只读、不计算判定。

const START_READING = '2026-12'
const FORWARD_START = '2027-01'
const FIRST = 36
const FINAL = 60

const TIER_LABEL: Record<string, string> = {
  offense: '进攻', 'lean-offense': '偏进攻', neutral: '中性', 'lean-defense': '偏防守', defense: '防守',
}
const SECTOR_LABEL: Record<string, string> = {
  XLB: '原材料', XLE: '能源', XLF: '金融', XLI: '工业', XLK: '科技', XLP: '日常消费', XLU: '公用事业', XLV: '医疗', XLY: '可选消费',
}

type Flag = 0 | 1
interface Weights { sec: number; eq: number; mf: number; cash: number }
export interface K2Reading {
  m: string
  picks: string[]
  tier: string
  tierStatus: 'official' | 'estimate'
  w: number
  late?: Flag
  next: { t: string; picks: string[]; K2: Weights; K1: Weights; B: Weights }
}
type Strategy = 'K2' | 'K1' | 'B' | 'H'
export interface K2Month {
  t: string
  tier: string
  w: number
  picks: string[]
  weights: { K2: Weights; K1: Weights; B: Weights }
  sleeve: Weights
  net: Record<Strategy, number>
}
interface Stat { cum: number; cagr: number | null; mdd: number; sharpe: number | null }
type Verdict = 'accumulating' | 'uncertain' | 'confirmed' | 'rejected' | 'partial'
interface Judged {
  through: string
  P1: boolean
  P2: boolean
  S1: boolean
  verdict: string
  gainH: number
  gainB: number
  dCagrH: number
  dMddH: number
}
export interface K2File {
  readings: K2Reading[]
  months: K2Month[]
  summary?: {
    months: number
    stats: Record<Strategy, Stat>
    judgement: { verdict: Verdict; first: Judged | null; final: Judged | null }
  }
}
type State = 'loading' | 'unavailable' | { decisionIssue: string } | K2File

const pct = (v: number | null | undefined, digits = 2): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`)
const signed = (v: number | null | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%`)
const pts = (v: number): string => `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}`
const share = (v: number): string => `${Math.round(v * 1000) / 10}%`
const pass = (b: boolean): string => (b ? '过' : '不过')
const names = (picks: string[]): string => picks.map(s => `${SECTOR_LABEL[s] ?? s}（${s}）`).join('、')
const VERDICT: Record<Verdict, string> = {
  accumulating: '积累中', uncertain: '不确定（继续到 60 个月）', confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立',
}

function Latest({ reading }: { reading: K2Reading }): JSX.Element {
  const k = reading.next.K2
  return (
    <p className="ss-p" data-testid="l141-latest">
      <strong>{reading.m} 月末</strong>：过去一年（不算最近一个月）涨得最多的 3 个板块是 {names(reading.picks)}；
      v2.2 档位 {TIER_LABEL[reading.tier] ?? reading.tier}（股票 {share(reading.w)}
      {reading.tierStatus === 'estimate' ? '，月末正式定档缺失，用当月最后一次公布的档位' : ''}）。
      {' '}{reading.next.t} 目标：3 个板块合计 {share(k.sec)}（各 {share(k.sec / 3)}）、管理期货 {share(k.mf)}、现金 {share(k.cash)}
      （现行是 SPY {share(reading.next.B.eq)}、现金 {share(reading.next.B.cash)}）。
    </p>
  )
}

function Judgement({ j }: { j: Judged }): JSX.Element {
  return (
    <>
      至 {j.through}：对持有 SPY 年化差 {pts(j.dCagrH)} 个百分点、最大回撤深 {pts(j.dMddH)} 个百分点（负数为更浅），
      年化多出减回撤多出 {pts(j.gainH)}（主检验 {pass(j.P1)}），年化护栏 {pass(j.P2)}；
      对现行年化多出减回撤多出 {pts(j.gainB)}（次检验 {pass(j.S1)}）。
    </>
  )
}

export default function SectorMfForwardRecord(): JSX.Element {
  const [state, setState] = useState<State>('loading')
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<K2File>('l077k2-forward/l141.json', { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        const decisionIssue = decisionIssueForDisplay('l077k2', data)
        setState(decisionIssue ? { decisionIssue } : { readings: data.readings ?? [], months: data.months ?? [], summary: data.summary })
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState(error instanceof DataJsonError && error.status === 404 ? { readings: [], months: [] } : 'unavailable')
      })
    return () => controller.abort()
  }, [])

  const body = (): JSX.Element => {
    if (state === 'loading') return <p className="ss-p">前推记录读取中…</p>
    if (state === 'unavailable') return <p className="ss-p" role="alert">前推记录暂时取不到，请稍后再试。</p>
    if ('decisionIssue' in state) return <p className="ss-p" role="alert">前推判定待核对。{state.decisionIssue}。</p>
    const latest = state.readings.at(-1)
    const s = state.summary
    const j = s?.judgement
    return (
      <>
        {latest
          ? <Latest reading={latest} />
          : (
            <p className="ss-p" data-testid="l141-latest">
              起点读数（{START_READING} 月末）等 12 月最后一个交易日收盘和宏观攻守月末正式定档齐了以后写入，它决定 {FORWARD_START} 的仓位，本身不计收益。
            </p>
          )}
        <p className="ss-p" data-testid="l141-progress">
          判定进度：{s?.months ?? 0} / {FIRST} 个月（{VERDICT[j?.verdict ?? 'accumulating']}）。
          {j?.first && <> 第一次判定<Judgement j={j.first} /></>}
          {j?.final && <> 最后一次判定<Judgement j={j.final} /></>}
        </p>
        {state.months.length > 0 && (
          <TableWrap label="前推记录逐月收益">
            <table className="cs-table" data-testid="l141-months">
              <thead>
                <tr>
                  <th scope="col">月份</th>
                  <th scope="col">档位</th>
                  <th scope="col">持有板块</th>
                  <th scope="col" className="num">板块 / 管理期货</th>
                  <th scope="col" className="num">K2</th>
                  <th scope="col" className="num">持有 SPY</th>
                  <th scope="col" className="num">现行</th>
                  <th scope="col" className="num">不放管理期货</th>
                  <th scope="col" className="num">管理期货</th>
                </tr>
              </thead>
              <tbody>
                {state.months.map(r => (
                  <tr key={r.t}>
                    <th scope="row">{r.t}</th>
                    <td>{TIER_LABEL[r.tier] ?? r.tier}</td>
                    <td>{r.picks.join(' ')}</td>
                    <td className="num">{share(r.weights.K2.sec)} / {share(r.weights.K2.mf)}</td>
                    <td className="num">{signed(r.net.K2)}</td>
                    <td className="num">{signed(r.net.H)}</td>
                    <td className="num">{signed(r.net.B)}</td>
                    <td className="num">{signed(r.net.K1)}</td>
                    <td className="num">{signed(r.sleeve.mf)}</td>
                  </tr>
                ))}
              </tbody>
              {s && (
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={4}>累计（最大回撤）</th>
                    {(['K2', 'H', 'B', 'K1'] as const).map(id => (
                      <td key={id} className="num">{signed(s.stats[id].cum)}（{pct(s.stats[id].mdd)}）</td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </TableWrap>
        )}
      </>
    )
  }

  return (
    <section className="ss-section" aria-labelledby="l141-title" data-testid="l141-forward">
      <h3 id="l141-title" className="ss-h3">前推记录（L-141）：股票部分换板块轮动、现金部分放管理期货</h3>
      <p className="ss-p">
        {FORWARD_START} 起每月初结算上个月：股票比例照现行宏观攻守上月末实际公布的档位；股票这部分不买 SPY，
        改为等权持有 9 只 SPDR 板块 ETF 里过去一年（不算最近一个月）涨得最多的 3 只；空着的仓位里放最多 15% 的管理期货（DBMF / KMLM 各半），其余现金用 BIL。
        主要和一直拿着 SPY 比，也和现行比。只记录、不操作，不进综合策略。
      </p>
      <p className="vf-muted">
        判定事先写定（按你 2026-12-06 定的目标）：满 {FIRST} 个月（2029-12）时，和一直拿着 SPY 比，年化多赚的百分点要大于最大回撤多跌的百分点，
        而且年化最多少 1 个百分点；和现行比，也要多赚的大于多跌的。三条都过为前推确认；年化比 SPY 少 2 个百分点以上，或对 SPY、对现行「多赚减多跌」低于 −1 个百分点为前推不成立；
        其余不确定，满 {FINAL} 个月（2031-12）再判一次。确认也只能另写一份新的预注册，不会自动改综合策略。
        历史回放里结果几乎取决于这 3 年有没有大熊市：有就多半确认，一路上涨多半不成立（2010 年以后起算的 3 年窗口约七成不成立）。
        原研究 1987–2026 年这个组合最深回撤月末口径 −22.26%（1987 年股灾）、按日净值 −37.1%（2020 年），2008 年那一段按日约 −13%；前推的 3 年可能遇不到这样的危机。
      </p>
      {body()}
    </section>
  )
}
