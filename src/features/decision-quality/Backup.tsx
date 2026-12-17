import { useRef, useState } from 'react'
import { mergeBooks } from './model'
import { parseBook } from './storage'
import type { Book } from './types'

export function Backup({book,today,onImport}:{book:Book; today:string; onImport:(book:Book)=>void}) {
  const input = useRef<HTMLInputElement>(null)
  // 预览和确认之间可能重新读取过本机记录，即使条数不变也不能沿用上一次合并结果。
  const [previewed,setPreviewed] = useState<{base:Book; combined:Book}>()
  const incoming = previewed?.base === book ? previewed.combined : undefined
  const [note,setNote] = useState('')
  const [busy,setBusy] = useState(false)
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(book)], {type:'application/json'}))
    const a = document.createElement('a')
    a.href = url
    a.download = 'decision-quality-'+today+'.json'
    a.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  async function preview(file:File) {
    setBusy(true)
    setNote('')
    setPreviewed(undefined)
    try {
      if (file.size > 2*1024*1024) throw Error('备份超过 2 MiB 上限')
      const imported = parseBook(await file.text())
      if (imported.targets?.some(t=>Date.parse(t.createdAt)>Date.now()) || imported.reviews.some(r=>Date.parse(r.at)>Date.now())) throw Error('备份含未来时间的记录，请核对时钟。')
      const combined = mergeBooks(book,imported)
      if (combined.reviews.length===book.reviews.length && (combined.targets?.length??0)===(book.targets?.length??0)) setNote('没有新的评估可导入。')
      else setPreviewed({base:book, combined:parseBook(JSON.stringify(combined))})
    } catch (error) {
      setNote(error instanceof Error ? error.message : '备份读取失败')
    } finally { setBusy(false) }
  }
  return <details className="dq-box">
    <summary>本机备份 · {book.reviews.length} 次评估 · {book.targets?.length??0} 项财报目标</summary>
    <p className="dq-note">JSON 备份包含已设目标或已评估的决策快照、财报目标和历次评估，含私人信息，请妥善保管。其余记录需在候选池另行备份。导入时跳过重复项，保留本机已有记录。</p>
    <div className="dq-actions">
      <button className="tool-btn" disabled={!book.reviews.length && !book.targets?.length} onClick={download}>导出备份</button>
      <input type="file" aria-label="选择评估备份" accept=".json" ref={input} hidden onChange={e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if (file) void preview(file)
      }}/>
      <button className="tool-btn" disabled={busy} onClick={()=>input.current?.click()}>导入备份</button>
    </div>
    {note && <p role="status">{note}</p>}
    {incoming && <div className="dq-actions">
      <button className="tool-btn tool-btn--primary" onClick={()=>{onImport(incoming);setPreviewed(undefined)}}>确认追加 {incoming.reviews.length-book.reviews.length} 次评估{(incoming.targets?.length??0)>(book.targets?.length??0) && '、'+((incoming.targets?.length??0)-(book.targets?.length??0))+' 项财报目标'}</button>
      <button className="tool-btn" onClick={()=>setPreviewed(undefined)}>取消</button>
    </div>}
  </details>
}
