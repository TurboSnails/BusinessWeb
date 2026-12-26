// 收盘任务已安装中证 .xls 读取器。优先逐码对照，来源暂缺时检查本季复核日。
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { ndxMembers } from './us-market-breadth.mjs'
import { fetchCsiUniverse } from './market-cycle-breadth.mjs'
import { fetchHkUniverse } from './market-cycle-hk-universe.mjs'
import { latestReadySession, isTradingDay } from './lib/trading-calendar.mjs'
import cn from '../src/data/csi-members.json' with { type: 'json' }
import { parseNdxCodes } from './lib/finra-universe.mjs'
import { HSI_INFO } from '../server/heatmapCnHk.mjs'
import { NDX_SNAPSHOT } from '../server/ndxMembers.mjs'
import { SPX_MEMBERS, SPX_REVIEWED } from '../server/sp500Members.mjs'
import { SP500_CSV_URL, parseSp500Csv } from './check-research-pool-constituents.mjs'

export function reviewDay(today, market) {
  const [year, month] = today.split('-').map(Number)
  for (let m = month; ; m--) {
    const first = new Date(Date.UTC(year, m - 1, 1))
    if ((first.getUTCMonth() + 1) % 3) continue
    const week = market === 'hk' ? 1 : market === 'cn' ? 2 : 3
    first.setUTCDate(1 + (5 - first.getUTCDay() + 7) % 7 + 7 * (week - 1) + 3)
    let date = first.toISOString().slice(0, 10)
    while (!isTradingDay(market, date)) {
      first.setUTCDate(first.getUTCDate() + 1)
      date = first.toISOString().slice(0, 10)
    }
    if (date <= today) return date
  }
}

export function membershipAlert(name, saved, official, asOf, deadline) {
  if (!official) return asOf < deadline ? `${name} 请复核 ${deadline} 生效的名单，上次核对在 ${asOf}。` : null
  const have = new Set(saved), need = new Set(official)
  const add = official.filter(s => !have.has(s)), remove = saved.filter(s => !need.has(s))
  return add.length || remove.length ? `${name} 名单不同。缺少 ${add.join('、') || '无'}。多出 ${remove.join('、') || '无'}。` : null
}

export function publishedCodes(index) {
  return index.members.flatMap(row => [row.code, ...(row.alsoListed ?? [])])
}

async function main() {
  const now = new Date(), today = now.toISOString().slice(0, 10)
  const data = JSON.parse(readFileSync(new URL('../public/data/market-cycle-universes.json', import.meta.url))).universes
  const readLocal = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  const indexes = JSON.parse(readLocal('public/data/index-history.json')).indexes
  const copies = [
    ['纳指估值', publishedCodes(indexes.ndx), NDX_SNAPSHOT.symbols],
    ['标普估值', publishedCodes(indexes.spx), SPX_MEMBERS],
    ...['csi300', 'csi500'].map(id => [id + ' 估值', publishedCodes(indexes[id]).map(code => code.split('.')[0]), cn[id].rows.map(([code]) => code)]),
    ['纳指研究页', parseNdxCodes(readLocal('src/data/ndx100.ts')), NDX_SNAPSHOT.symbols],
    ['标普筛选器', JSON.parse(readLocal('public/data/sp500-members.json')).symbols, SPX_MEMBERS],
    ['沪深 300 宽度', data.csi300.codes, cn.csi300.rows.map(([code]) => code)],
    ['恒指热力图', Object.keys(HSI_INFO), data.hsi.codes],
  ]
  for (const [name, saved, reference] of copies) {
    const alert = membershipAlert(name, saved, reference)
    if (alert) { console.error(alert); process.exitCode = 1 }
  }
  const recent = (file, market) => {
    if (file.date < reviewDay(today, market)) throw new Error('官方文件仍为 ' + file.date)
    return file.codes
  }
  const checklist = [
    ['标普 500', 'us', SPX_MEMBERS, SPX_REVIEWED, async () => {
      const response = await fetch(SP500_CSV_URL, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return parseSp500Csv(await response.text())
    }],
    ['纳指 100', 'us', NDX_SNAPSHOT.symbols, NDX_SNAPSHOT.asOf, async () =>
      (await ndxMembers(latestReadySession('us', now))).map(r => r.symbol)],
    ...[['csi300', '000300'], ['csi500', '000905']].map(([id, code]) =>
      [id, 'cn', cn[id].rows.map(([s]) => s), cn.asOf, async () => recent(await fetchCsiUniverse(code, { today }), 'cn')]),
    ...['hsi', 'hstech'].map(id => [id, 'hk', data[id].codes, data[id].date, async () => recent(await fetchHkUniverse({ market: id, today }), 'hk')]),
  ]
  for (const [name, market, codes, asOf, read] of checklist) {
    let official
    try { official = await read() } catch (e) { console.warn(name, e.message) }
    const deadline = reviewDay(today, market)
    // 标普的整表来自公开代理，即便代理相符，仍须每季核对官方公告。
    const alert = membershipAlert(name, codes, official, asOf, deadline)
      ?? (codes === SPX_MEMBERS && membershipAlert(name, codes, null, asOf, deadline))
    if (alert) { console.error(alert); process.exitCode = 1 }
    await delay(1050)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
