import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MID_TERM_THEMES as themes } from '../../data/midTermThemes'
import { dataJsonUrl } from '../../utils/dataJson'
import { companyAnchor } from './briefs'
import { newerReview, review, shownRating } from './review'
import { useReviewedGates } from '../research/reviewedGates'
import { kinds, type useMonitor } from './useMonitor'

type Props = { monitor: ReturnType<typeof useMonitor>; topic?: string; term: string; clear: () => void }

export function ReviewQueue({ monitor, topic, term, clear }: Props) {
  const { data, status, marks, toggle, unsaved, refresh } = monitor
  const [done, setDone] = useState(false)
  const [kind, setKind] = useState('')
  const gates = useReviewedGates()
  if (!data) return <div className="topic-empty" role="status">复核清单{status} {status === '更新失败' && <button onClick={refresh}>重试</button>}</div>
  const rows = data.alerts.map(alert => {
    const theme = themes.find(t => t.id === alert.topic)!
    const company = theme.companies.find(c => c.code === alert.code)
    return { alert, theme, company }
  }).filter(({ alert, theme, company }) => (!topic || theme.id === topic) &&
    [alert.code, company?.name, alert.title, alert.detail].some(v => v?.toLowerCase().includes(term.trim().toLowerCase())))
  const open = rows.filter(r => !marks.has(r.alert.id)).length
  const group = rows.filter(r => marks.has(r.alert.id) === done)
  const visible = group.filter(r => !kind || kind === r.alert.kind)
  return <div className="review-queue">
    <div className="queue-head">
      <div className="rf-seg" role="group" aria-label="复核状态">
        <button aria-pressed={!done} onClick={() => { setDone(false); setKind('') }}>待复核 {open}</button>
        <button aria-pressed={done} onClick={() => { setDone(true); setKind('') }}>已处理 {rows.length - open}</button>
      </div>
      <small>检查于 {data.day} <button onClick={refresh}>刷新</button></small>
    </div>
    {(status || data.missing.length > 0) && <p role="alert">{status} {data.missing.length > 0 && '行情沿用或滞后 · ' + data.missing.join('、')}</p>}
    <div className="rf-seg queue-types" role="group" aria-label="复核原因">
      <button aria-pressed={!kind} onClick={() => setKind('')}>全部 <b>{group.length}</b></button>
      {Object.entries(kinds).map(([id, text]) => <button key={id} data-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)}>
        {text} <b>{group.filter(r => r.alert.kind === id).length}</b>
      </button>)}
    </div>
    <div className="topic-note" role="status">自动提醒不改写正式评级。{unsaved ? '保存失败，标记仅在当前页面有效。' : '处理记录仅保存在当前浏览器。'}</div>
    {!visible.length && <div className="topic-empty">
      {topic || term || kind ? <>没有匹配的提醒。<button onClick={() => { setKind(''); clear() }}>清空筛选</button></> :
        done ? '还没有已处理的提醒。' : '本次检查没有待复核事项。'}
    </div>}
    {visible.length > 0 && <div className="rf-panel queue-list">{visible.map(({ alert: a, theme, company }) => {
      const url = a.source.startsWith('https://') ? a.source :
        ['earnings-track.json','corporate-actions.json','kpl-disclosure.json'].includes(a.source) ? dataJsonUrl(a.source) : ''
      return <article className="queue-row" key={a.id} data-kind={a.kind}>
        <div><b>{kinds[a.kind]}</b><small>{a.day}</small></div>
        <div>
          <small>{theme.title}{company && ' · ' + company.code + ' · 评级 ' + shownRating(review(theme.id, company), company, newerReview(gates, company, data.quotes)).rating}</small>
          <strong>{company && company.name + ' · '}{a.title}</strong>
          <p>{a.detail}</p>
          <Link to={theme.path + '#' + (company ? companyAnchor(company.code) : 'mt-event-' + a.index)}>{company ? '查看评级依据' : '查看事件计划'} →</Link>
          {url && <a href={url} target="_blank" rel="noreferrer">核对来源 ↗</a>}
        </div>
        <button onClick={() => toggle(a.id)}>{done ? '恢复待复核' : '标记已处理'}</button>
      </article>
    })}</div>}
    <details className="topic-note">
      <summary>检查范围与数据日期</summary>
      <p>每天随财报日历更新，以 {data.baseline} 的评级为起点。{data.models} 条估值模型按主上市地日末报价检查 2∶1 价格线、基准价与悲观价。距悲观价不足或等于 5% 时提示模型风险，已知拆并股暂停比较。</p>
      <p>财报实绩 {data.sources.earnings} · A 股披露与风险警示 {data.sources.disclosures} · 美股新闻 {data.sources.news} · 拆并股 {data.sources.actions}。各来源仅覆盖部分证券，新闻按标题和关联代码筛查，需核对原始公告。</p>
      <p>保留近 90 天的触发记录及持续风险。事件仅跟踪有明确日期的计划。每次新触发单独提醒，历史记录反映触发时的状态。</p>
    </details>
  </div>
}
