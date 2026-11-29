import React, { useEffect, useState } from 'react'
import { loadSiteText } from '../utils/dataJson'
import { extractEtfJudgment, latestEtfNote } from '../utils/etfJudgment'
import EtfTrendRemark from './EtfTrendRemark'

export default function EtfDocumentRemark({ code }: { code: string }): JSX.Element {
  const note = latestEtfNote(code)
  const [remark, setRemark] = useState<string | null>(null)
  useEffect(() => {
    setRemark(null)
    if (!note) return
    const controller = new AbortController()
    // 同一篇笔记在多行 / 多次挂载时共享一次请求与会话缓存
    loadSiteText(`notes/${note.slug}.md`, { signal: controller.signal })
      .then(markdown => { if (!controller.signal.aborted) setRemark(extractEtfJudgment(markdown, note.date)) })
      .catch(() => { if (!controller.signal.aborted) setRemark(null) })
    return () => controller.abort()
  }, [note?.slug, note?.date])
  return remark ? <EtfTrendRemark remark={remark} /> : <span className="etf-empty-cell">—</span>
}
