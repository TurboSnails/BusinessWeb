// 独立按历史日历查证事前预期。与生产脚本分开取数，避免生成器的过滤错误自行通过。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { parseEarningsTrack } from '../src/features/research-hub/earningsTrack.ts'

const calendarFile = 'public/data/earnings-calendar.json'
const trackFile = 'public/data/earnings-track.json'
const key = e => [e.market, e.code, e.date].join(':')
const forecastKey = (e, f) => JSON.stringify([key(e), f.asOf, f.eps, f.revenue, f.currency, f.source, f.analysts, f.revenueAnalysts])
const observed = (e, r) => JSON.stringify([key(e), r.asOf, r.epsActual, r.currency, r.source])

export function verifyTrack(file, calendars, previous = null) {
  const parsed = parseEarningsTrack(file)
  assert.ok(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error))
  const { asOf, events } = parsed.data
  assert.ok(events.length, '存档不能为空')
  if (previous) {
    const now = new Map(events.map(event => [key(event), event]))
    for (const prior of previous.events) {
      const k = key(prior), current = now.get(k)
      assert.ok(current, k + ' 历史事件丢失')
      if (prior.result) assert.deepEqual(current.result, prior.result, k + ' 首见结果被修改')
      // 相同内容的连续快照只保留首尾，允许末日延长，但不能改写首日或删掉变化点。
      const changes = rows => rows.filter((f, i) => !i || forecastKey(prior, { ...f, asOf: null }) !== forecastKey(prior, { ...rows[i - 1], asOf: null }))
      const frozen = changes(prior.forecasts)
      assert.deepEqual(changes(current.forecasts).slice(0, frozen.length), frozen, k + ' 事前预期被改写')
      if (prior.forecasts.length) assert.ok(current.forecasts.at(-1)?.asOf >= prior.forecasts.at(-1).asOf, k + ' 最新快照倒退')
    }
  }
  const before = new Set(), after = new Map(), unique = new Set()
  let latest = '', versions = 0
  for (const calendar of calendars) {
    const day = calendar.today
    assert.ok(day && Array.isArray(calendar.items), '财报日历不完整')
    if (day > latest) latest = day
    versions++
    for (const item of calendar.items) {
      if (item.carried) continue
      const c = item.consensus, r = item.result
      if (day < item.date && c && c.asOf <= day && r?.epsActual == null && r?.revenueActual == null) before.add(forecastKey(item, c))
      if (day >= item.date && r && r.asOf <= day && r.asOf >= item.date) {
        const k = observed(item, r)
        if (!after.has(k)) after.set(k, [])
        after.get(k).push(r)
      }
    }
  }
  assert.equal(asOf, latest, '存档与日历批次不一致')
  let forecasts = 0, results = 0, comparableEps = 0, comparableRevenue = 0
  for (const event of events) {
    const k = key(event)
    assert.ok(!unique.has(k), k + ' 重复事件')
    unique.add(k)
    let last = ''
    for (const f of event.forecasts) {
      assert.ok(f.asOf > last && f.asOf < event.date && f.asOf <= asOf, k + ' 非事前或重复预期')
      assert.ok(before.has(forecastKey(event, f)), k + ' 缺少当时的日历证据 ' + f.asOf)
      last = f.asOf
      forecasts++
    }
    const r = event.result
    assert.ok(r || last, k + ' 空事件')
    if (!r) continue
    assert.ok(r.epsActual != null || r.revenueActual != null, k + ' 空结果')
    const raw = after.get(observed(event, r))
    assert.ok(raw, k + ' 结果无法追溯')
    if (r.revenueActual != null) {
      assert.ok(event.periodEnd && event.periodEnd === r.revenuePeriodEnd, k + ' 营收期末不符')
      assert.ok(raw.some(x => x.revenueActual === r.revenueActual && x.revenuePeriodEnd === event.periodEnd), k + ' 营收无法追溯')
    }
    results++
    const sameUnit = field => r.currency && event.forecasts.findLast(f => f[field] != null)?.currency === r.currency
    if (r.epsActual != null && sameUnit('eps')) comparableEps++
    if (r.revenueActual != null && sameUnit('revenue')) comparableRevenue++
  }
  return { asOf, versions, events: unique.size, forecasts, results, comparableEps, comparableRevenue }
}

function* history() {
  const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const commits = git(['rev-list', 'HEAD', '--', calendarFile]).trim().split('\n').filter(Boolean)
  for (const hash of commits) yield JSON.parse(git(['show', hash + ':' + calendarFile]))
  yield JSON.parse(readFileSync(calendarFile, 'utf8'))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = JSON.parse(readFileSync(process.argv[2] || trackFile, 'utf8'))
  const tracked = execFileSync('git', ['ls-tree', '--name-only', 'HEAD', '--', trackFile], { encoding: 'utf8' }).trim()
  const previous = tracked ? JSON.parse(execFileSync('git', ['show', 'HEAD:' + trackFile], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })) : null
  console.log(verifyTrack(file, history(), previous))
}
