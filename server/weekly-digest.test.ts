// 周报计划 section：无金额、失败隔离、context 不单独发信、sentLog 非 ok 省略
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createWeeklyDigest } from './weekly-digest'
import { createEmptyPlan } from '../src/features/investment-plan/types'
import type { PlanWeeklyFacts } from '../src/features/investment-plan/weekly'

const NOW = new Date('2026-11-16T00:10:00Z')
const ENV = {
  CRON_SECRET: 'x',
  SUPABASE_URL: 'https://demo.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_x',
  GMAIL_USER: 'a@example.com',
  GMAIL_APP_PASSWORD: 'pw',
  ALERT_EMAIL_TO: 'b@example.com',
}

function res() {
  return {
    code: 0,
    body: null as unknown,
    status(n: number) {
      this.code = n
      return this
    },
    json(b: unknown) {
      this.body = b
      return this
    },
  }
}

type DigestBody = {
  plan: unknown
  wouldSend?: boolean
  notes: string[]
  sentLog?: string
  summary: { sections: Array<{ id: string; context?: boolean; lines: Array<{ text: string; kind: string }> }> }
}

const repo = () => ({
  snapshot: async () => [],
  sent: async () => new Set<string>(),
  claim: async (rows: { fingerprint: string }[]) => new Set(rows.map(r => r.fingerprint)),
  release: async () => undefined,
  loggedFingerprints: async () => [],
})

describe('weekly-digest plan section', () => {
  it('默认无计划 / 失败隔离不影响原周报；context 不单独发信', async () => {
    const facts: PlanWeeklyFacts = {
      snapshotDate: '2026-11-14',
      dueDate: '2026-11-16',
      upcomingDate: null,
      deferred: false,
    }
    const digest = createWeeklyDigest({
      env: ENV,
      now: () => NOW,
      log: { info() {}, warn() {}, error() {} },
      site: 'https://example.test',
      logTable: 'businessweb_candidate_alert_log',
      fetchJson: async () => null,
      repository: repo,
      isLogMissing: () => false,
      send: async () => {
        throw new Error('should not send')
      },
      loadPlanFacts: async () => ({ facts }),
    })
    const r = res()
    await digest(r, true)
    expect(r.code).toBe(200)
    const b1 = r.body as DigestBody
    expect(b1.plan).toEqual({
      dueDate: '2026-11-16',
      upcomingDate: null,
      deferred: false,
      snapshotDate: '2026-11-14',
    })
    expect(b1.wouldSend).toBe(false) // 仅 context，无变化项
    expect(JSON.stringify(b1)).not.toMatch(/fen|amount|token|Bearer|schemaVersion.:1,.id/i)

    const fail = createWeeklyDigest({
      env: ENV,
      now: () => NOW,
      log: { info() {}, warn() {}, error() {} },
      site: 'https://example.test',
      logTable: 't',
      fetchJson: async () => null,
      repository: repo,
      isLogMissing: () => false,
      send: async () => undefined,
      loadPlanFacts: async () => {
        throw new Error('boom')
      },
    })
    const r2 = res()
    await fail(r2, true)
    const b2 = r2.body as DigestBody
    expect(r2.code).toBe(200)
    expect(b2.plan).toBeNull()
    expect(b2.notes.some(n => n.includes('站长计划'))).toBe(true)
  })

  it('sentLog missing 时省略 plan', async () => {
    const digest = createWeeklyDigest({
      env: ENV,
      now: () => NOW,
      log: { info() {}, warn() {}, error() {} },
      site: 'https://example.test',
      logTable: 't',
      fetchJson: async () => null,
      repository: () => ({
        ...repo(),
        sent: async () => {
          const err = new Error('missing') as Error & { code?: string }
          err.code = 'PGRST205'
          throw err
        },
      }),
      isLogMissing: () => true,
      send: async () => undefined,
      loadPlanFacts: async () => ({
        facts: { snapshotDate: '2026-11-14', dueDate: '2026-11-16', upcomingDate: null, deferred: false },
      }),
    })
    const r = res()
    await digest(r, true)
    const b = r.body as DigestBody
    expect(b.plan).toBeNull()
    expect(b.sentLog).toBe('missing')
  })

  it('dryRun / 摘要无 PlanDocument 金额字段', async () => {
    void createEmptyPlan('2026-11-14T00:00:00.000Z', 'secret-plan')
    const load = vi.fn(async () => ({
      facts: {
        snapshotDate: '2026-11-14',
        dueDate: null as string | null,
        upcomingDate: '2026-11-18',
        deferred: true,
      },
    }))
    const digest = createWeeklyDigest({
      env: ENV,
      now: () => NOW,
      log: { info() {}, warn() {}, error() {} },
      site: 'https://example.test',
      logTable: 't',
      fetchJson: async () => null,
      repository: repo,
      isLogMissing: () => false,
      send: async () => undefined,
      loadPlanFacts: load,
    })
    const r = res()
    await digest(r, true)
    const body = r.body as DigestBody
    const raw = JSON.stringify(body)
    expect(raw).not.toContain('9999')
    expect(raw).not.toContain('secret-plan')
    expect(body.summary.sections.find(s => s.id === 'plan')?.context).toBe(true)
    expect(body.summary.sections.find(s => s.id === 'plan')?.lines[0].text).toContain('未来 7 天内有检查日')
    expect(body.summary.sections.find(s => s.id === 'plan')?.lines[0].text).toContain('暂缓')
  })
})

describe('weekly-digest 端到端：真实持仓走完整读取路径', () => {
  it('站长持仓（含金额、份额、成本）经私有表读取 → 周报邮件与 dryRun 里都没有任何金额', async () => {
    const { ownerPlanDocument } = await import('../src/features/investment-plan/ownerPortfolio')
    const { loadOwnerPlanWeeklyFacts } = await import('./weekly-digest')
    const doc = {
      ...ownerPlanDocument(),
      notifications: { ownerWeeklyEnabled: true },
      review: { id: 'rev-e2e', anchor: '2026-11-18', intervalMonths: 6, completedDates: [], calendarSequence: 1, mode: 'calendar-check-band-act' as const },
    }
    // 金额类字符串：人民币市值、美元金额 / 成本、份额
    const secrets = new Set<string>()
    for (const r of doc.research) {
      if (r.mark.value) secrets.add(r.mark.value.amount)
      if (r.holding) for (const v of [r.holding.amount, r.holding.cost, r.holding.shares]) if (v && v.length >= 4) secrets.add(v)
    }
    expect(secrets.size).toBeGreaterThan(20)
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{ payload: doc, updated_at: '2026-11-15T08:00:00Z' }]), { status: 200 }))
    const loadPlanFacts = (today: string) => loadOwnerPlanWeeklyFacts(ENV, today, fetchImpl as unknown as typeof fetch)
    const facts = await loadPlanFacts('2026-11-16')
    expect(facts.facts?.upcomingDate).toBe('2026-11-18')

    const mails: { subject: string; text: string; html: string }[] = []
    const make = () => createWeeklyDigest({
      env: ENV, now: () => NOW, log: { info() {}, warn() {}, error() {} }, site: 'https://example.test', logTable: 't',
      // 用仓库里真实的数据文件生成一封完整周报（信号台账、牛熊周期、宏观等）
      fetchJson: async (url: string) => {
        const name = url.slice(url.indexOf('/data/') + '/data/'.length)
        try { return JSON.parse(readFileSync(`public/data/${name}`, 'utf8')) } catch { return null }
      },
      repository: repo, isLogMissing: () => false,
      send: async m => { mails.push(m) }, loadPlanFacts,
    })
    const dry = res()
    await make()(dry, true)
    const sent = res()
    await make()(sent, false)
    expect(mails).toHaveLength(1)
    const outputs = [JSON.stringify(dry.body), JSON.stringify(sent.body), mails[0].subject, mails[0].text, mails[0].html]
    expect(mails[0].text).toContain('未来 7 天内有检查日')
    for (const out of outputs) {
      for (const s of secrets) expect(out, `泄露金额 ${s}`).not.toContain(s)
      expect(out).not.toMatch(/AVGO|CBRS|博通|美元现金/)
    }
  })
})
