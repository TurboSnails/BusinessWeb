#!/usr/bin/env node
// 一次性回填（2026-12-01）：从互联网档案馆（Wayback Machine）的网页存档补齐 AI 降价与利润页的历史数据。
// 每份数据都记下来自哪一次存档，可复核：https://web.archive.org/web/<时间戳>/<原网址>
//
//   node scripts/ai-token-backfill.mjs [--cache <目录>]
//
// --cache：已下载的存档放在 <目录>/<时间戳>.html（Ramp）或 <目录>/or-<时间戳>.html（OpenRouter）时直接读，不再请求。
// 平时的自动更新用 scripts/ai-token-economics.mjs；本脚本只在需要重建历史时手动运行。
import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { RAMP_URL, fetchOpenRouterWeekly, fetchText, mergeByDate, parseOpenRouterRankingsHtml, parseRampTokenDaily, weeklyAuthors, weeklyTotals } from '../server/ai-token-sources.mjs'
import { mergeSnapshot, parseRampAiIndex } from '../server/ramp-ai-index.mjs'

const DIR = new URL('../src/features/ai-token-economics/', import.meta.url)
const file = name => fileURLToPath(new URL(name, DIR))
const OPENROUTER_RANKINGS = 'https://openrouter.ai/rankings'

/** 含逐日 Token 数据（tokenPrices）的最后一次存档：数据截至 2026-10-11；之后 Ramp 把这张图撤下 */
export const RAMP_DAILY_CAPTURE = '20261021125628'
/** 每个 Tokenomics 周期取最后一次存档（Ramp 会修订已发布的数字，如 10-23 当周） */
export const RAMP_SNAPSHOT_CAPTURES = ['20261026070404', '20261110031408', '20261117184822', '20261129044111']
/** OpenRouter 旧版排行榜页面内嵌一年的周度图表；带 others 的总量图从 2025-03 这一版开始 */
export const OPENROUTER_CAPTURES = ['20250303091910', '20250601011448', '20250901212458', '20251202101137', '20260301131131']

export const archiveUrl = (ts, url) => `https://web.archive.org/web/${ts}/${url}`
const isoFromTs = ts => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}Z`

async function capture(ts, url, cachePath) {
  if (cachePath && existsSync(cachePath)) {
    let buf = readFileSync(cachePath)
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf)
    return buf.toString('utf8')
  }
  const html = await fetchText(`https://web.archive.org/web/${ts}id_/${url}`, { timeoutMs: 90000, backoffMs: 8000 })
  await new Promise(resolve => setTimeout(resolve, 2000))
  return html
}

const NOTE_1023 = 'Ramp 修订过本期：2026-10-28 的存档为综合价 0.59 / 0.77 美元，2026-10-31 起改为 0.56 / 0.76；这里取修订后的数。'

async function main() {
  const at = process.argv.indexOf('--cache')
  const cache = at > 0 ? process.argv[at + 1] : null
  const retrievedAt = new Date().toISOString().slice(0, 10)

  // 1. Ramp 逐日 Token
  const daily = parseRampTokenDaily(await capture(RAMP_DAILY_CAPTURE, RAMP_URL, cache && `${cache}/${RAMP_DAILY_CAPTURE}.html`))
  await writeFile(file('ramp-token-daily.json'), JSON.stringify({
    meta: {
      title: 'Ramp 样本逐日 Token 用量与花费（OpenAI / Anthropic）',
      source: 'Ramp AI Index 页面内嵌的 tokenPrices 图表数据',
      sourceUrl: RAMP_URL,
      archive: archiveUrl(RAMP_DAILY_CAPTURE, RAMP_URL),
      retrievedAt,
      frequency: 'daily',
      window: '每个值是截至当日的 7 日滚动合计',
      units: { tokens: 'Token，7 日合计', cost: '美元，7 日合计' },
      coverage: [daily.dates[0], daily.dates.at(-1)],
      notes: [
        '样本是使用 Ramp Token 支出管理产品、并接入 OpenAI / Anthropic 账单的企业；新客户接入会抬高总量，绝对值的增长不全是需求增长。',
        '花费是按 API 标价折算的使用费，不一定等于实际账单（预付额度、折扣）。',
        'Ramp 在 2026-10-22 前后把这张图从页面撤下，此后无法自动更新；页面上 2026-10-11 之后的价格点来自 Tokenomics 表（同一口径）。',
        '已核对：2026-10-11 与 2026-09-13 的综合价、分家价格与 Tokenomics 表一致到分。',
      ],
    },
    dates: daily.dates,
    series: daily.series,
  }) + '\n')
  console.log(`Ramp 逐日：${daily.dates[0]} 至 ${daily.dates.at(-1)}，${daily.dates.length} 天`)

  // 2. Ramp Tokenomics 快照
  const snapPath = file('snapshots.json')
  let snapshots = JSON.parse(readFileSync(snapPath, 'utf8')).snapshots
  for (const ts of RAMP_SNAPSHOT_CAPTURES) {
    const s = parseRampAiIndex(await capture(ts, RAMP_URL, cache && `${cache}/${ts}.html`))
    const rec = { ...s, archive: archiveUrl(ts, RAMP_URL) }
    if (s.weekEnding === '2026-10-23') rec.note = NOTE_1023
    snapshots = mergeSnapshot(snapshots, rec)
  }
  await writeFile(snapPath, JSON.stringify({ snapshots }, null, 2) + '\n')
  console.log(`Ramp Tokenomics：${snapshots.length} 期`)

  // 3. OpenRouter 周度：旧到新逐版合并，后一版覆盖同一周，最后叠加当前接口
  let totals = [], authors = []
  for (const ts of OPENROUTER_CAPTURES) {
    const { models, authors: a } = parseOpenRouterRankingsHtml(await capture(ts, OPENROUTER_RANKINGS, cache && `${cache}/or-${ts}.html`))
    if (!models) throw new Error(`OpenRouter 存档 ${ts} 找不到总量图`)
    const vintage = `wayback:${ts}`
    totals = mergeByDate(totals, weeklyTotals(models, isoFromTs(ts), vintage))
    if (a) authors = mergeByDate(authors, weeklyAuthors(a, isoFromTs(ts), vintage))
  }
  const live = await fetchOpenRouterWeekly()
  totals = mergeByDate(totals, live.totals)
  // 旧版开发商图按周日起算、接口按周一起算：接口覆盖的时段只用接口，避免两种周错开的点混在一起
  const firstLive = live.authors[0]?.week
  const cutoff = firstLive && new Date(Date.parse(`${firstLive}T00:00:00Z`) - 6 * 864e5).toISOString().slice(0, 10)
  authors = mergeByDate(authors.filter(r => !cutoff || r.week < cutoff), live.authors)
  await writeFile(file('openrouter-weekly.json'), JSON.stringify(openRouterFile(totals, authors, live.fetchedAt)) + '\n')
  console.log(`OpenRouter：总量 ${totals.length} 周（${totals[0].week} 至 ${totals.at(-1).week}），开发商份额 ${authors.length} 周`)
}

export function openRouterFile(totals, authors, fetchedAt) {
  return {
    meta: {
      title: 'OpenRouter 每周处理的 Token 总量与各开发商份额',
      source: 'OpenRouter 排行榜（Top Models / Market Share 图表）',
      sourceUrl: OPENROUTER_RANKINGS,
      api: ['https://openrouter.ai/api/frontend/v1/public/stats/rankings/model-rankings-chart', 'https://openrouter.ai/api/frontend/v1/public/stats/rankings/author-market-share'],
      archives: OPENROUTER_CAPTURES.map(ts => archiveUrl(ts, OPENROUTER_RANKINGS)),
      retrievedAt: fetchedAt.slice(0, 10),
      frequency: 'weekly',
      units: { tokens: 'Token / 周（周一起算；2025-11-30 之前的开发商份额按周日起算）', organic: 'Token / 周，不含用户自带密钥（BYOK）的流量' },
      notes: [
        '每条记录的 vintage 标明来源：wayback:<时间戳> 为网页存档里的旧版页面，api:<日期> 为当日接口。同一周以较新的一版为准。',
        '2024-09-09 之前只有 2025-03 / 2025-06 两版存档，与之后各版相比同一周低 2%–15%（OpenRouter 改过统计口径），页面画出换口径线。',
        '自 2026-08-31 起 OpenRouter 把「显著的 BYOK 流量」也计入总量；organic 为不含这部分的数。',
        '开发商份额只有每周前 9 名 + 其他；某开发商不在前 9 名的周没有数值（不是 0）。',
        '这是 OpenRouter 一个渠道的流量，偏向开发者与低价开源模型，不代表全市场。',
      ],
    },
    totals,
    authors,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(`回填失败：${e.message}`); process.exitCode = 1 })
