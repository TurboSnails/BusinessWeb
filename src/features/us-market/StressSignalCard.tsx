import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Sparkline from '../macro/Sparkline'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'
import { datasetErrorText, isAbortError, loadDataset } from '../../utils/dataJson'
import type { DatasetFreshness } from '../../utils/datasetEnvelope'
import '../macro/macro.css'

/** public/data/stress-signal.json 载荷（scripts/lib/stress-signal.mjs buildPayload） */
export interface StressSignalData {
  since: string
  rule: { threshold: number; components: number }
  latest: {
    date: string
    share: number | null
    hits: number
    n: number
    triggered: boolean
    on: boolean
    hitNames: string[]
    missingNames: string[]
  }
  lastTrigger: { date: string; start: string | null; share: number | null } | null
  ofr: { date: string; ratio: number | null; triggered: boolean; on: boolean; k: number } | null
  recent: [string, number | null, number][]
  episodes: [string, string | null][]
  forward: { start: string; seenOn: string; share: number | null; n: number; hits: string[]; entry: string | null; trendOk?: boolean | null; r21: number | null; r63: number | null }[]
  sources: { id: string; ok: boolean; last: string | null; error?: string }[]
}

const TITLE = '美银临界压力信号（复刻）'
export const STRESS_CONCLUSION = '研究结论（L-119、L-120，探索）：美银说的「16 次里 15 次在低点附近」没有超过随便挑一天的基准率；触发后一个月，全球股市平均比平时多涨 2–3 个百分点（1990 年代与 2013 年后成立），看 3 个月以上就不稳定；拿它加仓、减仓、加到 1.3 倍，都不比固定仓位好。'
export const STRESS_NOTE = '只作提示，不改仓位，不进综合策略。'

const pct = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)
const signedPct = (v: number | null): string => (v === null ? '未满期' : `${v < 0 ? '−' : '+'}${Math.abs(v * 100).toFixed(1)}%`)

function isStressSignal(value: unknown): value is StressSignalData {
  const v = value as StressSignalData | null
  return Boolean(v && typeof v === 'object' && v.latest && typeof v.latest.date === 'string' && Array.isArray(v.recent) && Array.isArray(v.episodes))
}

/** 读数卡片（展示用）；data 为 null 时显示加载或错误 */
export function StressSignalView({ data, freshness = null, error = null }: { data: StressSignalData | null; freshness?: DatasetFreshness | null; error?: string | null }): JSX.Element {
  if (!data) {
    return (
      <section className="us-copper us-stress" aria-label={TITLE}>
        <header className="us-copper__head"><h3>{TITLE}</h3></header>
        <p className="us-copper__pending">{error ? `压力信号读数暂时拿不到：${error}` : '正在读取压力信号…'}</p>
      </section>
    )
  }
  const { latest, lastTrigger, ofr } = data
  const threshold = data.rule?.threshold ?? STRESS_SIGNAL.threshold
  const points = data.recent.filter((r): r is [string, number, number] => typeof r[1] === 'number').map(([d, s]) => [d, s * 100] as [string, number])
  const failed = data.sources.filter(s => !s.ok)
  return (
    <section className="us-copper us-stress" aria-label={TITLE}>
      <header className="us-copper__head">
        <div>
          <h3>{TITLE}</h3>
          <p className="us-market__muted">{STRESS_NOTE}</p>
        </div>
        <span className="us-market__chip us-stress__chip" data-on={latest.on ? 'true' : 'false'}>{latest.on ? '触发中' : '未触发'}</span>
      </header>

      <dl className="us-copper__stats">
        <div>
          <dt>上升的分项占比（{pct(threshold)} 算触发）</dt>
          <dd>
            <strong>{pct(latest.share)}（{latest.n} 项里 {latest.hits} 项）· {latest.on ? '触发中' : '未触发'}</strong>
            <span className="us-market__muted"> · 截至 <time dateTime={latest.date}>{latest.date}</time></span>
            {freshness?.stale && <span className="us-copper__stale"> · 数据已过期（{freshness.detail}）</span>}
          </dd>
        </div>
        <div>
          <dt>上次触发</dt>
          <dd>
            {lastTrigger ? <><time dateTime={lastTrigger.date}>{lastTrigger.date}</time>{lastTrigger.start && lastTrigger.start !== lastTrigger.date && <span className="us-market__muted">（这次信号从 {lastTrigger.start} 开始）</span>}</> : '—'}
          </dd>
        </div>
        <div>
          <dt>对照：OFR 金融压力指数</dt>
          <dd>{ofr && ofr.ratio !== null ? <>10 日变化 {ofr.ratio.toFixed(2)} 倍标准差 · {ofr.on ? '触发中' : '未触发'}<span className="us-market__muted">（超过 {ofr.k} 倍算触发）</span></> : '暂缺'}</dd>
        </div>
      </dl>

      <p className="us-stress__hits">
        <span className="us-market__muted">正在上升：</span>{latest.hitNames.length ? latest.hitNames.join('、') : '无'}
        {latest.missingNames.length > 0 && <span className="us-market__muted">（暂缺 {latest.missingNames.join('、')}，不计入）</span>}
      </p>

      <Sparkline points={points} thresholds={[threshold * 100]} digits={0} unit="%" label="上升分项占比" rangeLabel="近一年" daily />

      {failed.length > 0 && <p className="us-copper__stale">本次没取到：{failed.map(s => s.id).join('、')}，相关分项不计入。</p>}

      <p className="us-copper__note">{STRESS_CONCLUSION} <Link to={STRESS_SIGNAL.studyLink}>查看研究卡片</Link></p>

      <details className="us-market__data-table">
        <summary>怎么算 · 历史信号 {data.episodes.length} 次</summary>
        <p className="us-copper__note">{STRESS_SIGNAL.rule}</p>
        <p className="us-copper__note">1990 年以来复刻出的信号开始日：{data.episodes.map(([s]) => s).join('、')}。</p>
        <p className="us-copper__note">
          前推：{data.since} 起的新信号记下开始日与之后 21、63 个交易日的全球股市（MSCI ACWI）涨跌，满 8 次再看；并行记下当时长期趋势坏没坏（L-121：上月月均价不低于十个月均线才买的写法，1974–1989 年新样本里只是略好）。
          {data.forward.length === 0 ? '目前还没有新信号。' : data.forward.map(r => `${r.start} 开始${r.trendOk === true ? '（趋势没坏）' : r.trendOk === false ? '（趋势已坏）' : ''}，1 个月 ${signedPct(r.r21)}，3 个月 ${signedPct(r.r63)}`).join('；') + '。'}
        </p>
      </details>
    </section>
  )
}

/** 自己读 stress-signal.json 的卡片 */
export default function StressSignalCard(): JSX.Element {
  const [state, setState] = useState<{ data: StressSignalData | null; freshness: DatasetFreshness | null; error: string | null }>({ data: null, freshness: null, error: null })
  useEffect(() => {
    const ctrl = new AbortController()
    loadDataset<unknown>(STRESS_SIGNAL.file, null, { signal: ctrl.signal })
      .then(({ data, freshness }) => {
        if (!isStressSignal(data)) throw new Error('数据结构异常')
        setState({ data, freshness, error: null })
      })
      .catch(error => {
        if (isAbortError(error)) return
        setState({ data: null, freshness: null, error: error instanceof Error && error.message === '数据结构异常' ? '数据结构异常' : datasetErrorText(error) })
      })
    return () => ctrl.abort()
  }, [])
  return <StressSignalView {...state} />
}
