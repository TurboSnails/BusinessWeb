// 「仓位控制建议」的纯计算：半凯利 + 仓位硬上限。只算参考上限，不给买卖指令。
// 公式与性质的出处见 docs/research/position-sizing-2026-12-02/SOURCES.md（Thorp 2006、Pabrai 2007）。
// 所有比例都是 0~1 的小数（占整个组合，含现金）。

/** 赔率 b 的来源结果：ok 时 b > 0；否则写明为什么算不出 */
export type Odds = { ok: true; b: number } | { ok: false; reason: string; aboveBase?: true }

/** 现价不低于基准价：按站内估值已经没有上涨空间，只限制加仓，不要求卖出 */
export const ABOVE_BASE = '已经比估的正常价贵，不加仓'

/**
 * 把研究页三情景压成两种结果算赔率：涨到基准情景价算「赢」，跌到悲观情景价算「输」。
 * b = (基准 − 现价) ÷ (现价 − 悲观)。现价要严格落在 悲观 … 基准 之间，否则不算。
 */
export function oddsFromScenarios(price: number | null | undefined, bear: number | null | undefined, base: number | null | undefined): Odds {
  const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
  if (!ok(price)) return { ok: false, reason: '没有现价' }
  if (!ok(bear) || !ok(base)) return { ok: false, reason: '研究页没有悲观或基准情景价' }
  if (bear >= base) return { ok: false, reason: '悲观情景价不低于基准情景价' }
  if (price >= base) return { ok: false, reason: '现价已不低于基准情景价', aboveBase: true }
  if (price <= bear) return { ok: false, reason: '现价已不高于悲观情景价' }
  return { ok: true, b: (base - price) / (price - bear) }
}

/** 全凯利 f* = p − (1−p)/b（Kelly 1956；Thorp 2006 p.390），算出负数时取 0（不下注）。b、p 不合法返回 null */
export function kellyFraction(p: number, b: number): number | null {
  if (!Number.isFinite(p) || !Number.isFinite(b) || b <= 0 || p < 0 || p > 1) return null
  return Math.max(0, p - (1 - p) / b)
}

/** 凯利大于 0 所需的最低胜率：p > 1/(1+b) */
export const breakEvenWinRate = (b: number): number | null => (Number.isFinite(b) && b > 0 ? 1 / (1 + b) : null)

export type SizingInput = {
  code: string
  theme: string
  /** 档位目标（如第一档 0.14） */
  tierCap: number
  /** 当前占比；不知道时 null */
  weight: number | null
  /** 赔率；没有可用情景、也没填时 null */
  b: number | null
  /** 胜率（主观判断）0~1 */
  p: number
  /** 现价不低于基准价：建议上限固定为 0，手填的赔率也不算 */
  aboveBase?: boolean
}

export type SizingRow = SizingInput & {
  fullKelly: number | null
  halfKelly: number | null
  /** 主题上限分给这只的部分 */
  themeCap: number
  /** 单只硬上限 = min(档位目标, 主题分摊)，再按组合上限同比例缩小 */
  hardCap: number
  /** 建议上限 = min(半凯利, 硬上限)；没有赔率时只按硬上限；现价不低于基准价时为 0 */
  suggested: number
  /** 现价不低于基准价 → above-base；当前占比高于建议上限 → over；不知道当前占比 → null */
  status: 'above-base' | 'over' | 'within' | null
}

export type SizingResult = {
  rows: SizingRow[]
  /** 组合层上限（股票 + 加密合计）；null = 不设或还没算出 */
  portfolioCap: number | null
  /** 缩小前各只 min(档位, 主题) 的合计 */
  capSum: number
  /** 硬上限的缩小倍数（1 = 没缩小） */
  scale: number
}

/** 比较占比时容许的误差：0.05 个百分点（显示保留一位小数，避免 5.04% 对 5.0% 被判超限） */
const TOLERANCE = 0.0005

/**
 * 主题分摊：同一主题的持仓共享一个上限。
 * - 同主题档位目标合计不超过主题上限：每只最多可到「主题上限 − 同主题其他持仓的档位目标」
 * - 超过：按档位目标同比例分主题上限
 */
function themeShares(inputs: readonly SizingInput[], themeCap: number): number[] {
  const sumByTheme = new Map<string, number>()
  for (const r of inputs) sumByTheme.set(r.theme, (sumByTheme.get(r.theme) ?? 0) + r.tierCap)
  return inputs.map(r => {
    const sum = sumByTheme.get(r.theme)!
    if (sum <= themeCap) return themeCap - (sum - r.tierCap)
    return (themeCap * r.tierCap) / sum
  })
}

/**
 * 逐只算全凯利、半凯利，取硬上限的最小值：
 * (a) 档位目标；(b) 主题上限（同主题共享）；(c) 组合层上限——各只 min(a, b) 合计超过它时同比例缩小。
 */
export function sizePositions(inputs: readonly SizingInput[], opts: { themeCap?: number; portfolioCap: number | null }): SizingResult {
  const shares = opts.themeCap == null ? inputs.map(r => r.tierCap) : themeShares(inputs, opts.themeCap)
  const pre = inputs.map((r, i) => Math.min(r.tierCap, shares[i]))
  const capSum = pre.reduce((s, v) => s + v, 0)
  const scale = opts.portfolioCap != null && capSum > opts.portfolioCap && capSum > 0 ? opts.portfolioCap / capSum : 1
  const rows = inputs.map((r, i): SizingRow => {
    const fullKelly = r.b == null || r.aboveBase ? null : kellyFraction(r.p, r.b)
    const halfKelly = fullKelly == null ? null : fullKelly / 2
    const hardCap = pre[i] * scale
    const suggested = r.aboveBase ? 0 : halfKelly == null ? hardCap : Math.min(halfKelly, hardCap)
    const status = r.aboveBase ? 'above-base' : r.weight == null ? null : r.weight > suggested + TOLERANCE ? 'over' : 'within'
    return { ...r, fullKelly, halfKelly, themeCap: shares[i], hardCap, suggested, status }
  })
  return { rows, portfolioCap: opts.portfolioCap, capSum, scale }
}

/** 林奇六类（站内 lynch.json 的写法） */
export const LYNCH_CLASSES = ['快速增长型', '稳健型', '周期型', '困境反转型', '缓慢增长型', '资产型'] as const
export const UNCLASSIFIED = '未分类'

/**
 * 林奇自己基金的类别分布与用途（OUWS 第 16 章）。
 * 只作对照——他管理基金时的配置习惯，不是给个人的配方。
 * band：有上下限的用 min/max；「不超过 30–40%」取上限 40%；困境反转与无比例的不判断。
 */
export type LynchClassMeta = {
  /** 他基金里的比例文案 */
  mix: string
  /** 投资目的；没有则 null */
  purpose: string | null
  /** 用户/书里的叫法，展示时括注 */
  alias: string | null
  /** null = 对照栏写「—」 */
  band: { min?: number; max: number } | null
}

export const LYNCH_CLASS_META: Record<string, LynchClassMeta> = {
  快速增长型: { mix: '通常不超过 30–40%', purpose: '获取高额收益', alias: '快速成长股', band: { max: 0.4 } },
  稳健型: { mix: '通常 10–20%', purpose: '降低组合波动', alias: '稳健成长股', band: { min: 0.1, max: 0.2 } },
  周期型: { mix: '通常 10–20%', purpose: '获取周期反转收益', alias: '周期股', band: { min: 0.1, max: 0.2 } },
  困境反转型: { mix: '其余部分', purpose: '寻找低估及反转机会', alias: '困境反转股', band: null },
  缓慢增长型: { mix: '—', purpose: null, alias: null, band: null },
  资产型: { mix: '—', purpose: null, alias: '隐蔽资产型', band: null },
  [UNCLASSIFIED]: { mix: '—', purpose: null, alias: null, band: null },
}

/** 对照表固定行序：六类 + 未分类 */
export const LYNCH_COMPARE_ORDER: readonly string[] = [...LYNCH_CLASSES, UNCLASSIFIED]

/** 页面展示名：本站类别名（用户叫法） */
export function lynchClassLabel(cls: string): string {
  const alias = LYNCH_CLASS_META[cls]?.alias
  return alias ? `${cls}（${alias}）` : cls
}

/** 林奇自己基金的类别分布短文案（OUWS 第 16 章）；完整字段见 LYNCH_CLASS_META */
export const LYNCH_FUND_MIX: Partial<Record<string, string>> = {
  快速增长型: '不超过 30–40%',
  稳健型: '通常 10–20%',
  周期型: '通常 10–20%',
  困境反转型: '其余部分',
}

export type LynchCompare = '高于' | '在范围内' | '低于' | '—'

/** 作者当前占比相对他基金习惯的对照；困境反转与无比例类别不判断 */
export function lynchCompare(cls: string, weight: number): LynchCompare {
  const band = LYNCH_CLASS_META[cls]?.band
  if (!band) return '—'
  if (weight > band.max + TOLERANCE) return '高于'
  if (band.min != null && weight < band.min - TOLERANCE) return '低于'
  return '在范围内'
}

/** 当前占比相对建议上限的超出量；没有当前占比时排到最后 */
export function excessOverSuggested(weight: number | null, suggested: number): number {
  if (weight == null) return Number.NEGATIVE_INFINITY
  return weight - suggested
}

export type ClassWeight = { cls: string; weight: number; codes: string[] }

export type LynchClassRow = ClassWeight & {
  label: string
  mix: string
  purpose: string | null
  compare: LynchCompare
}

/** 按林奇类别汇总当前占比；没有类别的记为「未分类」。按 LYNCH_CLASSES 的顺序，未分类放最后，空类不列 */
export function weightsByClass(items: readonly { code: string; cls: string | null; weight: number | null }[]): ClassWeight[] {
  const map = new Map<string, ClassWeight>()
  for (const it of items) {
    const cls = it.cls ?? UNCLASSIFIED
    const cur = map.get(cls) ?? { cls, weight: 0, codes: [] }
    cur.weight += it.weight ?? 0
    cur.codes.push(it.code)
    map.set(cls, cur)
  }
  const order = (c: string): number => {
    const i = (LYNCH_CLASSES as readonly string[]).indexOf(c)
    return c === UNCLASSIFIED ? 99 : i < 0 ? 50 : i
  }
  return [...map.values()].sort((a, b) => order(a.cls) - order(b.cls))
}

/** 林奇对照表：六类 + 未分类一律列出（空类占比 0、持仓空） */
export function lynchClassRows(items: readonly { code: string; cls: string | null; weight: number | null }[]): LynchClassRow[] {
  const by = new Map(weightsByClass(items).map(c => [c.cls, c]))
  return LYNCH_COMPARE_ORDER.map(cls => {
    const cur = by.get(cls) ?? { cls, weight: 0, codes: [] as string[] }
    const meta = LYNCH_CLASS_META[cls] ?? LYNCH_CLASS_META[UNCLASSIFIED]
    return {
      ...cur,
      label: lynchClassLabel(cls),
      mix: meta.mix,
      purpose: meta.purpose,
      compare: lynchCompare(cls, cur.weight),
    }
  })
}
