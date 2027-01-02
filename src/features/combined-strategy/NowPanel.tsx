import { lastUsSession } from '../../../scripts/lib/macro-posture/calendar.mjs'
import { Details } from '../../components/ui/Details'
import { awaitingOfficial, monthText, tierReadyText } from './freshness'
import InputDates from './InputDates'
import React from 'react'
import { CalendarDays, ClipboardList, Info, Layers3, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEquityCapInput } from '../macro-posture/composite/useEquityCapInput'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { OWNER_RESCORE, rescoreMatches, type OwnerRescore } from '../investment-plan/ownerRescore'
import { findCandidate, worst2008Text } from '../strategy-lab/data/objective-rescore'
import CapCalculator from './CapCalculator'
import { SATELLITE_MAX_PCT } from './decision'
import { formatSharePct, HEAT_LABEL, PLAN_ACTION, resolveExecutable, SCOPE_NOTE, tierLabel, visibleText } from './labels'
import type { CombinedStrategyFile } from './types'
import type { TacticalWatch } from './watch'

function officialText(month: string | undefined): string | null {
  if (!month) return null
  return monthText(month) + '底定档'
}

/** 现组合对照目标的一句话，按两种算法的结果推导 */
export function ownerVerdict(owner: Pick<OwnerRescore, 'real' | 'pureBeta'>): string {
  const real = owner.real.status === 'pass'
  const beta = owner.pureBeta.status === 'pass'
  if (real && beta) return '两种算法都过线'
  if (!real && !beta) return '两种算法都不过线'
  return real
    ? '按真实走势回测过线，去掉选股成分后不过线，不能算稳稳过线'
    : '按真实走势回测不过线，只跟着相近指数走反而过线，不能算稳稳过线'
}

export default function NowPanel({
  data,
  watch = null,
  outdated = false,
  pendingMonth = null,
  waiting = null,
  riskLink,
  owner = OWNER_RESCORE,
}: {
  data: CombinedStrategyFile
  watch?: TacticalWatch | null
  outdated?: boolean
  pendingMonth?: string | null
  waiting?: string | null
  riskLink?: React.ReactNode
  owner?: OwnerRescore
}): JSX.Element {
  const { current } = data
  const review = pendingMonth ? lastUsSession(pendingMonth) : current.nextReview
  const tier = current.macroTier
  const share = formatSharePct(current.equityShare)
  const official = !pendingMonth && current.official?.tier ? officialText(current.official.month) : null
  // 雷达缺读数时原文说的是「只按仓位执行」，照样适用
  const planStep = (text: string) => text.startsWith('雷达读数') || text.startsWith('等待') ? visibleText(text) : PLAN_ACTION
  const action = current.steps.find(step => step.title === '做法')?.text
  const capInput = useEquityCapInput()
  // 港股高股息 ETF 实盘（L-098 C2）读按新目标复算的数据；持仓一行读现组合的重算结果
  const hk = findCandidate('L-098', 'C2')
  const gfc = owner.crises.find(c => c.id === 'gfc2008')
  const position = resolveExecutable({
    instruction: pendingMonth ? `等待${monthText(pendingMonth)}底正式定档，暂不给本月目标比例。` : current.instruction,
    macroTier: current.macroTier,
    equityShare: current.equityShare,
    official: pendingMonth ? null : current.official,
    cap: capInput.cap,
  })

  const provisional = position.kind === 'provisional'
  const title = {
    hold: '不用动，照原来的拿着', adjust: '本月按新档位调整',
    provisional: '维持正式档位，等月末确认', fallback: '核对策略读数',
  }[position.kind]
  const heat = current.heat && HEAT_LABEL[current.heat]
  return (
    <section className="cs-now cs-hero" id="cs-now" aria-labelledby="cs-now-title"
      data-tier={outdated || pendingMonth ? 'none' : current.official?.tier ?? 'none'}>
      <div className="cs-hero__top">
        <h2 id="cs-now-title" className="cs-hero__eyebrow">{outdated ? '历史读数 · 待更新' : pendingMonth ? '本月档位待确认' : '这个月怎么做'}</h2>
        <span className="cs-hero__chips">
          {official && <span className={provisional ? 'cs-chip cs-chip--tier' : 'cs-chip'}>{official}
            {provisional && ' · ' + tierLabel(current.official?.tier) + ' · ' + formatSharePct(position.holdShare)}</span>}
          <span className={provisional ? 'cs-chip cs-chip--pending' : 'cs-chip cs-chip--tier'} data-testid="cs-now-tier">
            {(provisional || pendingMonth || !current.official?.tier) && '月中预估 · '}{tierLabel(tier)}{share ? ` · ${share}` : ''}
          </span>
        </span>
        {riskLink}
      </div>
      {outdated && <p className="cs-outdated" role="status">正式档位或策略数据待更新。以下仅回看上次读数，暂不据此调整仓位。</p>}
      <div className="cs-execution">
        <div className="cs-actions">
          <div className="cs-actions__title">
            <h3>{outdated ? '上次执行记录' : title}</h3>
            {heat && <span className="cs-heat" data-hot={current.heat === 'hot'}>市场{heat}</span>}
          </div>
          <p className="cs-now__instruction" data-testid="cs-instruction">{position.text}</p>
          {action && !pendingMonth && <p className="cs-guidance">{planStep(action)}</p>}
          <div className="cs-review-day">
            <CalendarDays size={16} aria-hidden="true"/>
            {pendingMonth ? '待确认的月底' : outdated ? '原定复核' : '下次定档'} <b>{review || '待确认'}</b>
            {!outdated && review && (!pendingMonth || awaitingOfficial(current.official, undefined, data.generatedAt)) && <span>（预计{tierReadyText(review.slice(0, 7))}能看到结果）</span>}
            <a href="#cs-triggers">什么情况会变 ↓</a>
          </div>
          {waiting && <p role="status">{waiting}，再核对月底档位。</p>}
          {watch && !pendingMonth && !outdated && (
            <div className={`cs-watch${watch.close ? ' is-close' : ''}`} data-testid="cs-now-watch" role="note">
              <strong className="cs-watch__label">
                {watch.close ? <TriangleAlert size={16} aria-hidden="true"/> : <Info size={16} aria-hidden="true"/>}
                月底前留意
              </strong>
              <span>{visibleText(watch.text)}</span>
            </div>
          )}
        </div>
        <CapCalculator position={position} capInput={capInput} outdated={outdated} />
      </div>

      <div className="cs-now__folds">
        <Details foldId="actions" className="cs-now__more" data-testid="cs-now-more" id="cs-actions">
          <summary><ClipboardList size={17} aria-hidden="true"/>这个月的三件事和规矩</summary>
          <div className="cs-fold-body">
            <p className="cs-now__scope" data-testid="cs-now-scope">
              这是按月调整的那部分钱里的股票比例，{SCOPE_NOTE}主动额度和备用金另按
              <Link to="/monitor?tab=method">风险预算阶段</Link>
              执行。
            </p>
            <p className="cs-now__scope" data-testid="cs-now-leverage">
              不借钱：只有能确定是股市底部时才考虑加到最多 1.3 倍；目前没有通过检验的底部信号，所以不加。
              {' '}<a href="#cs-return">× 1.3 对照与理由</a>
            </p>
            <h3 className="cs-now__steps-title">{pendingMonth ? '上次记录' : '这个月要做的三件事'}</h3>
            <ol className="cs-now__steps" data-testid="cs-steps">
              {current.steps.map((step, i) => (
                <li key={step.title} data-testid={`cs-step-${step.title}`}>
                  <span className="cs-now__step-no" aria-hidden="true">{i + 1}</span>
                  <strong className="cs-now__step-title">{step.title}</strong>
                  <span className="cs-now__step-text">{step.title === '做法' ? planStep(step.text) : visibleText(step.text)}</span>
                </li>
              ))}
            </ol>

            {current.heat === 'hot' ? (
              <Details foldId="discipline" className="cs-discipline" data-testid="cs-discipline">
                <summary>
                  <strong className="cs-discipline__label">偏热时的纪律</strong>
                  标普跌 20% 时，按建议的不设上限（100%），按月调整的那部分钱大约跌 17%（自设上限 70% 约 12%）。规则不会提前躲开。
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
              </Details>
            ) : null}
          </div>
        </Details>
        <Details foldId="allocation" className="cs-now__more" id="cs-allocation">
          <summary><Layers3 size={17} aria-hidden="true"/>各个市场怎么放、我的持仓怎么样</summary>
          <div className="cs-fold-body">
            <ol className="cs-now__plan" data-testid="cs-now-plan">
              <li data-testid="cs-now-plan-us">
                <strong>美股（按月调整的那部分钱）：</strong>按宏观攻守定档，月内读数为{tierLabel(tier)}{share ? `，股票占 ${share}` : ''}。作者不另设上限，月底定档后下个月调到位。
              </li>
              <li data-testid="cs-now-plan-hk">
                <strong>港股：</strong>用高股息指数 ETF 代替恒指。{hk.window[0].slice(0, 4)} 年以来年化多 {hk.dR.toFixed(1)} 个百分点、最大回撤浅 {Math.abs(hk.dD).toFixed(1)}；{worst2008Text(hk)}。
              </li>
              <li data-testid="cs-now-plan-satellite">
                <strong>卫星：</strong>合计不超过 {SATELLITE_MAX_PCT}%，可以不放。前推还没判的，不投钱。
              </li>
              <li data-testid="cs-now-plan-owner">
                <strong>你自己的持仓（{owner.pricesAsOf}）：</strong>{ownerVerdict(owner)}{gfc ? `；2008 那样的危机里估计最深跌 ${Math.abs(gfc.mdd).toFixed(0)}%` : ''}。
                {!rescoreMatches(OWNER_LINES, owner.holdings) && '之后又调过仓，以上数字待重算。'}
                {' '}<Link to="/invest/my-plan#ip-owner-objective-title">看评估</Link>
              </li>
            </ol>
          </div>
        </Details>
      </div>
      <div id="cs-input-dates" className="cs-input-dates">
        <InputDates current={current} />
      </div>
    </section>
  )
}
