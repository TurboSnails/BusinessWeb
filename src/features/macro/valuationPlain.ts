// 指数估值最上面那张大白话卡片：只把已有的估值位置换成「便宜 / 一般 / 偏贵」，不参与计算，不给买卖建议。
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

/** 估值表的分位是 0–1，港股全球的是 0–100；缺数据返回 null，不当成 0 */
function percentOf(pick: Pick, table: unknown, global: unknown): number | null {
  if (pick.file === 'table') {
    const p = rowsOf((table as Row | null)?.rows).find(r => r.code === pick.key)?.pePct
    return typeof p === 'number' && inRange(p * 100) ? p * 100 : null
  }
  const g = global as { hk?: Row; global?: Row } | null
  const row = [...rowsOf(g?.hk?.rows), ...rowsOf(g?.global?.rows)].find(r => r.key === pick.key)
  return inRange(row?.valPct) ? row.valPct : null
}

export function valuationPlain(table: unknown, global: unknown): { title: string; rows: PlainRow[]; asOf: string | null } {
  const list = PICKS.map(pick => ({ pick, pct: percentOf(pick, table, global) }))
  const names = (test: (n: number) => boolean) => list.filter(x => x.pct !== null && test(x.pct)).map(x => x.pick.label)
  const cheap = names(n => n <= LOW)
  const pricey = names(n => n >= HIGH)
  const known = list.some(x => x.pct !== null)
  // 两份数据里较旧的一天，免得把旧数据说成新的
  const asOf = [table, global].map(d => (d as Row | null)?.asOf).filter((d): d is string => typeof d === 'string').sort()[0] ?? null
  return {
    asOf,
    title: !known ? '估值数据没到齐，先不下结论'
      : [cheap.length ? `现在便宜的：${cheap.join('、')}` : '现在没有明显便宜的', pricey.length ? `偏贵的：${pricey.join('、')}` : ''].filter(Boolean).join('；'),
    rows: list.map(({ pick, pct }): PlainRow => {
      if (pct === null) return { id: pick.id, label: pick.label, word: '暂时没有数据', tone: 'missing' }
      const tone: PlainTone = pct >= HIGH ? 'bad' : pct <= LOW ? 'good' : 'mid'
      const level = { bad: '偏贵', good: '便宜', mid: '一般', missing: '' }[tone]
      return { id: pick.id, label: pick.label, word: `${level}，比 ${pick.years} 年里 ${Math.round(pct)}% 的时候贵`, tone }
    }),
  }
}
