import type { PlainRow, PlainTone } from '../../components/PlainCard'
import type { STATE_RULES } from './engine'

/** 八种观察状态的大白话。只换说法，状态怎么来的见 engine.ts 的 STATE_RULES */
const SAY: Record<typeof STATE_RULES[number]['state'], [string, PlainTone]> = {
  趋势防守: ['走势偏弱', 'bad'],
  等待证据: ['数据不够，先不说', 'missing'],
  信号分歧: ['好坏消息都有', 'mid'],
  顶部风险候选: ['要小心的信号多', 'bad'],
  底部候选: ['看着便宜，还没转强', 'mid'],
  右侧修复候选: ['开始转强', 'good'],
  趋势持有观察: ['走势还好', 'good'],
  震荡观察: ['没有明显方向', 'mid'],
}

export function cycleLead(states: readonly { id: string; name: string; state: string }[]): { title: string; tone: PlainTone; rows: PlainRow[] } | null {
  const rows = states.flatMap<PlainRow>(({ id, name, state }) => {
    const say = SAY[state as keyof typeof SAY]
    return say ? [{ id, label: name, word: say[0], tone: say[1] }] : []
  })
  const known = rows.filter(r => r.tone !== 'missing').length
  if (!known) return null
  const weak = states.filter(s => s.state === '趋势防守').length
  const title = weak === states.length ? `${weak} 个大盘指数都偏弱` : weak ? `${states.length} 个大盘指数里，${weak} 个偏弱` : `${states.length} 个大盘指数，没有一个偏弱`
  return { title, tone: weak * 2 > states.length ? 'bad' : weak ? 'mid' : 'good', rows }
}
