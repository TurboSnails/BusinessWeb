// 「关联候选」下拉显示公司名：公司库（company-index.json）→ 按候选身份（identity.ts，us/ndx/adr 与 700/00700 都对得上）查名称。纯函数。
import { candidateIdentity } from '../candidates/identity'
import { MARKET_LABEL } from '../candidates/markets'
import type { CandidateMarket } from '../candidates/validation'
import type { CompanyRef } from './researchImport'

export type CandidateNames = ReadonlyMap<string, string>

export function buildCandidateNames(items: readonly Pick<CompanyRef, 'c' | 'n' | 'm'>[]): CandidateNames {
  const out = new Map<string, string>()
  for (const e of items) {
    const name = typeof e.n === 'string' ? e.n.trim() : ''
    if (!name || typeof e.c !== 'string') continue
    const id = candidateIdentity({ market: e.m, code: e.c })
    if (!out.has(id)) out.set(id, name)
  }
  return out
}

export function candidateName(names: CandidateNames | null | undefined, ref: { market: string; code: string }): string | null {
  return names?.get(candidateIdentity(ref)) ?? null
}

/** 下拉选项文字：「标普500 MSFT 微软」；名称没载入或公司库里没有时只显示市场 + 代码 */
export function candidateOptionText(ref: { market: CandidateMarket; code: string }, names?: CandidateNames | null): string {
  const name = candidateName(names, ref)
  return `${MARKET_LABEL[ref.market]} ${ref.code}${name && name.toUpperCase() !== ref.code.toUpperCase() ? ` ${name}` : ''}`
}
