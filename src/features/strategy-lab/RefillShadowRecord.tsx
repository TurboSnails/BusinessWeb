import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { decisionIssueForDisplay } from '../strategy-health/decisions'

// L-086：L-078 R2「谷底回补 + 管理期货补位」的前推影子记录（docs/research/refill-shadow-2026-11-30/SPEC.md）。
// 数据由 scripts/refill-shadow-record.mjs 每月初写入 public/data/refill-shadow/l086.json，本组件只读、不计算判定。

const FORWARD_START = '2026-12'
const MF_TARGET = 36
const REFILL_TARGET = 3

const TIER_LABEL: Record<string, string> = {
  offense: '进攻', 'lean-offense': '偏进攻', neutral: '中性', 'lean-defense': '偏防守', defense: '防守',
}

type Flag = 0 | 1
interface Weights { eq: number; mf: number; cash: number }
export interface ShadowReading {
  m: string
  phase: 'pre' | 'start' | 'forward'
  panicMax: number | null
  ddMin6: number | null
  fadeRatio: number | null
  close: number
  sma10: number | null
  P: Flag
  D: Flag
  F: Flag
  T: Flag
  S: Flag
  tier?: string
  tierStatus?: 'official' | 'estimate'
  w?: number
  next?: { t: string; refill: Flag; refillFrom: string | null; R2: Weights; B: Weights; E1: Weights }
}
type Strategy = 'R2' | 'B' | 'E1' | 'H'
export interface ShadowMonth {
  t: string
  tier: string
  w: number
  refill: Flag
  weights: { R2: Weights; B: Weights; E1: Weights }
  sleeve: Weights
  net: Record<Strategy, number>
}
interface Stat { cum: number; cagr: number | null; mdd: number; sharpe: number | null }
interface Segment { start: string; end: string; months: number; complete: boolean; ratio: number }
type Verdict = 'accumulating' | 'confirmed' | 'rejected'
export interface ShadowFile {
  readings: ShadowReading[]
  months: ShadowMonth[]
  summary?: {
    stats: Record<Strategy, Stat>
    mf: { months: number; verdict: Verdict }
    refill: { segments: Segment[]; complete: number; verdict: Verdict }
  }
}
type State = 'loading' | 'unavailable' | { decisionIssue: string } | ShadowFile

const pct = (v: number | null | undefined, digits = 2): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`)
const signed = (v: number | null | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%`)
const yes = (f: Flag): string => (f ? '是' : '否')
const share = (v: number): string => `${Math.round(v * 100)}%`
const VERDICT: Record<Verdict, string> = { accumulating: '积累中', confirmed: '前推确认', rejected: '前推不成立' }

function Latest({ reading }: { reading: ShadowReading }): JSX.Element {
  const next = reading.next
  return (
    <p className="ss-p" data-testid="refill-shadow-latest">
      <strong>{reading.m} 月末</strong>：v2.2 档位 {TIER_LABEL[reading.tier ?? ''] ?? '—'}（股票 {reading.w == null ? '—' : share(reading.w)}
      {reading.tierStatus === 'estimate' ? '，月末正式定档缺失，用当月最后一次公布的档位' : ''}）。
      回补信号四项：恐慌 {yes(reading.P)}（近 6 个月最高波动分位 {pct(reading.panicMax, 1)}）、
      深跌 {yes(reading.D)}（近 6 个月最深 {pct(reading.ddMin6, 1)}）、
      波动回落 {yes(reading.F)}（月末 20 日波动为 6 个月高点的 {pct(reading.fadeRatio, 0)}）、
      站上十个月均线 {yes(reading.T)}（收盘 {reading.close.toFixed(2)}，均线 {reading.sma10?.toFixed(2) ?? '—'}）。
      {next && (
        <>
          {' '}{next.t}：{next.refill ? `回补中（信号月 ${next.refillFrom}）` : '不回补'}，
          目标股票 {share(next.R2.eq)}、管理期货 {share(next.R2.mf)}、现金 {share(next.R2.cash)}。
        </>
      )}
    </p>
  )
}

export default function RefillShadowRecord(): JSX.Element {
  const [state, setState] = useState<State>('loading')
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<ShadowFile>('refill-shadow/l086.json', { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        const decisionIssue = decisionIssueForDisplay('refill', data)
        setState(decisionIssue ? { decisionIssue } : { readings: data.readings ?? [], months: data.months ?? [], summary: data.summary })
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState(error instanceof DataJsonError && error.status === 404 ? { readings: [], months: [] } : 'unavailable')
      })
    return () => controller.abort()
  }, [])

  const body = (): JSX.Element => {
    if (state === 'loading') return <p className="ss-p">影子记录读取中…</p>
    if (state === 'unavailable') return <p className="ss-p" role="alert">影子记录暂时取不到，请稍后再试。</p>
    if ('decisionIssue' in state) return <p className="ss-p" role="alert">前推判定待核对。{state.decisionIssue}。</p>
    const latest = state.readings.filter(r => r.phase !== 'pre').at(-1)
    const pre = state.readings.filter(r => r.phase === 'pre')
    const s = state.summary
    const segments = s?.refill.segments ?? []
    return (
      <>
        {latest
          ? <Latest reading={latest} />
          : (
            <p className="ss-p" data-testid="refill-shadow-latest">
              起点读数（2026-11 月末）等 11 月最后一个交易日收盘和宏观攻守月末正式定档齐了以后写入，它决定 {FORWARD_START} 的仓位，本身不计收益。
              {pre.length > 0 && ` 起点前 ${pre.length} 个月（${pre[0].m} 至 ${pre.at(-1)!.m}）${pre.some(r => r.S) ? '出现过回补信号' : '没有回补信号'}。`}
            </p>
          )}
        <p className="ss-p" data-testid="refill-shadow-progress">
          管理期货部分：{s?.mf.months ?? 0} / {MF_TARGET} 个月（{VERDICT[s?.mf.verdict ?? 'accumulating']}）；
          回补部分：已结束 {s?.refill.complete ?? 0} / {REFILL_TARGET} 段（{VERDICT[s?.refill.verdict ?? 'accumulating']}）。
        </p>
        {state.months.length > 0 && (
          <TableWrap label="影子记录逐月收益">
            <table className="cs-table" data-testid="refill-shadow-months">
              <thead>
                <tr>
                  <th scope="col">月份</th>
                  <th scope="col">档位</th>
                  <th scope="col">回补</th>
                  <th scope="col" className="num">R2 股票 / 管理期货</th>
                  <th scope="col" className="num">R2</th>
                  <th scope="col" className="num">现行</th>
                  <th scope="col" className="num">现行 + 管理期货</th>
                  <th scope="col" className="num">持有 SPY</th>
                  <th scope="col" className="num">管理期货</th>
                </tr>
              </thead>
              <tbody>
                {state.months.map(r => (
                  <tr key={r.t}>
                    <th scope="row">{r.t}</th>
                    <td>{TIER_LABEL[r.tier] ?? r.tier}</td>
                    <td>{r.refill ? '是' : '—'}</td>
                    <td className="num">{share(r.weights.R2.eq)} / {share(r.weights.R2.mf)}</td>
                    <td className="num">{signed(r.net.R2)}</td>
                    <td className="num">{signed(r.net.B)}</td>
                    <td className="num">{signed(r.net.E1)}</td>
                    <td className="num">{signed(r.net.H)}</td>
                    <td className="num">{signed(r.sleeve.mf)}</td>
                  </tr>
                ))}
              </tbody>
              {s && (
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={4}>累计（最大回撤）</th>
                    {(['R2', 'B', 'E1', 'H'] as const).map(id => (
                      <td key={id} className="num">{signed(s.stats[id].cum)}（{pct(s.stats[id].mdd)}）</td>
                    ))}
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </TableWrap>
        )}
        {segments.length > 0 && (
          <TableWrap label="前推期回补段">
            <table className="cs-table" data-testid="refill-shadow-segments">
              <thead>
                <tr>
                  <th scope="col">回补段</th>
                  <th scope="col" className="num">月数</th>
                  <th scope="col" className="num">R2 ÷ E1 财富比</th>
                  <th scope="col">状态</th>
                </tr>
              </thead>
              <tbody>
                {segments.map(g => (
                  <tr key={g.start}>
                    <th scope="row">{g.start === g.end ? g.start : `${g.start} 至 ${g.end}`}</th>
                    <td className="num">{g.months}</td>
                    <td className="num">{g.ratio.toFixed(4)}</td>
                    <td>{g.complete ? '已结束' : '进行中'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </>
    )
  }

  return (
    <section className="ss-section" aria-labelledby="refill-shadow-title" data-testid="refill-shadow">
      <h3 id="refill-shadow-title" className="ss-h3">前推影子记录（L-086）</h3>
      <p className="ss-p">
        {FORWARD_START} 起每月初结算上个月：股票比例用上月末宏观攻守实际公布的档位，回补信号用标普日收盘按研究原规则读；
        股票与持有用 SPY，管理期货用 DBMF / KMLM 各半的实际收益，现金用 BIL。只记录、不操作，综合策略照旧。
      </p>
      <p className="vf-muted">
        判定事先写定：管理期货部分满 {MF_TARGET} 个月（2029-11）时看「现行 + 管理期货」对现行的年化、回撤与夏普；
        回补部分满 {REFILL_TARGET} 段回补才判，任何一段 R2 对 E1 少赚 5% 以上立即不成立，最迟 2036-11-30 描述一次。
        期内很可能一次回补都不触发，那时只能检验管理期货部分。
      </p>
      {body()}
    </section>
  )
}
