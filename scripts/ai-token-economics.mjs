#!/usr/bin/env node
// 更新 AI 降价与利润页的数据（src/features/ai-token-economics/*.json）。
// 用法：npm run ai-token:update    （GitHub Action 每周一、四自动运行；页面上也可手动刷新 Ramp 预览）
//
// 四个来源互不影响：某个来源抓取或解析失败，只跳过它、保留它的旧文件，其余照常写入；
// 只要有来源失败就以非零状态退出，让 Action 在提交成功部分之后报红，而不是静默。
// - Ramp AI Index：Tokenomics 快照（按 weekEnding 追加）+ 月度采用率等序列（整段换成最新一版，Ramp 会修订旧月份）
// - OpenRouter：周度 Token 总量与开发商份额（新周追加、同周覆盖，接口窗口滚动后旧周保留）
// - Epoch AI：固定能力下的最低推理价格 CSV
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { EPOCH_CSV_URL, RAMP_URL, fetchOpenRouterWeekly, fetchText, mergeByDate, parseEpochLowestPrice, parseRampMonthly } from '../server/ai-token-sources.mjs'
import { mergeSnapshot, parseRampAiIndex } from '../server/ramp-ai-index.mjs'
import { openRouterFile } from './ai-token-backfill.mjs'

const file = name => fileURLToPath(new URL(`../src/features/ai-token-economics/${name}`, import.meta.url))
export const DATA_FILE = file('snapshots.json')
export const MONTHLY_FILE = file('ramp-monthly.json')
export const OPENROUTER_FILE = file('openrouter-weekly.json')
export const EPOCH_FILE = file('price-trends.json')

const readJson = async (path, fallback) => { try { return JSON.parse(await readFile(path, 'utf8')) } catch { return fallback } }
const today = () => new Date().toISOString().slice(0, 10)

/** 只有数据变了才写文件：retrievedAt 每次都变，不算变化，免得每次运行都产生提交和部署 */
export async function writeIfChanged(path, next) {
  const strip = v => JSON.stringify({ ...v, meta: v?.meta ? { ...v.meta, retrievedAt: null } : v?.meta })
  const old = await readJson(path, null)
  if (old && strip(old) === strip(next)) return false
  await writeFile(path, JSON.stringify(next) + '\n')
  return true
}

const CORE = ['weekEnding', 'comparedWeekEnding', 'tokenUsage', 'tokenSpend', 'price', 'spendShare', 'volumeShare']
const sameNumbers = (a, b) => CORE.every(k => JSON.stringify(a[k]) === JSON.stringify(b[k]))

/** 同一周数字没变：保留旧记录（含存档出处）；Ramp 修订了数字：换成新数并记下修订日期 */
export function mergeLiveSnapshot(history, snapshot, revisedAt = today()) {
  const old = history.find(s => s.weekEnding === snapshot.weekEnding)
  if (old && sameNumbers(old, snapshot)) return history
  return mergeSnapshot(history, old ? { ...snapshot, revisedAt } : snapshot)
}

export async function updateSnapshots(fetchSnapshot) {
  const history = (await readJson(DATA_FILE, { snapshots: [] })).snapshots
  const snapshot = await fetchSnapshot()
  const next = mergeLiveSnapshot(history, snapshot)
  await writeFile(DATA_FILE, JSON.stringify({ snapshots: next }, null, 2) + '\n')
  return { snapshot, count: next.length, added: next.length > history.length }
}

export function monthlyFile(parsed, retrievedAt) {
  return {
    meta: {
      title: 'Ramp AI Index 月度序列：企业 AI 采用率、AI 占企业支出、人均 AI 支出',
      source: 'Ramp AI Index 页面内嵌的图表数据',
      sourceUrl: RAMP_URL,
      retrievedAt,
      frequency: 'monthly',
      units: {
        adoption: '% ，当月在 Ramp 上为 AI 产品付费的企业占比',
        vendors: '% ，当月为该供应商付费的企业占比',
        aiShareOfSpend: '% ，AI 支出占企业非薪酬支出',
        spendPerEmployee: '美元 / 员工 / 月，付费企业的中位数；top10Median、top1Median 为 AI 支出最高 10% / 1% 企业的中位数',
      },
      coverage: [parsed.months[0], parsed.months.at(-1)],
      notes: [
        '样本是 Ramp 上 8.5 万多家美国企业的公司卡与账单支付交易，不是美国企业的随机样本。',
        'Ramp 每月会修订旧月份；本文件整段换成最新一版，不保留旧版本。',
      ],
    },
    ...parsed,
  }
}

export async function updateMonthly(html) {
  const parsed = parseRampMonthly(html)
  const old = await readJson(MONTHLY_FILE, null)
  if (old?.months?.length && (parsed.months.length < old.months.length || parsed.months.at(-1) < old.months.at(-1))) {
    throw new Error(`Ramp 月度序列变短（${parsed.months.length} < ${old.months.length}），保留旧文件`)
  }
  await writeIfChanged(MONTHLY_FILE, monthlyFile(parsed, today()))
  return parsed
}

export async function updateOpenRouter(fetchWeekly = fetchOpenRouterWeekly) {
  const old = await readJson(OPENROUTER_FILE, { totals: [], authors: [] })
  const live = await fetchWeekly()
  // 数字没变的周沿用旧记录（含旧 vintage），否则每次运行都会因 vintage 日期变化而产生提交
  const keepSame = (prev, next, same) => { const map = new Map(prev.map(r => [r.week, r])); return next.map(r => (map.has(r.week) && same(map.get(r.week), r) ? map.get(r.week) : r)) }
  const totals = mergeByDate(old.totals, keepSame(old.totals, live.totals, (a, b) => a.tokens === b.tokens && a.organic === b.organic))
  const authors = mergeByDate(old.authors, keepSame(old.authors, live.authors, (a, b) => JSON.stringify(a.tokens) === JSON.stringify(b.tokens)))
  await writeIfChanged(OPENROUTER_FILE, openRouterFile(totals, authors, live.fetchedAt))
  return { weeks: totals.length, last: totals.at(-1)?.week }
}

export function epochFile(groups, retrievedAt) {
  return {
    meta: {
      title: '达到固定能力所需的最低推理价格（Epoch AI）',
      source: 'Epoch AI，“LLM inference prices have fallen rapidly but unequally across tasks”（Cottier 等，2025），CC BY 4.0',
      sourceUrl: 'https://epoch.ai/data-insights/llm-inference-price-trends',
      csv: EPOCH_CSV_URL,
      retrievedAt,
      frequency: 'irregular',
      units: { price: '美元 / 百万 Token，输入与输出按 3:1 加权；有官方 API 用官方价，否则取各家托管价中位数' },
      notes: ['每个点是当时「在该基准上达到门槛分数的最便宜模型」，按发布日期排列；两点之间价格保持不变。', 'Epoch 的数据只到 2025 年 2 月。'],
    },
    groups,
  }
}

export async function updateEpoch() {
  const groups = parseEpochLowestPrice(await fetchText(EPOCH_CSV_URL))
  await writeIfChanged(EPOCH_FILE, epochFile(groups, today()))
  return groups
}

async function main() {
  const failures = []
  const step = async (name, fn) => {
    try { console.log(`${name}：${await fn()}`) } catch (e) { failures.push(name); console.error(`${name} 失败（保留旧数据）：${e.message}`) }
  }
  let rampHtml = null
  await step('Ramp 页面', async () => { rampHtml = await fetchText(RAMP_URL); return `${rampHtml.length} 字节` })
  if (rampHtml) {
    await step('Ramp Tokenomics', async () => {
      const { snapshot, count, added } = await updateSnapshots(async () => parseRampAiIndex(rampHtml))
      return `${added ? '新增' : '更新'} ${snapshot.weekEnding} 一期，共 ${count} 期；用量 ${(snapshot.tokenUsage * 100).toFixed(1)}%，支出 ${(snapshot.tokenSpend * 100).toFixed(1)}%`
    })
    await step('Ramp 月度序列', async () => { const m = await updateMonthly(rampHtml); return `${m.months[0]} 至 ${m.months.at(-1)}，${m.months.length} 个月` })
  }
  await step('OpenRouter 周度', async () => { const r = await updateOpenRouter(); return `共 ${r.weeks} 周，最新 ${r.last} 当周` })
  await step('Epoch 价格', async () => `${(await updateEpoch()).length} 组`)
  if (failures.length) { console.error(`失败来源：${failures.join('、')}`); process.exitCode = 1 }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
