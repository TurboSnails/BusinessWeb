import React, { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Stage } from '../macro/stages'
import { useEquityCapInput } from '../macro-posture/composite/useEquityCapInput'
import { resolveExecutable, tierLabel } from './labels'
import { nyClock } from './qqqRisk'
import { beijingToday, monthText, officialFreshness, pendingOfficialMonth } from './freshness'
import { useCombinedStrategy } from './load'
import '../../styles/verdict-bar.css'

export interface VerdictBarProps {
  /** 风险预算阶段；传入 Stage 时展示阶段名与动作，未传则用通用说明 */
  stage?: Stage | null
  /** 观察盘等场景：阶段卡就在下方，整行不显示 */
  hideStage?: boolean
  /** 测试注入 */
  fetcher?: typeof fetch
  /** 测试注入：美东市场日期 YYYY-MM-DD */
  today?: string
}

export default function VerdictBar({ stage, hideStage = false, fetcher, today }: VerdictBarProps): JSX.Element {
  const state = useCombinedStrategy(fetcher)
  const { cap } = useEquityCapInput()
  // 手机上默认收成一行摘要，点开看完整内容；桌面端按钮隐藏、内容常显（见 verdict-bar.css）
  const [open, setOpen] = useState(false)
  const fullId = useId()

  if (state.status === 'loading') {
    return (
      <aside className="verdict-bar verdict-bar--loading" aria-label="本站当前结论">
        <p className="verdict-bar__status" role="status">正在读取当前结论…</p>
      </aside>
    )
  }

  if (state.status === 'error') {
    return (
      <aside className="verdict-bar verdict-bar--error" aria-label="本站当前结论">
        <p className="verdict-bar__error">
          当前结论暂时读不到，请到
          <Link to="/invest/strategy">综合策略</Link>
          页查看。
        </p>
      </aside>
    )
  }

  const executable = resolveExecutable({
    instruction: state.data.current.instruction,
    macroTier: state.data.current.macroTier,
    equityShare: state.data.current.equityShare,
    official: state.data.current.official,
    cap,
  })
  const officialMonth = state.data.current.official?.tier ? state.data.current.official.month : null
  const marketDay = today ?? nyClock(new Date()).date
  const freshness = officialFreshness(officialMonth, today ?? beijingToday())
  const pending = pendingOfficialMonth(state.data.current.official, marketDay)
  const confirmed = pending === null
  const instruction = pending === null ? executable.text : `等待${monthText(pending)}底正式定档，暂不给本月目标比例。`
  const stageLine = stage
    ? `风险预算阶段：${stage.name}。${stage.does[0]}`
    : '按风险预算阶段执行，不随仓位档位变。'

  // 摘要里的档位与仓位对应「现在该持有」的那一档：读数与官方档不同时先按官方档
  const holdTier = executable.kind === 'provisional' ? state.data.current.official?.tier : state.data.current.macroTier
  const holdPct = executable.holdShare != null ? Math.round(cap * executable.holdShare) : null
  const compact = [
    confirmed ? `综合策略：${tierLabel(holdTier)}` : '综合策略：待定档',
    confirmed && holdPct != null ? `按月调整的钱里股票约 ${holdPct}%` : null,
    freshness.stale ? '定档未更新' : null,
  ].filter(Boolean).join(' · ')

  return (
    <aside className={`verdict-bar${open ? ' is-open' : ''}`} aria-label="本站当前结论" data-testid="verdict-bar">
      <button
        type="button"
        className="verdict-bar__toggle"
        aria-expanded={open}
        aria-controls={fullId}
        onClick={() => setOpen(v => !v)}
        data-testid="verdict-bar-toggle"
      >
        <span className={`verdict-bar__summary${freshness.stale ? ' is-stale' : ''}`}>{compact}</span>
        <span className="verdict-bar__more" aria-hidden="true">{open ? '收起 ▴' : '详情 ▸'}</span>
      </button>
      <div className="verdict-bar__full" id={fullId}>
        <div className="verdict-bar__row">
          <span className="verdict-bar__label">美股仓位</span>
          <p className="verdict-bar__body" data-testid="verdict-bar-equity">{instruction}</p>
          <Link className="verdict-bar__link" to="/invest/strategy">综合策略</Link>
        </div>
        {freshness.stale ? (
          <p className="verdict-bar__stale" role="status" data-testid="verdict-bar-stale">
            定档未更新：上面的结论还停在{officialMonth ? `${monthText(officialMonth)}底` : '更早'}，
            {monthText(freshness.expected)}底的定档还没生成（自动任务可能没跑成功），先别按它调仓。
          </p>
        ) : null}
        {!hideStage ? (
          <div className="verdict-bar__row">
            <span className="verdict-bar__label">主动额度与备用金</span>
            <p className="verdict-bar__body" data-testid="verdict-bar-stage">{stageLine}</p>
            <Link className="verdict-bar__link" to="/monitor?tab=method">阶段规则</Link>
          </div>
        ) : null}
        <p className="verdict-bar__note">以上只针对美股；A 股、港股暂无仓位结论。</p>
      </div>
    </aside>
  )
}
