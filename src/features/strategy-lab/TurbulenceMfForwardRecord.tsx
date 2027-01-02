import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import { decisionIssueForDisplay } from '../strategy-health/decisions'

// L-138：L-132 探索格 X4「现行 v2.2 + 金融湍流时股票减半、减下来的放管理期货」前推记录
// （docs/research/turbulence-mf-forward-2026-12-06/SPEC.md）。
// 数据由 scripts/turbulence-mf-forward-record.mjs 每月初写入 public/data/turbulence-mf-forward/l138.json，本组件只读、不计算判定。

const START_READING = '2026-12'
const FORWARD_START = '2027-01'
const FIRST = 36
const FINAL = 60

const TIER_LABEL: Record<string, string> = {
  offense: '进攻', 'lean-offense': '偏进攻', neutral: '中性', 'lean-defense': '偏防守', defense: '防守',
}

type Flag = 0 | 1
interface Weights { eq: number; mf: number; cash: number }
export interface TurbReading {
  m: string
  d: number
  threshold: number
  nD: number
  turbulent: Flag
  tier: string
  tierStatus: 'official' | 'estimate'
  w: number
  late?: Flag
  next: { t: string; X4: Weights; B: Weights; C2: Weights }
}
type Strategy = 'X4' | 'B' | 'C2' | 'H'
export interface TurbMonth {
  t: string
  tier: string
  w: number
  turbulent: Flag
  weights: { X4: Weights; B: Weights; C2: Weights }
  sleeve: Weights
  net: Record<Strategy, number>
}
interface Stat { cum: number; cagr: number | null; mdd: number; sharpe: number | null }
type Verdict = 'accumulating' | 'uncertain' | 'confirmed' | 'rejected' | 'partial'
interface Judged { through: string; D1: boolean; D2: boolean; D3: boolean; verdict: string; dCagr: number; dMdd: number }
export interface TurbFile {
  readings: TurbReading[]
  months: TurbMonth[]
  summary?: {
    months: number
    turbulentMonths: number
    stats: Record<Strategy | 'Bs', Stat>
    judgement: { verdict: Verdict; first: Judged | null; final: Judged | null }
  }
}
type State = 'loading' | 'unavailable' | { decisionIssue: string } | TurbFile

const pct = (v: number | null | undefined, digits = 2): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`)
const signed = (v: number | null | undefined): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(2)}%`)
const share = (v: number): string => `${Math.round(v * 1000) / 10}%`
const pass = (b: boolean): string => (b ? '过' : '不过')
const VERDICT: Record<Verdict, string> = {
  accumulating: '积累中', uncertain: '不确定（继续到 60 个月）', confirmed: '前推确认', rejected: '前推不成立', partial: '前推部分成立',
}

function Latest({ reading }: { reading: TurbReading }): JSX.Element {
  const x = reading.next.X4
  return (
    <p className="ss-p" data-testid="turb-mf-latest">
      <strong>{reading.m} 月末</strong>：板块湍流读数 {reading.d.toFixed(2)}，门槛（截至当月 {reading.nD} 个读数的 80% 分位）{reading.threshold.toFixed(2)}，
      {reading.turbulent ? '湍流' : '不湍流'}；v2.2 档位 {TIER_LABEL[reading.tier] ?? reading.tier}（股票 {share(reading.w)}
      {reading.tierStatus === 'estimate' ? '，月末正式定档缺失，用当月最后一次公布的档位' : ''}）。
      {' '}{reading.next.t} 目标：SPY {share(x.eq)}、管理期货 {share(x.mf)}、现金 {share(x.cash)}
      {reading.turbulent ? `（现行是 SPY ${share(reading.next.B.eq)}）` : '（与现行相同）'}。
    </p>
  )
}

function Judgement({ j }: { j: Judged }): JSX.Element {
  return (
    <>
      至 {j.through}：回撤比现行浅 {(j.dMdd * 100).toFixed(2)} 个百分点（D1 {pass(j.D1)}）、年化差 {(j.dCagr * 100).toFixed(2)} 个百分点
      （D2 {pass(j.D2)}）、胜过同平均仓位的现行 D3 {pass(j.D3)}。
    </>
  )
}

export default function TurbulenceMfForwardRecord(): JSX.Element {
  const [state, setState] = useState<State>('loading')
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<TurbFile>('turbulence-mf-forward/l138.json', { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return
        const decisionIssue = decisionIssueForDisplay('turbMf', data)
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
            <p className="ss-p" data-testid="turb-mf-latest">
              起点读数（{START_READING} 月末）等 12 月最后一个交易日收盘和宏观攻守月末正式定档齐了以后写入，它决定 {FORWARD_START} 的仓位，本身不计收益。
            </p>
          )}
        <p className="ss-p" data-testid="turb-mf-progress">
          判定进度：{s?.months ?? 0} / {FIRST} 个月（{VERDICT[j?.verdict ?? 'accumulating']}）
          {s && s.months > 0 ? `；其中湍流 ${s.turbulentMonths} 个月` : ''}。
          {j?.first && <> 第一次判定<Judgement j={j.first} /></>}
          {j?.final && <> 最后一次判定<Judgement j={j.final} /></>}
        </p>
        {state.months.length > 0 && (
          <TableWrap label="前推记录逐月收益">
            <table className="cs-table" data-testid="turb-mf-months">
              <thead>
                <tr>
                  <th scope="col">月份</th>
                  <th scope="col">档位</th>
                  <th scope="col">上月末湍流</th>
                  <th scope="col" className="num">X4 股票 / 管理期货</th>
                  <th scope="col" className="num">X4</th>
                  <th scope="col" className="num">现行</th>
                  <th scope="col" className="num">减半放现金</th>
                  <th scope="col" className="num">持有 SPY</th>
                  <th scope="col" className="num">管理期货</th>
                </tr>
              </thead>
              <tbody>
                {state.months.map(r => (
                  <tr key={r.t}>
                    <th scope="row">{r.t}</th>
                    <td>{TIER_LABEL[r.tier] ?? r.tier}</td>
                    <td>{r.turbulent ? '是' : '—'}</td>
                    <td className="num">{share(r.weights.X4.eq)} / {share(r.weights.X4.mf)}</td>
                    <td className="num">{signed(r.net.X4)}</td>
                    <td className="num">{signed(r.net.B)}</td>
                    <td className="num">{signed(r.net.C2)}</td>
                    <td className="num">{signed(r.net.H)}</td>
                    <td className="num">{signed(r.sleeve.mf)}</td>
                  </tr>
                ))}
              </tbody>
              {s && (
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={4}>累计（最大回撤）</th>
                    {(['X4', 'B', 'C2', 'H'] as const).map(id => (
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
    <section className="ss-section" aria-labelledby="turb-mf-title" data-testid="turb-mf-forward">
      <h3 id="turb-mf-title" className="ss-h3">前推记录（L-138）：湍流减半、减下来的放管理期货</h3>
      <p className="ss-p">
        {FORWARD_START} 起每月初结算上个月：股票比例用上月末宏观攻守实际公布的档位；湍流改用 9 只 SPDR 板块 ETF 的月收益按 X4 原规则读
        （相对过去 120 个月的马氏距离进入历史最高 20%）；湍流时股票减半，减下来的放 DBMF / KMLM 各半，现金用 BIL。
        对照现行（不借钱），另报持有 SPY。只记录、不操作，不进综合策略。
      </p>
      <p className="vf-muted">
        判定事先写定（防守型）：满 {FIRST} 个月（2029-12）时，回撤比现行浅 ≥ 3 个百分点、年化不低于现行 − 0.5、胜过同平均仓位的现行，三条全过为前推确认；
        回撤比现行深或年化少 1 个百分点以上为前推不成立；其余不确定，满 {FINAL} 个月（2031-12）再判一次。
        历史回放里满 36 个月时确认与不确定各约四成——没有遇到较深的回撤，防守优势显不出来。
      </p>
      {body()}
    </section>
  )
}
