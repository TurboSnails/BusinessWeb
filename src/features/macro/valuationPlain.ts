// 指数估值最上面那张大白话卡片：只把已有的估值位置换成「便宜 / 一般 / 偏贵」，不参与计算，不给买卖建议。
import { monthDay } from '../../utils/monthDay'
import type { PlainRow, PlainTone } from '../../components/PlainCard'

/** 比过去七成的时候都贵算偏贵，比七成的时候都便宜算便宜；和估值表的 30% / 70% 两条线一致 */
const HIGH = 70
const LOW = 30

type Pick = { id: string; label: string; file: 'table' | 'global'; key: string; years: number }
/** 只放自己方案里会用到的几类市场 */
export const PICKS: readonly Pick[] = [
  { id: 'spx', label: '标普 500', file: 'global', key: 'spx_cape', years: 10 },
  { id: 'csi300', label: '沪深 300', file: 'table', key: '000300', years: 10 },
  { id: 'csi500', label: '中证 500', file: 'table', key: '000905', years: 10 },
  { id: 'chinext', label: '创业板指', file: 'table', key: '399006', years: 10 },
  { id: 'lowvol', label: '红利低波', file: 'table', key: 'H30269', years: 10 },
  { id: 'hsi', label: '恒生指数', file: 'global', key: 'hsi', years: 5 },
]

type Row = Record<string, unknown>
const rowsOf = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === 'object') : [])
const inRange = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100

const dateOf = (row: Row | undefined): string | null => (typeof row?.date === 'string' ? row.date : null)

function reading(pick: Pick, table: unknown, global: unknown) {
  const g = global as { hk?: Row; global?: Row } | null
  const row = pick.file === 'table'
    ? rowsOf((table as Row | null)?.rows).find(r => r.code === pick.key)
    : rowsOf((pick.id === 'hsi' ? g?.hk : g?.global)?.rows).find(r => r.key === pick.key)
  const raw = pick.file === 'table' ? row?.pePct : row?.valPct
  const pct = typeof raw === 'number' && pick.file === 'table' ? raw * 100 : raw
  const start = pick.file === 'table' ? (row?.peHistory as Row)?.since : (row?.window as Row)?.start
  return { pick, row, start, pct: inRange(pct) ? pct : null }
}

export function valuationPlain(table: unknown, global: unknown) {
  const list = PICKS.map(pick => reading(pick, table, global))
  const names = (test: (n: number) => boolean) => list.filter(x => x.pct !== null && test(x.pct)).map(x => x.pick.label)
  const cheap = names(n => n <= LOW)
  const pricey = names(n => n >= HIGH)
  const known = list.some(x => x.pct !== null)
  const cape = list.find(x => x.pick.id === 'spx')?.row
  // 同一天的并成一组：A 股几个指数通常是同一天
  const days = new Map<string, string[]>()
  for (const { pick, row, pct } of list) {
    const date = pct === null ? null : dateOf(row)
    if (date) days.set(date + (row?.estimated ? '估算' : ''), [...(days.get(date + (row?.estimated ? '估算' : '')) ?? []), pick.label])
  }
  const dayText = [...days].map(([day, labels]) => `${labels.join('、').replace(/\d$/, '$& ')}按 ${monthDay(day.slice(0, 10))}${day.endsWith('估算') ? '的估算值' : '收盘'}`).join('，')
  const note = `${dayText ? `${dayText}。` : ''}A 股用近 12 个月利润，恒指按最近公布的全年利润算，标普用 10 年平均利润${cape?.continued ? '（近期是推算的）' : ''}。`
  return {
    note,
    title: !known ? '估值数据没到齐，先不下结论'
      : [cheap.length ? `便宜的：${cheap.join('、')}` : '没有明显便宜的', pricey.length ? `偏贵的：${pricey.join('、')}` : ''].filter(Boolean).join('；'),
    rows: list.map(({ pick, row, start, pct }): PlainRow => {
      if (pct === null) return { id: pick.id, label: pick.label, word: '暂时没有数据', tone: 'missing' }
      const tone: PlainTone = pct >= HIGH ? 'bad' : pct <= LOW ? 'good' : 'mid'
      const level = { bad: '偏贵', good: '便宜', mid: '一般', missing: '' }[tone]
      // 期间写成「近几年」；每行的数据日统一放到卡片最下面一句
      const from = typeof start === 'string' ? Date.parse(start) : NaN, to = dateOf(row) ? Date.parse(dateOf(row)!) : NaN
      const years = to > from ? Math.max(1, Math.round((to - from) / 31_557_600_000)) : pick.years
      return { id: pick.id, label: pick.label, word: `${level}\n近 ${years} 年里，${Math.round(pct)}% 的日子比现在便宜`, tone }
    }),
  }
}
