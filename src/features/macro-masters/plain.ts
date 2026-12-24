// 大师页最上面的大白话卡片：只数一数已经对照好的条目，不给大师本人下结论，也不参与攻守档位。
import type { PlainRow, PlainTone } from '../../components/PlainCard'
import { MASTERS } from './masters'
import type { CycleView, MasterTake, PhaseId } from './types'

const PHASE: Record<PhaseId, [string, PlainTone]> = {
  expansion: ['公司赚钱还行，股价也在往上', 'good'],
  correction: ['公司赚钱还行，股价偏弱', 'mid'],
  bear: ['公司赚钱变差，股价也弱', 'bad'],
  repair: ['股价在恢复，公司赚钱还没好', 'mid'],
  unknown: ['数据不够，先不下结论', 'missing'],
}

const count = (take: MasterTake, lean: 'caution' | 'support') => take.items.filter(i => i.lean === lean).length

function masterRow(take: MasterTake): PlainRow {
  // 只写姓，手机上一行放得下
  const label = MASTERS.find(m => m.slug === take.slug)?.name.split('·').at(-1) ?? take.slug
  const row = (word: string, tone: PlainTone): PlainRow => ({ id: take.slug, label, word, tone })
  if (take.mode === 'rule') {
    if (take.posture === 'unknown' || !take.posture) return row('暂时没有数据', 'missing')
    return take.posture === 'defense' ? row('照他的规则，先不拿股票', 'bad') : row('照他的规则，可以继续拿', 'good')
  }
  if (take.items.every(i => i.lean === 'unknown')) return row('暂时没有数据', 'missing')
  const caution = count(take, 'caution'), support = count(take, 'support')
  if (!caution && !support) return row('都很一般', 'mid')
  const parts = [caution && `${caution} 条要小心`, support && `${support} 条好消息`].filter(Boolean)
  return row(parts.join('，'), caution > support + 1 ? 'bad' : support > caution ? 'good' : 'mid')
}

/** 只放能对照数据的几位；只作方法参考的（索罗斯等）不进卡片 */
export function mastersPlain(view: CycleView): { title: string; tone: PlainTone; rows: PlainRow[] } {
  const takes = view.masters.filter(t => t.mode !== 'reference')
  const caution = takes.reduce((n, t) => n + count(t, 'caution'), 0)
  const support = takes.reduce((n, t) => n + count(t, 'support'), 0)
  const [word, tone] = PHASE[view.phase.id]
  return {
    title: !caution && !support ? '大师们看的数据，现在没有明显的好坏'
      : `大师们看的数据，${caution} 条要小心，${support} 条是好消息`,
    tone: caution > support ? 'bad' : support > caution ? 'good' : 'mid',
    rows: [{ id: 'phase', label: '美股现在', word, tone }, ...takes.map(masterRow)],
  }
}
