// 专题笔记覆盖层的共享查找：src/data/noteOverrides.json 由 scripts/build-note-overrides.py 从三个来源生成
// （港股估值层 NOTE_OVERRIDES、ADR 估值层 ADR_NOTE_OVERRIDES、主题研究 notes.py），公司页只读这一份，不另写数字。
// 改笔记结论时改三个来源再重跑脚本；scripts/note-overrides.test.mjs 校验 JSON 与来源一致。
import raw from './noteOverrides.json'

export interface NoteOverride {
  market: string
  code: string
  /** 笔记评级；null = 笔记评级只指另一地上市（见 scope），本页不套用 */
  rating: string | null
  /** 悲观 / 基准 / 乐观情景价（本页报价币种）；null = 笔记不估值或情景只对另一地上市成立 */
  scenarios: [number, number, number] | null
  currency: string
  /** 2:1 研究门槛（=(基准+2×悲观)÷3），读者写法如「≤HK$41.3」 */
  bar: string | null
  barValue: number | null
  /** 估值层写的门槛原文（含附加条件） */
  barText: string | null
  /** 本页不套用笔记情景 / 评级时的原因 */
  scope: string | null
  method: string | null
  reason: string | null
  note: string
  noteTitle: string | null
  noteDate: string
  sources: string[]
}

interface NoteOverrideDoc {
  schemaVersion: number
  noteDate: string
  items: Record<string, NoteOverride>
}

const doc = raw as unknown as NoteOverrideDoc

export const NOTE_OVERRIDE_DATE = doc.noteDate

/** 该公司页的专题笔记覆盖；没有覆盖返回 undefined */
export function noteOverrideFor(market: string, code: string): NoteOverride | undefined {
  return doc.items[`${market}:${code}`]
}

export function noteOverrideKeys(): string[] {
  return Object.keys(doc.items)
}

/** 卡片上的方法标签：「专题笔记 2026-12-06」 */
export const noteMethodLabel = (o: Pick<NoteOverride, 'noteDate'>): string => `专题笔记 ${o.noteDate}`
