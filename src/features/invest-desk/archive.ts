import { moneySchema } from './moneyCredit'
import { cnContextSchema } from './cnContext'
import { z } from 'zod'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { postureSnapshot, type PostureSnapshot } from './postureSnapshot'
import { stressSnapshot } from './stress'
import { order, type Board } from './model'
import type { Market } from './types'

// 每条单独保存，跨标签页新建记录不互相覆盖。快照不包含用户账本或当前持仓。
const prefix = 'businessweb:decision-desk:v1:'
const day = z.string().refine(isCalendarDate)
const text = z.string().max(1500)
const point = z.tuple([day, z.number().finite()])
const metric = z.object({
  label: text, source: text, unit: text, frequency: z.enum(['日','周','月','季','年']),
  points: z.array(point).min(1).max(600), note: text, url: text.optional(), releasedAt: day.optional(),
  maxAge: z.number().int().positive().max(400).optional(),
})
const internal = text.regex(/^\/(?![/\\])[^\\\s]*$/)
const snapshot = z.object({
  money: moneySchema.optional(),
  cnContext: cnContextSchema.optional(),
  mood: z.array(metric).max(4).optional(),
  rotation: z.array(metric).max(4).optional(),
  activity: z.array(z.object({
    title:text, date:day, source:text, note:text, to:internal,
    rows:z.array(z.object({name:text,value:text,detail:text})).max(5),
  })).max(2).optional(),
  posture: postureSnapshot.optional(),
  stress: stressSnapshot.nullable().optional(),
  fund: z.enum(['SPY','QQQ']).optional(), market: z.enum(['cn', 'us', 'qqq', 'hk']), day, note: z.string().max(240), stamp: z.number().int().positive(),
  daily: z.array(point).max(540), unavailable: z.array(text).max(20),
  readings: z.array(z.object({
    id: z.enum(['valuation','macro','liquidity','earnings','trend','themes']),
    state: text, observation: text, counter: text, to: internal,
    metrics: z.array(metric).max(16),
  })).length(6).refine(rs => rs.every((r,i) => r.id === order[i])),
})
export type Saved = z.infer<typeof snapshot>
export function historyFor(m: Market) {
  const records: Saved[] = []
  let problem = ''
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(prefix + m + ':')) continue
      try {
        const record = snapshot.parse(JSON.parse(localStorage.getItem(key) || ''))
        if ((record.fund && record.fund !== (m === 'qqq' ? 'QQQ' : m === 'us' ? 'SPY' : null)) || record.market !== m || key !== prefix + m + ':' + record.stamp) throw Error()
        records.push(record)
      } catch { problem = '有损坏的复盘记录，已跳过。' }
    }
  } catch { problem = '浏览器不允许读取本机复盘记录。' }
  return { records: records.sort((a,b) => b.stamp - a.stamp), problem }
}
export function saveReview(board: Board, note: string, posture?: PostureSnapshot) {
  const row = snapshot.parse({ ...board, posture, note: note.trim(), stamp: Date.now() })
  const key = prefix + row.market + ':' + row.stamp
  if (localStorage.getItem(key) !== null) throw Error()
  localStorage.setItem(key, JSON.stringify(row))
}
export function removeReview(row: Saved) {
  localStorage.removeItem(prefix + row.market + ':' + row.stamp)
}
