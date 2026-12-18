import React from 'react'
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
const mdd = (v: number): string => `−${Math.abs(v).toFixed(2)}%`

function Facts({ r }: { r: QqqRiskReading }): JSX.Element {
  return (
    <dl className="cs-qqq__facts" data-testid="cs-qqq-facts">
      <div>
        <dt>收盘 <span className="cs-qqq__date">{r.date}</span></dt>
        <dd>{price(r.close)}</dd>
      </div>
      <div>
        <dt>{MAIN_WINDOW} 日线</dt>
        <dd>{price(r.ma200)} <span className="cs-qqq__dev">{signedPct(r.dev200)}</span></dd>
      </div>
      <div>
        <dt>{REF_WINDOW} 日线 · 参照</dt>
        <dd>{price(r.ma250)} <span className="cs-qqq__dev">{signedPct(r.dev250)}</span></dd>
      </div>
      <div>
        <dt>距近一年最高收盘</dt>
        <dd>{signedPct(r.drawdown)} <span className="cs-qqq__date">高点 {r.highDate}</span></dd>
      </div>
    </dl>
  )
}

function Evidence(): JSX.Element {
  return (
    <details className="cs-qqq__more" data-testid="cs-qqq-evidence">
      <summary>依据与局限</summary>
      <p className="cs-small">
        研究区间 {E.period}。每月底看前一交易日收盘，低于均线就全部换成短债，否则持有 QQQ，单边成本 {E.costPct}%。
      </p>
      <ul className="cs-qqq__list">
        <li>一直持有 年化 {pct(E.hold.cagr)}，按日收盘最大回撤 {mdd(E.hold.mddDaily)}</li>
        <li>{MAIN_WINDOW} 日线 年化 {pct(E.ma200.cagr)}，最大回撤 {mdd(E.ma200.mddDaily)}</li>
        <li>{REF_WINDOW} 日线 年化 {pct(E.ma250.cagr)}，最大回撤 {mdd(E.ma250.mddDaily)}（按月末算 {mdd(E.ma250.mddMonthly)}）</li>
      </ul>
      <p className="cs-small">
        均线不能保证回撤小于 30%。
        从 {E.since2004.start} 算起，{MAIN_WINDOW} 日线年化 {pct(E.since2004.ma200Cagr)}，一直持有 {pct(E.since2004.holdCagr)}，会错过反弹。
      </p>
      <p className="cs-small cs-muted">
        这里看每天的收盘，回测按月末信号换仓，两者不是一回事。不预测会跌多少，也不会自动调仓。
      </p>
    </details>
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
  const label = tone === 'risk' ? '回撤预警' : tone === 'neutral' ? '未触发' :
    state.status === 'loading' ? '读取中' : '待更新'
  return <a className="cs-risk-link" data-signal={tone} href="#cs-qqq">
    {tone === 'risk' ? <OctagonAlert size={15} aria-hidden="true"/> : <Info size={15} aria-hidden="true"/>}
    QQQ {label} ↓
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
            <><OctagonAlert size={18} aria-hidden="true"/><strong>已触发</strong> 收盘在 {MAIN_WINDOW} 日线下，趋势偏弱，留意回撤</>
          ) : (
            <><Info size={18} aria-hidden="true"/><strong>未触发</strong> 收盘仍在 {MAIN_WINDOW} 日线上，这不代表安全</>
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
        <h2 id="cs-qqq-title">QQQ 回撤风险提醒</h2>
        <span className="cs-qqq__tag">辅助观察 · 不改仓位</span>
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
