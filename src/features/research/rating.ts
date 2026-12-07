// 站内研究评级的唯一口径：纯函数、无依赖（服务端每日提醒邮件也经 signals/ratingBucket 用到，见 tsconfig.server.json）。
// 评级原文是自由文本（「观察（周期高点，不追）」「条件关注（战术仓位，非核心底仓）」…约 110 种写法），
// 这里只做一件事：归到固定档位 + 是否带「谨慎」修饰。各页面的颜色、筛选、冲突提示都从这里派生，不再各写正则。

export type RatingLevel = 'avoid' | 'watch' | 'conditional' | 'priority' | 'unrated'

export interface Rating {
  level: RatingLevel
  /** 原文带高风险 / 高位 / 透支 / 不追等修饰：仍按 level 归档，展示时提示谨慎 */
  caution: boolean
  /** 原文（去首尾空白） */
  label: string
}

export const RATING_LEVEL_NAME: Record<RatingLevel, string> = {
  priority: '优先关注',
  conditional: '条件关注',
  watch: '观察',
  avoid: '回避',
  unrated: '未估值',
}

const AVOID = /^(回避|暂不|暂缓)/
const PRIORITY = /^(优先关注|优先跟踪|买入|首选|核心配置|均衡优选|稳健增配)/
const CONDITIONAL = /^(条件|HOLD（条件候选）|优先观察|观察优先|重点观察|邮轮组优先|质地优先|增长可持续|质量观察（第|优质但待价|逢低增持)/
const CAUTION = /高风险|高位|透支|不追/

/** 按开头用语归档（修饰语在括号里，不影响档位）；未识别的一律「观察」 */
export function parseRating(raw: string | null | undefined): Rating {
  const label = (raw ?? '').trim()
  const level: RatingLevel =
    /^未估值/.test(label) ? 'unrated'
      : AVOID.test(label) ? 'avoid'
        : PRIORITY.test(label) ? 'priority'
          : CONDITIONAL.test(label) ? 'conditional'
            : 'watch'
  return { level, caution: level !== 'avoid' && CAUTION.test(label), label }
}

/** 「条件关注」及以上 */
export const isRatedUp = (raw: string | null | undefined): boolean => {
  const { level } = parseRating(raw)
  return level === 'conditional' || level === 'priority'
}

/**
 * 展示分组：在 parseRating 的档位上再细分「观察」里读者最想区分的几种，供公司清单按颜色分组。
 * 不改 level（提醒邮件、isRatedUp 仍按原档位）。组合写法「H 股：条件关注；A 股：不追价」取第一段；
 * 括号里的「优先重估」视同条件关注（研究要求先重估再升级，是最接近能动手的一档）。
 */
export type RatingGroup = 'priority' | 'hold' | 'conditional' | 'pricey' | 'watch' | 'risky' | 'avoid' | 'unrated'
export const RATING_GROUP_ORDER: readonly RatingGroup[] = ['priority', 'hold', 'conditional', 'pricey', 'watch', 'risky', 'avoid', 'unrated']
export function ratingGroup(raw: string | null | undefined): RatingGroup {
  const label = (raw ?? '').trim().replace(/^(?:[AH]|港|美)\s*股[：:]\s*/, '')
  const r = parseRating(label)
  if (r.level === 'avoid') return 'avoid'
  if (r.level === 'priority') return 'priority'
  if (r.level === 'unrated') return 'unrated'
  if (/^持有/.test(label)) return 'hold'
  if (r.level === 'conditional' || /优先重估/.test(label)) return 'conditional'
  if (/高风险/.test(label)) return 'risky'
  if (/不追/.test(label)) return 'pricey'
  return 'watch'
}

/** 展示色调（语义名，各页面自行映射到颜色） */
export type RatingTone = 'good' | 'watch' | 'warn' | 'bad' | 'none'
export function ratingTone(raw: string | null | undefined): RatingTone {
  if (raw == null || !raw.trim()) return 'none'
  const r = parseRating(raw)
  if (r.level === 'avoid') return 'bad'
  if (r.caution) return 'warn'
  if (r.level === 'conditional' || r.level === 'priority') return 'good'
  if (r.level === 'unrated') return 'none'
  return 'watch'
}

export interface RatingConflict {
  /** 公司库（主）评级 */
  primary: Rating
  /** 其他来源（如主题研究库）评级 */
  other: Rating
  message: string
}

/**
 * 两个来源倾向相反：一边「回避」、另一边观察及以上。未估值不算表态，不参与比较。
 * 冲突时以公司库为准（公司库逐家复核、更新更勤；主题研究库是初筛）。
 */
export function ratingConflict(primaryRaw: string | null | undefined, otherRaw: string | null | undefined): RatingConflict | null {
  // 任一边没有评级（未收录、读取失败）不算表态，不比较（2026-12-01 Kimi 审查：空串会被归成「观察」，误报冲突）
  if (!primaryRaw?.trim() || !otherRaw?.trim()) return null
  const primary = parseRating(primaryRaw)
  const other = parseRating(otherRaw)
  if (primary.level === 'unrated' || other.level === 'unrated') return null
  if ((primary.level === 'avoid') === (other.level === 'avoid')) return null
  return { primary, other, message: `评级冲突：公司库「${primary.label}」、主题研究「${other.label}」，以公司库为准` }
}
