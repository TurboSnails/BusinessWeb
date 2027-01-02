import React from 'react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StrategyMonitor, { MONITOR_DISCIPLINE, loadSource, orderRecords } from './StrategyMonitor'
import { MONITOR_RECORDS, VERDICT_ORDER, nextReview } from './monitor/records'
import { monthly, refill, session, through } from '../strategy-health/managedDecisions.fixtures'
import { erpRecord } from '../strategy-health/erpRsrsDecision.fixtures'
import { FIRST_DECISION } from '../../../scripts/lib/erp-rsrs-forward.mjs'

const PUBLIC = resolve(__dirname, '../../../public')
// 周六 2026-11-28 12:00 UTC（与仓库里现有数据同日）
const NOW = new Date('2026-11-28T12:00:00Z')

type Override = (path: string) => Response | null | undefined

function isAfterNow(line: string): boolean {
  try {
    const row = JSON.parse(line) as { date?: unknown; decision_date?: unknown }
    const date = typeof row.date === 'string' ? row.date : row.decision_date
    return typeof date === 'string' && date > NOW.toISOString().slice(0, 10)
  } catch {
    return false
  }
}

/** 用仓库里的真实数据文件模拟前端请求；逐行留档文件不存在时按站点回退返回网页（200 + text/html） */
function stubFetch(override?: Override): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^\/+/, '')
    const forced = override?.(path) ?? frozenMacroPosture(path) ?? frozenVolTarget(path)
    if (forced) return forced
    const file = resolve(PUBLIC, path)
    if (!existsSync(file)) return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    const type = path.endsWith('.json') ? 'application/json' : 'text/plain'
    let text = readFileSync(file, 'utf8')
    // 逐行留档每天由定时任务追加：只留 NOW 当天及以前的行，否则「尚未开始」的记录会随数据变成有读数
    if (path.endsWith('.jsonl')) text = text.split('\n').filter(line => !line.trim() || !isAfterNow(line)).join('\n')
    return new Response(text, { status: 200, headers: { 'content-type': type } })
  }))
}

/**
 * 日期和最终档位一起取自 NOW 前一个交易日的快照（17d5d7060），避免每日更新把新档位套在旧日期上。
 * 月度行只保留到 NOW 所在月，其余字段沿用真实文件。
 */
function frozenMacroPosture(path: string): Response | null {
  if (path !== 'data/macro-posture.json') return null
  const body = JSON.parse(readFileSync(resolve(PUBLIC, path), 'utf8')) as { current?: Record<string, unknown>; backtest?: { live?: { rows?: { d?: string }[] } } }
  const month = NOW.toISOString().slice(0, 7)
  const live = body.backtest?.live
  const backtest = live ? { ...body.backtest, live: { ...live, rows: (live.rows ?? []).filter(r => !r.d || r.d < month) } } : body.backtest
  const current = { ...body.current, asOf: '2026-11-27', final: { tier: 'lean-offense', equityShare: 0.85 } }
  return new Response(JSON.stringify({ ...body, current, backtest }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/** VT3 影子读数同理：当月读数日期冻结成 NOW 前一个交易日 */
function frozenVolTarget(path: string, date = '2026-11-27'): Response | null {
  if (path !== 'data/vol-target-shadow.json') return null
  const body = JSON.parse(readFileSync(resolve(PUBLIC, path), 'utf8')) as { current?: Record<string, unknown>; rows: { month: string }[] }
  const rows = body.rows.filter(row => row.month < NOW.toISOString().slice(0, 7))
  return new Response(JSON.stringify({ ...body, rows, current: { ...body.current, date } }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/**
 * ETF 影子快照每个工作日都会更新：测试把「今天」固定在 2026-11-28，读真实文件时日期会晚于「今天」、
 * 当天还可能不完整，结果随数据漂移。这里把它冻结成 NOW 前一个交易日的完整快照，其余字段沿用真实文件。
 */
const frozenEtfTiming: Override = path => {
  if (path !== 'data/etf-timing.json') return null
  const body = JSON.parse(readFileSync(resolve(PUBLIC, path), 'utf8')) as { latest?: Record<string, unknown>; asOf?: string }
  const summary = { ...(body.latest?.summary as Record<string, unknown> | undefined), missing: 0 }
  const latest = { ...body.latest, asOf: '2026-11-27', complete: true, missing: [], summary }
  return new Response(JSON.stringify({ ...body, asOf: '2026-11-27', latest }), { status: 200, headers: { 'content-type': 'application/json' } })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const card = (id: string): HTMLElement => screen.getByTestId(`mon-card-${id}`)
const statusOf = (id: string): string | null => card(id).getAttribute('data-status')
const jsonResponse = (body: unknown): Response => Response.json(body)

describe('策略监控页签', () => {
  it('每条记录标明检验结论：在监控里不等于通过；卡片按 现行规则 → 通过检验 → 待判定 → 未通过仅记录 排序', async () => {
    stubFetch()
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    expect(screen.getByTestId('mon-verdict-note').textContent).toContain('不等于检验通过')
    for (const r of MONITOR_RECORDS) {
      expect(r.verdict.text.length, r.id).toBeGreaterThan(10)
      expect(screen.getByTestId(`mon-verdict-${r.id}`).textContent).toContain(r.verdict.text)
    }
    expect(screen.getByTestId('mon-verdict-defensive-tilt').contains(screen.getByText('很弱 嫑'))).toBe(true)
    expect(MONITOR_RECORDS.filter(r => r.verdict.kind === 'passed').map(r => r.id)).toEqual(['defensive-tilt', 'sector-rotation', 'style-rotation'])
    expect(MONITOR_RECORDS.find(r => r.id === 'macro-posture')?.verdict.kind).toBe('live')
    const order = screen.getAllByRole('listitem').filter(li => li.classList.contains('mon-card'))
      .map(li => MONITOR_RECORDS.find(r => `mon-card-${r.id}` === li.getAttribute('data-testid'))!.verdict.kind)
    expect(order.map(k => VERDICT_ORDER.indexOf(k))).toEqual([...order.map(k => VERDICT_ORDER.indexOf(k))].sort((a, b) => a - b))
    expect(screen.getByTestId('mon-verdict-summary').textContent).toMatch(/原登记分类：.*通过检验\s*3 条/)
  })

  it('正式判定用结算日并保留原登记；首判不确定显示终判复核日，已完成的判定移除待判定标签', async () => {
    const generatedAt = '2030-01-02T12:00:00.000Z'
    stubFetch(path => {
      if (path === 'data/l077k2-forward/l141.json') return jsonResponse({ ...monthly('l077k2', 36, () => -0.01), generatedAt })
      if (path === 'data/turbulence-mf-forward/l138.json') return jsonResponse({ ...monthly('turbMf', 36), generatedAt })
      return null
    })
    render(<StrategyMonitor now={new Date(generatedAt)} />)
    await screen.findByTestId('mon-summary')
    expect(screen.getByTestId('mon-decisions-l077k2-l141').textContent).toBe(`${session('2029-12')} · 前推不成立`)
    expect(screen.getByTestId('mon-review-l077k2-l141').textContent).toBe('已完成登记的复核')
    expect(within(card('l077k2-l141')).queryByText('待判定')).toBeNull()
    expect(screen.getByTestId('mon-verdict-l077k2-l141').textContent).toContain('原登记结论：')
    expect(screen.getByTestId('mon-verdict-summary').textContent).toContain('待判定')
    expect(screen.getByTestId('mon-decisions-turb-mf-l138').textContent).toBe(`${session('2029-12')} · 不确定`)
    expect(screen.getByTestId('mon-review-turb-mf-l138').textContent).toMatch(/2032-01.*最后一次判定/)
  })

  it.each([
    { triggers: [], refillDate: null },
    { triggers: [0, 2, 4], refillDate: session('2027-04') },
  ])('回补和管理期货分别出结论，保留尚未审完的部分（回补判定日 $refillDate）', async ({ triggers, refillDate }) => {
    const data = refill(triggers, [], 36)
    stubFetch(path => path === 'data/refill-shadow/l086.json' ? jsonResponse(data) : null)
    render(<StrategyMonitor now={new Date(`${through}T12:00:00Z`)} />)
    await screen.findByTestId('mon-summary')
    const decisions = within(screen.getByTestId('mon-decisions-refill-l086')).getAllByRole('listitem')
    expect(decisions[0].textContent).toBe(`${session('2029-11')} · 管理期货 · 前推确认`)
    if (refillDate) {
      expect(decisions).toHaveLength(2)
      expect(decisions[1].textContent).toBe(`${refillDate} · 谷底回补 · 前推确认`)
      expect(screen.getByTestId('mon-review-refill-l086').textContent).toBe('已完成登记的复核')
    } else {
      expect(decisions).toHaveLength(1)
      expect(screen.getByTestId('mon-review-refill-l086').textContent).toMatch(/2036-11-30.*回补不满 3 段/)
    }
    expect(within(card('refill-l086')).queryByText('待判定')).toBeNull()
  })

  it('只描述、证据不符和试算未到期各自显示，均不产生正式判定', async () => {
    const data = erpRecord(FIRST_DECISION, true, true)
    const early = monthly('l077k2', 35)
    const forged = monthly('turbMf', 36)
    const generatedAt = '2029-12-07T12:00:00.000Z'
    stubFetch(path => {
      if (path === 'data/erp-rsrs-forward/l140.json') return jsonResponse(data)
      if (path === 'data/l077k2-forward/l141.json') return jsonResponse({ ...early, generatedAt, current: { verdict: 'confirmed' } })
      if (path === 'data/turbulence-mf-forward/l138.json') return jsonResponse({ ...monthly('turbMf', 35), generatedAt, summary: forged.summary })
      return null
    })
    render(<StrategyMonitor now={new Date(`${FIRST_DECISION}T12:00:00Z`)} />)
    await screen.findByTestId('mon-summary')
    expect(screen.getByTestId('mon-description-erp-rsrs-l140').textContent).toMatch(new RegExp(`^${FIRST_DECISION}.*只描述`))
    expect(screen.getByTestId('mon-review-erp-rsrs-l140').textContent).toBe('已完成登记的复核')
    expect(screen.queryByTestId('mon-decisions-erp-rsrs-l140')).toBeNull()
    expect(within(card('erp-rsrs-l140')).queryByText('待判定')).toBeNull()
    expect(screen.getByTestId('mon-decision-issue-turb-mf-l138').textContent).toMatch(/证据|判词|摘要/)
    expect(statusOf('turb-mf-l138')).toBe('broken')
    expect(screen.queryByTestId('mon-decisions-turb-mf-l138')).toBeNull()
    expect(within(card('l077k2-l141')).getByText('待判定')).toBeTruthy()
    expect(screen.queryByTestId('mon-decisions-l077k2-l141')).toBeNull()
    expect(screen.queryByTestId('mon-decision-issue-l077k2-l141')).toBeNull()
  })

  it('每条记录一张卡片，写明纪律；名称、起始、最新读数、下一个复核都在', async () => {
    stubFetch(frozenEtfTiming)
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    expect(screen.getByTestId('mon-discipline').textContent).toBe(MONITOR_DISCIPLINE)
    expect(MONITOR_DISCIPLINE).toContain('不据此临时改规则')
    expect(MONITOR_DISCIPLINE).toContain('不构成买卖建议')
    expect(screen.getAllByRole('listitem').filter(li => li.classList.contains('mon-card'))).toHaveLength(MONITOR_RECORDS.length)

    // 现有数据：宏观攻守、VT3、ETF 择时都是最近交易日的读数
    expect(statusOf('macro-posture')).toBe('ok')
    expect(statusOf('vol-target')).toBe('ok')
    expect(statusOf('etf-timing')).toBe('ok')
    expect(screen.getByTestId('mon-latest-macro-posture').textContent).toContain('2026-11-27：偏进攻，股票仓位为上限的 85%')
    // 2026-12 才开始的记录：未开始，不算滞后
    expect(statusOf('crypto-l039')).toBe('pending')
    expect(statusOf('erp-l057')).toBe('pending')
    expect(statusOf('factorlab-hk')).toBe('pending')
    expect(statusOf('factorlab-us')).toBe('none')
    expect(screen.getByTestId('mon-latest-crypto-l039').textContent).toContain('尚无记录')

    // 写定的复核日与门槛距离
    expect(screen.getByTestId('mon-review-etf-timing').textContent).toContain('2027-05')
    expect(screen.getByTestId('mon-review-erp-l057').textContent).toContain('2029-12')
    expect(within(screen.getByTestId('mon-gauges-erp-l057')).getByText(/还差 3 次/)).toBeTruthy()
    // A 股 K1–K4 四个候选（L-038 三个 + L-043 的 K4），港股 H1 一个
    expect(within(screen.getByTestId('mon-gauges-factorlab-cn')).getAllByText(/还差 24 期/)).toHaveLength(4)
    expect(within(screen.getByTestId('mon-gauges-factorlab-cn')).getByText(/四因子组合/)).toBeTruthy()
    expect(within(screen.getByTestId('mon-gauges-factorlab-hk')).getAllByText(/还差 24 期/)).toHaveLength(1)

    // L-107 补写的判定时点：宏观先到 60 个月的保险费检查，牛市后期按事件判、只写最迟日
    expect(screen.getByTestId('mon-review-macro-posture').textContent).toContain('2031-11')
    expect(screen.getByTestId('mon-review-late-cycle').textContent).toContain('2036-11-30')
    expect(screen.getByTestId('mon-review-sector-rotation').textContent).toContain('2027-12')
    for (const id of ['macro-posture', 'vol-target', 'defensive-tilt', 'sector-rotation', 'style-rotation', 'late-cycle', 'etf-timing']) {
      expect(MONITOR_RECORDS.find(r => r.id === id)!.rules.some(q => q.source.startsWith('L-107 SPEC')), id).toBe(true)
    }
    // 仍没写定的：照实标「未事先写定」，不补门槛
    expect(screen.getByTestId('mon-unwritten-factorlab-us').textContent).toContain('未事先写定')
    expect(screen.getByTestId('mon-review-factorlab-us').textContent).toContain('未事先写定')
    expect(within(card('vol-target')).queryByTestId('mon-gauges-vol-target')).toBeNull()
  })

  it('读者文案不出现字段名、文件名或英文变量名', async () => {
    stubFetch()
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    const text = screen.getByTestId('strategy-monitor').textContent ?? ''
    for (const bad of [/\.json/, /\.jsonl/, /\.mjs/, /\.py\b/, /equityShare|asOf|decision_date|k1Signal|nw_t|n_periods/, /\bS1\b|\bS2\b|\bR1\b|\bR2\b|\bK1\b|\bK2\b/, /ΔCER|MA200|PREREG|LEDGER/]) {
      expect(text, String(bad)).not.toMatch(bad)
    }
  })

  it('某个数据文件取不到：提示并可重试，对应记录显示中断，其余照常', async () => {
    stubFetch(path => (path.endsWith('vol-target-shadow.json') ? new Response('oops', { status: 500 }) : null))
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-load-error')).toBeTruthy())
    expect(within(screen.getByTestId('mon-load-error')).getByRole('button', { name: '重试' })).toBeTruthy()
    expect(statusOf('vol-target')).toBe('broken')
    expect(statusOf('macro-posture')).toBe('ok')
  })

  it('留档坏行不会显示上一行信号，解析异常只中断对应记录', async () => {
    stubFetch(path => {
      if (path === 'data/crypto-forward/l039.jsonl') return new Response('{"date":"2026-12-04","k1Signal":"btc","close":120,"ma200":100,"k1OnTime":true}\n{坏行')
      if (path === 'data/defensive-tilt-shadow.json') return new Response('{"current":{"missing":[{"toString":null,"valueOf":null}]}}')
      if (path === 'data/vol-target-shadow.json') return new Response('null')
      return null
    })
    render(<StrategyMonitor now={new Date('2026-12-05T12:00:00Z')} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    expect(screen.getByTestId('mon-load-error').textContent).toContain('2 个')
    expect(statusOf('crypto-l039')).toBe('broken')
    expect(screen.getByTestId('mon-latest-crypto-l039').textContent).not.toContain('持有 BTC')
    expect(statusOf('defensive-tilt')).toBe('broken')
    expect(screen.getByTestId('mon-latest-defensive-tilt').textContent).toContain('无法解析')
    expect(statusOf('vol-target')).toBe('broken')
    expect(statusOf('factorlab-us')).toBe('none')
  })

  it('留档缺失可按空记录处理，返回其他格式的内容时报错', async () => {
    const responses = [
      new Response(null, { status: 404 }),
      new Response('<!doctype html><html></html>'),
      new Response('<error>'),
      new Response('null'),
    ]
    stubFetch(path => path === 'data/crypto-forward/l039.jsonl' ? responses.shift() : null)
    await expect(loadSource('crypto')).resolves.toEqual({ text: '' })
    await expect(loadSource('crypto', undefined, true)).resolves.toEqual({ text: '' })
    await expect(loadSource('crypto', undefined, true)).resolves.toEqual({ error: '留档格式异常（第 1 行）' })
    await expect(loadSource('crypto', undefined, true)).resolves.toEqual({ error: '留档格式异常（第 1 行）' })
  })

  it('宏观参考数据读取失败时保留独立的主读数并标为中断', async () => {
    stubFetch(path => (path === 'data/late-cycle-shadow.json' ? new Response(null, { status: 404 }) : null))
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-load-error')).toBeTruthy())
    expect(statusOf('macro-posture')).toBe('broken')
    expect(screen.getByTestId('mon-latest-macro-posture').textContent).toContain('偏进攻')
    expect(card('macro-posture').textContent).toContain('月中参考读数缺失或待更新')
    expect(statusOf('vol-target')).toBe('ok')
  })

  it('宏观放弃条件的月中参考跌幅按月检查，辅助读数失效时不报进度', () => {
    const record = MONITOR_RECORDS.find(row => row.id === 'macro-posture')!
    const asOf = '2026-10-31'
    const data = { schemaVersion: 1, asOf, generatedAt: '2026-11-27T22:00:00Z',
      source: [{ id: 'test', url: null, fetchedAt: null }], status: 'complete',
      frequency: 'monthly', calendar: 'days', expectedLagDays: 45, currency: null, units: {},
      current: { month: '2026-11', values: { nearHigh: 0.70 } } }
    const read = (late: Parameters<typeof record.evaluate>[0]['late'], now = NOW) =>
      record.evaluate({ late, macro: { data: { current: { asOf: '2026-11-27', final: { tier: 'lean-offense', equityShare: 0.85 } } } } }, now).gauges[0]
    expect(read({ data })).toMatchObject({ value: '2026-11 月中，距近 12 个月高点 −30.0%',
      distance: '参考跌幅达到 25%，需用月末收盘复核', progress: 1 })
    expect(read({ data }, new Date('2026-12-15T12:00:00Z')).progress).toBe(1)
    expect(read({ data }, new Date('2026-12-16T12:00:00Z'))).toMatchObject({ value: '—', distance: '月中参考读数缺失或待更新' })
    for (const late of [undefined, { error: '读取失败', data }, { data: { ...data, status: 'partial' } },
      { data: { ...data, asOf: '2026-11-01' } }, { data: { ...data, generatedAt: '2026-11-28T13:00:00Z' } },
      { data: { ...data, current: { ...data.current, month: '2026-12' } } },
      { data: { ...data, current: { ...data.current, values: { nearHigh: null } } } }]) {
      expect(read(late)).toMatchObject({ value: '—', distance: '月中参考读数缺失或待更新' })
      expect(read(late).progress).toBeUndefined()
    }
  })

  it.each([
    { id: 'lv-timing-l110', source: 'lvTiming', bits: ['shadow'], flat: '影子空仓', invested: '影子持有沪深 300' },
    { id: 'erp-rsrs-l140', source: 'erpRsrs', bits: ['rsrs', 'cheap', 'signal'], flat: '目标仓位 空仓', invested: '目标仓位 满仓' },
  ])('$id 只按数字 0 或 1 显示仓位', ({ id, source, bits, flat, invested }) => {
    const record = MONITOR_RECORDS.find(row => row.id === id)!
    const now = new Date('2026-12-10T12:00:00Z')
    const summary = { from: '2026-12-09', through: '2026-12-09' }
    const read = (state: unknown) => record.evaluate({
      [source]: { data: { days: [['2026-12-09']], state, summary } },
    }, now)
    const all = (value: number) => Object.fromEntries(bits.map(bit => [bit, value]))
    expect(read(all(0))).toMatchObject({ status: 'ok', latest: expect.stringContaining(flat) })
    expect(read(all(1))).toMatchObject({ status: 'ok', latest: expect.stringContaining(invested) })
    const beforeStart = record.evaluate({ [source]: { data: { days: [], state: null, summary: null } } }, NOW)
    expect(beforeStart.status).toBe('pending')
    for (const state of [null, ...bits.flatMap(bit => [undefined, null, false, '0', 2].map(value => ({ ...all(0), [bit]: value })))]) {
      const evaluation = read(state)
      expect(evaluation.status).toBe('broken')
      expect(evaluation.latest).toContain('仓位无法核对')
      expect(evaluation.latest).not.toMatch(/空仓|满仓|影子持有/)
    }
  })

  it('读数停在多日以前：按巡检阈值显示滞后 / 中断', async () => {
    const etf = JSON.parse(readFileSync(resolve(PUBLIC, 'data/etf-timing.json'), 'utf8'))
    const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    stubFetch(path => {
      if (path.endsWith('vol-target-shadow.json')) return frozenVolTarget(path, '2026-11-20')
      if (path.endsWith('etf-timing.json')) return json({ ...etf, latest: { ...etf.latest, asOf: '2026-11-02' } })
      return null
    })
    render(<StrategyMonitor now={NOW} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    expect(statusOf('vol-target')).toBe('lagging')
    expect(statusOf('etf-timing')).toBe('broken')
  })

  it('逐行留档有记录时：按最新一行判断并统计覆盖进度', async () => {
    const days = ['2026-12-01', '2026-12-02', '2026-12-04']
    const lines = days.map((date, i) => JSON.stringify({
      date, k1Signal: i === 2 ? 'cash' : 'btc', close: i === 2 ? 80 : 120, ma200: 100, k1OnTime: true,
    })).join('\n')
    stubFetch(path => (path.endsWith('l039.jsonl') ? new Response(`${lines}\n`, { status: 200, headers: { 'content-type': 'text/plain' } }) : null))
    render(<StrategyMonitor now={new Date('2026-12-05T12:00:00Z')} />)
    await waitFor(() => expect(screen.getByTestId('mon-summary')).toBeTruthy())
    expect(statusOf('crypto-l039')).toBe('ok')
    expect(screen.getByTestId('mon-acc-crypto-l039').textContent).toBe('3 天留档，缺 1 天')
    expect(screen.getByTestId('mon-latest-crypto-l039').textContent).toContain('趋势关')
    expect(within(screen.getByTestId('mon-gauges-crypto-l039')).getByText(/还差 4 次/)).toBeTruthy()
  })
})

describe('前推日历的排序', () => {
  it('order="due"：按下一个复核日排，最近的在前，没写复核日的在最后；一条不少', () => {
    const list = orderRecords('due', NOW)
    expect(list).toHaveLength(MONITOR_RECORDS.length)
    const key = (d?: string): string => (d ? (d.length === 7 ? `${d}-31` : d) : '9999-99-99')
    const keys = list.map(r => key(nextReview(r.reviews, NOW)?.date))
    expect(keys).toEqual([...keys].sort())
    expect(keys[0] < keys[keys.length - 1]).toBe(true)
    // 默认仍按检验结论
    const verdictIdx = orderRecords('verdict', NOW).map(r => VERDICT_ORDER.indexOf(r.verdict.kind))
    expect(verdictIdx).toEqual([...verdictIdx].sort((a, b) => a - b))
  })
})
