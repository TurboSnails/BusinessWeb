import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import type { Market } from '../../data/companies'
import { datasetErrorText, isAbortError, loadDataset } from '../../utils/dataJson'
import {
  buildTrack, formatPct, formatSigned, formatValue, parseEarningsTrack,
  type EarningsTrackFile, type MetricView, type Point, type TrackRow,
} from './earningsTrack.ts'
import './earningsTrack.css'

const FILE = 'earnings-track.json'
const LABEL = { eps: '每股收益（EPS）', revenue: '营收' } as const
const DIRECTION = { above: '高于预期', below: '低于预期', inline: '与预期持平' } as const
const PHASE = { upcoming: '待披露', pending: '待核', reported: '已披露', unmatched: '无对应结果', rescheduled: '另有排期' } as const

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; file: EarningsTrackFile }
  | { status: 'error'; message: string }

function useEarningsFile(): { state: LoadState; retry: () => void } {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    const ctl = new AbortController()
    loadDataset<EarningsTrackFile>(FILE, { safeParse: parseEarningsTrack }, { signal: ctl.signal, fresh: nonce > 0 }).then(
      r => setState({ status: 'ready', file: r.data }),
      (e: unknown) => { if (!isAbortError(e)) setState({ status: 'error', message: datasetErrorText(e) }) },
    )
    return () => ctl.abort()
  }, [nonce])
  const retry = useCallback(() => { setState({ status: 'loading' }); setNonce(n => n + 1) }, [])
  return { state, retry }
}

const cur = (c: string | null) => c ?? '币种缺失'
function PointLine({ kind, label, p }: { kind: MetricView['kind']; label: string; p: Point | null }) {
  if (!p) return <div className="cd-et__line"><dt>{label}</dt><dd className="cd-et__na">—（无事前值）</dd></div>
  return (
    <div className="cd-et__line">
      <dt>{label}</dt>
      <dd>
        <b>{formatValue(kind, p.value)}</b> <span className="cd-et__cur">{cur(p.currency)}</span>
        <small>{p.asOf} · {p.source}{p.count !== null ? ` · ${p.count} 家` : ''}</small>
      </dd>
    </div>
  )
}

function Metric({ m, row }: { m: MetricView; row: TrackRow }) {
  const s = m.surprise
  return (
    <section className="cd-et__metric" aria-label={LABEL[m.kind]}>
      <h4>{LABEL[m.kind]}</h4>
      <dl>
        <PointLine kind={m.kind} label="初次预期" p={m.first} />
        {m.last && m.first && m.last.asOf !== m.first.asOf && <PointLine kind={m.kind} label="最后预期" p={m.last} />}
        {m.change && (
          <div className="cd-et__line"><dt>预期变化</dt><dd>{formatSigned(m.kind, m.change.abs)} <small>{formatPct(m.change.pct)}（相对初次）</small></dd></div>
        )}
        {m.actual && (
          <div className="cd-et__line">
            <dt>实际</dt>
            <dd><b>{formatValue(m.kind, m.actual.value)}</b> <span className="cd-et__cur">{cur(m.actual.currency)}</span><small>{m.actual.asOf} · {m.actual.source}</small></dd>
          </div>
        )}
        {s && (
          <div className="cd-et__line">
            <dt>预期差</dt>
            <dd>
              {s.flags.includes('sign-flip') || s.flags.includes('extreme')
                ? <span className="cd-et__tag is-caution">差异过大，口径待核</span>
                : <span className={`cd-et__tag is-${s.direction}`}>{DIRECTION[s.direction]}</span>}{' '}
              {formatSigned(m.kind, s.abs)} <small>{s.pct === null ? '预期为 0，不计百分比' : `${formatPct(s.pct)}（以 |预期| 为分母）`}</small>
              {s.flags.length > 0 && <small>{[s.flags.includes('sign-flip') ? '预期与实际正负号相反' : '', s.flags.includes('small-base') ? '预期绝对值很小（小基数），百分比仅供参考' : '', s.flags.includes('extreme') ? '差异超过 100%，可能是 GAAP/非 GAAP 或每股/每 ADS 口径不同' : ''].filter(Boolean).join('；')}{s.flags.includes('sign-flip') || s.flags.includes('extreme') ? '；以绝对差为准，未下超预期/不及预期结论' : ''}</small>}
            </dd>
          </div>
        )}
        {!m.actual && row.phase !== 'upcoming' && row.hasResult && <div className="cd-et__line"><dt>实际</dt><dd className="cd-et__na">—（未提供）</dd></div>}
      </dl>
      {m.notes.map(n => <p key={n} className="cd-et__note">{n}</p>)}
    </section>
  )
}

function Row({ row }: { row: TrackRow }) {
  const showEps = row.eps.first || row.eps.actual || row.eps.notes.length > 0
  const showRev = row.revenue.first || row.revenue.actual || row.revenue.notes.length > 0
  return (
    <li className={`cd-et__row is-${row.phase}`}>
      <header>
        <time dateTime={row.date}>{row.date}</time>
        <span className="cd-et__period">{row.period ?? '报告期未标注'}{row.periodEnd ? `（期末 ${row.periodEnd}）` : ''}</span>
        <span className="cd-et__phase">{row.schedule?.kind === 'old' ? '旧排期' : row.schedule?.kind === 'other' ? '另有排期' : PHASE[row.phase]}</span>
      </header>
      {(showEps || showRev) ? (
        <div className="cd-et__metrics">
          {showEps && <Metric m={row.eps} row={row} />}
          {showRev && <Metric m={row.revenue} row={row} />}
        </div>
      ) : <p className="cd-et__note">{row.hasResult ? '结果中无可比数值。' : '无事前预期，也无结果数值。'}</p>}
      {row.notes.map(n => <p key={n} className="cd-et__note">{n}</p>)}
    </li>
  )
}

/** 折叠行上的一句：下次披露与最后预期；没有排期时写最近一次结果 */
export function earningsSummary(track: { upcoming: TrackRow[]; history: TrackRow[] }): string {
  const next = track.upcoming[0]
  const past = track.history[0]
  const row = next ?? past
  if (!row) return '站内暂无这家公司的财报预期与披露记录'
  const m = [row.eps, row.revenue].find(x => (next ? x.last ?? x.first : x.actual))
  const p = m && (next ? m.last ?? m.first : m.actual)
  const value = m && p ? `，${LABEL[m.kind]}${next ? '最后预期' : '实际'} ${formatValue(m.kind, p.value)} ${cur(p.currency)}` : ''
  const surprise = !next && m?.surprise && !m.surprise.flags.includes('sign-flip') && !m.surprise.flags.includes('extreme') ? `，${DIRECTION[m.surprise.direction]}` : ''
  return `${next ? '下次' : '最近一次'} ${row.date}${value}${surprise}`
}

function Body({ market, code, onSummary }: { market: Market; code: string; onSummary?: (text: string) => void }) {
  const { state, retry } = useEarningsFile()
  const track = useMemo(() => (state.status === 'ready' ? buildTrack(state.file, market, code) : null), [state, market, code])
  // 与正文同一帧更新折叠标题，避免正文到了标题还是旧的
  useLayoutEffect(() => {
    if (state.status === 'error') onSummary?.('财报预期这次没有读到，展开可重试')
    else if (track) onSummary?.(earningsSummary(track))
  }, [state.status, track, onSummary])
  if (state.status === 'loading') return <p className="cd-et__status" role="status">财报预期加载中…</p>
  if (state.status === 'error') {
    return <p className="cd-et__status is-error" role="status">{state.message}，不影响本页其他内容。<button type="button" onClick={retry}>重试</button></p>
  }
  if (!track) return null
  if (track.upcoming.length + track.history.length === 0) return <p className="cd-et__status">站内暂无这家公司的财报预期与披露记录（数据日 {track.asOf}）。</p>
  return (
    <>
      <p className="cd-et__lead">数据日 {track.asOf}。预期差按披露日前最后一次存档计算。实际值旁的日期是首次收录日。调整后盈利与报表盈利可能有差异。{market === 'adr' && '还需核对每股和每份存托凭证的换算。'}</p>
      {track.upcoming.length > 0 && <><h3 className="cd-et__group">未来披露</h3><ol className="cd-et__list">{track.upcoming.map(r => <Row key={r.key} row={r} />)}</ol></>}
      {track.history.length > 0 && <><h3 className="cd-et__group">历史披露</h3><ol className="cd-et__list">{track.history.map(r => <Row key={r.key} row={r} />)}</ol></>}
    </>
  )
}

/** 隔离渲染异常：本卡片出错只显示自己的提示，不拖垮公司研究页 */
class Isolate extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    return this.state.failed
      ? <p className="cd-et__status is-error" role="alert">财报预期追踪暂时无法显示，不影响本页其他内容。</p>
      : this.props.children
  }
}

export function EarningsTrack({ market, code, onSummary }: { market: Market; code: string; onSummary?: (text: string) => void }) {
  return (
    <section id="cd-earnings-track" data-cd-title="财报预期追踪" className="cd-et" aria-labelledby="cd-earnings-track-h">
      <h2 id="cd-earnings-track-h">财报预期追踪</h2>
      <Isolate key={`${market}:${code}`}><Body market={market} code={code} onSummary={onSummary} /></Isolate>
    </section>
  )
}
