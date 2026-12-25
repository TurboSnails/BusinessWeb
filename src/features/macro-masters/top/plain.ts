// 六位精简版的大白话：只把已经对照好的条目换个说法，不给大师本人下结论。
import type { PlainRow, PlainTone } from '../../../components/PlainCard'
import { masterBySlug } from '../masters'
import type { MasterTake } from '../types'
import type { TopMaster } from '../top'
import { leanCounts, masterLeanBias } from './consensus'

export function takePlain(take: MasterTake): { word: string; tone: PlainTone } {
  if (take.mode === 'reference') return { word: '只讲方法，本站不替 TA 下结论', tone: 'missing' }
  if (take.mode === 'rule') {
    if (take.posture === 'defense') return { word: '照 TA 的规则，先不拿股票', tone: 'bad' }
    if (take.posture === 'offense') return { word: '照 TA 的规则，可以继续拿', tone: 'good' }
    return take.posture === 'neutral' ? { word: '照 TA 的规则，不好也不坏', tone: 'mid' } : { word: '暂时没有数据', tone: 'missing' }
  }
  const { caution, support, unknown } = leanCounts(take)
  if (unknown === take.items.length) return { word: '暂时没有数据', tone: 'missing' }
  if (!caution && !support) return { word: '都很一般', tone: 'mid' }
  // 马克斯看的是市场冷热，不说好坏
  const [hot, cold] = take.slug === 'marks' ? ['条偏热', '条偏冷'] : ['条要小心', '条是好消息']
  return {
    word: [caution && `${caution} ${hot}`, support && `${support} ${cold}`].filter(Boolean).join('，'),
    tone: caution > support ? 'bad' : support > caution ? 'good' : 'mid',
  }
}

export function topPlain(masters: readonly TopMaster[], takes: MasterTake[]): { title: string; tone: PlainTone; rows: PlainRow[] } {
  const judged = takes.filter(t => t.mode !== 'reference')
  const bias = judged.map(masterLeanBias)
  const caution = bias.filter(b => b === 'caution').length
  const support = bias.filter(b => b === 'support').length
  const neutral = bias.filter(b => b === 'mixed').length
  const missing = bias.filter(b => b === 'unknown').length
  const title = [
    `${bias.length - missing} 套方法可以对照。`,
    bias.length > missing ? `${caution} 套提醒小心，${support} 套偏乐观。` : '',
    bias.length > missing ? `${neutral} 套没有明显倾向。` : '',
    missing ? `${missing} 套缺数据。` : '',
  ].join('')
  return {
    title,
    tone: caution > support ? 'bad' : support > caution ? 'good' : 'mid',
    rows: masters.flatMap(m => {
      const take = takes.find(t => t.slug === m.slug)
      // 只写姓，手机上一行放得下
      return take ? [{ id: m.slug, label: masterBySlug(m.slug)?.name.split('·').at(-1) ?? m.slug, ...takePlain(take) }] : []
    }),
  }
}
