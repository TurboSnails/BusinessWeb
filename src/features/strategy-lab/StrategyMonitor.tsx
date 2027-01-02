import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { STATUS_TEXT, type MonitorStatus } from './monitor/freshness'
import {
  MONITOR_RECORDS, SOURCES, VERDICT_ORDER, VERDICT_TEXT, nextReview,
  type Evaluation, type LoadedMap, type MonitorRecord, type SourceKey, type VerdictKind,
} from './monitor/records'
import { isMissingDataError, loadDataJson, loadDataText } from '../../utils/dataJson'
import { evaluateMonitorRecord, readMonitorJson, readMonitorJsonl } from './monitorReading'
import ForwardDigest from './ForwardDigest'
import '../../styles/strategy-monitor.css'

export const MONITOR_LEAD =
  '把站内所有影子运行、前推记录和月度冻结记录放在一起看：每条是否按时更新、积累了多久、下一次什么时候复核，以及事先写定的复核与撤下条件离现在还有多远。'
export const MONITOR_VERDICT_NOTE =
  '在监控里不等于检验通过。分类和排序沿用研究原登记，账本核对后的前推判定单列。「未通过 · 仅记录」是原检验没有明确通过、仍继续前推或影子记录的项目，复核条件与出处见各卡片。都不影响仓位。'
export const MONITOR_DISCIPLINE =
  '监控只看这些记录是否按事先写定的规则运行与复核，不据此临时改规则；没有事先写定的门槛，这里不补。不构成买卖建议。'

/** 读一个来源：json 解析失败或请求失败记为 error；逐行留档文件还不存在时（404 或站点回退成网页）当作空记录 */
export async function loadSource(key: SourceKey, signal?: AbortSignal, fresh = false): Promise<{ data?: unknown; text?: string; error?: string }> {
  const spec = SOURCES[key]
  if (!spec) return { error: '未登记的数据来源' }
  const { path, kind } = spec
  // 与策略实验室各影子读数、市场雷达等共享请求与会话缓存（失败不缓存，重试会重新请求）
  const name = path.replace(/^data\//, '')
  try {
    if (kind === 'jsonl') {
      return readMonitorJsonl(await loadDataText(name, { signal, fresh }))
    }
    return readMonitorJson(await loadDataJson(name, { signal, fresh }))
  } catch (error) {
    if (isMissingDataError(error)) return kind === 'jsonl' ? { text: '' } : { error: '文件不存在' }
    if (error instanceof SyntaxError) return { error: '格式异常' }
    return { error: error instanceof Error ? error.message : '读取失败' }
  }
}

const NEEDED = [...new Set(MONITOR_RECORDS.flatMap(r => r.sources))]

type LoadState = { status: 'loading' } | { status: 'ready'; loaded: LoadedMap }

function useMonitorData(): [LoadState, () => void] {
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    Promise.all(NEEDED.map(async key => [key, await loadSource(key, controller.signal, attempt > 0)] as const)).then(entries => {
      if (!controller.signal.aborted) setState({ status: 'ready', loaded: Object.fromEntries(entries) })
    })
    return () => controller.abort()
  }, [attempt])
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  return [state, retry]
}

function StatusPill({ status }: { status: MonitorStatus }): JSX.Element {
  return <span className="mon-pill" data-status={status}>{STATUS_TEXT[status]}</span>
}

function VerdictPill({ kind }: { kind: VerdictKind }): JSX.Element {
  return <span className="mon-verdict" data-verdict={kind}>{VERDICT_TEXT[kind]}</span>
}

function Unwritten({ what }: { what: string }): JSX.Element {
  return <span className="mon-unwritten">{what}：未事先写定</span>
}

function RecordCard({ record, evaluation, now }: { record: MonitorRecord; evaluation: Evaluation; now: Date }): JSX.Element {
  const { decisions } = evaluation
  const hasReviewOutcome = Boolean(decisions?.results.length || decisions?.description)
  const reviews = (decisions?.remaining ?? record.reviews).filter(r => !r.done)
  const review = nextReview(reviews, now)
  const headId = `mon-${record.id}-title`
  return (
    <li className="mon-card" data-status={evaluation.status} data-testid={`mon-card-${record.id}`} aria-labelledby={headId}>
      <header className="mon-card__head">
        <div className="mon-card__tags">
          {hasReviewOutcome || decisions?.issue ? null : <VerdictPill kind={record.verdict.kind} />}
          <StatusPill status={evaluation.status} />
          <span className="mon-card__ledger">{record.ledger}</span>
          <span className="mon-card__market">{record.market}</span>
        </div>
        <h3 id={headId} className="mon-card__title">{record.name}</h3>
        <p className="mon-card__verdict" data-testid={`mon-verdict-${record.id}`}>
          <strong>原登记结论：</strong>{record.verdict.text}
          {record.verdict.noteLabel && <> <span className="mon-verdict mon-verdict--note">{record.verdict.noteLabel}</span></>}
        </p>
      </header>

      <dl className="mon-facts">
        {decisions?.results.length ? (
          <div className="mon-facts__wide">
            <dt>正式前推判定</dt>
            <dd data-testid={`mon-decisions-${record.id}`}>
              <ul className="mon-quotes">
                {decisions.results.map(result => (
                  <li key={result.label}><time dateTime={result.date}>{result.date}</time> · <strong>{result.label}</strong></li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        {decisions?.description ? (
          <div className="mon-facts__wide">
            <dt>前推描述</dt>
            <dd data-testid={`mon-description-${record.id}`}>
              <time dateTime={decisions.description.date}>{decisions.description.date}</time> · {decisions.description.label}
            </dd>
          </div>
        ) : null}
        {decisions?.issue ? (
          <div className="mon-facts__wide">
            <dt>前推证据待核对</dt>
            <dd data-testid={`mon-decision-issue-${record.id}`}>{decisions.issue}</dd>
          </div>
        ) : null}
        <div><dt>起始</dt><dd>{record.start}</dd></div>
        <div><dt>已积累</dt><dd data-testid={`mon-acc-${record.id}`}>{evaluation.accumulated}</dd></div>
        <div className="mon-facts__wide"><dt>最新读数</dt><dd data-testid={`mon-latest-${record.id}`}>{evaluation.latest}</dd></div>
        <div className="mon-facts__wide">
          <dt>{hasReviewOutcome ? '剩余复核' : '下一个复核'}</dt>
          <dd data-testid={`mon-review-${record.id}`}>
            {hasReviewOutcome ? (
              reviews.length ? (
                <ul className="mon-quotes">
                  {reviews.map(r => (
                    <li key={`${r.date}-${r.label}`}>
                      <strong>{r.date}</strong> · {r.label}{nextReview([r], now) ? '' : '（复核日已过）'}
                    </li>
                  ))}
                </ul>
              ) : '已完成登记的复核'
            ) : review ? <><strong>{review.date}</strong> · {review.label}</>
              : reviews.length ? '已过全部写定的复核日'
                : record.reviews.length ? '已完成登记的复核'
                  : <Unwritten what="复核日期" />}
          </dd>
        </div>
      </dl>

      {evaluation.gauges.length ? (
        <ul className="mon-gauges" data-testid={`mon-gauges-${record.id}`}>
          {evaluation.gauges.map(g => (
            <li key={g.label} className="mon-gauge">
              <div className="mon-gauge__row">
                <span className="mon-gauge__label">{g.label}</span>
                <span className="mon-gauge__value">{g.value}<span className="mon-gauge__target"> / {g.target}</span></span>
              </div>
              {g.progress != null ? (
                <progress className="mon-gauge__track" max={100} value={Math.round(Math.max(0, Math.min(1, g.progress)) * 100)} aria-label={`${g.label}进度`} />
              ) : null}
              <p className="mon-gauge__distance">{g.distance}</p>
            </li>
          ))}
        </ul>
      ) : null}

      <section className="mon-rules" aria-label={`${record.name}：事先写定的条件`}>
        <h4 className="mon-rules__title">事先写定的复核与撤下条件</h4>
        {record.rules.length ? (
          <ul className="mon-quotes">
            {record.rules.map(q => (
              <li key={q.text}><q>{q.text}</q><span className="mon-quotes__src">出处：{q.source}</span></li>
            ))}
          </ul>
        ) : <p className="mon-rules__none" data-testid={`mon-unwritten-${record.id}`}><Unwritten what="复核与撤下条件" /></p>}
        <p className="mon-rules__expected">
          {record.expected
            ? <>事先预期：{record.expected.text}<span className="mon-quotes__src">出处：{record.expected.source}</span></>
            : <Unwritten what="回测预期区间" />}
        </p>
        {record.remark ? <p className="mon-rules__remark">{record.remark}</p> : null}
        {evaluation.notes?.map(n => <p key={n} className="mon-rules__remark">{n}</p>)}
      </section>

      {evaluation.checks.length ? (
        <details className="mon-checks">
          <summary>更新检查明细</summary>
          <ul>
            {evaluation.checks.map(c => (
              <li key={c.label}><StatusPill status={c.status} /> <strong>{c.label}</strong>：{c.detail}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  )
}

const ORDER: MonitorStatus[] = ['broken', 'lagging', 'ok', 'pending', 'none']

/** 复核日排序用的键：只写到月的按月末算；没有下一个复核日的排最后 */
const dueKey = (r: MonitorRecord, now: Date, ev?: Evaluation): string => {
  const d = nextReview(ev?.decisions?.remaining ?? r.reviews, now)?.date
  return d ? (d.length === 7 ? `${d}-31` : d) : '9999-99-99'
}

/** order：verdict 按检验结论（默认），due 按下一个复核日（前推日历） */
export function orderRecords(order: 'verdict' | 'due', now: Date): MonitorRecord[] {
  if (order === 'due') return [...MONITOR_RECORDS].sort((a, b) => dueKey(a, now).localeCompare(dueKey(b, now)))
  // 按检验结论排序（现行规则 → 通过检验 → 待判定 → 未通过仅记录），同一结论内保持登记顺序
  return [...MONITOR_RECORDS].sort((a, b) => VERDICT_ORDER.indexOf(a.verdict.kind) - VERDICT_ORDER.indexOf(b.verdict.kind))
}

export default function StrategyMonitor({ now: fixedNow, order = 'verdict' }: { now?: Date; order?: 'verdict' | 'due' } = {}): JSX.Element {
  const [state, retry] = useMonitorData()
  const { now, evaluations } = useMemo(() => {
    const at = fixedNow ?? new Date()
    const ranked = orderRecords(order, at)
    const list = state.status === 'ready' ? ranked.map(r => ({ record: r, evaluation: evaluateMonitorRecord(r, state.loaded, at) })) : []
    if (order === 'due') list.sort((a, b) => dueKey(a.record, at, a.evaluation).localeCompare(dueKey(b.record, at, b.evaluation)))
    return { now: at, evaluations: list }
  }, [state, fixedNow, order])
  const failedSources = state.status === 'ready' ? NEEDED.filter(k => state.loaded[k]?.error) : []
  const verdictCounts = VERDICT_ORDER.map(k => [k, MONITOR_RECORDS.filter(r => r.verdict.kind === k).length] as const).filter(([, n]) => n > 0)
  const counts = ORDER.map(s => [s, evaluations.filter(e => e.evaluation.status === s).length] as const).filter(([, n]) => n > 0)

  return (
    <section className="mon" aria-labelledby="mon-title" data-testid="strategy-monitor">
      <header className="mon-head">
        <h2 id="mon-title" className="mon-head__title">策略监控</h2>
        <p className="mon-head__lead">{MONITOR_LEAD}</p>
        <p className="mon-head__verdict" data-testid="mon-verdict-note">{MONITOR_VERDICT_NOTE}</p>
        <p className="mon-summary" data-testid="mon-verdict-summary">
          原登记分类：
          {verdictCounts.map(([k, n], i) => (
            <span key={k}>{i ? '，' : ''}<VerdictPill kind={k} /> {n} 条</span>
          ))}
          。
        </p>
        <p className="mon-head__discipline" data-testid="mon-discipline">{MONITOR_DISCIPLINE}</p>
        <details className="mon-head__how">
          <summary>状态怎么判断</summary>
          <ul>
            <li><strong>正常更新</strong>：最新读数的日期在数据巡检的阈值以内——日频读数落后不超过 3 个交易日，月度读数与月末冻结行不超过 45 天（研究数据本来就晚 1–2 个月的记录，按它自己写定的「3 个月仍缺则带缺项冻结」放宽）。</li>
            <li><strong>滞后</strong>：超过上述阈值，但不到两倍。多半是排程迟到或数据源晚发布。</li>
            <li><strong>中断</strong>：超过两倍阈值、日期异常或文件读不到，任务可能停了。</li>
            <li><strong>未开始</strong>：记录期还没到，第一笔记录应到的日期之前不算滞后。<strong>未建立</strong>：没有对应的前推记录。</li>
          </ul>
        </details>
      </header>

      <ForwardDigest />

      {state.status === 'loading' ? <p className="mon-loading" role="status">读数加载中…</p> : null}

      {state.status === 'ready' ? (
        <>
          {failedSources.length ? (
            <div className="mon-alert" role="alert" data-testid="mon-load-error">
              <span>有 {failedSources.length} 个数据文件读取失败或格式异常，对应记录显示为「中断」。</span>
              <button type="button" className="mon-retry" onClick={retry}>重试</button>
            </div>
          ) : null}
          <p className="mon-summary" data-testid="mon-summary">
            更新状态：共 {evaluations.length} 条记录：
            {counts.map(([s, n], i) => (
              <span key={s}>{i ? '，' : ''}<StatusPill status={s} /> {n} 条</span>
            ))}
            。
          </p>
          <ol className="mon-cards">
            {evaluations.map(({ record, evaluation }) => (
              <RecordCard key={record.id} record={record} evaluation={evaluation} now={now} />
            ))}
          </ol>
        </>
      ) : null}
    </section>
  )
}

export const MONITOR_RECORD_COUNT = MONITOR_RECORDS.length
