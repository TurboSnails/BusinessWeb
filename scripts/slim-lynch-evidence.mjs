#!/usr/bin/env node
// 林奇输入证据精简：把 scripts/fetch-lynch-financials.py 取回的原始供应商表压到生成器实际读取的列与近 N 年期间，
// 以便全量重算时把逐家证据留在仓库里（原始表平均约 60KB/家，全量 1,500+ 家约 100MB，不宜入库）。
// 保留：调用参数、取回时间、行顺序（首行决定币种/会计准则）、lib/lynch-financials.mjs 读取的全部字段；
// 删除：生成器不读的展示列；新浪 A 股摘要（自上市起逐期、最占体积）另删早于 --years 年的期间（默认 7 年，三窗只需近 3 年 + 同比基期）。
// 美股/港股/SEC 表保留全部期间：拆股识别（lib/lynch-inputs.mjs splitAdjust）按全历史隐含股本判断，截短会改变结果。
// 精简后务必复核：对精简前后两份目录各跑一次 build-lynch-inputs --emit（同一 keys / quotes / LYNCH_ASOF），
// 除 inputSource 路径外两份输出须逐字节一致（2026-11-29 全量刷新即按此验收）。
//
// 用法：node scripts/slim-lynch-evidence.mjs --raw <原始目录> --out <证据目录> [--keys-file F] [--years 7]
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
const RAW = resolve(opt('--raw') ?? '')
const OUT = resolve(opt('--out') ?? '')
const YEARS = Number(opt('--years') ?? 7)
if (!opt('--raw') || !opt('--out')) throw new Error('用法：node scripts/slim-lynch-evidence.mjs --raw DIR --out DIR [--keys-file F] [--years 7]')

const EM_COLS = ['SECUCODE', 'SECURITY_CODE', 'SECURITY_NAME_ABBR', 'REPORT_DATE', 'START_DATE', 'NOTICE_DATE', 'DATE_TYPE_CODE', 'FISCAL_YEAR',
  'CURRENCY', 'CURRENCY_ABBR', 'ACCOUNTING_STANDARDS', 'OPERATE_INCOME', 'GROSS_PROFIT', 'GROSS_PROFIT_RATIO',
  'PARENT_HOLDER_NETPROFIT', 'HOLDER_PROFIT', 'HOLDER_PROFIT_YOY', 'DILUTED_EPS', 'BASIC_EPS', 'ROE_AVG', 'DEBT_ASSET_RATIO', 'CURRENT_RATIO']
const SINA_COLS = ['报告期', '营业总收入', '毛利率', '归母净利润', '稀释每股收益', '基本每股收益', '净资产收益率(ROE)', '净资产收益率_平均', '资产负债率', '流动比率']
const SAME_EVERY_ROW = new Set(['SECUCODE', 'SECURITY_CODE', 'SECURITY_NAME_ABBR', 'CURRENCY', 'CURRENCY_ABBR', 'ACCOUNTING_STANDARDS'])
const YF_COLS = ['end', 'revenue', 'grossProfit', 'netIncome', 'eps', 'assets', 'liabilities', 'currentAssets', 'currentLiabilities', 'equity']

const isoDate = v => {
  const s = String(v ?? '')
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
  return s.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
}
const pick = (row, cols) => Object.fromEntries(cols.filter(c => c in row).map(c => [c, row[c]]))

export function slimRaw(raw, years = YEARS) {
  const dateOf = { 'em-us': r => r.REPORT_DATE, 'em-us-y': r => r.REPORT_DATE, 'em-hk': r => r.REPORT_DATE, 'sina-cn': r => r['报告期'], yf: r => r.end }[raw.source]
  const cols = { 'em-us': EM_COLS, 'em-us-y': EM_COLS, 'em-hk': EM_COLS, 'sina-cn': SINA_COLS, yf: YF_COLS }[raw.source]
  const { rows = [], facts, ...meta } = raw
  if (raw.source === 'sec') {
    const slimFacts = Object.fromEntries(Object.entries(facts || {}).map(([concept, units]) => [concept, Object.fromEntries(Object.entries(units).map(([u, list]) => [u,
      list.map(x => pick(x, ['start', 'end', 'val', 'filed', 'form', 'fy', 'fp', 'frame']))]))]))
    return { ...meta, rows: [], facts: slimFacts, slimmed: { years: null } }
  }
  if (!dateOf) return raw
  const dates = rows.map(r => isoDate(dateOf(r))).filter(Boolean).sort()
  const cutoff = raw.source === 'sina-cn' ? shift(dates.at(-1), years) : null
  // 证券代码、名称、币种、会计准则逐行相同，归一化只读首行：其余行删掉这几列
  const kept = rows.filter((r, i) => i === 0 || !cutoff || (isoDate(dateOf(r)) ?? '') >= cutoff).map((r, i) => pick(r, i === 0 ? cols : cols.filter(c => !SAME_EVERY_ROW.has(c))))
  return { ...meta, rows: kept, slimmed: { years: cutoff ? years : null, cutoff, columns: cols.length } }
}

function shift(iso, years) {
  if (!iso) return null
  return `${Number(iso.slice(0, 4)) - years}${iso.slice(4)}`
}

async function main() {
  await mkdir(OUT, { recursive: true })
  let names = (await readdir(RAW)).filter(f => /\.(em-us|em-us-y|em-hk|sina-cn|sec|yf)\.json$/.test(f))
  if (opt('--keys-file')) {
    const keep = new Set((await readFile(opt('--keys-file'), 'utf8')).split('\n').map(s => s.trim()).filter(Boolean))
    names = names.filter(f => keep.has(f))
  }
  let before = 0, after = 0
  for (const f of names) {
    const text = await readFile(join(RAW, f), 'utf8')
    const slim = JSON.stringify(slimRaw(JSON.parse(text))) + '\n'
    before += Buffer.byteLength(text); after += Buffer.byteLength(slim)
    await writeFile(join(OUT, f), slim)
  }
  console.log(JSON.stringify({ files: names.length, bytesBefore: before, bytesAfter: after }))
}

await main()
