import React from 'react'
import { Link } from 'react-router-dom'
import type { HealthFocus, HealthSnapshot, HealthView } from './deskTypes'
import { plainOf } from './plain'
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
      return num(f.value) ? `比对照少赚 ${magnitude(f.value)} 个百分点${num(f.days) ? `，已 ${f.days} 天` : ''}${d}` : `比对照少赚${d}`
    case 'recovery': {
      const dd = num(f.days) ? `，已 ${f.days} 天` : ''
      return num(f.value) ? `从最高点跌 ${magnitude(f.value)}%${dd}${d}` : `还没涨回${dd}${d}`
    }
    case 'due': return `该复查了${d}`
    case 'data': return `数据没对上${d}`
    default: return `已判定没用${d}`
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
    ['review', '该复查了', cnt(s, 'review')],
    ['behind', '比对照少赚', cnt(s, 'behind', true)],
    ['recovery', '还没涨回', cnt(s, 'recovery', true)],
    ['data', '数据没对上', cnt(s, 'data')],
  ]
  const sub: [HealthView, string][] = [
    ['paired', '有成绩'], ['reference', '只作参考'], ['waiting', '还没成绩'], ['restricted', '先不公布'],
  ]
  return (
    <section id="strategy-health" className="idk-health dhc" aria-label="策略失效监测" data-stale={stale || undefined}>
      <Head sub={`全部市场 · ${s.generatedAt.slice(0, 10)} UTC`} />
      {stale && (
        <p role="status" className="dhc-note">
          这是旧记录，只能回看，不作当前判断。
          <button type="button" className="dhc-retry" aria-label="重试策略监测" onClick={retry}>重试</button>
        </p>
      )}
      {failed && !stale && (
        <p role="status" className="dhc-note">
          刷新失败，显示的是上次的记录。
          <button type="button" className="dhc-retry" aria-label="重试策略监测" onClick={retry}>重试</button>
        </p>
      )}
      <p className="dhc-scope">共 {s.total} 个策略，{s.fresh} 个有最新成绩。短期少赚或下跌，不算失效。</p>
      <div className="dhc-alerts">
        <Link to={BASE+'?view=alerts'} data-active={!stale && !failed && !!s.alerts || undefined}>
          {stale || failed ? '上次记录里表现变差' : '表现变差'} {s.alerts ?? '—'}{s.alerts!=null && ' 个'} →
        </Link>
        <Link to={BASE+'?view=recap#health-report'}>周报和月报 →</Link>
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
      {!stale && s.failed > 0 && <p className="dhc-fail">已判定没用 {s.failed} 个</p>}
      {focus.length > 0 && (
        <ul className="dhc-focus">
          {focus.map((f) => (
            <li key={f.id}>
              <Link to={`${BASE}?strategy=${encodeURIComponent(f.id)}#health-${encodeURIComponent(f.id)}`}>
                <strong>{plainOf(f).title}</strong>
                <span>{focusText(f)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
