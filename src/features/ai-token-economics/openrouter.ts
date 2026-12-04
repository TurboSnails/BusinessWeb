// OpenRouter 周度数据的进一步换算：按开发商来源分组、各家绝对 Token 量、每周第一名的轮换。
// 数据只有每周前 9 名开发商 + 「其他」，分组合计是下限（没进前 9 的归在「其他」）。
import { OPENROUTER } from './series'
import type { TsSeries } from './series'

type OrFile = typeof OPENROUTER

export const AUTHOR_LABELS: Record<string, string> = {
  anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', 'x-ai': 'xAI',
  deepseek: 'DeepSeek', qwen: '通义千问', 'z-ai': '智谱', minimax: 'MiniMax', xiaomi: '小米', tencent: '腾讯', moonshotai: '月之暗面', stepfun: '阶跃星辰',
  'meta-llama': 'Meta Llama', meta: 'Meta', mistralai: 'Mistral', microsoft: '微软', nvidia: '英伟达', nousresearch: 'Nous Research', cohere: 'Cohere',
  gryphe: 'Gryphe', 'arcee-ai': 'Arcee', tngtech: 'TNG', liquid: 'Liquid', poolside: 'Poolside',
  openrouter: 'OpenRouter 自有', stealth: '匿名测试模型', typesafe: 'typesafe', others: '其他（未进前 9）',
}
export const authorLabel = (k: string): string => AUTHOR_LABELS[k] ?? k

export type Origin = 'usClosed' | 'china' | 'openWest' | 'other'
export const ORIGIN_LABELS: Record<Origin, string> = {
  usClosed: '美国四家开发商（Anthropic、OpenAI、Google、xAI，含其开放模型）',
  china: '中国开发商（DeepSeek、腾讯、智谱、通义、小米等）',
  openWest: '欧美其他开发商（Llama、Mistral、英伟达、微软等）',
  other: '其他与未进前 9',
}
const ORIGIN_SHORT_LABELS: Record<Origin, string> = {
  usClosed: '美国四家',
  china: '中国开发商',
  openWest: '欧美其他开发商',
  other: '其他与未进前 9',
}
const ORIGIN: Record<string, Origin> = {
  anthropic: 'usClosed', openai: 'usClosed', google: 'usClosed', 'x-ai': 'usClosed',
  deepseek: 'china', qwen: 'china', 'z-ai': 'china', minimax: 'china', xiaomi: 'china', tencent: 'china', moonshotai: 'china', stepfun: 'china',
  'meta-llama': 'openWest', meta: 'openWest', mistralai: 'openWest', microsoft: 'openWest', nvidia: 'openWest', nousresearch: 'openWest', cohere: 'openWest',
  gryphe: 'openWest', 'arcee-ai': 'openWest', tngtech: 'openWest', liquid: 'openWest', poolside: 'openWest',
}
export const originOf = (k: string): Origin => ORIGIN[k] ?? 'other'

const total = (tokens: Record<string, number>) => Object.values(tokens).reduce((a, b) => a + b, 0)

/** 每周各来源的份额（%） */
export function originShares(file: OrFile = OPENROUTER): Array<{ week: string } & Record<Origin, number>> {
  return file.authors.map(r => {
    const t = total(r.tokens)
    const out = { week: r.week, usClosed: 0, china: 0, openWest: 0, other: 0 }
    for (const [k, v] of Object.entries(r.tokens)) out[originOf(k)] += t ? v / t * 100 : 0
    return out
  })
}

const ORIGIN_TONE: Record<Origin, number> = { usClosed: 1, china: 4, openWest: 7, other: 5 }
export function originShareSeries(file: OrFile = OPENROUTER): TsSeries[] {
  const rows = originShares(file)
  return (Object.keys(ORIGIN_LABELS) as Origin[]).map(o => ({
    key: o, label: ORIGIN_SHORT_LABELS[o], tone: ORIGIN_TONE[o], source: 'OpenRouter 开发商份额按来源加总', gapDays: 8, dashed: o === 'other',
    points: rows.map(r => ({ t: r.week, v: r[o] })),
  }))
}

/** 指定开发商每周的绝对 Token 量；不在前 9 名的周为缺口 */
export function authorTokenSeries(keys: Array<{ key: string; tone: number; hidden?: boolean }>, file: OrFile = OPENROUTER): TsSeries[] {
  return keys.map(a => ({
    key: a.key, label: authorLabel(a.key), tone: a.tone, hidden: a.hidden, source: 'OpenRouter', gapDays: 8,
    points: file.authors.map(r => ({ t: r.week, v: r.tokens[a.key] ?? null, note: r.tokens[a.key] === undefined ? '当周不在前 9 名' : undefined })),
  }))
}

export interface LeaderRun { key: string; from: string; to: string; weeks: number; peakShare: number }

/** 每周第一名（不含「其他」）连成段：谁、从哪周到哪周、最高份额 */
export function leaderRuns(file: OrFile = OPENROUTER): LeaderRun[] {
  const runs: LeaderRun[] = []
  for (const r of file.authors) {
    const t = total(r.tokens)
    const [key, v] = Object.entries(r.tokens).filter(([k]) => k !== 'others').sort((a, b) => b[1] - a[1])[0] ?? []
    if (!key || !t) continue
    const share = v / t * 100
    const last = runs[runs.length - 1]
    if (last && last.key === key) { last.to = r.week; last.weeks++; last.peakShare = Math.max(last.peakShare, share) }
    else runs.push({ key, from: r.week, to: r.week, weeks: 1, peakShare: share })
  }
  return runs
}

/** 某开发商在两周之间的绝对 Token 倍数（任一周不在前 9 名返回 undefined） */
export function authorMultiple(key: string, fromWeek: string, toWeek: string, file: OrFile = OPENROUTER): number | undefined {
  const a = file.authors.find(r => r.week >= fromWeek)?.tokens[key]
  const b = file.authors.find(r => r.week === toWeek)?.tokens[key]
  return a && b ? b / a : undefined
}

/** 最新一周 BYOK（用户自带密钥）占总量的比例 */
export function byokShare(file: OrFile = OPENROUTER): { week: string; share: number } | undefined {
  const r = [...file.totals].reverse().find(x => x.organic !== undefined)
  return r && r.organic !== undefined ? { week: r.week, share: 1 - r.organic / r.tokens } : undefined
}
