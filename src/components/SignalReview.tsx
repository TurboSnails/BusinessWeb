import React, { useEffect, useRef, useState } from 'react'
import { useNearViewport } from '../hooks/useNearViewport'
import { TableWrap } from './ui'
import PlainFold from './PlainFold'
import { GROUP_LABEL, REVIEW_RULES, reviewLedger, validLedger, type Ledger, type Review } from '../features/signals/ledger'
import { ledgerYearsAvailable } from '../features/signals/ledgerStart'
import { loadDataJson } from '../utils/dataJson'

const VENUE: Record<string, string> = { cn: 'A 股', hk: '港股', us: '美股' }
const pct = (v: number | null): string => (v == null ? '—' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)
const addDays = (date: string, n: number): string => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

/** 读取今年与去年的台账并合并；台账起始年之前的年份没有文件，不发请求 */
async function loadLedger(fetchImpl?: typeof fetch): Promise<Ledger | null> {
  const year = new Date().getFullYear()
  // 与评级复盘等共享台账文件的请求与会话缓存；合并时只读不改
  const parts = await Promise.all(ledgerYearsAvailable([year - 1, year]).map(y => loadDataJson<unknown>(`signal-ledger-${y}.json`, { fetcher: fetchImpl })
    .catch(() => null)))
  const valid = parts.filter(validLedger)
  if (!valid.length) return null
  const radarRule = Object.assign({}, ...valid.map(l => l.radarRule ?? {})) as Record<string, number>
  return { schemaVersion: 1, snapshots: Object.assign({}, ...valid.map(l => l.snapshots)), ...(Object.keys(radarRule).length ? { radarRule } : {}) }
}

function ReviewTable({ review }: { review: Review }): JSX.Element {
  return (
    <section className="radar-tier" aria-label={`${review.from} 至 ${review.to}`}>
      <h3>{review.from} → {review.to}<span className="radar-count">{review.days} 天 · 雷达规则第 {review.radarRule} 版</span></h3>
      {review.venues.map(v => (
        <TableWrap key={v.venue} label={`${VENUE[v.venue] ?? v.venue} 信号评审`} className="radar-table-wrap">
          <table className="radar-table">
            <caption>{VENUE[v.venue]} · {v.n} 只，等权平均 {pct(v.mean)}</caption>
            <thead><tr><th scope="col">信号组</th><th scope="col">样本</th><th scope="col">平均收益</th><th scope="col">相对同市场</th><th scope="col">跑赢中位数比例</th></tr></thead>
            <tbody>
              {v.groups.map(g => (
                <tr key={g.id}>
                  <td>{GROUP_LABEL(g.id)}</td>
                  <td>{g.n}</td>
                  <td>{g.mean == null ? `样本少于 ${REVIEW_RULES.minSample}` : pct(g.mean)}</td>
                  <td className={g.excess == null ? undefined : g.excess >= 0 ? 'radar-mos' : 'radar-neg'}>{g.excess === null ? '—' : `${g.excess >= 0 ? '+' : ''}${(g.excess * 100).toFixed(1)} 个百分点`}</td>
                  <td>{g.beatRate == null ? '—' : `${(g.beatRate * 100).toFixed(0)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
    </section>
  )
}

/** 一句话结论：只看现在这版规则里记得最久的一次，各市场「雷达选中的」比同市场平均好还是差 */
function verdict(first: string | null, reviews: Review[]): string {
  if (!reviews.length) return `记录时间还太短，看不出有没有用${first ? `，${addDays(first, REVIEW_RULES.minDays)} 之后才有第一次结果` : ''}。`
  const rule = Math.max(...reviews.map(r => r.radarRule))
  const longest = reviews.filter(r => r.radarRule === rule).reduce((a, b) => (b.days > a.days ? b : a))
  const picked = longest.venues.flatMap(v => {
    const excess = v.groups.find(g => g.id === 'radar')?.excess
    return excess == null ? [] : [{ name: VENUE[v.venue], excess }]
  })
  if (!picked.length) return '选中的公司太少，还看不出有没有用。'
  let unitShown = false
  const detail = picked.map(({ name, excess }) => {
    const points = Math.abs(excess * 100).toFixed(1)
    if (Number(points) === 0) return `${name}差不多`
    const unit = unitShown ? '' : ' 个百分点'
    unitShown = true
    return `${name}${excess > 0 ? '多赚' : '少赚'} ${points}${unit}`
  }).join('，')
  return `这 ${longest.days} 天，雷达挑的公司和同市场平均比：${detail}。时间还短，看不出好坏。`
}

/** 机会雷达页底部：信号台账的事后复盘。样本期不足时只说明进度，不给结论 */
export default function SignalReview({ enabled = true, targeted = false }: { enabled?: boolean; targeted?: boolean }): JSX.Element {
  const marker = useRef<HTMLElement>(null)
  const near = useNearViewport(marker, '300px 0px', enabled)
  const active = enabled && (near || targeted)
  const [ledger, setLedger] = useState<Ledger | null | 'loading'>('loading')
  useEffect(() => {
    if (!active) return
    let alive = true
    void loadLedger().then(l => { if (alive) setLedger(l) })
    return () => { alive = false }
  }, [active])
  // 锚点留给真正的折叠块，避免慢网时先滚到会被上方结果推走的占位。
  if (ledger === 'loading') return <section ref={marker}>
    <p role="status" className="radar-muted">正在加载信号台账…</p>
  </section>
  if (!ledger) return <section id="radar-review"><p id="radar-review-title" className="radar-muted">信号台账暂时无法加载。</p></section>
  const { first, latest, count, reviews } = reviewLedger(ledger)
  return (
    <PlainFold id="radar-review" className="radar-review" title="信号复盘：这些信号事后有没有用" plain={verdict(first, reviews)} defaultOpen={targeted}>
      <p className="radar-muted">
        每个工作日行情刷新后留存一期快照（每周保留一期）：当时的研究评级、价格、自动 DCF 与雷达信号。满 {REVIEW_RULES.minDays} 天后，按市场比较各信号组到最新一期的平均收益与同市场全部公司等权平均。
        只看价格变动、不含分红与汇率，样本少于 {REVIEW_RULES.minSample} 家的组不下结论；短期结果受市场风格影响大，需积累多期再判断。
        雷达规则在 2026-11 改为第 2 版（价值回归、快速增长两条主线），每期快照记下当时的规则版本，雷达分组按起始快照的版本解读，两版结果不混在一起比较。
      </p>
      {reviews.length === 0 ? (
        <p role="status" className="radar-muted">
          台账从 {first ?? '—'} 开始记录，目前 {count} 期（最新 {latest ?? '—'}）。最早可在 {first ? addDays(first, REVIEW_RULES.minDays) : '—'} 之后看到第一期复盘。
        </p>
      ) : reviews.slice(0, 3).map(r => <ReviewTable key={r.from} review={r} />)}
    </PlainFold>
  )
}
