// 研究持仓按主题（riskTags）分组：条数、金额、占研究持仓与占投资资产的比例，以及本机设的主题上限。
// 投资资产口径与组合视图、三地股票合计读数一致：配置类别 + 研究持仓，应急备用金不算。
// 一条持仓有多个主题时，每个主题都计入它的全部金额（同一笔钱可能同时属于「AI」和「芯片」），所以各主题占比相加可能超过 100%。
import { yuanToFen } from './money'
import type { Mark, PlanDocument, ResearchPosition } from './types'

export const UNTAGGED = ''

export type ThemeRow = {
  /** 主题名；UNTAGGED（空串）表示没标主题 */
  tag: string
  count: number
  /** 已填金额的合计（分） */
  fen: bigint
  /** 没填金额的条数 */
  missing: number
  labels: string[]
  /** 占研究持仓已填金额合计（基点）；研究合计为 0 时 null */
  bpsOfResearch: number | null
  /** 占投资资产（基点）；投资资产为 0 时 null */
  bpsOfInvest: number | null
  capBps: number | null
  /** 超过上限（按占投资资产比较） */
  over: boolean
}

export type ThemePosition = {
  id: string
  label: string
  tags: string[]
  fen: bigint | null
  bpsOfInvest: number | null
  row: ResearchPosition
}

export type ThemeView = {
  themes: ThemeRow[]
  positions: ThemePosition[]
  researchFen: bigint
  investFen: bigint
  /** 研究持仓里还没填金额的标签 */
  missingResearch: string[]
  /** 配置类别还有没填金额的（投资资产偏小，占比偏高） */
  coreIncomplete: boolean
  /** 研究持仓只记了合计：拆不出主题 */
  researchTotalOnly: boolean
  /** 有持仓同时属于多个主题 */
  multiTagged: boolean
}

function fenOf(mark: Mark): bigint | null {
  return mark.value ? yuanToFen(mark.value.amount) : null
}

const share = (part: bigint, total: bigint): number | null => (total > 0n ? Number((part * 10000n) / total) : null)

/** caps：主题 → 上限（基点，占投资资产）。没设的主题不比较。 */
export function selectThemeView(doc: PlanDocument, caps: Readonly<Record<string, number>> = {}): ThemeView {
  let coreFen = 0n
  let coreIncomplete = false
  if (doc.core.length) {
    for (const c of doc.core) {
      const f = fenOf(c.mark)
      if (f === null) coreIncomplete = true
      else coreFen += f
    }
  } else if (doc.coreTotalOnly) {
    const f = fenOf(doc.coreTotalOnly)
    if (f === null) coreIncomplete = true
    else coreFen = f
  }

  let researchFen = 0n
  const missingResearch: string[] = []
  const researchTotalOnly = doc.research.length === 0 && !!doc.researchTotalOnly?.value
  if (researchTotalOnly) researchFen = fenOf(doc.researchTotalOnly!) ?? 0n
  for (const r of doc.research) {
    const f = fenOf(r.mark)
    if (f === null) missingResearch.push(r.label)
    else researchFen += f
  }
  const investFen = coreFen + researchFen

  const map = new Map<string, { count: number; fen: bigint; missing: number; labels: string[] }>()
  const positions: ThemePosition[] = []
  let multiTagged = false
  for (const r of doc.research) {
    const f = fenOf(r.mark)
    const tags = r.riskTags.length ? r.riskTags : [UNTAGGED]
    if (r.riskTags.length > 1) multiTagged = true
    for (const t of tags) {
      const g = map.get(t) ?? { count: 0, fen: 0n, missing: 0, labels: [] }
      g.count++
      g.labels.push(r.label)
      if (f === null) g.missing++
      else g.fen += f
      map.set(t, g)
    }
    positions.push({ id: r.id, label: r.label, tags: r.riskTags, fen: f, bpsOfInvest: f === null ? null : share(f, investFen), row: r })
  }

  const themes: ThemeRow[] = [...map.entries()]
    .map(([tag, g]) => {
      const bpsOfInvest = share(g.fen, investFen)
      const capBps = tag !== UNTAGGED && Number.isFinite(caps[tag]) ? caps[tag] : null
      return {
        tag,
        count: g.count,
        fen: g.fen,
        missing: g.missing,
        labels: g.labels,
        bpsOfResearch: share(g.fen, researchFen),
        bpsOfInvest,
        capBps,
        over: capBps !== null && bpsOfInvest !== null && bpsOfInvest > capBps,
      }
    })
    .sort((a, b) => {
      if (a.tag === UNTAGGED) return 1
      if (b.tag === UNTAGGED) return -1
      if (a.fen !== b.fen) return a.fen > b.fen ? -1 : 1
      if (a.count !== b.count) return b.count - a.count
      return a.tag.localeCompare(b.tag, 'zh-CN')
    })

  return { themes, positions, researchFen, investFen, missingResearch, coreIncomplete, researchTotalOnly, multiTagged }
}
