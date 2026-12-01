// 「关联候选」下拉的公司名：打开「配置类别」或点到下拉时才读公司库（共享读取器：会话缓存、失败不缓存）。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { buildCandidateNames, type CandidateNames } from '../candidateNames'
import type { CompanyRef } from '../researchImport'

/** undefined = 没开始或载入中，null = 载入失败（下拉照样只显示代码） */
export function useCandidateNames(active: boolean): CandidateNames | null | undefined {
  const [names, setNames] = useState<CandidateNames | null | undefined>(undefined)
  const loaded = names !== undefined
  useEffect(() => {
    if (!active || loaded) return
    let cancelled = false
    loadDataJson<{ items?: CompanyRef[] }>('company-index.json').then(
      d => {
        if (!cancelled) setNames(buildCandidateNames(Array.isArray(d.items) ? d.items : []))
      },
      () => {
        if (!cancelled) setNames(null)
      },
    )
    return () => {
      cancelled = true
    }
  }, [active, loaded])
  return names
}
