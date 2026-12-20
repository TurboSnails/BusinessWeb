import type { Target } from './reportTypes'
import { localDay } from '../../utils/date'
import { isArchived, PRE_TRADE_CHECKS, type CandidateItem } from '../candidates/validation'
import { MISTAKES, subjectId, validDay, type Book, type Mistake, type Review, type Subject } from './types'

export type Row = {
  key: string
  subject: Subject
  archived: boolean
  /** 条目仍在候选池（含已归档）。false 表示只存在评估本快照 */
  stored: boolean
  targets: Target[]
  history: Review[]
  latest?: Review
  due?: string
}

export function rowsOf(items: CandidateItem[], book: Book): Row[] {
  const map = new Map<string,Row>()
  function add(subject: Subject, archived: boolean, stored: boolean) {
    const key = subjectId(subject)
    let row = map.get(key)
    if (!row) {
      row = { key, subject, archived, stored, targets: [], history: [] }
      map.set(key, row)
    }
    return row
  }
  for (const item of items) {
    for (const decision of item.decisions ?? []) add({ market: item.market, code: item.code, decision }, isArchived(item), true)
  }
  for (const target of book.targets ?? []) add(target.subject, true, false).targets.push(target)
  for (const review of book.reviews) add(review.subject, true, false).history.push(review)
  for (const row of map.values()) {
    row.history.sort((a,b) => Date.parse(a.at) - Date.parse(b.at))
    row.latest = row.history.at(-1)
    if (!row.latest) row.due = row.subject.decision.nextCheck
    else if (row.latest.verdict === 'pending') row.due = row.latest.followUp
  }
  return [...map.values()].sort((a,b) => (a.due ?? 'z').localeCompare(b.due ?? 'z')
    || Date.parse(b.subject.decision.at) - Date.parse(a.subject.decision.at))
}

export function isDue(row: Row, today: string) {
  return !row.archived && !!row.due && validDay(row.due) && row.due <= today
}

// 一条原决策只计一次。执行纪律和证据判断分别统计，均不从盈亏反推。
export function summarize(rows: Row[], today: string) {
  const counts = { supported:0, refuted:0, pending:0, unreviewed:0, due:0,
    followed:0, deviated:0, none:0, firstDue:0, onTime:0, buys:0, documented:0, complete:0, skipped:0 }
  const mistakes = new Map<Mistake,Row[]>()
  for (const row of rows) {
    const d = row.subject.decision
    const latest = row.latest
    if (isDue(row,today)) counts.due++
    if (d.action === 'buy') {
      counts.buys++
      if (d.checklist) {
        counts.documented++
        if (PRE_TRADE_CHECKS.every(check=>d.checklist?.includes(check.id))) counts.complete++
      }
      if (d.coolingSkip) counts.skipped++
    }
    if (validDay(d.nextCheck) && d.nextCheck <= today && d.nextCheck >= localDay(new Date(d.at))) {
      counts.firstDue++
      if (row.history.length && localDay(new Date(row.history[0].at)) <= d.nextCheck) counts.onTime++
    }
    if (!latest) { counts.unreviewed++; continue }
    counts[latest.verdict]++
    counts[latest.execution]++
    for (const key of new Set(latest.mistakes)) {
      const found = mistakes.get(key) ?? []
      found.push(row)
      mistakes.set(key,found)
    }
  }
  const patterns = [...mistakes].map(([key,items])=>{
    const recent=[...items].sort((a,b)=>Date.parse(b.latest!.at)-Date.parse(a.latest!.at))[0].latest!
    return {key,label:MISTAKES[key],count:items.length,lesson:recent.lesson,code:recent.subject.code}
  }).sort((a,b)=>b.count-a.count)
  return { ...counts, patterns }
}

// 合并只追加新评估。同一原判断同一时刻若内容冲突，保留本机记录并拒绝整批导入。
export function mergeBooks(current: Book, incoming: Book): Book {
  const reviews = [...current.reviews]
  const seen = new Map<string,string>()
  for (const [index,r] of [...current.reviews,...incoming.reviews].entries()) {
    const id = JSON.stringify([subjectId(r.subject),Date.parse(r.at)])
    const content = JSON.stringify([r.verdict,r.execution,[...r.mistakes].sort(),r.evidence,r.lesson,r.followUp])
    if (seen.has(id)) {
      if (seen.get(id) !== content) throw Error('同一条决策在相同时刻有不同评估，已停止导入。')
    } else {
      seen.set(id,content)
      if (index >= current.reviews.length) reviews.push(r)
    }
  }
  const targets = [...(current.targets ?? [])]
  const ids = new Map<string,string>()
  for (const [i,t] of [...targets,...(incoming.targets ?? [])].entries()) {
    const key = JSON.stringify([subjectId(t.subject),t.window,t.period,t.metric])
    const value = JSON.stringify([t.createdAt,t.threshold,t.op,t.unit])
    if (ids.has(key) && ids.get(key)!==value) throw Error('财报目标冲突，已停止导入。')
    if (!ids.has(key) && i >= (current.targets?.length ?? 0)) targets.push(t)
    ids.set(key,value)
  }
  return targets.length ? {version:1,reviews,targets} : {version:1,reviews}
}
