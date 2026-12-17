// 贝莱德 iShares 官方基金工作簿（SpreadsheetML 2003 XML，文件名 .xls）解析：只取 Historical 表的 As Of 与 Shares Outstanding。
// 基金身份只认 Holdings 表第二行的基金标题，不从持仓证券名推断。只用文本解析，不依赖 npm 包（数据工作流不跑 npm ci）。

/** 标题必须与官方工作簿一致 */
export const FUND_TITLES = {
  EEM: 'iShares MSCI Emerging Markets ETF',
  HYG: 'iShares iBoxx $ High Yield Corporate Bond ETF',
}

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Sept: 9, Oct: 10, Nov: 11, Dec: 12 }
const MISSING = new Set(['', '--', '-', 'n/a', 'na', 'nan'])

const decode = s => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, '&')
  .replace(/<[^>]*>/g, '')
  .trim()

/** 工作表名 → 行（每行是按列号稀疏排列的 {type, text}） */
function sheetRows(xml, name) {
  const sheets = xml.split(/<(?:ss:)?Worksheet\b/).slice(1)
  const sheet = sheets.find(s => new RegExp(`^[^>]*\\b(?:ss:)?Name="${name}"`).test(s))
  if (sheet === undefined) throw new Error(`缺少工作表 ${name}`)
  const rows = []
  for (const r of sheet.matchAll(/<(?:ss:)?Row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:ss:)?Row>)/g)) {
    const cells = []
    let col = 0
    for (const c of (r[1] ?? '').matchAll(/<(?:ss:)?Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:ss:)?Cell>)/g)) {
      const idx = /\b(?:ss:)?Index="(\d+)"/.exec(c[1])
      col = idx ? Number(idx[1]) - 1 : col
      const data = /<(?:ss:)?Data\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:ss:)?Data>)/.exec(c[2] ?? '')
      cells[col] = data ? { type: /\b(?:ss:)?Type="(\w+)"/.exec(data[1])?.[1] ?? '', text: decode(data[2] ?? '') } : { type: '', text: '' }
      col += 1
    }
    rows.push(cells)
  }
  return rows
}

/** 'Dec 16, 2026'（美式）或 'Wed, 16 Dec 2026' / 'Fri, 03 Sept 2010'（欧式，含星期）→ YYYY-MM-DD；非法日期返回 null */
function isoDate(text, style) {
  const us = style === 'us' && /^([A-Z][a-z]{2,3}) (\d{1,2}), (\d{4})$/.exec(text)
  const eu = style === 'eu' && /^(?:[A-Z][a-z]{2}, )(\d{1,2}) ([A-Z][a-z]{2,3}) (\d{4})$/.exec(text)
  const m = us ? [us[0], us[1], us[2], us[3]] : eu ? [eu[0], eu[2], eu[1], eu[3]] : null
  const month = m && Object.hasOwn(MONTHS, m[1]) ? MONTHS[m[1]] : 0
  if (!m || !month) return null
  const y = Number(m[3])
  const d = Number(m[2])
  const t = new Date(Date.UTC(y, month - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== month - 1 || t.getUTCDate() !== d) return null
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * @param {string} xml 工作簿文本
 * @param {'EEM'|'HYG'} ticker
 * @returns {{d: string[], v: number[]}} 日期升序、去重；份额缺省的行跳过，不转 0
 */
export function parseShares(xml, ticker) {
  const title = FUND_TITLES[ticker]
  if (!title) throw new Error(`不支持的基金代码：${ticker}`)
  if (typeof xml !== 'string' || !/<(?:ss:)?Workbook\b/.test(xml)) throw new Error('不是 SpreadsheetML 工作簿')
  const head = sheetRows(xml, 'Holdings')
  const actual = head[1]?.[0]?.text
  if (actual !== title) throw new Error(`基金身份不符：期望「${title}」，实际「${actual ?? '无标题'}」`)
  const rows = sheetRows(xml, 'Historical')
  const header = rows[0]?.map(c => c?.text)
  const iDate = header?.indexOf('As Of') ?? -1
  const iShares = header?.indexOf('Shares Outstanding') ?? -1
  if (iDate < 0 || iShares < 0) throw new Error('Historical 表缺少 As Of 或 Shares Outstanding 列')
  const byDate = new Map()
  rows.slice(1).forEach((cells, n) => {
    const where = `Historical 第 ${n + 2} 行`
    const dateCell = cells[iDate]
    const shareCell = cells[iShares]
    if (!dateCell && !shareCell) return
    const date = dateCell ? isoDate(dateCell.text, 'us') : null
    if (!date) throw new Error(`${where} 日期无效：${dateCell?.text ?? '缺省'}`)
    const raw = shareCell?.text ?? ''
    if (MISSING.has(raw.toLowerCase())) return
    const value = Number(raw)
    if (shareCell.type !== 'Number' || !/^\d+(\.\d+)?$/.test(raw) || !Number.isFinite(value) || value <= 0) {
      throw new Error(`${where} Shares Outstanding 无效：${raw}`)
    }
    if (byDate.has(date) && byDate.get(date) !== value) throw new Error(`${date} 份额冲突：${byDate.get(date)} 与 ${value}`)
    byDate.set(date, value)
  })
  if (!byDate.size) throw new Error('Historical 表没有有效份额')
  const d = [...byDate.keys()].sort()
  return { d, v: d.map(k => byDate.get(k)) }
}

/** 欧元 UCITS 基金：Fund Header 标题、Growth 表里基金自己的列标题 */
export const GROWTH_FUNDS = {
  IEAC: 'iShares Core € Corp Bond UCITS ETF',
  IHYG: 'iShares € High Yield Corp Bond UCITS ETF',
  IBGX: 'iShares € Govt Bond 3-5yr UCITS ETF EUR (Dist)',
}
const GROWTH_SHEET = 'Growth of Hypothetical 10,000'

/**
 * 读「Growth of Hypothetical 10,000」表里基金自己的增长序列（总回报口径，起点 10,000），不读基准列，也不读 NAV 表。
 * 校验：Fund Header 标题、首个带币种前缀的读数必须是 EUR、Growth 表头里恰有一列等于基金标题。
 * 日期与基金值都缺省的行（只有基准值）跳过；有日期但基金值缺省的行跳过；有基金值却没有日期、无效值与同日冲突都拒绝。
 * @param {string} xml
 * @param {'IEAC'|'IHYG'|'IBGX'} ticker
 * @returns {{d: string[], v: number[]}}
 */
export function parseGrowth(xml, ticker) {
  if (typeof ticker !== 'string' || !Object.hasOwn(GROWTH_FUNDS, ticker)) throw new Error(`不支持的基金代码：${ticker}`)
  const title = GROWTH_FUNDS[ticker]
  if (typeof xml !== 'string' || !/<(?:ss:)?Workbook\b/.test(xml)) throw new Error('不是 SpreadsheetML 工作簿')
  const head = sheetRows(xml, 'Fund Header')
  const actual = head[0]?.[0]?.text
  if (actual !== title) throw new Error(`基金身份不符：期望「${title}」，实际「${actual ?? '无标题'}」`)
  const priced = head.flat().map(c => c?.text ?? '').find(t => /^[A-Z]{3} -?[\d,]/.test(t))
  if (!priced?.startsWith('EUR ')) throw new Error(`币种不是 EUR：${priced ?? '未找到带币种读数'}`)
  const rows = sheetRows(xml, GROWTH_SHEET)
  const names = rows[0]?.map(c => c?.text) ?? []
  const own = names.reduce((acc, t, i) => (i > 0 && t === title ? [...acc, i] : acc), [])
  if (own.length !== 1) throw new Error(`${GROWTH_SHEET} 表头里找不到唯一的基金列「${title}」`)
  const col = own[0]
  const byDate = new Map()
  rows.slice(1).forEach((cells, n) => {
    const where = `${GROWTH_SHEET} 第 ${n + 2} 行`
    const dateCell = cells[0]
    const cell = cells[col]
    const raw = cell?.text ?? ''
    if (MISSING.has(raw.toLowerCase())) return
    const date = dateCell ? isoDate(dateCell.text, 'eu') : null
    if (!date) throw new Error(`${where} 日期无效：${dateCell?.text || '缺省'}`)
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) throw new Error(`${where} 增长值无效：${raw}`)
    const value = Number(raw.replace(/,/g, ''))
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${where} 增长值无效：${raw}`)
    if (byDate.has(date) && byDate.get(date) !== value) throw new Error(`${date} 增长值冲突：${byDate.get(date)} 与 ${value}`)
    byDate.set(date, value)
  })
  if (!byDate.size) throw new Error(`${GROWTH_SHEET} 没有有效读数`)
  const d = [...byDate.keys()].sort()
  return { d, v: d.map(k => byDate.get(k)) }
}
