// L-057 前推影子记录的读取（研究中条目显示「前推记录 N 行」用）。只读、不校验哈希链（校验在写入脚本 scripts/erp-forward-record.mjs）。
// 文件不存在时 Vercel 的 SPA 回退会返回 200 + index.html，所以按内容判断：不是 JSON 行就当作「尚无记录」。

export const L057_LEDGER_URL = `${import.meta.env.BASE_URL}data/erp-forward/l057.jsonl`

export type L057Row = {
  decision_date: string
  tier: number | null
  missing?: boolean
  late?: boolean
  prev_tier?: number | null
  z?: number | null
  pe_source?: string
}

export type L057Summary = {
  rows: number
  last: L057Row | null
  expensiveNewEntries: number
  missing: number
}

export function summarizeL057(text: string): L057Summary {
  const rows: L057Row[] = []
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('{')) continue
    try {
      const row = JSON.parse(t) as L057Row
      if (typeof row.decision_date === 'string') rows.push(row)
    } catch {
      // 非 JSON 行（如 SPA 回退的 HTML）忽略
    }
  }
  let entries = 0
  rows.forEach((r, i) => {
    const prev = i === 0 ? rows[0].prev_tier : rows[i - 1].tier
    if (r.tier === 0.5 && !r.missing && prev !== 0.5) entries++
  })
  return { rows: rows.length, last: rows.at(-1) ?? null, expensiveNewEntries: entries, missing: rows.filter(r => r.missing).length }
}

export async function fetchL057Summary(signal?: AbortSignal): Promise<L057Summary> {
  const response = await fetch(L057_LEDGER_URL, { cache: 'no-store', signal })
  if (!response.ok) return summarizeL057('')
  return summarizeL057(await response.text())
}
