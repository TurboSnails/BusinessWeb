import React from 'react'
import { Link } from 'react-router-dom'
import type { HealthFocus, HealthSnapshot, HealthView } from './deskTypes'
import './deskHealthCard.css'

const BASE = '/invest/strategy-health'
const to = (view: HealthView) => `${BASE}?view=${view}`

type Props = { snapshot?: HealthSnapshot; failed: boolean; stale: boolean; retry: () => void }

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const magnitude = (value: number) => Math.abs(value) < 0.00005 ? '不足 0.01' : Math.abs(value * 100).toFixed(2)

const cnt = (s: HealthSnapshot, k: HealthView, needFresh = false) => {
  const v = s.counts?.[k]
  return !num(v) || (needFresh && s.fresh === 0) ? '—' : String(v)
}

export function focusText(f: HealthFocus): string {
  const d = f.date ? `，${f.date}` : ''
  switch (f.reason) {
    case 'behind':
      return num(f.value) ? `累计落后 ${magnitude(f.value)} 个百分点${num(f.days) ? `，已 ${f.days} 天` : ''}${d}` : `累计落后${d}`
    case 'recovery': {
      const dd = num(f.days) ? `，已 ${f.days} 天` : ''
      return num(f.value) ? `回撤 ${magnitude(f.value)}%${dd}${d}` : `回撤未恢复${dd}${d}`
    }
    case 'due': return `复核到期${d}`
    case 'data': return `数据待核${d}`
    default: return `前推不成立${d}`
  }
}

function Head({ sub }: { sub?: string }) {
  return (
    <div className="dhc-head">
      <h2><Link to={BASE}>策略失效监测 <span aria-hidden="true">→</span></Link></h2>
      {sub && <small>{sub}</small>}
    </div>
  )
}

export function DeskHealthCard({ snapshot, failed, stale, retry }: Props) {
  if (!snapshot) {
    return (
      <section id="strategy-health" className="idk-health dhc" aria-label="策略失效监测">
        <Head />
        {failed ? (
          <p role="status" className="dhc-note">
            暂时无法读取策略监测数据。
            <button type="button" className="dhc-retry" aria-label="重试策略监测" onClick={retry}>重试</button>
          </p>
        ) : (
          <p role="status" className="dhc-note">加载中…</p>
        )}
      </section>
    )
  }
  const s = snapshot
  const focus = (s.focus ?? []).slice(0, 3)
  const main: [HealthView, string, string][] = [
    ['review', '需复核', cnt(s, 'review')],
    ['behind', '累计落后', cnt(s, 'behind', true)],
    ['recovery', '回撤未恢复', cnt(s, 'recovery', true)],
    ['data', '数据待核', cnt(s, 'data')],
  ]
  const sub: [HealthView, string][] = [
    ['paired', '可比净值'], ['reference', '参考对照'], ['waiting', '等待结算'], ['restricted', '暂不展示'],
  ]
  return (
    <section id="strategy-health" className="idk-health dhc" aria-label="策略失效监测" data-stale={stale || undefined}>
      <Head sub={`全部市场 · ${s.generatedAt.slice(0, 10)} UTC`} />
      {stale && (
        <p role="status" className="dhc-note">
          快照已过期，仅供回看，不作当前判断。
          <button type="button" className="dhc-retry" aria-label="重试策略监测" onClick={retry}>重试</button>
        </p>
      )}
      {failed && !stale && (
        <p role="status" className="dhc-note">
          刷新失败，显示的是上次快照。
          <button type="button" className="dhc-retry" aria-label="重试策略监测" onClick={retry}>重试</button>
        </p>
      )}
      <p className="dhc-scope">共 {s.total} 条策略，{s.fresh} 条有可比的最新正式净值。短期落后或回撤不代表策略失效。</p>
      <div className="dhc-alerts">
        <Link to={BASE+'?view=alerts'} data-active={!stale && !failed && !!s.alerts || undefined}>
          {stale || failed ? '快照中的表现预警' : '表现预警'} {s.alerts ?? '—'}{s.alerts!=null && ' 条'} →
        </Link>
        <Link to={BASE+'?view=recap#health-report'}>自动复盘 · 周报与月报 →</Link>
      </div>
      <ul className="dhc-main">
        {main.map(([v, label, n]) => (
          <li key={v}>
            <Link to={to(v)}><b>{n}</b><span>{label}</span></Link>
          </li>
        ))}
      </ul>
      <ul className="dhc-sub">
        {sub.map(([v, label]) => (
          <li key={v}><Link to={to(v)}>{label} {cnt(s, v)}</Link></li>
        ))}
      </ul>
      {!stale && s.failed > 0 && <p className="dhc-fail">前推不成立 {s.failed} 条</p>}
      {focus.length > 0 && (
        <ul className="dhc-focus">
          {focus.map((f) => (
            <li key={f.id}>
              <Link to={`${BASE}?strategy=${encodeURIComponent(f.id)}#health-${encodeURIComponent(f.id)}`}>
                <strong>{f.name}</strong>
                <span>{focusText(f)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
