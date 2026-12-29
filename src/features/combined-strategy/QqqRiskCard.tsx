import React from 'react'
import { Details } from '../../components/ui/Details'
import { OctagonAlert, Info } from 'lucide-react'
import { loadErrorDetail } from '../../components/ui'
import {
  MAIN_WINDOW,
  QQQ_DEFENSE_EVIDENCE as E,
  REF_WINDOW,
  STALE_DAYS,
  price,
  signedPct,
  useQqqRisk,
  type QqqRiskReading,
  type QqqRiskState,
} from './qqqRisk'

const pct = (v: number): string => `${v.toFixed(2)}%`
const mdd = (v: number): string => `${Math.abs(v).toFixed(2)}%`

function Facts({ r }: { r: QqqRiskReading }): JSX.Element {
  return (
    <dl className="cs-qqq__facts" data-testid="cs-qqq-facts">
      <div>
        <dt>收盘 <span className="cs-qqq__date">{r.date}</span></dt>
        <dd>{price(r.close)}</dd>
      </div>
      <div>
        <dt>近 {MAIN_WINDOW} 天平均价</dt>
        <dd>{price(r.ma200)} <span className="cs-qqq__dev">{signedPct(r.dev200)}</span></dd>
      </div>
      <div>
        <dt>近 {REF_WINDOW} 天平均价（参考）</dt>
        <dd>{price(r.ma250)} <span className="cs-qqq__dev">{signedPct(r.dev250)}</span></dd>
      </div>
      <div>
        <dt>比近一年最高时</dt>
        <dd>{signedPct(r.drawdown)} <span className="cs-qqq__date">最高在 {r.highDate}</span></dd>
      </div>
    </dl>
  )
}

function Evidence(): JSX.Element {
  return (
    <Details foldId="qqq" className="cs-qqq__more" data-testid="cs-qqq-evidence">
      <summary>过去照这个信号卖，结果怎样</summary>
      <p className="cs-small">
        用 {E.period} 的数据算，每月底看前一天收盘，低于平均价就全换成短期国债，否则拿着 QQQ，每次买或卖扣 {E.costPct}%。
      </p>
      <ul className="cs-qqq__list">
        <li>一直拿着，每年赚 {pct(E.hold.cagr)}，最深跌 {mdd(E.hold.mddDaily)}</li>
        <li>按 {MAIN_WINDOW} 天平均价卖，每年赚 {pct(E.ma200.cagr)}，最深跌 {mdd(E.ma200.mddDaily)}</li>
        <li>按 {REF_WINDOW} 天平均价卖，每年赚 {pct(E.ma250.cagr)}，最深跌 {mdd(E.ma250.mddDaily)}（只看月底是 {mdd(E.ma250.mddMonthly)}）</li>
      </ul>
      <p className="cs-small">
        照它卖也可能跌超过 30%。
        从 {E.since2004.start} 算起，按 {MAIN_WINDOW} 天平均价每年赚 {pct(E.since2004.ma200Cagr)}，一直拿着赚 {pct(E.since2004.holdCagr)}，会错过反弹。
      </p>
      <p className="cs-small cs-muted">
        上面的提醒看每天收盘，这里的历史只在月底换，两者不是一回事。
      </p>
    </Details>
  )
}

/** 卡内的紧凑失败块（同 LoadError 的白话原因 + 小字细节 + 重试；按钮另起名，避免和综合策略的「重试」混淆） */
function Problem({ reason, detail, onRetry, testId }: {
  reason: string
  detail?: string
  onRetry: () => void
  testId: string
}): JSX.Element {
  return (
    <div role="alert" className="cs-qqq__error" data-testid={testId}>
      <p>{reason}</p>
      {detail ? <p className="cs-small">{detail}</p> : null}
      <button type="button" className="tool-btn" onClick={onRetry} aria-label="重试读取 QQQ 数据">重试</button>
    </div>
  )
}

function riskTone(state: QqqRiskState) {
  if (state.status !== 'ready') return 'unknown'
  return state.reading.triggered ? 'risk' : 'neutral'
}

export function QqqRiskLink({ state }: { state: QqqRiskState }) {
  const tone = riskTone(state)
  const label = tone === 'risk' ? '在走弱' : tone === 'neutral' ? '没走弱' :
    state.status === 'loading' ? '读取中' : '待更新'
  return <a className="cs-risk-link" data-signal={tone} href="#cs-qqq">
    {tone === 'risk' ? <OctagonAlert size={15} aria-hidden="true"/> : <Info size={15} aria-hidden="true"/>}
    纳指 100 {label} ↓
  </a>
}

/** 纯展示，便于测试各状态 */
export function QqqRiskView({ state, onRetry }: { state: QqqRiskState; onRetry: () => void }): JSX.Element {
  let body: React.ReactNode
  if (state.status === 'loading') {
    body = <p className="cs-muted cs-small" aria-live="polite">QQQ 读数加载中…</p>
  } else if (state.status === 'error' || state.status === 'invalid') {
    body = (
      <Problem
        testId="cs-qqq-error"
        reason={state.status === 'invalid' ? 'QQQ 价格数据有问题，这次不给当前结论。' : 'QQQ 价格数据这次没拿到，不给当前结论。'}
        detail={loadErrorDetail(state.message)}
        onRetry={onRetry}
      />
    )
  } else if (state.status === 'stale') {
    body = (
      <Problem
        testId="cs-qqq-stale"
        reason={`QQQ 已收盘数据停在 ${state.date}，距今 ${state.ageDays} 天，超过 ${STALE_DAYS} 天不给当前结论。`}
        onRetry={onRetry}
      />
    )
  } else {
    const r = state.reading
    body = (
      <>
        <p
          className={`cs-qqq__status cs-qqq__status--${r.triggered ? 'warn' : 'clear'}`}
          data-testid="cs-qqq-status"
          data-triggered={r.triggered ? 'true' : 'false'}
        >
          {r.triggered ? (
            <><OctagonAlert size={18} aria-hidden="true"/><strong>在走弱</strong> 价格跌到近 {MAIN_WINDOW} 天平均价下面，可能还会跌。只是提醒，不用因此卖。</>
          ) : (
            <><Info size={18} aria-hidden="true"/><strong>没走弱</strong> 价格还在近 {MAIN_WINDOW} 天平均价上面，但这不代表安全。</>
          )}
        </p>
        <Facts r={r} />
        {r.droppedIntraday ? (
          <p className="cs-muted cs-small" data-testid="cs-qqq-intraday">抓取时美股还没收盘，当天盘中价已剔除</p>
        ) : null}
      </>
    )
  }

  return (
    <aside className="cs-qqq" data-signal={riskTone(state)} id="cs-qqq" aria-labelledby="cs-qqq-title" data-testid="cs-qqq" aria-busy={state.status === 'loading'}>
      <div className="cs-qqq__head">
        <h2 id="cs-qqq-title">纳指 100（QQQ）走弱提醒</h2>
        <span className="cs-qqq__tag">只看看，不改股票比例</span>
      </div>
      {body}
      <Evidence />
    </aside>
  )
}

export default function QqqRiskCard({ fetcher }: { fetcher?: typeof fetch } = {}): JSX.Element {
  const { retry, ...state } = useQqqRisk(fetcher)
  return <QqqRiskView state={state} onRetry={retry} />
}
