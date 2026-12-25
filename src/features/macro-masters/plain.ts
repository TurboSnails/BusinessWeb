// 大师页最上面的大白话卡片：只数一数已经对照好的条目，不给大师本人下结论，也不参与攻守档位。
import type { PlainRow, PlainTone } from '../../components/PlainCard'
import { MASTERS } from './masters'
import type { ChangesView } from './changes'
import type { CrossAssetView, RecessionView, RegimeId, RegimeView, ScenarioView } from './macroContext'
import type { CycleView, MasterTake, PhaseId, Posture } from './types'

const PHASE: Record<PhaseId, [string, PlainTone]> = {
  expansion: ['公司赚钱还行，股价不低于近 200 日均价', 'good'],
  correction: ['公司赚钱还行，股价低于近 200 日均价', 'mid'],
  bear: ['公司赚钱变差，股价低于近 200 日均价', 'bad'],
  repair: ['股价不低于近 200 日均价，公司赚钱还没好', 'mid'],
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
  // 标题里的总数只数下面行里写得出条数的几位；按固定规则的那位只写拿不拿，不计入
  const counted = takes.filter(t => t.mode !== 'rule')
  const caution = counted.reduce((n, t) => n + count(t, 'caution'), 0)
  const support = counted.reduce((n, t) => n + count(t, 'support'), 0)
  const [word, tone] = PHASE[view.phase.id]
  return {
    title: !caution && !support ? '大师们看的数据，现在没有明显的好坏'
      : `大师们看的数据，${caution} 条要小心，${support} 条是好消息`,
    tone: caution > support ? 'bad' : support > caution ? 'good' : 'mid',
    rows: [{ id: 'phase', label: '美股现在', word, tone }, ...takes.map(masterRow)],
  }
}

const POSTURE: Record<Posture, string> = {
  defense: '照他们的方法，短时间里要小心一点',
  neutral: '照他们的方法，现在不好也不坏',
  offense: '照他们的方法，现在可以放心一点',
  unknown: '数据不够，先不下结论',
}
export const nowPlain = (view: CycleView): string =>
  view.posture.value === 'unknown' ? `${POSTURE.unknown}。` : `${PHASE[view.phase.id][0]}。${POSTURE[view.posture.value]}。`

export function changesPlain(view: ChangesView): string {
  const spx = view.rows.find(r => r.key === 'spx')
  const say = (text: string) => (/\d/.test(text) ? text : undefined)
  const parts = [spx && say(spx.week) && `这一周 ${spx.week}`, spx && say(spx.month) && `这一个月 ${spx.month}`].filter(Boolean)
  return parts.length ? `美国大盘${parts.join('，')}。里面还有另外 ${view.rows.length - 1} 个数。` : `${view.rows.length} 个数，和一周前、一个月前比。`
}

const REGIME: Record<RegimeId, string> = {
  recovery: '经济在变好，物价涨得慢了',
  overheat: '经济在变好，物价涨得更快了',
  stagflation: '经济在变差，物价涨得更快了',
  slowdown: '经济在变差，物价涨得慢了',
  boundary: '经济和物价都没有明显变化',
  unknown: '数据不够，先不下结论',
}
export const regimePlain = (regime: RegimeView, recession: RecessionView): string =>
  `${REGIME[regime.id]}。${recession.probit ? `模型估计，一年后经济衰退的可能约 ${Math.round(recession.probit.value)}%。` : ''}`

export function crossPlain(cross: CrossAssetView): string {
  const known = cross.riskOn + cross.riskOff + cross.flat
  if (!known) return '数据不够，先不下结论。'
  return `看了 ${known} 样东西：${cross.riskOn} 样说明大家敢冒险，${cross.riskOff} 样说明大家在躲${cross.flat ? `，${cross.flat} 样没动静` : ''}。`
}

const SCENARIO: Record<ScenarioView['id'], string> = { soft: '经济平稳', reflation: '物价又涨', recession: '经济衰退' }
export const scenariosPlain = (scenarios: ScenarioView[]): string =>
  `${scenarios.map(s => `「${SCENARIO[s.id]}」${s.checks.length} 条里对上 ${s.checks.filter(c => c.holds === true).length} 条`).join('，')}。`

export function dimensionsPlain(dimensions: CycleView['dimensions']): string {
  const n = (lean: string) => dimensions.filter(d => d.lean === lean).length
  const parts = ([['caution', '个要小心'], ['support', '个是好消息'], ['neutral', '个一般'], ['unknown', '个没有数据']] as const).filter(([k]) => n(k)).map(([k, text]) => `${n(k)} ${text}`)
  return `${dimensions.length} 个方面里，${parts.join('，')}。`
}
