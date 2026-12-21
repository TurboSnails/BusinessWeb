#!/usr/bin/env node
// L-004 四宽基 K 线导出：行情分片 4 个 + 条目 5 个（l004-all 四账户合计 + 每只 ETF 一个）。
// 对账不过就抛错、不写任何文件。用法（仓库根目录）：node scripts/strategy-kline/export-l004.mjs
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { ROOT, KLINE_DIR, writeKlineFile, sizeLine, source } from './lib/envelope.mjs'
import { reconcileLine } from './lib/reconcile.mjs'
import { buildL004, WINDOW_START } from './lib/l004.mjs'

const INPUT = 'docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz'
const LEGACY = 'docs/research/trend-offense-cn-2026-11-30/inputs-etf.json.gz'
const CORRECTED = 'docs/research/strategy-optimization-2026-12-16/corrected.json'
const REFERENCE = 'scripts/strategy-kline/fixtures/l004-reference.json'

export function loadInputs(root = ROOT) {
  const blob = fs.readFileSync(path.join(root, INPUT))
  const sha256 = crypto.createHash('sha256').update(blob).digest('hex')
  const reference = JSON.parse(fs.readFileSync(path.join(root, REFERENCE), 'utf8'))
  if (reference.inputSha256 !== sha256) throw new Error('fixtures/l004-reference.json 的输入摘要与 inputs-raw.json.gz 不符，先重跑 py/l004_reference.py')
  const corrected = JSON.parse(fs.readFileSync(path.join(root, CORRECTED), 'utf8'))
  const c = corrected.cases.find(x => x.group === 'etf' && !x.stress && x.start === WINDOW_START)
  const ann = x => x / 100
  return {
    raw: JSON.parse(zlib.gunzipSync(blob)),
    frozen: { sha256, file: INPUT },
    reference,
    ctx: {
      legacyRaw: JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(root, LEGACY)))),
      published: {
        timing: { cagr: ann(c.rows.timing.ann), mdd: ann(c.rows.timing.dd) },
        hold: { cagr: ann(c.rows.hold.ann), mdd: ann(c.rows.hold.dd) },
        start: c.start, end: c.end,
      },
    },
  }
}

export function run({ dir = KLINE_DIR } = {}) {
  const { raw, frozen, reference, ctx } = loadInputs()
  const out = buildL004(raw, frozen, reference, ctx)
  const sources = [
    source('l095-etf-raw', INPUT, null), source('l004-research', 'docs/research/strategy-optimization-2026-12-16', null),
    source('strategy-kline-export', 'scripts/strategy-kline/export-l004.mjs', null),
  ]
  const results = []
  // 先全部对账（buildL004 内已抛错），再统一写文件
  for (const s of out.bars) results.push(writeKlineFile(`bars/${s.seriesId}.json`, s, { dir, asOf: s.bars.at(-1)[0], sources }))
  for (const t of out.tracks) results.push(writeKlineFile(`${t.entryId}.json`, t, { dir, sources }))
  return { ...out, results }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = run()
  for (const t of r.tracks) console.log(reconcileLine(t.entryId, t.reconcile))
  console.log('收盘一致性闸：', JSON.stringify(r.gates))
  for (const x of r.results) console.log(sizeLine(x))
}
