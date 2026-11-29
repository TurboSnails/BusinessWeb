import fs from 'node:fs'
import path from 'node:path'
import { ratioTiming, timingGold } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const read = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'))
const raw = (code) => read(`data-raw/erp-timing-cn/raw/asset_${code}.json`).rows
const dates = raw('000300').map(x => x.date)
const bars = (code) => {
  const values = new Map(raw(code).map(x => [x.date, x.close]))
  return dates.filter(date => values.has(date)).map(date => ({ date, open: values.get(date), high: values.get(date), low: values.get(date), close: values.get(date) }))
}
const price = bars('000300')
const total = bars('H00300')
const clean = read('docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json').series['000922']
const middle = read('docs/research/etf-volume-2026-11-25/inputs.json').timing['000922'].rows
const tail = read('docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json').tail.series['000922']
const fake = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01'])
const dividendRows = [...clean,
  ...middle.filter(([date]) => date > '2010-12-31' && date <= '2026-11-25' && !fake.has(date)),
  ...tail.filter(([date]) => date > '2026-11-25')]
const dividendMap = new Map(dividendRows)
const dividend = dates.map(date => ({ date, open: dividendMap.get(date), high: dividendMap.get(date), low: dividendMap.get(date), close: dividendMap.get(date) }))
const bullMap = ratioTiming(price, dividend)
const timing = timingGold(total, bullMap, { fill: 'close' })
const macd = timingGold(total, new Map(dates.map(date => [date, true])), { fill: 'close' })
const rows = fs.readFileSync(path.join(HERE, 'daily.csv'), 'utf8').trim().split('\n')
const columns = rows[0].split(',')
const records = rows.slice(1).map(line => Object.fromEntries(line.split(',').map((value, i) => [columns[i], value])))
const start = dates.indexOf(records[0].date)
const mismatch = { bull: 0, timingPosition: 0, macdPosition: 0, cycleNormalNotHeld: 0 }
let maxNavRelativeDiff = 0
let maxTimingReturnDiff = 0
for (let j = 0; j < records.length; j++) {
  const row = records[j]
  const i = start + j
  if (Number(row.bull) !== Number(bullMap.get(row.date) ?? true)) mismatch.bull++
  if (Number(row.timingPosition) !== timing.pos[i]) mismatch.timingPosition++
  if (Number(row.macdPosition) !== macd.pos[i]) mismatch.macdPosition++
  if (row.highRegime === '0' && row.cyclePosition !== '1') mismatch.cycleNormalNotHeld++
  const position = Number(row.cyclePosition)
  const previousPosition = j ? Number(records[j - 1].cyclePosition) : 0
  const assetReturn = j ? Number(row.tr300) / Number(records[j - 1].tr300) - 0.002 / 252 : 1
  const cashReturn = j ? 1 + 0.015 / 252 : 1
  const previousNav = j ? Number(records[j - 1].cycleNav) : 1
  const expected = previousNav * (previousPosition ? assetReturn : cashReturn) * (position === previousPosition ? 1 : 0.999)
  maxNavRelativeDiff = Math.max(maxNavRelativeDiff, Math.abs(Number(row.cycleNav) / expected - 1))
  if (j) {
    const currentReturn = Number(row.timingNav) / Number(records[j - 1].timingNav)
    const previousTiming = Number(records[j - 1].timingPosition)
    const currentTiming = Number(row.timingPosition)
    const expectedReturn = (previousTiming ? assetReturn : cashReturn) * (currentTiming === previousTiming ? 1 : 0.999)
    maxTimingReturnDiff = Math.max(maxTimingReturnDiff, Math.abs(currentReturn / expectedReturn - 1))
  }
}
const longLines = fs.readFileSync(path.join(HERE, 'daily-long.csv'), 'utf8').trim().split('\n')
const longColumns = longLines[0].split(',')
const longRecords = longLines.slice(1).map(line => Object.fromEntries(line.split(',').map((value, i) => [longColumns[i], value])))
const longStart = dates.indexOf(longRecords[0].date)
const originalByDate = new Map(records.map(row => [row.date, row.cyclePosition]))
const longMismatch = { bull: 0, timingPosition: 0, macdPosition: 0, cycleNormalNotHeld: 0, originalPositionAfter2011: 0 }
let longMaxNavRelativeDiff = 0
for (let j = 0; j < longRecords.length; j++) {
  const row = longRecords[j]
  const i = longStart + j
  if (Number(row.bull) !== Number(bullMap.get(row.date) ?? true)) longMismatch.bull++
  if (Number(row.timingPosition) !== timing.pos[i]) longMismatch.timingPosition++
  if (Number(row.macdPosition) !== macd.pos[i]) longMismatch.macdPosition++
  if (row.highRegime === '0' && row.cyclePosition !== '1') longMismatch.cycleNormalNotHeld++
  if (originalByDate.has(row.date) && originalByDate.get(row.date) !== row.cyclePosition) longMismatch.originalPositionAfter2011++
  const position = Number(row.cyclePosition)
  const previousPosition = j ? Number(longRecords[j - 1].cyclePosition) : 0
  const assetReturn = j ? Number(row.tr300) / Number(longRecords[j - 1].tr300) - 0.002 / 252 : 1
  const cashReturn = j ? 1 + 0.015 / 252 : 1
  const previousNav = j ? Number(longRecords[j - 1].cycleNav) : 1
  const expected = previousNav * (previousPosition ? assetReturn : cashReturn) * (position === previousPosition ? 1 : 0.999)
  longMaxNavRelativeDiff = Math.max(longMaxNavRelativeDiff, Math.abs(Number(row.cycleNav) / expected - 1))
}
const result = {
  checkedDays: records.length,
  mismatch,
  maxNavRelativeDiff,
  maxTimingReturnDiff,
  long: { checkedDays: longRecords.length, mismatch: longMismatch, maxNavRelativeDiff: longMaxNavRelativeDiff },
  ok: Object.values(mismatch).every(x => x === 0) && maxNavRelativeDiff < 1e-9 && maxTimingReturnDiff < 1e-9
    && Object.values(longMismatch).every(x => x === 0) && longMaxNavRelativeDiff < 1e-9,
}
fs.writeFileSync(path.join(HERE, 'crosscheck.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))
if (!result.ok) process.exitCode = 1
