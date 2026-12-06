// 熊市期权页的交互积木：术语白话、帮我选、行情切换、仓位条。
import React, { useEffect, useState } from 'react'
import {
  EXPOSURE, PHASE_ANSWER, PHASE_OPTIONS, PLAN_NAME, SCENARIOS, SCENARIO_WHY, SIZE_ANSWER, SIZE_OPTIONS, TERMS,
  type PhaseKey, type PlanId, type Scenario, type SizeKey,
} from './data'

/* ── 术语：点一下展开一句白话，再点收起 ── */
export function Term({ word, children }: { word: string; children?: React.ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false)
  const id = `bo-term-${word}`.replace(/\s/g, '')
  return (
    <>
      <button type="button" className="bo-term" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
        {children ?? word}
      </button>
      {open && <span id={id} className="bo-term__tip" role="note">{word}：{TERMS[word]}</span>}
    </>
  )
}

const TERM_RE = new RegExp(`(${Object.keys(TERMS).sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`)

/** 把一段文字里每个术语的第一次出现换成可点的 Term */
export function Rich({ text }: { text: string }): JSX.Element {
  const seen = new Set<string>()
  const parts = text.split(new RegExp(TERM_RE.source, 'g'))
  return (
    <>
      {parts.map((p, i) => {
        if (TERMS[p] && !seen.has(p)) { seen.add(p); return <Term key={i} word={p} /> }
        return <React.Fragment key={i}>{p}</React.Fragment>
      })}
    </>
  )
}

/* ── 帮我选：两个问题，一段回答；选择记在本机 ── */
const STORE = 'bo-pick-v1'
function loadPick(): { phase: PhaseKey | null; size: SizeKey | null } {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? 'null')
    if (v && typeof v === 'object') return { phase: v.phase ?? null, size: v.size ?? null }
  } catch { /* 隐私模式等读不到时当作没选过 */ }
  return { phase: null, size: null }
}

export function Picker(): JSX.Element {
  const [pick, setPick] = useState(loadPick)
  useEffect(() => {
    try { window.localStorage.setItem(STORE, JSON.stringify(pick)) } catch { /* 写不进去也不影响使用 */ }
  }, [pick])
  const a = pick.phase ? PHASE_ANSWER[pick.phase] : null
  return (
    <section className="bo-section bo-picker" aria-labelledby="bo-picker-title" data-testid="bo-picker">
      <h2 id="bo-picker-title" className="bo-h2">先问你两个问题</h2>
      <p className="bo-p">不用懂期权也能答。选完下面会告诉你：原作者在这种情况下会怎么做，以及我们复算后想提醒你的一件事。</p>

      <fieldset className="bo-q">
        <legend>1. 你觉得市场现在像哪一段？</legend>
        <div className="bo-opts">
          {PHASE_OPTIONS.map(o => (
            <button key={o.key} type="button" className="bo-opt" aria-pressed={pick.phase === o.key}
              onClick={() => setPick(p => ({ ...p, phase: o.key }))} data-testid={`bo-phase-${o.key}`}>
              <span className="bo-opt__label">{o.label}</span>
              <span className="bo-opt__hint">{o.hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="bo-q">
        <legend>2. 打算拿多少钱来做？</legend>
        <div className="bo-opts bo-opts--row">
          {SIZE_OPTIONS.map(o => (
            <button key={o.key} type="button" className="bo-opt bo-opt--small" aria-pressed={pick.size === o.key}
              onClick={() => setPick(p => ({ ...p, size: o.key }))} data-testid={`bo-size-${o.key}`}>
              <span className="bo-opt__label">{o.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="bo-answer" aria-live="polite" data-testid="bo-answer">
        {!a && !pick.size && <p className="bo-answer__empty">选一个试试，随时可以换。</p>}
        {a && (
          <>
            <p className="bo-answer__who">原作者会这么做</p>
            <p className="bo-answer__says"><Rich text={a.says} /></p>
            <p className="bo-answer__who bo-answer__who--watch">我们想提醒你</p>
            <p className="bo-answer__watch"><Rich text={a.watch} /></p>
          </>
        )}
        {pick.size && (
          <p className="bo-answer__size"><strong>至于钱的多少：</strong><Rich text={SIZE_ANSWER[pick.size]} /></p>
        )}
        {(a || pick.size) && (
          <button type="button" className="bo-textbtn" onClick={() => setPick({ phase: null, size: null })}>重新选</button>
        )}
      </div>
    </section>
  )
}

/** 一根横条：用 SVG 宽度画比例，不用内联样式 */
function Bar({ pct, className }: { pct: number; className: string }): JSX.Element {
  return (
    <svg className="bo-bar__track" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
      <rect className={className} x="0" y="0" height="12" width={Math.min(100, Math.max(0, pct))} />
    </svg>
  )
}

/* ── 行情切换：如果接下来是……，谁赢、为什么 ── */
const BAR_ORDER: Array<PlanId | 'stock'> = ['dca', 'csp', 'leaps', 'pmcc', 'stock']

function signed(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
}

export function ScenarioSwitch(): JSX.Element {
  const [id, setId] = useState<Scenario['id']>('s1')
  const s = SCENARIOS.find(x => x.id === id)!
  const rows = BAR_ORDER.filter(k => s.values[k] != null).map(k => ({ k, v: s.values[k]! }))
  const max = Math.max(...rows.map(r => Math.abs(r.v)))
  const best = rows.filter(r => r.k !== 'stock').reduce((a, b) => (b.v > a.v ? b : a))
  return (
    <div className="bo-switch" data-testid="bo-switch">
      <div className="bo-seg" role="group" aria-label="选一种行情">
        {SCENARIOS.map(x => (
          <button key={x.id} type="button" className="bo-seg__btn" aria-pressed={x.id === id} onClick={() => setId(x.id)} data-testid={`bo-seg-${x.id}`}>
            {x.name.split('：')[1]}
          </button>
        ))}
      </div>
      <p className="bo-switch__path">{s.path}。看的是<strong>{s.metric}</strong>{s.id === 's3' ? '，越短越好' : ''}。</p>
      <ul className="bo-bars" aria-label={`${s.name} 各方案结果`}>
        {rows.map(r => (
          <li key={r.k} data-plan={r.k} className={`bo-bar${r.k === best.k ? ' bo-bar--best' : ''}${r.k === 'stock' ? ' bo-bar--ref' : ''}`} data-testid={`bo-bar-${r.k}`}>
            <span className="bo-bar__name"><span className="bo-bar__label"><span className="bo-dot" aria-hidden="true" />{PLAN_NAME[r.k]}</span>{r.k === best.k && <span className="bo-bar__tag">这次赢了</span>}</span>
            <Bar pct={Math.max(3, (Math.abs(r.v) / max) * 100)} className="bo-bar__fill" />
            <span className="bo-bar__val">{signed(r.v)}</span>
          </li>
        ))}
      </ul>
      <p className="bo-switch__why"><strong>为什么？</strong>{SCENARIO_WHY[s.id]}</p>
      {s.id === 's3' && <p className="bo-note">这个剧本原图没给动态 PMCC 和满仓正股的数字。</p>}
    </div>
  )
}

/* ── 仓位条：开仓时实际拿了多少股票 ── */
export function ExposureBars(): JSX.Element {
  return (
    <ul className="bo-bars bo-bars--exp" aria-label="开仓时实际拿了多少股票" data-testid="bo-exposure">
      {EXPOSURE.map(e => (
        <li key={e.id} data-plan={e.id} className={`bo-bar${e.id === 'stock' ? ' bo-bar--ref' : ''}`}>
          <span className="bo-bar__name"><span className="bo-bar__label"><span className="bo-dot" aria-hidden="true" />{PLAN_NAME[e.id]}</span></span>
          <Bar pct={e.pct} className="bo-bar__fill" />
          <span className="bo-bar__val">约 {e.pct}%<span className="bo-bar__sub">{e.note}</span></span>
        </li>
      ))}
    </ul>
  )
}
