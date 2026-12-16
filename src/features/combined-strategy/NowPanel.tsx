import InputDates from './InputDates'
import React from 'react'
import { Link } from 'react-router-dom'
import { useEquityCapInput } from '../macro-posture/composite/useEquityCapInput'
import { OBJECTIVE, findCandidate, worst2008Text } from '../strategy-lab/data/objective-rescore'
import CapCalculator from './CapCalculator'
import { SATELLITE_MAX_PCT } from './decision'
import { formatSharePct, resolveExecutable, tierLabel, visibleText } from './labels'
import type { CombinedStrategyFile } from './types'
import type { TacticalWatch } from './watch'

function officialText(month: string | undefined): string | null {
  if (!month) return null
  const m = Number(month.slice(5, 7))
  return m ? `${m} 月底定档` : null
}

export default function NowPanel({
  data,
  watch = null,
}: {
  data: CombinedStrategyFile
  watch?: TacticalWatch | null
}): JSX.Element {
  const { current } = data
  const tier = current.macroTier
  const share = formatSharePct(current.equityShare)
  const official = officialText(current.official?.month)
  const capInput = useEquityCapInput()
  // 港股高股息 ETF 实盘（L-098 C2）与你自己的持仓（复算 owner 一节）：读按新目标复算的数据
  const hk = findCandidate('L-098', 'C2')
  const owner = OBJECTIVE.owner
  const ownerFails = owner.real.status !== 'pass' && owner.pureBeta.status !== 'pass'
  const gfc = owner.crises.find(c => c.id === 'gfc2008')
  const position = resolveExecutable({
    instruction: current.instruction,
    macroTier: current.macroTier,
    equityShare: current.equityShare,
    official: current.official,
    cap: capInput.cap,
  })

  return (
    <section
      className="cs-now cs-hero"
      id="cs-now"
      aria-labelledby="cs-now-title"
      data-tier={tier ?? 'none'}
    >
      <div className="cs-hero__top">
        <h2 id="cs-now-title" className="cs-hero__eyebrow">作者策略 · 当前规则</h2>
        <span className="cs-hero__chips">
          <span className="cs-chip cs-chip--tier" data-testid="cs-now-tier">
            {tierLabel(tier)}{share ? ` · ${share}` : ''}
          </span>
          {official ? <span className="cs-chip">{official}</span> : null}
        </span>
      </div>

      <div id="cs-input-dates" className="cs-input-dates">
        <InputDates current={current} />
      </div>
      <ol className="cs-now__plan" data-testid="cs-now-plan">
        <li data-testid="cs-now-plan-us">
          <strong>美股：</strong>按宏观攻守的档位放股票：现在{tierLabel(tier)}{share ? `，股票占 ${share}` : ''}。不另设上限，月底定档后下个月调到位。
        </li>
        <li data-testid="cs-now-plan-hk">
          <strong>港股：</strong>用高股息指数 ETF 代替恒指。{hk.window[0].slice(0, 4)} 年以来年化多 {hk.dR.toFixed(1)} 个百分点、最大回撤浅 {Math.abs(hk.dD).toFixed(1)}；{worst2008Text(hk)}。
        </li>
        <li data-testid="cs-now-plan-satellite">
          <strong>卫星：</strong>合计不超过 {SATELLITE_MAX_PCT}%，可以不放。前推还没判的，不投钱。
        </li>
        <li data-testid="cs-now-plan-owner">
          <strong>旧组合快照（{owner.pricesAsOf}）</strong>按这个标准{ownerFails ? '不过线' : '要另看'}{gfc ? `，2008 那样的危机里可能跌 ${Math.abs(gfc.mdd).toFixed(0)}%` : ''}。
          {' '}<Link to="/invest/my-plan#ip-owner-objective-title">看评估</Link>
        </li>
      </ol>

      {watch ? (
        <p
          className={`cs-watch${watch.close ? ' is-close' : ''}`}
          data-testid="cs-now-watch"
          role="note"
        >
          <strong className="cs-watch__label">月底前留意</strong>
          <span>{visibleText(watch.text)}</span>
          {' '}<a href="#cs-triggers">什么情况下要动</a>
        </p>
      ) : null}

      <details className="cs-now__more" data-testid="cs-now-more">
        <summary>这个月具体怎么调：换算、三件事</summary>
        <div className="cs-hero__grid">
          <div className="cs-hero__main">
            <p className="cs-now__instruction" data-testid="cs-instruction">
              {position.text}
            </p>
            <p className="cs-now__scope" data-testid="cs-now-scope">
              这是美股总仓位。主动额度和备用金另按
              <Link to="/monitor?tab=method">风险预算阶段</Link>
              执行。
            </p>
            <p className="cs-now__scope" data-testid="cs-now-leverage">
              不借钱：只有能确定是股市底部时才考虑加到最多 1.3 倍；目前没有通过检验的底部信号，所以不加。
              {' '}<a href="#cs-return">× 1.3 对照与理由</a>
            </p>
          </div>
          <CapCalculator position={position} capInput={capInput} />
        </div>

        <h3 className="cs-now__steps-title">这个月要做的三件事</h3>
        <ol className="cs-now__steps" data-testid="cs-steps">
          {current.steps.map((step, i) => (
            <li key={step.title} data-testid={`cs-step-${step.title}`}>
              <span className="cs-now__step-no" aria-hidden="true">{i + 1}</span>
              <strong className="cs-now__step-title">{step.title}</strong>
              <span className="cs-now__step-text">{visibleText(step.text)}</span>
            </li>
          ))}
        </ol>

        {current.heat === 'hot' ? (
          <details className="cs-discipline" data-testid="cs-discipline">
            <summary>
              <strong className="cs-discipline__label">偏热时的纪律</strong>
              标普跌 20% 时，按建议的不设上限（100%），美股资金大约跌 17%（自设上限 70% 约 12%）。规则不会提前躲开。
            </summary>
            <ul className="cs-discipline__list">
              <li>不融资，不用杠杆 ETF。</li>
              <li>三年内确定要用的钱，不放在股票里。</li>
              <li>新增资金先放短期国债，每月执行时按档位买入。</li>
              <li>急跌时不手动加减仓，按月执行。</li>
            </ul>
            <p className="cs-discipline__why">
              依据：宏观没问题但偏热时开始的 9 次回调，本策略中位承受标普约 85% 的跌幅；用利差走阔、VIX 放大、新高变少等提前预警的 7 种写法都没有通过，这些现象多在回调开始后才出现。
              {' '}<Link to="/invest/strategy/spec">说明书第十章</Link>
            </p>
          </details>
        ) : null}
      </details>
    </section>
  )
}
