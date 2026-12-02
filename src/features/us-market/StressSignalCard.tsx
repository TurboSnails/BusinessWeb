import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Segmented } from '../../components/ui/PageTabs'
import StressChart, { type StressRow } from './StressChart'
import StressComponentMoves from './StressComponentMoves'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'
import { BOFA_COUNTS, BOFA_ITEMS, EXTRA_PROXIES, GROUP_LABEL, REASON_LABEL, STATUS_LABEL, type BofaGroup, type BofaItem } from './stressComponents'
import { datasetErrorText, isAbortError, loadDataset } from '../../utils/dataJson'
import type { DatasetFreshness } from '../../utils/datasetEnvelope'
import '../macro/macro.css'

/** public/data/stress-signal.json 载荷（scripts/lib/stress-signal.mjs buildPayload） */
export interface StressSignalData {
  since: string
  rule: { threshold: number; components: number; delta?: number }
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
  /** 近一年日度：[日期, 占比, 开启, ACWI 收盘（新文件才有）] */
  recent: ([string, number | null, number] | [string, number | null, number, number | null])[]
  /** 1990 年起周度：[该周最后交易日, 周内最高占比, 周末 ACWI, 周内开启过]（新文件才有） */
  history?: [string, number | null, number | null, number][]
  episodes: [string, string | null][]
  forward: { start: string; seenOn: string; share: number | null; n: number; hits: string[]; entry: string | null; trendOk?: boolean | null; r21: number | null; r63: number | null }[]
  sources: { id: string; ok: boolean; last: string | null; error?: string }[]
  /** v1 各分项当天状态（新文件才有） */
  components?: StressComponentState[]
  /** 扩充版 v2（L-124，参考读数；旧文件没有） */
  v2?: StressSignalV2 | null
}

export interface StressComponentState {
  id: string; name: string; status: 'ok' | 'missing' | 'failed'; hit: boolean; implied?: boolean | null; impliedLabel?: string | null
  /** 最后一笔原始读数的日期 */
  lastObs?: string | null
  /** 原始读数：今天与 10 个交易日前（v1 新文件才有） */
  v?: number | null
  v10?: number | null
  /** 标准化读数（相对 1988 年以来常态的标准差数）与其 10 日变化，变化 > rule.delta 算上升 */
  z?: number | null
  dz?: number | null
}

/** 扩充版：v1 23 项 + 欧元区与日元 5 项，波动分项有隐含波动时改用隐含波动 */
export interface StressSignalV2 {
  rule: { threshold: number; components: number }
  latest: { date: string; share: number | null; hits: number; n: number; triggered: boolean; on: boolean; hitNames: string[]; missingNames: string[] }
  lastTrigger?: { date: string; share: number | null } | null
  components: StressComponentState[]
  history?: [string, number | null, number][]
  episodes: [string, string | null][]
}

const TITLE = '美银临界压力信号（复刻）'
export const STRESS_CONCLUSION = '研究结论（L-119、L-120，探索）：美银说的「16 次里 15 次在低点附近」没有超过随便挑一天的基准率；触发后一个月，全球股市平均比平时多涨 2–3 个百分点（1990 年代与 2013 年后成立），看 3 个月以上就不稳定；拿它加仓、减仓、加到 1.3 倍，都不比固定仓位好。'
export const STRESS_NOTE = '只作提示，不改仓位，不进综合策略。'

type Range = '1y' | '5y' | '10y' | 'all'
const RANGES: { id: Range; label: string; years: number | null; text: string }[] = [
  { id: '1y', label: '1 年', years: 1, text: '近一年' },
  { id: '5y', label: '5 年', years: 5, text: '近五年' },
  { id: '10y', label: '10 年', years: 10, text: '近十年' },
  { id: 'all', label: '1990 起', years: null, text: '1990 年以来' },
]

const pct = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`)
const signedPct = (v: number | null): string => (v === null ? '未满期' : `${v < 0 ? '−' : '+'}${Math.abs(v * 100).toFixed(1)}%`)

/** 两个日期间隔的口语说法：不到两个月按天，否则按月 */
function agoText(from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5)
  if (days < 0) return ''
  if (days < 60) return `${days} 天前`
  return `约 ${Math.round(days / 30.44)} 个月前`
}

function isStressSignal(value: unknown): value is StressSignalData {
  const v = value as StressSignalData | null
  return Boolean(v && typeof v === 'object' && v.latest && typeof v.latest.date === 'string' && Array.isArray(v.recent) && Array.isArray(v.episodes))
}

/** 按区间取图表数据：一年用日度，更长用周度（文件里没有周度时退回日度） */
export function rowsFor(data: StressSignalData, range: Range): StressRow[] {
  const daily = (): StressRow[] => data.recent.map(r => ({ d: r[0], s: r[1], a: r[3] ?? null, on: r[2] === 1 }))
  const spec = RANGES.find(r => r.id === range)!
  if (range === '1y' || !data.history?.length) return daily()
  const weekly = data.history.map(([d, s, a, on]) => ({ d, s, a, on: on === 1 }))
  if (spec.years === null) return weekly
  const end = new Date(`${data.latest.date}T00:00:00Z`)
  end.setUTCFullYear(end.getUTCFullYear() - spec.years)
  const from = end.toISOString().slice(0, 10)
  return weekly.filter(r => r.d >= from)
}

/** 扩充版的一行参考读数 */
function V2Line({ v2, threshold }: { v2: StressSignalV2; threshold: number }): JSX.Element {
  const { latest } = v2
  return (
    <p className="us-stress__v2" data-on={latest.on ? 'true' : 'false'}>
      <span className="us-stress__v2-label">扩充版（{v2.rule?.components ?? v2.components.length} 项）</span>
      <strong className="us-stress__v2-value">{pct(latest.share)}</strong>
      <span>· {latest.on ? '触发中' : '未触发'}</span>
      <span className="us-market__muted">{latest.n} 项里 {latest.hits} 项在上升，到 {pct(v2.rule?.threshold ?? threshold)} 算触发；1990 年以来触发 {v2.episodes.length} 次。</span>
      <span className="us-market__muted us-stress__v2-note">补了欧元区与日元 5 项、波动改用期权隐含波动（L-124），只作参考；记录与判断以上面的 23 项复刻为准。</span>
    </p>
  )
}

function itemDetail(item: BofaItem): string {
  if (item.status === 'replicated') return `代用：${item.proxy}${item.implied ? `；扩充版改用 ${item.implied}` : ''}`
  if (item.status === 'added') return `${item.proxy}（${item.source}）`
  return `${REASON_LABEL[item.reason ?? 'paid']}：${item.note}`
}

/** 美银 41 个分项对照（默认折叠）；hit 为今天在上升的分项 id（优先扩充版的读数） */
function BofaComponentMap({ hit }: { hit: Set<string> }): JSX.Element {
  const groups: BofaGroup[] = ['risk', 'skew', 'flow']
  return (
    <details className="us-market__data-table us-stress__map">
      <summary>美银 {BOFA_COUNTS.total} 个分项对照：复刻 {BOFA_COUNTS.replicated} 项 · 扩充版新增 {BOFA_COUNTS.added} 项 · 拿不到 {BOFA_COUNTS.unavailable} 项</summary>
      <p className="us-copper__note">美银的全球金融压力指数 2026 年有 {BOFA_COUNTS.total} 个分项（2024 年 42 个，后来去掉了 Libor-OIS）。原版复刻用免费日线代用了 {BOFA_COUNTS.replicated} 个；扩充版又补了 {BOFA_COUNTS.added} 个，并把 {BOFA_COUNTS.implied} 个波动分项改用期权隐含波动（有数据的日子用隐含，没有就退回已实现）。「今天上升」按扩充版当天读数标出。</p>
      {groups.map(g => {
        const items = BOFA_ITEMS.filter(i => i.group === g)
        return (
          <section key={g} className="us-stress__map-group" aria-label={`${GROUP_LABEL[g]}分项`}>
            <h5>{GROUP_LABEL[g]} · {items.length} 项</h5>
            <ul>
              {items.map(item => (
                <li key={item.bofa} className="us-stress__map-item" data-status={item.status}>
                  <span className="us-stress__map-name">{item.label} <span className="us-market__muted">{item.bofa}</span></span>
                  <span className="us-stress__map-tags">
                    <span className="us-stress__tag" data-status={item.status}>{STATUS_LABEL[item.status]}</span>
                    {item.ids.some(id => hit.has(id)) && <span className="us-stress__tag" data-status="hit">今天上升</span>}
                  </span>
                  <span className="us-stress__map-detail">{itemDetail(item)}</span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <section className="us-stress__map-group" aria-label="不与美银一一对应的代用">
        <h5>另有 {EXTRA_PROXIES.length} 个不与美银一一对应的代用</h5>
        <ul>
          {EXTRA_PROXIES.map(x => (
            <li key={x.id} className="us-stress__map-item" data-status="extra">
              <span className="us-stress__map-name">{x.label}</span>
              <span className="us-stress__map-tags">{hit.has(x.id) && <span className="us-stress__tag" data-status="hit">今天上升</span>}</span>
              <span className="us-stress__map-detail">{x.note}</span>
            </li>
          ))}
        </ul>
      </section>
    </details>
  )
}

/** 读数卡片（展示用）；data 为 null 时显示加载或错误 */
export function StressSignalView({ data, freshness = null, error = null }: { data: StressSignalData | null; freshness?: DatasetFreshness | null; error?: string | null }): JSX.Element {
  const hasHistory = Boolean(data?.history?.length)
  const [range, setRange] = useState<Range>('10y')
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
  const active = hasHistory ? range : '1y'
  const spec = RANGES.find(r => r.id === active)!
  const rows = rowsFor(data, active)
  const failed = data.sources.filter(s => !s.ok)
  const share = latest.share ?? 0
  const gap = Math.round((threshold - share) * 100)
  const state = latest.on ? '触发中' : '未触发'
  const recentEpisodes = [...data.episodes].reverse()
  const hitIds = new Set((data.v2?.components ?? data.components ?? []).filter(c => c.hit).map(c => c.id))
  return (
    <section className="us-copper us-stress" aria-label={TITLE} data-on={latest.on ? 'true' : 'false'}>
      <header className="us-copper__head">
        <div>
          <h3>{TITLE}</h3>
          <p className="us-market__muted">全球 {data.rule?.components ?? 23} 个压力分项里，10 个交易日内明显上升的占比；到 {pct(threshold)} 算触发。{STRESS_NOTE}</p>
        </div>
        <span className="us-market__chip us-stress__chip" data-on={latest.on ? 'true' : 'false'}>{state}</span>
      </header>

      <div className="us-stress__hero">
        <div className="us-stress__reading">
          <span className="us-stress__label">上升的分项占比</span>
          <strong className="us-stress__value">{pct(latest.share)}</strong>
          <span className="us-stress__sub">
            {latest.n} 项里 {latest.hits} 项在上升
            <span className="us-market__muted us-stress__asof"> · 截至 <time dateTime={latest.date}>{latest.date}</time></span>
          </span>
          {freshness?.stale && <span className="us-copper__stale">数据已过期（{freshness.detail}）</span>}
        </div>
        <div className="us-stress__gauge">
          <div className="us-stress__bar" role="meter" aria-label="上升分项占比" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}
            aria-valuetext={`${pct(latest.share)}，触发线 ${pct(threshold)}`}>
            <span className="us-stress__fill" style={{ width: `${Math.min(100, share * 100)}%` }} />
            <span className="us-stress__mark" style={{ left: `${threshold * 100}%` }} />
          </div>
          <div className="us-stress__scale" aria-hidden="true">
            <span>0%</span>
            <span className="us-stress__scale-mark" style={{ left: `${threshold * 100}%` }}>{pct(threshold)} 算触发</span>
            <span>100%</span>
          </div>
          <p className="us-stress__gap">{latest.on ? (share >= threshold ? '已越过触发线' : '近 10 个交易日内触发过，仍算触发中') : gap > 0 ? `距触发线还差 ${gap} 个百分点` : '已到触发线'}</p>
        </div>
        <dl className="us-stress__facts">
          <div>
            <dt>上次触发</dt>
            <dd>
              {lastTrigger ? <><time dateTime={lastTrigger.date}>{lastTrigger.date}</time> <span className="us-market__muted">{agoText(lastTrigger.date, latest.date)}</span>{lastTrigger.start && lastTrigger.start !== lastTrigger.date && <span className="us-market__muted">（这次信号从 {lastTrigger.start} 开始）</span>}</> : '—'}
            </dd>
          </div>
          <div>
            <dt>1990 年以来</dt>
            <dd>触发 {data.episodes.length} 次</dd>
          </div>
          <div>
            <dt>对照：OFR 金融压力指数</dt>
            <dd>{ofr && ofr.ratio !== null ? <>10 日变化 {ofr.ratio.toFixed(2)} 倍标准差 · {ofr.on ? '触发中' : '未触发'}<span className="us-market__muted">（超过 {ofr.k} 倍算触发）</span></> : '暂缺'}</dd>
          </div>
        </dl>
      </div>

      {data.v2 && <V2Line v2={data.v2} threshold={threshold} />}

      <div className="us-stress__hits">
        <span className="us-market__muted">正在上升：</span>
        {latest.hitNames.length ? <ul>{latest.hitNames.map(name => <li key={name}>{name}</li>)}</ul> : '无'}
        {latest.missingNames.length > 0 && <span className="us-market__muted">（暂缺 {latest.missingNames.join('、')}，不计入）</span>}
      </div>

      <StressComponentMoves data={data} />

      <div className="us-stress__chart-head">
        <h4>走势与历次触发</h4>
        {hasHistory && <Segmented label="压力信号时间范围" items={RANGES.map(r => ({ id: r.id, label: r.label }))} value={active} onChange={setRange} />}
      </div>
      <StressChart rows={rows} episodes={data.episodes} threshold={threshold} rangeLabel={spec.text} />
      {active !== '1y' && <p className="us-copper__note">5 年以上按周显示，每周取当周最高占比，一闪而过的触发也不会漏掉。</p>}

      {failed.length > 0 && <p className="us-copper__stale">本次没取到：{failed.map(s => s.id).join('、')}，相关分项不计入。</p>}

      <p className="us-copper__note">{STRESS_CONCLUSION} <Link to={STRESS_SIGNAL.studyLink}>查看研究卡片</Link></p>

      <BofaComponentMap hit={hitIds} />

      <details className="us-market__data-table">
        <summary>怎么算 · 历史信号 {data.episodes.length} 次</summary>
        <p className="us-copper__note">{STRESS_SIGNAL.rule}</p>
        <div className="us-market__data-table-wrap" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">信号开始</th><th scope="col">触发期结束</th></tr></thead>
            <tbody>
              {recentEpisodes.map(([s, e]) => <tr key={s}><td><time dateTime={s}>{s}</time></td><td>{e ? <time dateTime={e}>{e}</time> : '仍在触发中'}</td></tr>)}
            </tbody>
          </table>
        </div>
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
