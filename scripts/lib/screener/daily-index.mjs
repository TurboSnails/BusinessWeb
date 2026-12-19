// SEC 每日表格类型索引 form.YYYYMMDD.idx 的解析：表头之后每行为「表格类型  公司名  CIK  申报日  文件路径」，
// 列之间至少两个空格（表格类型可含单个空格，如 SC 13G）。索引里没有 8-K 条目号和受理时间。
import { createHash } from 'node:crypto'
import { isReportForm } from './fields.mjs'

const LINE = /^(\S.*?)\s{2,}(.*?)\s+(\d{1,10})\s+(\d{8})\s+(edgar\/data\/\S+?)\s*$/

export function parseFormIndex(text) {
  const out = []
  const lines = String(text ?? '').split(/\r?\n/)
  const start = lines.findIndex(l => /^-{20,}/.test(l))
  if (start < 0) throw new Error('每日索引格式不认识（找不到表头分隔线）')
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue
    const m = LINE.exec(line)
    if (!m) throw new Error(`每日索引行不认识：${line.slice(0, 120)}`)
    const [, form, company, cik, ymd, path] = m
    out.push({
      form: form.trim(), company: company.trim(), cik: cik.padStart(10, '0'),
      filed: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`,
      accession: path.split('/').pop().replace(/\.txt$/, ''),
    })
  }
  return out
}

export const sha256 = text => createHash('sha256').update(String(text)).digest('hex')

/** 先匹配后取数：只留财报类表格（含 /A）且 CIK 在股票池里的行；同一 accession 只留一条 */
export function reportFilings(entries, universeCiks) {
  const seen = new Set()
  return entries.filter(e => isReportForm(e.form) && universeCiks.has(e.cik) && !seen.has(e.accession) && seen.add(e.accession))
}
