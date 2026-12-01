// 主题上限只存在这台设备的浏览器里（单独的键），不写进计划文档：
// PlanDocument v3 的校验是白名单，没有放「主题 → 上限」的字段；为它升 v4 要连带改旧版本降级与云端同步，
// 而上限只是本人的提醒线，不参与偏离、额度等任何判断。因此不随云同步、不进备份文件，换设备要重填。
import { percentToBps } from './money'

export const THEME_CAPS_KEY = 'businessweb:investment-plan:theme-caps:v1'
const MAX_THEMES = 64

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

const storageOf = (s?: Storage | null): Storage | null => {
  if (s !== undefined) return s
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readThemeCaps(storage?: Storage | null): Record<string, number> {
  const s = storageOf(storage)
  if (!s) return {}
  try {
    const raw = s.getItem(THEME_CAPS_KEY)
    if (!raw) return {}
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: Record<string, number> = {}
    for (const [k, bps] of Object.entries(v as Record<string, unknown>)) {
      if (k.length >= 1 && k.length <= 32 && typeof bps === 'number' && Number.isInteger(bps) && bps >= 1 && bps <= 10000) out[k] = bps
    }
    return out
  } catch {
    return {}
  }
}

export function writeThemeCaps(caps: Record<string, number>, storage?: Storage | null): boolean {
  const s = storageOf(storage)
  if (!s) return false
  const entries = Object.entries(caps).slice(0, MAX_THEMES)
  try {
    s.setItem(THEME_CAPS_KEY, JSON.stringify(Object.fromEntries(entries)))
    return true
  } catch {
    return false
  }
}

/** 输入框 → 基点；空串表示清除。0.01%–100%，最多两位小数。 */
export function parseCapInput(raw: string): { ok: true; bps: number | null } | { ok: false } {
  const t = raw.trim().replace(/%$/, '')
  if (!t) return { ok: true, bps: null }
  const p = percentToBps(t)
  if (!p.ok || p.bps < 1 || p.bps > 10000) return { ok: false }
  return { ok: true, bps: p.bps }
}
