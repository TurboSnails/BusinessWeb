// 收盘后批量采集工作流的「产物是否真的更新了」规则：工作流末尾的 scripts/check-workflow-outputs.mjs 与
// 每日巡检 scripts/data-freshness-check.mjs 共用这一份清单，避免两处口径漂移。
//
// 为什么需要：这些工作流里的脚本在源站失败时大多「保留上一份文件、退出码 0」（放弃本次），或者失败只打 warning，
// 工作流照样 success。2026-11-30 kpl-tabs 两次运行都是 success，但 kpl-funds / plates / auction / stock 停在 11-27；
// 11-09 以来 kpl-funds、kpl-stock、kpl-auction 只在 11-18、11-27 两天更新过。退出码靠不住，只能看产物里的观测日期。
//
// 判定：expected = 截至此刻应已落地的最近 A 股交易日（当天是交易日且北京时间过了 readyAfter 才算当天，
// 节假日与周末自动回退到上一交易日，所以非交易日的运行不会误判）；观测日落后 expected 超过 lag 个交易日即「没更新」。
// readyAfter 取该工作流当天最后一次兜底排程的名义时间：之前的运行只要求上一交易日的数据（当天还有补跑机会，不标红），
// 最后一次（GitHub 排程常迟到到次日凌晨，迟到不影响判定）要求当天数据。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addDays, isTradingDay, latestReadySession, localParts, marketDate, previousTradingDay, tradingDaysBetween } from './trading-calendar.mjs'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const asOf = j => j?.asOf
const dateField = j => j?.date
const lastRow = (rows) => (Array.isArray(rows) ? rows.at(-1)?.[0] : undefined)
const seriesLast = key => j => lastRow(j?.series?.[key]?.history)

/**
 * 每个工作流：market 交易日历、readyAfter（北京时间 HH:MM）、files 清单。
 * files[i]: { file, key?（同一文件多条时区分，巡检条目 id 用）, label?, script?（生产脚本，用来把脚本失败和产物对上）, date(json) → 观测日, lag?（允许落后的交易日数，
 *   如两融 T+1 发布 = 1）, market?（产物跟着另一个市场走时写上，如港股页签；那边休市的日子不催）, degraded?(json) → 已知降级原因字符串（只提示不判失败）}
 */
export const WORKFLOW_OUTPUTS = {
  'dividend-lowvol': {
    label: '红利低波穿透估值', market: 'cn', frequency: 'weekly', readyAfter: '09:30',
    files: [
      { file: 'public/data/dividend-lowvol-lookthrough.json', script: 'scripts/dividend-lowvol/build.mjs', date: asOf },
    ],
  },
  'kpl-tabs': {
    label: '开盘啦页签', market: 'cn', readyAfter: '18:30',
    files: [
      { file: 'public/data/kpl-daban.json', script: 'scripts/kpl-daban.mjs', date: asOf },
      { file: 'public/data/kpl-daban-history.json', script: 'scripts/kpl-daban.mjs', date: j => j?.to },
      { file: 'public/data/kpl-lhb.json', script: 'scripts/kpl-lhb.mjs', date: asOf },
      { file: 'public/data/kpl-plates.json', script: 'scripts/kpl-plates.mjs', date: asOf },
      { file: 'public/data/kpl-funds-history.json', script: 'scripts/kpl-funds.mjs', date: asOf },
      { file: 'public/data/kpl-funds.json', script: 'scripts/kpl-funds.mjs', date: asOf },
      { file: 'public/data/kpl-sector-flow.json', script: 'scripts/kpl-sector-flow.mjs', date: asOf },
      { file: 'public/data/kpl-abnormal.json', script: 'scripts/kpl-abnormal.mjs', date: dateField },
      { file: 'public/data/kpl-review.json', script: 'scripts/kpl-review.mjs', date: asOf },
      { file: 'public/data/kpl-rank.json', script: 'scripts/kpl-rank.mjs', date: asOf },
      { file: 'public/data/kpl-auction.json', script: 'scripts/kpl-auction.mjs', date: asOf },
      { file: 'public/data/kpl-disclosure.json', script: 'scripts/kpl-disclosure.mjs', date: asOf },
      { file: 'public/data/kpl-timeline.json', script: 'scripts/kpl-timeline.mjs', date: dateField },
      // 两融明细次日早间才公布：当晚最新是上一交易日
      { file: 'public/data/kpl-holders.json', script: 'scripts/kpl-holders.mjs', date: asOf, lag: 1 },
      // 互动问答按自然日轮转写 kpl-irm-<周几>.json，只查索引
      { file: 'public/data/kpl-irm.json', script: 'scripts/kpl-irm.mjs', date: asOf },
      // kpl-stock-<前缀>.json 没有日期，查索引
      { file: 'public/data/kpl-stock.json', script: 'scripts/kpl-stock.mjs', date: asOf },
      { file: 'public/data/short-term-theme.json', script: 'scripts/short-term-theme.mjs', date: asOf },
    ],
  },
  'ths-tabs': {
    // 中证估值、上交所 ETF 份额晚间才发布，最后一次兜底北京 23:30
    label: '同花顺页签', market: 'cn', readyAfter: '23:30',
    files: [
      { file: 'public/data/ths-tab-market.json', script: 'scripts/ths-market.mjs', date: asOf },
      { file: 'public/data/ths-tab-cbond.json', script: 'scripts/ths-cbond.mjs', date: asOf },
      { file: 'public/data/ths-tab-datacenter.json', script: 'scripts/ths-datacenter.mjs', date: asOf },
      { file: 'public/data/ths-tab-hk.json', script: 'scripts/ths-hk.mjs', date: asOf, market: 'hk' },
      {
        file: 'public/data/ths-tab-etf.json', script: 'scripts/ths-etf.mjs', date: asOf,
        // 深交所站点拒绝境外 IP：目标日只发布沪市，属已知降级（见 TODO 5.9）
        degraded: j => (j?.exchanges?.szse?.status && j.exchanges.szse.status !== 'ok' ? `深交所份额 ${j.exchanges.szse.status}：${j.exchanges.szse.reason ?? ''}` : null),
      },
      { file: 'public/data/ths-tab-screener.json', script: 'scripts/ths-screener.mjs', date: asOf },
      { file: 'public/data/ths-tab-industry.json', script: 'scripts/ths-industry.mjs', date: asOf },
      // 同花顺 ETF 资金流原口径 T+1
      { file: 'public/data/etf-flow.json', script: 'scripts/etf-flow-snapshot.mjs', date: j => j?.series?.at(-1)?.date, lag: 1 },
    ],
  },
  'jixing-tabs': {
    label: '今天几星页签', market: 'cn', readyAfter: '23:55',
    files: [
      // 国证估值（cnindex）当日数据次日凌晨后才发布（2026-11-30 北京次日 02:24 仍未出），估值表与阀值表按 T+1 允许
      { file: 'public/data/jixing-table.json', script: 'scripts/jixing-table.mjs', date: asOf, lag: 1 },
      { file: 'public/data/jixing-threshold.json', script: 'scripts/jixing-threshold.mjs', date: asOf, lag: 1 },
      { file: 'public/data/jixing-global.json', script: 'scripts/jixing-global.mjs', date: asOf, market: 'hk' },
      // 信号取各指标最新日的最小值，常落后一个交易日
      { file: 'public/data/jixing-signals.json', script: 'scripts/jixing-signals.mjs', date: asOf, lag: 1 },
      { file: 'public/data/jixing-star.json', script: 'scripts/jixing-star.mjs', date: asOf },
      // 指数日报跟随估值表（T+1）：latest.asOf 是最新一期日报的数据日（2026-12-01 Cursor 审查补登）
      { file: 'public/data/jixing-daily.json', script: 'scripts/jixing-daily.mjs', date: j => j?.latest?.asOf ?? [...(j?.dates ?? [])].sort().at(-1), lag: 1 },
    ],
  },
  'market-mood': {
    // 东财股池只能查当天：主触发接每日分析（约北京 16:45、18:10），第二次起要求当天数据
    label: '短线情绪', market: 'cn', readyAfter: '16:20', // 最后兜底排程 cron 20 8 UTC = 北京 16:20（原 17:30 晚于兜底，当天陈旧也判绿）
    files: [
      { file: 'public/data/market-mood.json', script: 'scripts/market-mood.mjs', date: asOf },
      { file: 'public/data/market-mood-margin.json', script: 'scripts/market-mood.mjs', date: asOf, lag: 1 },
    ],
  },
  'ths-mood': {
    label: '同花顺情绪', market: 'cn', readyAfter: '16:25', // 最后兜底排程 cron 25 8 UTC = 北京 16:25
    files: [
      { file: 'public/data/ths-mood.json', script: 'scripts/ths-mood.mjs', date: asOf },
    ],
  },
  'cn-market': {
    label: '中国市场', market: 'cn', readyAfter: '17:30',
    files: [
      { file: 'public/data/cn-market-data.json', script: 'scripts/cn-market-data.mjs', date: seriesLast('cnAmount'), key: 'cnAmount', label: '两市成交额' },
      { file: 'public/data/cn-market-data.json', script: 'scripts/cn-market-data.mjs', date: seriesLast('cnLimitUp'), key: 'cnLimitUp', label: '涨停家数' },
      { file: 'public/data/cn-market-data.json', script: 'scripts/cn-market-data.mjs', date: seriesLast('cnMarginBalance'), key: 'cnMarginBalance', label: '两融余额', lag: 1 },
      // 每个切片都要更新：取各切片最后一行里最旧的那天
      { file: 'public/data/cn-market-slices.json', script: 'scripts/cn-market-slices.mjs', label: '指数切片（最旧一条）',
        date: j => (Array.isArray(j?.slices) && j.slices.length ? j.slices.map(s => lastRow(s?.history) ?? '').sort()[0] || null : null) },
    ],
  },
}

export const FAIL_STATUSES = new Set(['stale', 'partial', 'error'])

/** 解析「脚本 退出码」逐行记录（工作流里 run_tab_script 失败时追加） */
export function parseFailedScripts(text) {
  const out = new Map()
  for (const line of String(text ?? '').split('\n')) {
    const [script, code] = line.trim().split(/\s+/)
    if (script) out.set(script, code ?? '?')
  }
  return out
}

/** 某个产物此刻应到的日期：先按工作流的市场推算，产物另有 market 时退到两边都开市的最近一天（2026-12-25 港股圣诞休市、A 股照常） */
export function expectedFor(entry, spec, now) {
  let day
  if (spec.frequency === 'weekly') {
    // 周六排程前沿用上周，节假日回退到最近一次开市。
    const { date, time } = localParts(now, 'Asia/Shanghai')
    const sinceSaturday = (new Date(date).getUTCDay() + 1) % 7
    const offset = sinceSaturday === 0 && time < spec.readyAfter ? 7 : sinceSaturday
    day = previousTradingDay(spec.market, addDays(date, -offset))
  } else day = latestReadySession(spec.market, now, spec.readyAfter)
  if (entry.market) while (!isTradingDay(entry.market, day) || !isTradingDay(spec.market, day)) day = addDays(day, -1)
  return day
}

export function earlyCloseDateError(observed, expected, today, market) {
  if (observed > today) return `观测日 ${observed} 晚于市场当地今天 ${today}`
  if (observed > expected && !isTradingDay(market, observed)) return `观测日 ${observed} 是休市日`
  return null
}

/** 判一个产物文件（已解析的 JSON 或读取错误） */
export function judgeOutput(entry, { json, error, expected, market, today = expected }) {
  const base = { file: entry.file, label: entry.label ?? entry.file.replace(/^public\/data\//, ''), script: entry.script, expected, allowed: entry.lag ?? 0 }
  if (error) return { ...base, status: 'error', detail: `读取失败：${error.message ?? error}` }
  if (json?.status === 'partial') return { ...base, observed: entry.date(json) ?? null, status: 'partial', detail: '文件标记 status: partial' }
  const observed = entry.date(json)
  if (typeof observed !== 'string' || !ISO_DATE.test(observed)) return { ...base, observed: observed ?? null, status: 'error', detail: '缺少有效观测日期' }
  const detail = earlyCloseDateError(observed, expected, today, market)
  if (detail) return { ...base, observed, status: 'error', detail }
  const lag = tradingDaysBetween(market, observed, expected)
  if (lag > base.allowed) return { ...base, observed, lag, status: 'stale', detail: `落后 ${lag} 个交易日（允许 ${base.allowed}）` }
  const degraded = entry.degraded?.(json)
  if (degraded) return { ...base, observed, lag, status: 'warn', detail: degraded }
  return { ...base, observed, lag, status: 'ok' }
}

/**
 * 检查一个工作流的全部产物。failedScripts：Map(script → 退出码)。
 * 脚本失败但产物仍是新的（本日早些时候的运行已写好）→ 只提示；产物没更新 → 失败（不论脚本退出码）。
 */
export function checkWorkflowOutputs(name, { root, now = new Date(), failedScripts = new Map(), read } = {}) {
  const spec = WORKFLOW_OUTPUTS[name]
  if (!spec) throw new Error(`未知工作流 ${name}；可选：${Object.keys(WORKFLOW_OUTPUTS).join('、')}`)
  const expected = expectedFor({}, spec, now)
  const load = read ?? (file => JSON.parse(readFileSync(join(root, file), 'utf8')))
  const cache = new Map()
  const items = spec.files.map(entry => {
    if (!cache.has(entry.file)) {
      try { cache.set(entry.file, { json: load(entry.file) }) } catch (error) { cache.set(entry.file, { error }) }
    }
    const market = entry.market ?? spec.market
    const judged = judgeOutput(entry, { ...cache.get(entry.file), expected: expectedFor(entry, spec, now), market, today: marketDate(market, now) })
    const code = entry.script && failedScripts.get(entry.script)
    if (code === undefined || code === '') return judged
    const note = `${entry.script} 本次运行失败（退出码 ${code}）`
    return judged.status === 'ok' ? { ...judged, status: 'warn', detail: `${note}，产物仍是 ${judged.observed}` } : { ...judged, detail: `${judged.detail}；${note}` }
  })
  const mapped = new Set(spec.files.map(f => f.script))
  const orphanFailures = [...failedScripts].filter(([script]) => !mapped.has(script)).map(([script, code]) => `${script}（退出码 ${code}）`)
  const failed = items.some(it => FAIL_STATUSES.has(it.status))
  return { name, label: spec.label, readyAfter: spec.readyAfter, expected, items, orphanFailures, failed }
}

/** 渲染成 Markdown（Job summary 用） */
export function renderMarkdown(report, now = new Date()) {
  const icon = { ok: '✅', warn: '⚠️', stale: '❌', partial: '❌', error: '❌' }
  const deadline = WORKFLOW_OUTPUTS[report.name]?.frequency === 'weekly'
    ? `北京周六 ${report.readyAfter} 后要求本周最后交易日` : `北京 ${report.readyAfter} 后才要求当天`
  const lines = [
    `### ${report.label}产物检查（${report.name}）`,
    '',
    `运行时刻 ${now.toISOString().slice(0, 16)}Z；应已落地的 A 股交易日 **${report.expected}**（${deadline}）。`,
    '',
    '| 状态 | 产物 | 观测日 | 允许落后 | 说明 |',
    '| --- | --- | --- | --- | --- |',
    ...report.items.map(it => `| ${icon[it.status] ?? it.status} ${it.status} | ${it.label} | ${it.observed ?? '—'} | ${it.allowed} | ${(it.detail ?? '').replace(/\|/g, '\\|')} |`),
  ]
  if (report.orphanFailures.length) lines.push('', `未登记产物的脚本失败：${report.orphanFailures.join('、')}`)
  lines.push('', report.failed ? '**结论：有产物没更新，任务判失败（已更新的部分照常提交）。**' : '结论：产物都已更新。')
  return `${lines.join('\n')}\n`
}
