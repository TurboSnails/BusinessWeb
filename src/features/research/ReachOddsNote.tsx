import { useEffect, useState } from 'react'
import { z } from 'zod'
import { loadDataset } from '../../utils/dataJson'

const rates = z.array(z.number().min(0).max(1)).length(8)
const marketTable = z.object({ periods: z.object({ '252': z.object({ all: z.object({ monthly: rates }) }) }) })
const schema = z.object({
  drops: z.array(z.number().positive()).length(8).refine(a => a.every((x, i) => !i || x > a[i - 1])),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/),
  markets: z.object({ cn: marketTable, hk: marketTable, us: marketTable }),
})
const names = { us: '美股大公司', cn: 'A 股大公司', hk: '港股大公司' }

export function reachRate(drops: number[], monthly: number[], gap: number): number | undefined {
  const i = drops.findIndex(value => value >= gap)
  if (i < 0 || gap < drops[0]) return undefined
  if (drops[i] === gap) return monthly[i]
  const weight = (gap - drops[i - 1]) / (drops[i] - drops[i - 1])
  return monthly[i - 1] + weight * (monthly[i] - monthly[i - 1])
}

/** 卡片举两个例子。公司页用结论里的跌幅，超出表的范围时只说有记录的一档。 */
export function ReachOddsNote({ market, gap }: { market: string; gap?: number }): JSX.Element | null {
  const [table, setTable] = useState<z.infer<typeof schema> | null>(null)
  useEffect(() => {
    let mounted = true
    loadDataset('reach-odds.json', schema).then(({ data }) => { if (mounted) setTable(data) }, () => {})
    return () => { mounted = false }
  }, [])
  const venue = market === 'adr' || market === 'ndx' ? 'us' : market
  if (!table || (venue !== 'cn' && venue !== 'us' && venue !== 'hk')) return null
  const { drops } = table
  const values = table.markets[venue].periods['252'].all.monthly
  const examples = gap === undefined ? [6, 25] : [Math.min(drops[drops.length - 1], Math.max(drops[0], gap))]
  const lines = examples.map(d => {
    const rate = reachRate(drops, values, d)
    if (rate === undefined) return null
    const times = Math.round(10 * rate)
    return `再跌 ${d}%，10 次里${times ? `约有 ${times} 次` : '不到 1 次'}等到`
  })
  if (lines.includes(null)) return null
  const beyond = gap === undefined || examples[0] === gap ? '' : gap > examples[0] ? '这家要跌得更多，更难等到。' : '这家要跌得更少，更容易等到。'
  const Tag = gap === undefined ? 'span' : 'p'
  return <Tag className={gap === undefined ? undefined : 'rf-sub'}>{gap === undefined && <br />}等得到吗？{table.startMonth.slice(0, 4)} 年以来，{names[venue]}等一年：{lines.join('；')}。{beyond}到价了也先看财报。</Tag>
}
