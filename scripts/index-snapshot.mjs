#!/usr/bin/env node
// 生成 public/data/index-history.json（取数逻辑见 server/indexes.mjs）。
//   npm run index:update                        更新全部指数价格，保留已录入的 Forward PE
//   node scripts/index-snapshot.mjs siblis          只更新恒指和上证的外部预测市盈率
//   npm run index:ref-import -- hsi 文件.csv "来源说明" [trailing]   导入长历史 PE（表头 date,value）
//   npm run index:fpe-import -- 文件.csv        批量补录（表头 month,<指数>…；有成分股名单的 ndx/sox/spx/A 股宽基由成分股自动汇总，不接受手动值）
//   npm run index:fpe -- ndx 27.1 [2026-09]     录入某月 Forward PE（日期缺省为当月）
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { buildIndexSnapshot, refreshSiblisRefs, setFpe, setRef } from '../server/indexes.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { assertIndexSnapshot, keepRegressedMonthly, keepRewrittenRefOwn } from './lib/index-snapshot-validation.mjs'
import { relabelShiftedMonthly } from './fix-index-monthly-labels.mjs'

const FILE = fileURLToPath(new URL('../public/data/index-history.json', import.meta.url))
// 上一版若还带着旧版按 UTC 标的东八区雅虎月线日期（恒指、上证标成上月月末），先改成当月 1 日再比对与合并，
// 否则新拉的正确日期会被当成「改写历史」而整条沿用旧月线。
const read = async () => { try { return relabelShiftedMonthly(JSON.parse(await readFile(FILE, 'utf8'))).snapshot } catch { return null } }
// 统一外壳：手动录入时载荷是上一版带外壳的文件，生成时间按本次算；除生成时间外内容没变就不动文件。
// 本次有数据源失败（warnings）时外壳记 partial。
const save = async (s, previous = null, manual = false, warnings = []) => {
  assertIndexSnapshot(s, previous, undefined, { allowHistoryRewrite: manual })
  // warnings 写入载荷 → indexHistorySpec.derive 标 partial；巡检 checkIndexHistory 立刻告警（含 keepRewrittenRefOwn）
  if (warnings.length) s.warnings = [...warnings]
  else delete s.warnings
  writeDatasetFile(FILE, s, { generatedAt: new Date().toISOString() })
}

async function main() {
  const [cmd, key, value, date] = process.argv.slice(2)
  const previous = await read()
  if (cmd === 'siblis') {
    if (!previous) throw new Error('缺少指数快照')
    const snapshot = structuredClone(previous)
    const warnings = []
    await refreshSiblisRefs(snapshot.indexes, previous, warnings)
    if (warnings.length) throw new Error(warnings.join('；'))
    await save(snapshot, previous, false, previous.warnings)
    return
  }
  if (cmd === 'ref-import') {
    if (!previous) throw new Error('还没有 index-history.json，请先运行 npm run index:update')
    if (!value) throw new Error('用法：npm run index:ref-import -- <指数代号> <文件.csv> "<来源说明>" [trailing]')
    const [head, ...lines] = (await readFile(value, 'utf8')).trim().split(/\r?\n/).map(l => l.split(',').map(c => c.trim()))
    if (head[0] !== 'date' || head[1] !== 'value') throw new Error('CSV 表头应为 date,value')
    setRef(previous, key, lines, date ?? '手动导入', process.argv[6])
    await save(previous, previous, true)
    console.log(`已导入 ${key}：${previous.indexes[key].ref.points.length} 个点，${previous.indexes[key].ref.points[0][0]} 至 ${previous.indexes[key].ref.points.at(-1)[0]}`)
    return
  }
  if (cmd === 'fpe-import') {
    if (!previous) throw new Error('还没有 index-history.json，请先运行 npm run index:update')
    const [head, ...lines] = (await readFile(key, 'utf8')).trim().split(/\r?\n/).map(l => l.split(',').map(c => c.trim()))
    if (head[0] !== 'month') throw new Error('CSV 表头应为 month,ndx,sox,…')
    let n = 0
    for (const row of lines) for (let i = 1; i < head.length; i++) if (row[i]) { setFpe(previous, head[i], Number(row[i]), row[0]); n++ }
    await save(previous, previous, true)
    console.log(`已导入 ${n} 个点`)
    return
  }
  if (cmd === 'fpe') {
    if (!previous) throw new Error('还没有 index-history.json，请先运行 npm run index:update')
    await save(setFpe(previous, key, Number(value), date ?? new Date().toISOString().slice(0, 10)), previous, true)
    console.log(`已录入 ${key} Forward PE ${value}（${(date ?? new Date().toISOString()).slice(0, 7)}）`)
    return
  }
  const { snapshot, warnings } = await buildIndexSnapshot(previous)
  if (!Object.keys(snapshot.indexes).length) throw new Error('所有数据源都失败，未写入')
  warnings.push(...keepRegressedMonthly(snapshot, previous))
  warnings.push(...keepRewrittenRefOwn(snapshot, previous))
  await save(snapshot, previous, false, warnings)
  for (const w of warnings) console.warn(`⚠ ${w}`)
  for (const [k, v] of Object.entries(snapshot.indexes)) console.log(`${k.padEnd(7)} ${String(v.latest.value).padStart(10)} ${v.latest.date}  月线 ${v.monthly.length} 点  PE ${v.fpe.length} 点`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exitCode = 1 })
