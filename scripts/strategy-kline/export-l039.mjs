#!/usr/bin/env node
// L-039 比特币 K 线导出：行情分片 4 个（3 片历史 + 1 片前推）+ 条目 3 个（旧史、复现期、前推）。
// 对账不过就抛错、不写任何文件。
// 用法（仓库根目录）：
//   node scripts/strategy-kline/export-l039.mjs [--raw-dir <fetch-btc-raw.mjs 取回的目录>]
// 高低价：给 --raw-dir 时从 6 个原始响应核 SHA 后取；不给就复用已有分片里已验证的高低（开、收仍须与冻结行相同）；
// 两者都没有就退 close 形状（不伪造 OHLC）。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { ROOT, KLINE_DIR, writeKlineFile, sizeLine, source, readKlineFile } from './lib/envelope.mjs'
import { reconcileLine } from './lib/reconcile.mjs'
import { buildBtcBars, buildForward, forwardTrack, segmentTrack, LEGACY, REPLAY } from './lib/l039.mjs'
import { loadRawHL, mergeRows, parseBtcSources, sha256 } from './lib/btc-bars.mjs'
import { buildBarSeries, seriesIdOf } from './lib/ohlc.mjs'

const FROZEN_FILE = 'docs/research/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json'
const RESULTS = 'docs/research/crypto-trend-2026-11-27/results.json'
const FORWARD = 'public/data/crypto-forward/l039.jsonl'

const argValue = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null }

/** 已有分片里已验证的高低价（--raw-dir 缺省时复用） */
function existingHL(dir) {
  const hl = new Map()
  const folder = path.join(dir, 'bars')
  if (!fs.existsSync(folder)) return null
  for (const f of fs.readdirSync(folder).filter(x => x.startsWith('btcusd-bitstamp-none-') && !x.includes('forward'))) {
    const s = readKlineFile(`bars/${f}`, dir)
    if (s?.shape !== 'ohlc') return null
    for (const [d, o, h, l, c, v] of s.bars) hl.set(d, { o, h, l, c, v })
  }
  return hl.size ? hl : null
}

export function loadInputs(root = ROOT) {
  const frozenBlob = fs.readFileSync(path.join(root, FROZEN_FILE))
  const frozen = { file: FROZEN_FILE, sha: sha256(frozenBlob).slice(0, 12) }
  const frozenRows = JSON.parse(frozenBlob).rows
  const results = JSON.parse(fs.readFileSync(path.join(root, RESULTS), 'utf8'))
  const records = fs.readFileSync(path.join(root, FORWARD), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  return { frozen, frozenRows, results, records, forwardSha: sha256(fs.readFileSync(path.join(root, FORWARD))).slice(0, 12) }
}

export function runPython(root = ROOT) {
  const py = process.env.RESEARCH_PY ?? path.join(root, 'research-py/.venv/bin/python')
  const out = execFileSync(py, ['-I', path.join(root, 'scripts/strategy-kline/py/l039_ledger.py')], { maxBuffer: 256 * 1024 * 1024, cwd: root })
  return JSON.parse(out)
}

export function run({ dir = KLINE_DIR, rawDir = null } = {}) {
  const { frozen, frozenRows, results, records, forwardSha } = loadInputs()
  // 1) 行情：冻结行 + 高低价
  let hl = null, hlFrom = 'none'
  if (rawDir) {
    hl = loadRawHL(rawDir, parseBtcSources(fs.readFileSync(path.join(ROOT, 'data-raw/crypto-trend/SOURCES.md'), 'utf8')))
    hlFrom = `原始响应 ${rawDir}（6 个 SHA-256 已核）`
  } else if ((hl = existingHL(dir))) hlFrom = '已有分片里已验证的高低价'
  const rows = mergeRows(frozenRows, hl)
  const shards = buildBtcBars(rows, frozen, Boolean(hl))
  for (const s of shards) if (hl && s.problems.length) throw new Error(`${s.part}：OHLC 不合法 ${s.problems.length} 根（${s.problems[0].day} ${s.problems[0].why}），按规则应退 close，请核对来源`)
  const rowsByDay = new Map(rows.map(r => [r[0], r]))
  // 2) 原引擎导出
  const ledger = runPython()
  // 覆盖窗口的分片：按窗口取；只与窗口相交一个边界日、且另有分片完整覆盖该日的分片不列（legacy 不列 2018–2022，replay 不列 2011–2017）
  const idsFor = (from, to) => {
    const days = s => rows.filter(r => r[0] >= (s.from > from ? s.from : from) && r[0] <= ((s.to ?? '9999') < to ? (s.to ?? '9999') : to)).length
    const hit = shards.map(s => ({ s, n: days(s) })).filter(x => x.n > 0)
    return hit.filter(x => x.n > 1 || !hit.some(y => y !== x && y.n > 1)).map(x => x.s.series.seriesId)
  }
  const common = { rowsByDay, results }
  const legacy = segmentTrack({
    entryId: 'l039-legacy', seg: LEGACY, data: ledger.legacy, frozenResult: results.history.base, kind: 'research',
    label: `${LEGACY.from} 至 ${LEGACY.to}（旧史，原研究判定段；从 1 起算）`, shardIds: idsFor(LEGACY.from, LEGACY.to), ...common,
    extraNotes: { caveat: '旧史发生在交易所早期（2012 年手续费与滑点更高），原研究以这段为判定依据。', notes: ['旧史 2012-03-05 起，是因为 200 日均线要从 2011-08-18 起算满 200 个有效收盘。'] },
  })
  const replay = segmentTrack({
    entryId: 'l039-replay', seg: REPLAY, data: ledger.replay, frozenResult: results.replay.BTC, kind: 'research',
    label: `${REPLAY.from} 至 ${REPLAY.to}（复现期，只作复现，不是新的验证；从 1 起算）`, shardIds: idsFor(REPLAY.from, REPLAY.to), ...common,
    extraNotes: { caveat: '这一段只作复现：原研究在旧史判定为不通过后看过 2018 年之后的数据，不能当作样本外证据。', notes: ['复现期从 2018-01-01 起独立起算（与旧史末日同一天，但不接续净值）。'] },
  })
  const bars = shards.map(s => s.series)
  // 3) 前推
  const fwd = buildForward(records, rowsByDay)
  const fwdId = seriesIdOf({ code: 'btcusd', venue: 'bitstamp', adjust: 'none', part: 'forward-l039', sha: forwardSha })
  const fwdSeries = buildBarSeries({
    seriesId: fwdId, code: 'BTCUSD', name: '比特币 BTC/USD（Bitstamp，前推记录行情）', currency: 'USD', adjust: 'none', freq: 'D',
    rows: fwd.fwdSeriesRows.map(c => [c.date, c.open, NaN, NaN, c.close, c.volume]), forceClose: true, dp: 2,
    source: `public/data/crypto-forward/l039.jsonl 每条记录自带的 Bitstamp 日 K（开、收、量）与预热 K 线；没有冻结的高低价，按 close 折线处理。截至记录日 ${records.at(-1).date}，需随前推追加重跑导出。`,
    frozen: { file: FORWARD, sha: forwardSha },
  }).series
  bars.push(fwdSeries)
  const forward = forwardTrack({ fwd, shardId: fwdId })
  const tracks = [legacy, replay, forward].map(({ _bars, ...t }) => t)
  // 4) 写文件
  const sources = [
    source('bitstamp-btcusd', 'https://www.bitstamp.net/api/v2/ohlc/btcusd/', null),
    source('l039-research', 'docs/research/crypto-trend-2026-11-27', null),
    source('strategy-kline-export', 'scripts/strategy-kline/export-l039.mjs', null),
  ]
  const written = []
  for (const s of bars) written.push(writeKlineFile(`bars/${s.seriesId}.json`, s, { dir, asOf: s.bars.at(-1)[0], sources }))
  for (const t of tracks) written.push(writeKlineFile(`${t.entryId}.json`, t, { dir, sources }))
  return { tracks, bars, written, hlFrom }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = run({ rawDir: argValue('--raw-dir') })
  console.log(`高低价来源：${r.hlFrom}`)
  for (const t of r.tracks) console.log(reconcileLine(t.entryId, t.reconcile))
  for (const t of r.tracks) for (const c of t.reconcile.checks) console.log(`  [${t.entryId}] ${c.ok ? 'ok ' : 'BAD'} ${c.name} — ${c.detail ?? ''}`)
  for (const x of r.written) console.log(sizeLine(x))
}
