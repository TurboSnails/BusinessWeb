#!/usr/bin/env node
// 一次性修正 public/data/index-history.json 里东八区雅虎月线的日期标签（可重复运行，已修正的不再动）。
//   node scripts/fix-index-monthly-labels.mjs           修正并写回
//   node scripts/fix-index-monthly-labels.mjs --check   只列出需要修正的序列，不写文件
//
// 背景：server/indexes.mjs 的 parseMonthly 曾用 toISOString() 取 UTC 日期。雅虎月线时间戳是交易所当地当月 1 日 00:00，
// 恒指（^HSI）、上证（000001.SS）在东八区，换成 UTC 是上月最后一天 16:00，于是每根月线都标成了上个月的月末
// （11 月 K 线标成 2026-10-31）。美股在 UTC 以西不受影响；腾讯来源的 A 股指数用交易所自己的日期，也不受影响。
// 修正方法：把这类序列的月末标签挪到次日（= 本月 1 日），与美股雅虎月线同一口径。
// index-snapshot.mjs 读上一版文件时也会先过一遍 relabelShiftedMonthly，旧文件不会把错位日期带进新快照。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const FILE = fileURLToPath(new URL('../public/data/index-history.json', import.meta.url))

const shift = (d, days) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + days); return t.toISOString().slice(0, 10) }
export const isMonthEnd = d => shift(d, 1).endsWith('-01')

/** 旧版按 UTC 标日期的东八区雅虎月线：雅虎来源，且除末尾一点外全部落在月末（正确的雅虎月线都标在 1 日） */
export function isShiftedYahooMonthly(ix) {
  if (!/Yahoo/i.test(ix?.priceSource ?? '') || !Array.isArray(ix?.monthly) || ix.monthly.length < 2) return false
  return ix.monthly.slice(0, -1).every(([d]) => isMonthEnd(d))
}

/**
 * 月末标签挪到次日。末尾一点若与日线同日同值，说明它是当日最新价、日期本来就对，保留原日期。
 * 只改标签不改数值；结果按日期升序、日期唯一。
 */
export function relabelMonthly(monthly, daily = []) {
  const real = new Map(daily ?? [])
  const out = new Map()
  monthly.forEach(([d, v], i) => {
    const keep = !isMonthEnd(d) || (i === monthly.length - 1 && real.get(d) === v)
    out.set(keep ? d : shift(d, 1), v)
  })
  return [...out].sort((a, b) => a[0].localeCompare(b[0]))
}

/** 返回修正后的快照副本（输入不变）与改动清单；没有需要修正的序列时原样返回 */
export function relabelShiftedMonthly(snapshot) {
  const changes = []
  if (!snapshot?.indexes) return { snapshot, changes }
  const indexes = { ...snapshot.indexes }
  for (const [key, ix] of Object.entries(indexes)) {
    if (!isShiftedYahooMonthly(ix)) continue
    const monthly = relabelMonthly(ix.monthly, ix.daily)
    indexes[key] = { ...ix, monthly }
    changes.push({ key, points: monthly.length, first: [ix.monthly[0], monthly[0]], last: [ix.monthly.at(-1), monthly.at(-1)] })
  }
  return changes.length ? { snapshot: { ...snapshot, indexes }, changes } : { snapshot, changes }
}

/** 核对：修正后每个月线点（当月未收盘的末点除外）应等于日线里该月最后一个交易日的收盘 */
export function verifyAgainstDaily(ix) {
  const lastOfMonth = new Map()
  for (const [d, v] of ix.daily ?? []) lastOfMonth.set(d.slice(0, 7), [d, v])
  const firstDaily = ix.daily?.[0]?.[0]
  const rows = ix.monthly.slice(0, -1).filter(([d]) => firstDaily && d.slice(0, 7) > firstDaily.slice(0, 7) && lastOfMonth.has(d.slice(0, 7)))
  const mismatched = rows.filter(([d, v]) => Math.abs(lastOfMonth.get(d.slice(0, 7))[1] - v) > 0.011)
  return { checked: rows.length, mismatched }
}

async function main() {
  const check = process.argv.includes('--check')
  const data = JSON.parse(await readFile(FILE, 'utf8'))
  const { snapshot, changes } = relabelShiftedMonthly(data)
  if (!changes.length) { console.log('没有需要修正的月线'); return }
  for (const c of changes) {
    const v = verifyAgainstDaily(snapshot.indexes[c.key])
    console.log(`${c.key}：${c.points} 点；首 ${c.first[0][0]} → ${c.first[1][0]}，末 ${c.last[0][0]} → ${c.last[1][0]}（${c.last[1][1]}）；日线核对 ${v.checked} 个月，不符 ${v.mismatched.length}`)
    if (v.mismatched.length) throw new Error(`${c.key} 修正后与日线不符：${v.mismatched.slice(0, 3).map(p => p.join('=')).join('、')}`)
  }
  if (check) return
  // 只是更正日期标签，不是新观测：保留原生成时间
  writeDatasetFile(FILE, snapshot, { generatedAt: data.generatedAt })
  console.log('已写回 public/data/index-history.json')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1 })
