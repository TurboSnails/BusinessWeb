import React from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import {
  RECOMMENDED_CAP_TEXT,
  RECOMMENDED_EQUITY_CAP,
  useEquityCapInput,
} from '../macro-posture/composite/useEquityCapInput'
import { capWhyText } from '../macro-posture/composite/capComparison'
import CapComparisonTable from '../macro-posture/composite/CapComparisonTable'
import { formatSharePct, type ExecutablePosition } from './labels'

export type EquityCapInput = ReturnType<typeof useEquityCapInput>

/**
 * 综合策略页的「换算成你的仓位」：大号显示换算结果，上限可改。
 * 与宏观攻守页的上限输入共用同一本地存储键，改一处两页同步。
 * capInput / position 由父组件传入，与标题共用同一份状态与口径。
 */
export default function CapCalculator({
  capInput,
  position,
  outdated = false,
}: {
  capInput: EquityCapInput
  position: ExecutablePosition
  outdated?: boolean
}): JSX.Element {
  const {
    fieldId,
    errorId,
    hintId,
    describedBy,
    cap,
    draft,
    error,
    correction,
    isRecommended,
    invalid,
    onChange,
    onBlur,
    onKeyDown,
    reset,
  } = capInput
  const share = position.holdShare
  const implied = share == null ? null : Math.round(cap * share)

  return (
    <div className="cs-cap mp-equity-cap" data-testid="mp-equity-cap">
      <h3 className="cs-cap__kicker">{outdated ? '历史档位换算' : '换算股票比例'}</h3>
      <p className="cs-cap__value" data-testid="mp-equity-cap-implied" aria-live="polite">
        {implied == null ? (
          <span className="cs-cap__na">暂不换算</span>
        ) : (
          <>
            <span className="cs-cap__num">{implied}</span>
            <span className="cs-cap__unit">%</span>
            <span className="visually-hidden">（换算约 {implied}%）</span>
          </>
        )}
      </p>
      {implied != null && <div className="cs-allocation">
        <meter min={0} max={100} value={implied} aria-label="按月调整的钱里，股票占" />
        <span>股票 {implied}%</span><span>管理期货或现金 {100 - implied}%</span>
      </div>}
      {!outdated && position.pendingImplied != null ? (
        <p className="cs-cap__pending" data-testid="mp-equity-cap-pending">
          月底可能变为约 {position.pendingImplied}%
        </p>
      ) : null}
      <p className="cs-cap__formula">
        <label htmlFor={fieldId}>上限</label>
        <span className="cs-cap__field">
          <input
            id={fieldId}
            type="text"
            inputMode="decimal"
            value={draft}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={e => onChange(e.target.value)}
            onBlur={onBlur}
            onKeyDown={onKeyDown}
          />
          <span aria-hidden="true">%</span>
        </span>
        {isRecommended ? null : (
          <button type="button" className="cs-cap__reset" onClick={reset}>
            改回 {RECOMMENDED_EQUITY_CAP}%
          </button>
        )}
        {share == null || !position.holdShareLabel ? null : (
          <span className="cs-cap__times">× {position.holdShareLabel} {formatSharePct(share)}</span>
        )}
      </p>
      {(error || correction) && (
        <p id={errorId} className="cs-cap__feedback" role="status" data-testid="mp-equity-cap-feedback">
          {error || correction}
        </p>
      )}
      <p id={hintId} className="cs-cap__def">
        只算按月调整的那部分钱，不是你全部的美股。上限保存在当前浏览器，与宏观攻守页共用。
      </p>
      <Details foldId="cap-why" className="cs-cap__why">
        <summary data-testid="mp-equity-cap-recommend">
          {isRecommended
            ? `上限为什么建议 ${RECOMMENDED_EQUITY_CAP}%（不设上限）`
            : `上限建议 ${RECOMMENDED_EQUITY_CAP}%（不设上限），为什么`}
        </summary>
        <p>
          建议{RECOMMENDED_CAP_TEXT}。{capWhyText()}
          这里的回撤已经算上了规则在大熊市及时降仓，规则失效时会更深。自己设过上限的，按你自己的值换算。这里只管按月调整的那部分钱，三地股票合计的读数见「我的计划」。
          {' '}<Link to="/invest/strategy/spec">依据</Link>
        </p>
        <CapComparisonTable />
      </Details>
    </div>
  )
}
