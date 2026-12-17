/** 本机决策质量评估账本：严格校验、乐观并发、可移植 JSON。不上传、不改候选。 */
import { validGoal } from './reportRules'
import type { Target } from './reportTypes'
import { validDecisionRecord, type CandidateMarket, type DecisionRecord } from '../candidates/validation'
import {
  EXECUTION,
  MISTAKES,
  VERDICTS,
  subjectId,
  validDay,
  type Book,
  type Mistake,
  type Review,
  type Subject,
} from './types'

export const KEY = 'rn-decision-quality-v1'

const MAX_BYTES = 2 * 1024 * 1024
const MAX_REVIEWS = 2000
const MAX_EVIDENCE = 600
const MAX_LESSON = 300
const CODE_RE = /^[\w.\-^=]{1,32}$/
const MARKETS = new Set<string>(['us', 'cn', 'hk', 'adr', 'ndx'])
const BOOK_KEYS = new Set(['version', 'reviews', 'targets'])
const REVIEW_KEYS = new Set(['at', 'subject', 'verdict', 'execution', 'mistakes', 'evidence', 'lesson', 'followUp'])
const SUBJECT_KEYS = new Set(['market', 'code', 'decision'])
const DANGEROUS = new Set(['__proto__', 'constructor', 'prototype'])
const emptyBook = (): Book => ({ version: 1, reviews: [] })

function fail(message: string): never {
  throw new Error(message)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function rejectUnknown(value: Record<string, unknown>, allowed: Set<string>, label: string): void {
  for (const key of Object.keys(value)) {
    if (DANGEROUS.has(key)) fail(`${label}含有非法键`)
    if (!allowed.has(key)) fail(`${label}含有未知字段`)
  }
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function isIsoInstant(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
}

function parseSubject(raw: unknown, index: number): Subject {
  const label = `复盘第 ${index + 1} 条标的`
  if (!isPlainObject(raw)) fail(`${label}不是对象`)
  rejectUnknown(raw, SUBJECT_KEYS, label)
  if (typeof raw.market !== 'string' || !MARKETS.has(raw.market)) fail(`${label}市场不合法`)
  if (typeof raw.code !== 'string' || !CODE_RE.test(raw.code)) fail(`${label}代码不合法`)
  if (!validDecisionRecord(raw.decision)) fail(`${label}决策记录不合法`)
  const decision = raw.decision as DecisionRecord
  // validDecisionRecord 的日期只认格式；原定复查日须是真实日历日（拒 2026-02-30）
  if (!validDay(decision.nextCheck)) fail(`${label}原定复查日不合法`)
  return {
    market: raw.market as CandidateMarket,
    code: raw.code,
    decision,
  }
}

function parseMistakes(raw: unknown, label: string): Mistake[] {
  if (!Array.isArray(raw)) fail(`${label}错误标签不是数组`)
  const out: Mistake[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string' || !Object.hasOwn(MISTAKES, item)) fail(`${label}错误标签不合法`)
    if (seen.has(item)) fail(`${label}错误标签重复`)
    seen.add(item)
    out.push(item as Mistake)
  }
  return out
}

function parseReview(raw: unknown, index: number): Review {
  const label = `复盘第 ${index + 1} 条`
  if (!isPlainObject(raw)) fail(`${label}不是对象`)
  rejectUnknown(raw, REVIEW_KEYS, label)
  if (!isIsoInstant(raw.at)) fail(`${label}时间不是合法 ISO`)
  const subject = parseSubject(raw.subject, index)
  if (Date.parse(raw.at) < Date.parse(subject.decision.at)) fail(`${label}复盘时间早于决策时间`)
  if (typeof raw.verdict !== 'string' || !Object.hasOwn(VERDICTS, raw.verdict)) fail(`${label}结论不合法`)
  if (typeof raw.execution !== 'string' || !Object.hasOwn(EXECUTION, raw.execution)) fail(`${label}执行情况不合法`)
  const mistakes = parseMistakes(raw.mistakes, label)
  if (typeof raw.evidence !== 'string' || raw.evidence.trim().length < 1 || raw.evidence.length > MAX_EVIDENCE) {
    fail(`${label}证据不可空白且长度须为 1–${MAX_EVIDENCE}`)
  }
  if (typeof raw.lesson !== 'string' || raw.lesson.length > MAX_LESSON) fail(`${label}教训长度须为 0–${MAX_LESSON}`)
  const lessonRequired = raw.verdict === 'refuted' || raw.execution === 'deviated' || mistakes.length > 0
  if (lessonRequired && raw.lesson.trim().length < 1) fail(`${label}偏离、有错误或证伪时教训必填`)
  if (raw.verdict === 'pending') {
    if (typeof raw.followUp !== 'string' || !validDay(raw.followUp)) fail(`${label}证据不足时须有合法跟进日`)
  } else if (raw.followUp !== undefined) {
    fail(`${label}非证据不足不得带跟进日`)
  }
  const review: Review = {
    at: raw.at,
    subject,
    verdict: raw.verdict as Review['verdict'],
    execution: raw.execution as Review['execution'],
    mistakes,
    evidence: raw.evidence,
    lesson: raw.lesson,
  }
  if (raw.verdict === 'pending') review.followUp = raw.followUp as string
  return review
}

function parseTargets(raw:unknown):Target[] {
  if (!Array.isArray(raw) || raw.length > MAX_REVIEWS) fail('财报目标格式或数量不合法')
  const fields = new Set(['subject','createdAt','window','period','metric','op','threshold','unit'])
  const keys = new Set<string>()
  return raw.map((r,i) => {
    if (!isPlainObject(r)) fail('财报目标无效')
    rejectUnknown(r,fields,'财报目标')
    const subject = parseSubject(r.subject,i)
    if (!isIsoInstant(r.createdAt) || Date.parse(r.createdAt as string) < Date.parse(subject.decision.at)) fail('目标时间无效或早于原决策')
    if (!['period','metric','op','unit','window'].every(k=>typeof r[k]==='string')) fail('财报目标字段缺失')
    const target = {...r,subject} as Target
    if (!validGoal(target)) fail('财报目标的指标、财期、数值或单位不合法')
    const key = JSON.stringify([subjectId(subject),target.window,target.period,target.metric])
    if (keys.has(key)) fail('同一决策、财期及指标只能有一个目标')
    keys.add(key)
    return target
  })
}

function parseValue(value: unknown): Book {
  if (!isPlainObject(value)) fail('账本不是对象')
  rejectUnknown(value, BOOK_KEYS, '账本')
  if (value.version !== 1) fail('账本版本不支持')
  if (!Array.isArray(value.reviews)) fail('复盘列表不是数组')
  if (value.reviews.length > MAX_REVIEWS) fail(`复盘超过 ${MAX_REVIEWS} 条上限`)
  const reviews = value.reviews.map(parseReview)
  const seen = new Set<string>()
  for (const item of reviews) {
    const key = `${subjectId(item.subject)}\0${item.at}`
    if (seen.has(key)) fail('同一标的与时间的复盘重复，未覆盖原数据')
    seen.add(key)
  }
  return value.targets === undefined ? { version:1,reviews } : { version:1,reviews,targets:parseTargets(value.targets) }
}

/** 校验并解析备份原文；损坏或不合约抛中文 Error。 */
export function parseBook(raw: string): Book {
  if (typeof raw !== 'string') fail('备份内容不是字符串')
  if (byteLength(raw) > MAX_BYTES) fail('备份超过 2 MiB 上限')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    fail('备份内容不是合法 JSON')
  }
  return parseValue(parsed)
}

function serialize(book: Book): string {
  return JSON.stringify(book)
}

/** 读本机账本。仅键缺失时返回空账本；损坏原文抛错；存储不可用抛错。 */
export function loadBook(): { raw: string | null; book: Book } {
  let raw: string | null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    fail('本机存储读取失败')
  }
  if (raw === null) return { raw: null, book: emptyBook() }
  return { raw, book: parseBook(raw) }
}

/**
 * 校验后写入。expected 须与当前本机原文一致（无数据时为 null），否则抛冲突且不覆盖。
 * @returns 写入后的 raw
 */
export function saveBook(book: Book, expected: string | null): string {
  const normalized = parseValue(book)
  const raw = serialize(normalized)
  if (byteLength(raw) > MAX_BYTES) fail('备份超过 2 MiB 上限')
  let current: string | null
  try {
    current = localStorage.getItem(KEY)
  } catch {
    fail('本机存储读取失败')
  }
  if (current !== expected) fail('本机内容冲突，未覆盖原数据')
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    fail('本机存储写入失败')
  }
  return raw
}
