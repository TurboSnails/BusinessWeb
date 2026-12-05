import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'

/** 站内有研究页的 A 股代码集合（company-index.json 里 m=cn） */
export function useCnResearchCodes(): { codes: Set<string>; ready: boolean } {
  const [codes, setCodes] = useState<Set<string>>(() => new Set())
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<{ items?: { c?: string; m?: string }[] }>('company-index.json', { signal: controller.signal })
      .then(data => {
        const next = new Set<string>()
        for (const item of data.items ?? []) {
          if (item.m === 'cn' && item.c) next.add(item.c)
        }
        setCodes(next)
        setReady(true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setReady(true)
      })
    return () => controller.abort()
  }, [])

  return { codes, ready }
}

export function researchNotesPath(code: string): string {
  return `/research-notes/cn/${encodeURIComponent(code)}`
}
