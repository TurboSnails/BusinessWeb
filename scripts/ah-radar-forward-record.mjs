#!/usr/bin/env node
// L-125 A 股 / 港股雷达前推记录：每月末冻结牛熊周期面板对沪深 300、恒生指数、恒生科技的多维投票与状态，
// 写入 public/data/ah-radar-forward/l125.json。口径与判定见 docs/research/ah-radar-2026-12-02/SPEC.md。
//
// 计算用冻结副本 scripts/lib/ah-radar-frozen/（不是现行面板）：输入是面板自动采集的同一组已提交文件
// （market-cycle.json / market-cycle-auto.json / market-cycle-breadth.json / macro-cn.json / macro-us.json），
// 与 scripts/market-cycle-report.mjs 的 buildReport 同样调用 evaluate()。
//
// 退出码：0 正常（含「还在等月末数据」）；1 读写或计算出错，或本次新记了 missing（工作流失败，由巡检告警）；
//         2 已冻结的行 / missing 被改写，或首个冻结行之后冻结副本被改动。
// 用法：node scripts/ah-radar-forward-record.mjs                     正常记录（没有待冻结月份时不读面板输入）
//       node scripts/ah-radar-forward-record.mjs --sync-frozen-engine 首个冻结行之前，把现行面板引擎复制成冻结副本
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { META_KEYS } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import {
  FROZEN_FILES, MARKETS, addMonth, beijingDate, buildRecord, engineHash, frozenViolations, readEngineTexts, SINCE, EXTENDED_SIGNAL_THROUGH,
} from './lib/ah-radar-forward.mjs'

const root = rel => new URL(`../${rel}`, import.meta.url)
const OUT = fileURLToPath(root('public/data/ah-radar-forward/l125.json'))
const FROZEN_DIR = root('scripts/lib/ah-radar-frozen/')
const LIVE_DIR = root('src/features/market-cycle/')
const DATA = root('public/data/')

const readJson = url => JSON.parse(readFileSync(url, 'utf8'))
const previous = existsSync(OUT) ? readJson(OUT) : null

function liveRule() {
  try {
    const texts = readEngineTexts(LIVE_DIR)
    const version = texts['engine.ts'].match(/export const RULE_VERSION = '([^']+)'/)?.[1] ?? null
    return { version, hash: engineHash(texts) }
  } catch (error) {
    console.warn(`L-125：读不到现行面板引擎（${error.message}），只记冻结副本`)
    return null
  }
}

if (process.argv.includes('--sync-frozen-engine')) {
  if (previous?.rows?.length) {
    console.error(`L-125 已有 ${previous.rows.length} 个冻结行（首行 ${previous.rows[0].month}），冻结副本不能再改`)
    process.exit(2)
  }
  for (const name of FROZEN_FILES) copyFileSync(new URL(name, LIVE_DIR), new URL(name, FROZEN_DIR))
  const live = liveRule()
  console.log(`L-125 冻结副本已同步为现行面板 ${live?.version}（${live?.hash}）；请把 scripts/lib/ah-radar-frozen/ 与 SPEC §2 附记一起提交`)
  process.exit(0)
}

// 与 scripts/market-cycle-report.mjs 的输入校验相同（复制在这里，免得现行面板改动牵连本记录）
function parsers(engine) {
  const { safeUrl, validDate } = engine
  return {
    macro(body) {
      if (!body || typeof body.series !== 'object' || !body.series || Array.isArray(body.series)) throw new Error('Missing macro series')
      for (const s of Object.values(body.series)) {
        if (!s || typeof s.latest?.date !== 'string' || !validDate(s.latest.date) || !Number.isFinite(s.latest?.value) || !Array.isArray(s.history)
          || s.history.some(p => !Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || !validDate(p[0]) || !Number.isFinite(p[1]))) throw new Error('Invalid macro series')
      }
      return body
    },
    price(body) {
      if (body?.schemaVersion !== 1 || !body.markets || typeof body.markets !== 'object' || !Array.isArray(body.warnings)) throw new Error('Invalid price snapshot')
      for (const market of MARKETS) {
        const price = body.markets[market]
        if (price && (!Array.isArray(price.week) || !Array.isArray(price.month) || !safeUrl(price.source) || !Number.isFinite(Date.parse(price.fetchedAt))
          || [...price.week, ...price.month].some(b => !b || typeof b.date !== 'string' || !validDate(b.date) || !Number.isFinite(b.close) || b.close <= 0 || !Number.isFinite(b.volume) || b.volume < 0))) throw new Error('Invalid market price')
      }
      return body
    },
  }
}

function hasPending(prev, today) {
  const have = new Set([...(prev?.rows ?? []), ...(prev?.missing ?? [])].map(r => `${r.month}/${r.market}`))
  for (let m = SINCE; m < today.slice(0, 7) && m <= EXTENDED_SIGNAL_THROUGH; m = addMonth(m, 1)) {
    if (MARKETS.some(market => !have.has(`${m}/${market}`))) return true
  }
  return false
}

async function main() {
  const now = new Date()
  const decidedAt = now.toISOString()
  const today = beijingDate(decidedAt)

  const engine = await import(new URL('engine.ts', FROZEN_DIR))
  const automation = await import(new URL('automation.ts', FROZEN_DIR))
  const rule = { version: engine.RULE_VERSION, hash: engineHash(readEngineTexts(FROZEN_DIR)), states: engine.STATE_RULES.map(s => s.state) }
  const live = liveRule()

  if (!previous?.rows?.length && live?.hash && live.hash !== rule.hash) {
    // 首个冻结行之前冻结副本必须跟上现行面板；不一致时月末不会冻结（到期记 missing），这里每天提醒
    console.warn(`::warning::L-125 冻结副本（${rule.version}）与现行面板引擎（${live.version}）不一致：首个月末 ${SINCE} 冻结前运行 node scripts/ah-radar-forward-record.mjs --sync-frozen-engine 并提交`)
  }
  const pinned = previous?.rows?.[0]?.rule?.hash
  if (pinned && pinned !== rule.hash) {
    console.error(`L-125 冻结副本在首个冻结行（${previous.rows[0].month}）之后被改动：${pinned} → ${rule.hash}，停止`)
    process.exit(2)
  }

  let evaluations = null
  let evaluationError = null
  const inputs = {}
  if (hasPending(previous, today)) {
    const parse = parsers(engine)
    const load = (file, fn) => {
      try {
        const body = fn(readJson(new URL(file, DATA)))
        inputs[file] = typeof body?.generatedAt === 'string' ? body.generatedAt : 'unknown'
        return body
      } catch (error) {
        inputs[file] = null
        console.warn(`L-125：${file} 不可用（${error.message}），按缺失处理`)
        return null
      }
    }
    try {
      const price = load('market-cycle.json', parse.price)
      const auto = load('market-cycle-auto.json', automation.parseAutomaticSnapshot)
      const breadth = load('market-cycle-breadth.json', automation.parseBreadthSnapshot)
      const cn = load('macro-cn.json', parse.macro)
      const us = load('macro-us.json', parse.macro)
      evaluations = {}
      for (const market of MARKETS) {
        const p = price?.markets?.[market]
        const base = engine.evaluate(market, p, {}, cn, us, today)
        const automatic = automation.automaticRows(market, auto, breadth, today, base.newHigh)
        const result = engine.evaluate(market, p, {}, cn, us, today, automatic)
        evaluations[market] = { rows: result.rows, summary: result.summary }
      }
    } catch (error) {
      evaluationError = error.message || String(error)
    }
  }

  const { record, frozenNow, newlyMissing, blocked } = buildRecord({
    previous, today, decidedAt, evaluations, evaluationError, rule, live, inputs, generatedAt: decidedAt,
  })
  const broken = frozenViolations(previous, record)
  if (broken.length) {
    console.error(`L-125 已冻结内容被改写：${broken.join('、')}，停止`)
    process.exit(2)
  }

  // 载荷除生成时间外没变就不写（writeDatasetFile 同样会跳过；这里省掉外壳计算）
  const strip = body => JSON.stringify(Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => !META_KEYS.includes(k))))
  if (!previous || strip(previous) !== strip(record)) writeDatasetFile(OUT, record)

  for (const r of frozenNow) console.log(`L-125 冻结 ${r.month} ${r.market}：${r.state}（有效 ${r.valid}，风险 ${r.risk} / 偏多 ${r.positive} / 底部 ${r.bottom}，技术 ${r.technical}，窗口起点 ${r.outcomeFrom}）`)
  for (const b of blocked) console.log(`L-125 等待 ${b.month} ${b.market}：${b.reasons.join('；')}（未过截止日，正常退出）`)
  if (!frozenNow.length && !blocked.length && !newlyMissing.length) {
    console.log(`L-125：无待冻结月份（已冻结 ${record.rows.length} 行，missing ${record.missing.length}；首个月末 ${SINCE}）`)
  }
  if (newlyMissing.length) {
    console.error(`L-125 过截止日仍未冻结，已记 missing（不补记）：${newlyMissing.map(m => `${m.month} ${m.market}（${m.reasons.join('；')}）`).join('、')}`)
    process.exit(1)
  }
}

await main().catch(error => {
  console.error(error.stack || error.message || error)
  process.exit(1)
})
