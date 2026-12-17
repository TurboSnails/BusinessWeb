/** 收益账本 CSV 模板与批量导入。固定中文表头，不接网络、不导出个人流水。 */
import { parseBackup, serializeBackup } from './storage'
import { preserveFlowValues, validateBook } from './book'
import { currencies, kindLabels, type Currency, type Entry, type Kind, type Ledger } from './types'

export const MAX_CSV_BYTES = 512 * 1024
export const MAX_IMPORT_ROWS = 5_000
export const MAX_ENTRIES = 10_000

export const CSV_HEADERS = [
  '日期',
  '类型',
  '币种',
  '金额',
  '汇率',
  '手续费',
  '税费',
  '证券代码',
  '份额',
  '转入币种',
  '转入金额',
  '转入汇率',
  '备注',
] as const

const AMOUNT_MAX = 999_999_999_999_99n
const MAX_NOTE = 100
const FEE_TAX_KINDS = new Set<Kind>(['buy', 'sell', 'dividend', 'exchange'])
const SYMBOL_SHARES_KINDS = new Set<Kind>(['buy', 'sell', 'opening'])
const SYMBOL_ONLY_KINDS = new Set<Kind>(['dividend'])
const CURRENCY_SET = new Set<string>(currencies)
const DIGITS = /^[0-9]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.-]{0,23}$/
const UTF8_BOM = '\uFEFF'

const KIND_BY_LABEL = new Map<string, Kind>(
  (Object.entries(kindLabels) as [Kind, string][]).map(([k, v]) => [v, k]),
)

export type CsvPreviewRow = {
  line: number
  entry: Entry
}

function fail(message: string): never {
  throw new Error(message)
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

function normalizePositiveAmount(raw: string, label: string): string {
  const s = raw.trim()
  if (s === '' || /[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') fail(`${label}金额不合法`)
  if (!/^\d+(\.\d+)?$/.test(s)) fail(`${label}金额不合法`)
  const [intPart, frac = ''] = s.split('.')
  if (!DIGITS.test(intPart) || (frac !== '' && !DIGITS.test(frac))) fail(`${label}金额不合法`)
  if (frac.length > 2) fail(`${label}金额最多两位小数`)
  const fen = BigInt(intPart) * 100n + BigInt(frac.padEnd(2, '0'))
  if (fen <= 0n || fen > AMOUNT_MAX) fail(`${label}金额须为正数且不超过 999999999999.99`)
  return `${(fen / 100n).toString()}.${(fen % 100n).toString().padStart(2, '0')}`
}

function normalizeNonNegativeAmount(raw: string, label: string): string {
  const s = raw.trim()
  if (s === '') return '0.00'
  if (/[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') fail(`${label}不合法`)
  if (!/^\d+(\.\d+)?$/.test(s)) fail(`${label}不合法`)
  const [intPart, frac = ''] = s.split('.')
  if (!DIGITS.test(intPart) || (frac !== '' && !DIGITS.test(frac))) fail(`${label}不合法`)
  if (frac.length > 2) fail(`${label}最多两位小数`)
  const fen = BigInt(intPart) * 100n + BigInt(frac.padEnd(2, '0'))
  if (fen < 0n || fen > AMOUNT_MAX) fail(`${label}不合法`)
  return `${(fen / 100n).toString()}.${(fen % 100n).toString().padStart(2, '0')}`
}

function normalizePositiveDecimal(raw: string, maxFrac: number, label: string): string {
  const s = raw.trim()
  if (s === '' || /[eE,]/.test(s) || s.includes('Infinity') || s === 'NaN') fail(`${label}不合法`)
  if (!/^\d+(\.\d+)?$/.test(s)) fail(`${label}不合法`)
  const [intRaw, frac = ''] = s.split('.')
  if (!DIGITS.test(intRaw) || (frac !== '' && !DIGITS.test(frac))) fail(`${label}不合法`)
  if (frac.length > maxFrac) fail(`${label}小数位过多`)
  const intNorm = intRaw.replace(/^0+(?=\d)/, '') || '0'
  if (intNorm === '0' && /^0*$/.test(frac)) fail(`${label}须为正数`)
  return frac === '' ? intNorm : `${intNorm}.${frac}`
}

function rateFor(currency: Currency, raw: string, label: string): string {
  if (currency === 'CNY') {
    const s = raw.trim() === '' ? '1' : raw.trim()
    if (!/^1(?:\.0{1,8})?$/.test(s)) fail(`${label}人民币汇率必须为 1`)
    return '1'
  }
  return normalizePositiveDecimal(raw, 8, `${label}汇率`)
}

function parseKind(raw: string, label: string): Kind {
  const s = raw.trim()
  const byLabel = KIND_BY_LABEL.get(s)
  if (byLabel) return byLabel
  if ((Object.keys(kindLabels) as Kind[]).includes(s as Kind)) return s as Kind
  fail(`${label}类型不合法，请用中文表头说明中的类型名`)
}

function parseCurrency(raw: string, label: string): Currency {
  const s = raw.trim().toUpperCase()
  if (!CURRENCY_SET.has(s)) fail(`${label}币种须为 CNY/USD/HKD`)
  return s as Currency
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`
  return value
}

/** RFC4180 风格切分，支持引号与跨行字段。 */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let i = 0
  let inQuotes = false

  const pushCell = () => {
    row.push(cell)
    cell = ''
  }
  const pushRow = () => {
    // 跳过全空行
    if (row.length > 1 || (row.length === 1 && row[0] !== '')) rows.push(row)
    row = []
  }

  while (i < src.length) {
    const ch = src[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      cell += ch
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === ',') {
      pushCell()
      i += 1
      continue
    }
    if (ch === '\r') {
      pushCell()
      pushRow()
      i += src[i + 1] === '\n' ? 2 : 1
      continue
    }
    if (ch === '\n') {
      pushCell()
      pushRow()
      i += 1
      continue
    }
    cell += ch
    i += 1
  }
  if (inQuotes) fail('CSV 引号未闭合')
  if (cell !== '' || row.length > 0) {
    pushCell()
    pushRow()
  }
  return rows
}

export function buildTemplateCsv(): string {
  const notes = [
    '# 本模板用于批量导入收益账本流水。请勿改表头。以 # 开头的说明和示例行会被忽略。',
    '# 类型填：入金、出金、期初持仓、买入、卖出、现金分红、换汇、手续费、税费。',
    '# 金额为正原币毛额（不含附带手续费/税费），严格两位小数，上限 999999999999.99；人民币汇率填 1。',
    '# 仅买入/卖出/期初持仓填证券代码与份额；现金分红填证券代码；其余勿填代码。',
    '# 仅买入/卖出/现金分红/换汇可填手续费与税费，其余固定 0.00；单独手续费/税费流水把金额写在「金额」列。',
    '# 换汇须填转入币种、转入金额、转入汇率，且转入与转出币种不同。',
    '# 日期 YYYY-MM-DD；同日按文件行序。导入后会清空期末市值与汇率，须重新估值。不支持券商原生对账单格式。',
  ]
  const example: string[][] = [
    ['2026-01-05', '入金', 'CNY', '10000.00', '1', '0.00', '0.00', '', '', '', '', '', '示例可删'],
    ['2026-01-07', '换汇', 'CNY', '7000.00', '1', '0.00', '0.00', '', '', 'USD', '1000.00', '7', ''],
    ['2026-01-08', '买入', 'USD', '800.00', '7', '1.00', '0.00', 'AAPL', '10', '', '', '', ''],
  ]
  const lines = [
    CSV_HEADERS.join(','),
    ...notes,
    ...example.map(cols => '# ' + cols.map(escapeCsvCell).join(',')),
  ]
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`
}

export function downloadTemplateCsv(filename = 'return-attribution-template.csv'): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
  const blob = new Blob([buildTemplateCsv()], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function cell(row: string[], index: number): string {
  return (row[index] ?? '').trim()
}

function decimalKey(raw = '') {
  return raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw
}

function entryFingerprint(entry: Entry): string {
  return [
    entry.date,
    entry.kind,
    entry.currency,
    entry.amount,
    decimalKey(entry.rate),
    entry.fee,
    entry.tax,
    entry.symbol ?? '',
    decimalKey(entry.shares),
    entry.toCurrency ?? '',
    entry.toAmount ?? '',
    decimalKey(entry.toRate),
    entry.note ?? '',
  ].join('\u0001')
}

function rowToEntry(row: string[], line: number): Entry {
  const label = `第 ${line} 行`
  if (row.length !== CSV_HEADERS.length) {
    fail(`${label}列数应为 ${CSV_HEADERS.length}，实际 ${row.length}`)
  }

  const date = cell(row, 0)
  if (!isCalendarDate(date)) fail(`${label}日期不合法`)

  const kind = parseKind(cell(row, 1), label)
  const currency = parseCurrency(cell(row, 2), label)
  const amount = normalizePositiveAmount(cell(row, 3), label)
  const rate = rateFor(currency, cell(row, 4), label)

  let fee = '0.00'
  let tax = '0.00'
  if (FEE_TAX_KINDS.has(kind)) {
    fee = normalizeNonNegativeAmount(cell(row, 5), `${label}手续费`)
    tax = normalizeNonNegativeAmount(cell(row, 6), `${label}税费`)
  } else {
    const feeRaw = cell(row, 5)
    const taxRaw = cell(row, 6)
    if (feeRaw !== '' && feeRaw !== '0' && feeRaw !== '0.00') fail(`${label}该类型手续费必须为 0.00`)
    if (taxRaw !== '' && taxRaw !== '0' && taxRaw !== '0.00') fail(`${label}该类型税费必须为 0.00`)
  }

  const symbolRaw = cell(row, 7)
  const sharesRaw = cell(row, 8)
  const toCurrencyRaw = cell(row, 9)
  const toAmountRaw = cell(row, 10)
  const toRateRaw = cell(row, 11)
  const noteRaw = cell(row, 12)

  const entry: Entry = {
    id: newId(),
    date,
    kind,
    currency,
    amount,
    rate,
    fee,
    tax,
  }

  if (SYMBOL_SHARES_KINDS.has(kind)) {
    const symbol = symbolRaw.toUpperCase()
    if (!SYMBOL_RE.test(symbol)) fail(`${label}必须有合法证券代码`)
    const shares = normalizePositiveDecimal(sharesRaw, 4, `${label}份额`)
    entry.symbol = symbol
    entry.shares = shares
    if (toCurrencyRaw || toAmountRaw || toRateRaw) fail(`${label}不得含换汇字段`)
  } else if (SYMBOL_ONLY_KINDS.has(kind)) {
    const symbol = symbolRaw.toUpperCase()
    if (!SYMBOL_RE.test(symbol)) fail(`${label}必须有合法证券代码`)
    if (sharesRaw) fail(`${label}不得含份额`)
    entry.symbol = symbol
    if (toCurrencyRaw || toAmountRaw || toRateRaw) fail(`${label}不得含换汇字段`)
  } else if (kind === 'exchange') {
    if (symbolRaw || sharesRaw) fail(`${label}不得含证券或份额`)
    if (!toCurrencyRaw || !toAmountRaw) fail(`${label}必须含转入币种、金额与汇率`)
    const toCurrency = parseCurrency(toCurrencyRaw, `${label}转入`)
    if (toCurrency === currency) fail(`${label}转入与转出币种必须不同`)
    const toAmount = normalizePositiveAmount(toAmountRaw, `${label}转入`)
    const toRate = rateFor(toCurrency, toRateRaw, `${label}转入`)
    entry.toCurrency = toCurrency
    entry.toAmount = toAmount
    entry.toRate = toRate
  } else if (symbolRaw || sharesRaw || toCurrencyRaw || toAmountRaw || toRateRaw) {
    fail(`${label}不得含证券、份额或换汇字段`)
  }

  if (noteRaw) {
    if ([...noteRaw].length > MAX_NOTE) fail(`${label}备注最多 100 字`)
    entry.note = noteRaw
  }

  return entry
}

function stableSortByDate(entries: Entry[]): Entry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.date.localeCompare(b.entry.date) || a.index - b.index)
    .map(x => x.entry)
}

/** 解析 CSV 文本为预览流水（尚未合并账本）。 */
export function previewCsvEntries(text: string): CsvPreviewRow[] {
  if (typeof text !== 'string') fail('CSV 内容不是字符串')
  if (text.length > MAX_CSV_BYTES) fail(`CSV 超过 ${MAX_CSV_BYTES / 1024}KB 上限`)

  const rawRows = parseCsv(text)
  const dataRows: { line: number; cells: string[] }[] = []
  let headerSeen = false
  let lineNo = 0

  for (const cells of rawRows) {
    lineNo += 1
    const first = (cells[0] ?? '').trim()
    if (first.startsWith('#')) continue
    if (!headerSeen) {
      if (cells.length !== CSV_HEADERS.length) fail('表头列数不正确')
      for (let i = 0; i < CSV_HEADERS.length; i++) {
        if ((cells[i] ?? '').trim() !== CSV_HEADERS[i]) {
          fail(`表头须为固定中文列：${CSV_HEADERS.join('、')}`)
        }
      }
      headerSeen = true
      continue
    }
    dataRows.push({ line: lineNo, cells })
  }

  if (!headerSeen) fail('缺少表头')
  if (dataRows.length === 0) fail('没有可导入的流水行')
  if (dataRows.length > MAX_IMPORT_ROWS) fail(`单次最多导入 ${MAX_IMPORT_ROWS} 行`)

  return dataRows.map(({ line, cells }) => ({ line, entry: rowToEntry(cells, line) }))
}

/**
 * 将预览流水追加进账本：日期稳定排序、清空 marks/rates、抬升 asOf、
 * 禁止与已有或批次内内容重复，最终经 parseBackup + validateBook。
 */
export function applyCsvImport(
  ledger: Ledger,
  preview: CsvPreviewRow[],
  today: string,
): Ledger {
  if (preview.length === 0) fail('没有可导入的流水行')
  if (ledger.entries.length + preview.length > MAX_ENTRIES) {
    fail(`导入后流水将超过 ${MAX_ENTRIES} 行上限`)
  }

  const existing = new Set(ledger.entries.map(entryFingerprint))
  const seen = new Set<string>()
  const imported: Entry[] = []

  for (const row of preview) {
    const fp = entryFingerprint(row.entry)
    if (existing.has(fp)) fail(`第 ${row.line} 行与已有流水重复，禁止重复导入`)
    if (seen.has(fp)) fail(`第 ${row.line} 行与本次文件内其他行重复，禁止重复导入`)
    seen.add(fp)
    if (row.entry.date > today) fail(`第 ${row.line} 行日期不能晚于今天`)
    imported.push(row.entry)
  }

  const entries = stableSortByDate([...ledger.entries, ...imported])
  let asOf = ledger.asOf
  for (const e of entries) {
    if (e.date > asOf) asOf = e.date
  }
  if (asOf > today) fail('估值日不能晚于今天')

  const draft: Ledger = {
    version: 1,
    ...preserveFlowValues(ledger, entries),
    asOf,
    entries,
    marks: [],
    rates: {},
  }

  const normalized = parseBackup(serializeBackup(draft))
  validateBook(normalized, today)
  return normalized
}

/** 读文件文本后预览；调用方负责 File 大小检查可先用 assertCsvFile。 */
export function assertCsvFile(file: File): void {
  if (file.size > MAX_CSV_BYTES) fail(`文件超过 ${MAX_CSV_BYTES / 1024}KB 上限`)
  const name = file.name.toLowerCase()
  if (name && !name.endsWith('.csv') && file.type && !/csv|text\/plain|application\/vnd\.ms-excel/i.test(file.type)) {
    fail('请选择 CSV 文件')
  }
}
