import { createPortal } from 'react-dom'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useIdleAfter } from '../../hooks/useIdleAfter'
import { useMinuteClock } from '../../utils/useMinuteClock'

const loadPanel = () => import('./DayPanel')
const DayPanel = lazy(loadPanel)

/** 小日轨：太阳走到今天的哪里 */
function MiniArc(): JSX.Element {
  const now = useMinuteClock()
  const day = (now.getHours() * 60 + now.getMinutes()) / 1440
  return <svg className="sky-btn__arc" width="38" height="24" viewBox="0 0 38 24" aria-hidden="true">
    <path d="M2 21C10 21 12 4 19 4s9 17 17 17" />
    <circle cx={2 + 34 * day} cy={12.5 + 8.5 * Math.cos(day * 2 * Math.PI)} r="4" />
  </svg>
}

/** 顶栏右侧：现在哪个市场开着，点开是今天的日轨和配色选择。股市时刻表不进首包，页面闲下来再取 */
export default function SkyButton(): JSX.Element {
  const [open, setOpen] = useState(false)
  const [line, setLine] = useState<{ text: string; open: boolean } | null>(null)
  const idle = useIdleAfter(true)

  useEffect(() => {
    if (!idle) return
    let timer = 0
    let alive = true
    import('./markets').then(({ headline }) => {
      const tick = () => {
        if (!alive) return
        setLine(headline(new Date()))
        timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000)
      }
      tick()
    }, () => {})
    return () => { alive = false; window.clearTimeout(timer) }
  }, [idle])

  return <>
    <button
      type="button" className="sky-btn" data-open={line?.open || undefined}
      aria-haspopup="dialog" aria-expanded={open} aria-label={`今天的天色与开盘时间${line ? `：${line.text}` : ''}`}
      onClick={() => setOpen(true)} onPointerEnter={() => { void loadPanel().catch(() => {}) }}
    >
      <MiniArc />
      {line && <span className="sky-btn__text">{line.text}</span>}
    </button>
    {/* 顶栏自成一层，面板放到页面最外面，手机上才盖得住底部导航 */}
    {open && createPortal(<Suspense fallback={null}><DayPanel onClose={() => setOpen(false)} /></Suspense>, document.body)}
  </>
}
