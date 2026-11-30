// 存储芯片现货价：抓 DRAMeXchange（TrendForce 集邦）首页公开的现货价表，按各表自己的「Last Update」日期追加到历史。
// 输出 public/data/memory-prices.json，供「美股数据 · 存储芯片价格追踪」画走势、算 1 日 / 1 周 / 1 月涨跌。
//
// 来源说明：
// - 首页 https://www.dramexchange.com/ 不登录可见：DRAM 颗粒（日更）、内存条、NAND 闪存颗粒、NAND 晶圆、GDDR、存储卡现货价；
// - 各品项的历史图（chart.dramexchange.com/chart.php）与 /Price/* 明细页需要会员登录，取不到；
// - 所以历史只能自己逐日积累。首次可用 --backfill-wayback 从 Internet Archive 的首页快照补出过去几个月（只补一次，按快照里的表格日期入档）。
// 合约价（Contract Price）表首页只有「Loading…」，不抓。
//
// 用法：node scripts/memory-prices.mjs [--backfill-wayback] [--from YYYYMMDD] [--out FILE]
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

export const SOURCE_URL = 'https://www.dramexchange.com/'
const OUTPUT = fileURLToPath(new URL('../public/data/memory-prices.json', import.meta.url))
const USER_AGENT = 'Mozilla/5.0 (compatible; market-data-bot/1.0)'
/** 每个品项最多保留的观测点（日更品项约一年半） */
export const HISTORY_LIMIT = 400

/** 首页各表标题链接 → 本站分组。顺序即面板展示顺序。 */
export const SECTIONS = [
  { path: 'Dram_Spot', id: 'dram', label: 'DRAM 颗粒现货', note: 'DDR5 / DDR4 / DDR3 颗粒，源站按交易日更新', cadence: 'daily' },
  { path: 'Module_Spot', id: 'module', label: 'DRAM 内存条现货', note: '台式机 / 服务器内存条，源站按周更新', cadence: 'weekly' },
  { path: 'Wafer_Spot', id: 'wafer', label: 'NAND 晶圆现货', note: 'TLC NAND 晶圆，源站按周更新', cadence: 'weekly' },
  { path: 'Flash_Spot', id: 'flash', label: 'NAND 闪存颗粒现货', note: 'SLC / MLC 颗粒，源站更新频率较低', cadence: 'weekly' },
  { path: 'GDDR_Spot', id: 'gddr', label: 'GDDR 显存现货', note: '显卡用显存颗粒，源站按周更新', cadence: 'weekly' },
  { path: 'MemoryCard_Spot', id: 'card', label: '存储卡现货', note: 'MicroSD 卡，源站更新频率较低', cadence: 'weekly' },
]

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

const decode = text => text
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
const cellText = html => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

/** 「Nov.27 2026    18:10 (GMT+8)」→ { date: '2026-11-27', time: '18:10' } */
export function parseLastUpdate(text) {
  const m = String(text).match(/([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2}),?\s+(\d{4})(?:\s+(\d{1,2}:\d{2}))?/)
  if (!m) return null
  const month = MONTHS[m[1].toLowerCase()]
  if (!month) return null
  const date = `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`
  const check = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 10) !== date) return null
  return { date, time: m[4] ?? null }
}

const price = text => {
  const value = Number(String(text).replace(/,/g, ''))
  return Number.isFinite(value) && value > 0 ? value : null
}
const percent = text => {
  const m = String(text).match(/(-?\d+(?:\.\d+)?)\s*%/)
  return m ? Number(m[1]) : null
}

/**
 * 解析首页 HTML。每个分组 = 标题链接（<a href="/Price/XXX"><font>标题</font>）到下一个标题链接之间的片段，
 * 取其中第一个「Last Update」和第一个 <tbody id="tb_…">。表头必须是 Item + 6 个数值列 + History。
 */
export function parseDramExchange(html) {
  const anchors = [...html.matchAll(/<a\s+href="\/Price\/([A-Za-z_]+)"[^>]*>\s*<font[^>]*>[^<]*<\/font>/g)]
  const sections = []
  for (let i = 0; i < anchors.length; i++) {
    const def = SECTIONS.find(section => section.path === anchors[i][1])
    if (!def || sections.some(section => section.id === def.id)) continue
    const chunk = html.slice(anchors[i].index, anchors[i + 1]?.index ?? html.length)
    const updated = parseLastUpdate(chunk.match(/Last\s*Update\s*:?\s*([^<]+)/i)?.[1] ?? '')
    const body = chunk.match(/<tbody id="tb_\w+">([\s\S]*?)<\/tbody>/)?.[1]
    if (!updated || !body) continue
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(tr => [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(td => cellText(td[1])))
    const header = rows[0] ?? []
    if (header[0] !== 'Item' || header.length < 7 || !/Average/i.test(header[5] ?? '')) continue
    const items = []
    for (const cells of rows.slice(1)) {
      const name = cells[0]
      const avg = price(cells[5])
      if (!name || avg === null) continue
      items.push({ name, high: price(cells[1]), low: price(cells[2]), avg, change: percent(cells[6]) })
    }
    if (items.length) sections.push({ id: def.id, date: updated.date, time: updated.time, highLabel: /Weekly/i.test(header[1]) ? 'weekly' : 'daily', items })
  }
  return sections
}

/** 源站改过写法的同一品项：旧 id → 新 id（历史合并到新 id 下） */
export const ALIASES = {
  'dram:ddr5-16g-2gx8-4800-5600': 'dram:ddr5-16gb-2gx8-4800-5600', // 2026-02 起「16G」改写为「16Gb」
}
const itemId = (section, name) => {
  const id = `${section}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
  return ALIASES[id] ?? id
}

/** 把旧文件里按旧写法存的品项并入新 id：历史按日期合并（同日以新 id 的值为准），名称与 latest 取较新者 */
function applyAliases(items) {
  for (const [from, to] of Object.entries(ALIASES)) {
    const old = items.get(from)
    if (!old) continue
    items.delete(from)
    const target = items.get(to)
    if (!target) { items.set(to, { ...old, id: to }); continue }
    const byDate = new Map(old.history.map(point => [point[0], point]))
    for (const point of target.history) byDate.set(point[0], point)
    target.history = [...byDate.values()].sort((a, b) => a[0].localeCompare(b[0])).slice(-HISTORY_LIMIT)
    if (old.latest && (!target.latest || old.latest.date > target.latest.date)) { target.latest = old.latest; target.name = old.name }
  }
  return items
}

/**
 * 把一次解析结果并入历史文件。同一品项同一日期重复抓取以新值为准；只有不早于现有最新日期的观测才更新 latest。
 * 返回新对象，不修改 previous。
 */
export function mergeSnapshot(previous, sections, { fetchedAt = new Date().toISOString() } = {}) {
  const base = previous && previous.schemaVersion === 1 ? previous : null
  const groups = new Map((base?.groups ?? []).map(group => [group.id, { ...group }]))
  const items = applyAliases(new Map((base?.items ?? []).map(item => [item.id, { ...item, history: item.history.map(point => [...point]) }])))
  for (const section of sections) {
    const def = SECTIONS.find(entry => entry.id === section.id)
    if (!def) continue
    const group = groups.get(def.id)
    if (!group || section.date >= group.date) {
      groups.set(def.id, { id: def.id, label: def.label, note: def.note, cadence: def.cadence, date: section.date, time: section.time, rangeLabel: section.highLabel === 'weekly' ? '周内高 / 低' : '日内高 / 低' })
    }
    for (const row of section.items) {
      const id = itemId(def.id, row.name)
      const item = items.get(id) ?? { id, group: def.id, name: row.name, latest: null, history: [] }
      const at = item.history.findIndex(point => point[0] === section.date)
      if (at >= 0) item.history[at] = [section.date, row.avg]
      else item.history.push([section.date, row.avg])
      item.history.sort((a, b) => a[0].localeCompare(b[0]))
      if (item.history.length > HISTORY_LIMIT) item.history = item.history.slice(-HISTORY_LIMIT)
      if (!item.latest || section.date >= item.latest.date) {
        item.latest = { date: section.date, avg: row.avg, high: row.high, low: row.low, change: row.change }
      }
      items.set(id, item)
    }
  }
  const order = id => SECTIONS.findIndex(entry => entry.id === id)
  return {
    schemaVersion: 1,
    fetchedAt,
    source: 'DRAMeXchange（TrendForce 集邦咨询）首页公开现货价',
    sourceUrl: SOURCE_URL,
    unit: 'USD',
    groups: [...groups.values()].sort((a, b) => order(a.id) - order(b.id)),
    // 稳定排序：组内保持首次出现的顺序（即源站表格顺序）
    items: [...items.values()].sort((a, b) => order(a.group) - order(b.group)),
  }
}

/** 实时抓取的合理性：DRAM 颗粒表必须在，且日期不晚于明天、不早于 45 天前 */
export function validateLive(sections, now = new Date()) {
  const dram = sections.find(section => section.id === 'dram')
  if (!dram || dram.items.length < 3) throw new Error('DRAMeXchange 首页没有解析到 DRAM 现货表，页面结构可能已变')
  const today = now.toISOString().slice(0, 10)
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
  const floor = new Date(now.getTime() - 45 * 86_400_000).toISOString().slice(0, 10)
  if (dram.date > tomorrow || dram.date < floor) throw new Error(`DRAM 现货表日期 ${dram.date} 与今天 ${today} 相差过大`)
  return sections
}

async function fetchText(url, timeoutMs = 30_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/json' } })
    if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`)
    return await response.text()
  } finally {
    clearTimeout(timer)
  }
}

/** Internet Archive 里首页每天一份 200 快照的时间戳（升序） */
export function parseCdx(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return []
  const [header, ...data] = rows
  const at = header.indexOf('timestamp')
  return data.map(row => row[at]).filter(value => /^\d{14}$/.test(value))
}

async function backfillWayback(previous, from) {
  const cdx = `https://web.archive.org/cdx/search/cdx?url=dramexchange.com/&from=${from}&filter=statuscode:200&collapse=timestamp:8&output=json`
  const stamps = parseCdx(JSON.parse(await fetchText(cdx, 60_000)))
  console.error(`Wayback 快照 ${stamps.length} 份（自 ${from}）`)
  let data = previous
  for (const stamp of stamps) {
    try {
      const html = await fetchText(`https://web.archive.org/web/${stamp}id_/https://www.dramexchange.com/`, 60_000)
      const sections = parseDramExchange(html)
      if (sections.length) data = mergeSnapshot(data, sections, { fetchedAt: data?.fetchedAt })
      console.error(`  ${stamp}: ${sections.map(s => `${s.id}@${s.date}`).join(' ') || '无可用表格'}`)
    } catch (error) {
      console.error(`  ${stamp}: 失败 ${error.message}`)
    }
    await delay(1200)
  }
  return data
}

async function main(argv) {
  const out = argv.includes('--out') ? resolve(argv[argv.indexOf('--out') + 1]) : OUTPUT
  let data = readJson(out, null)
  if (argv.includes('--backfill-wayback')) {
    const from = argv.includes('--from') ? argv[argv.indexOf('--from') + 1] : '20260601'
    data = await backfillWayback(data, from)
  }
  const sections = validateLive(parseDramExchange(await fetchText(SOURCE_URL)))
  data = mergeSnapshot(data, sections)
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  const written = writeJsonIfChanged(out, envelopeFor('memory-prices.json', data))
  console.error(`存储芯片现货价：${sections.map(s => `${s.id}@${s.date}(${s.items.length})`).join(' ')}；${written ? '已写入' : '内容未变'}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.stack ?? error.message)
    process.exit(1)
  })
}
