import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { loadCompanies, type Company } from './companies'
import { BIG_REPORT, bigRows } from './coverage202612/priorityBig'
import { EVENT_REPORT, eventRows } from './coverage202612/priorityEvent'
import { HK2_REPORT, hk2Rows } from './coverage202612/priorityHk2'
import { POOL_REPORT, poolRows } from './coverage202612/priorityPool'
import { FIN_REPORT, finRows } from './coverage202612/priorityFin'
import { HK_REPORT, hkRows } from './coverage202612/priorityHk'
import { COND_REPORT, condRows } from './coverage202612/priorityCond'
import { LEAD_REPORT, leadRows } from './coverage202612/priorityLead'
import { PLAIN_REPORT } from './coverage202612/priorityPlain'
import { plainRows } from './coverage202612/priorityPlain2'
import { RADAR_REPORT } from './coverage202612/priorityRadar'
import { radarRows } from './coverage202612/priorityRadarRows'
import { BLUE_REPORT } from './coverage202612/priorityBlue'
import { blueRows } from './coverage202612/priorityBlueRows'
import { LAST_REPORT } from './coverage202612/priorityLast'
import { lastRows } from './coverage202612/priorityLastRows'
import { laterRows } from './coverage202612/laterBatches'
import { scenarioPriceText } from './scenarioPrice'

const directory = 'public/research/hk-2026-10-07'
const read = (name: string) => JSON.parse(readFileSync(resolve(directory, name), 'utf8'))
let companies: Company[]
/** 2026-12-24 按最新披露复核、换了情景和报告的：priorityHk.ts 十一家、priorityBig.ts 六家、priorityEvent.ts 药明康德、priorityHk2.ts 十六家、priorityPool.ts 舜宇、priorityFin.ts 十四家、priorityCond.ts 九家、priorityLead.ts 新东方 */
const REVIEWED = new Map([[hkRows, HK_REPORT], [bigRows, BIG_REPORT], [eventRows, EVENT_REPORT], [hk2Rows, HK2_REPORT], [poolRows, POOL_REPORT], [finRows, FIN_REPORT], [condRows, COND_REPORT], [leadRows, LEAD_REPORT], [plainRows, PLAIN_REPORT], [radarRows, RADAR_REPORT], [blueRows, BLUE_REPORT], [lastRows, LAST_REPORT]].flatMap(([rows, report]) =>
  (rows as typeof hkRows).filter(s => s.key.startsWith('hk:')).map(s => [s.key.slice(3), report as string] as const)).concat(laterRows.filter(s => s.key.startsWith('hk:')).map(s => [s.key.slice(3), s.report] as const)))
// 换过结论的公司：10-07 的结论移入存档行。腾讯先按三季报换过一次（financialOverrides.ts），10-07 的在「更早结论」行
const judgmentOf = (c: Company) => (c.metrics.find(([label]) => label.startsWith('上轮存档·更早结论')) ?? c.metrics.find(([label]) => label === '上轮结论存档'))?.[1] ?? c.headline
beforeAll(async () => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => JSON.parse(readFileSync(resolve('public/data/hk.json'), 'utf8')) }))
  companies = await loadCompanies('hk')
})

describe('港股本轮研究不会被历史手工页和筛选数据覆盖', () => {
  it('2026-10-07 的 127 家手工研究页仍完整；程序化初筛可并存于研究池', () => {
    const audit = read('audit.json')
    const screened = companies.filter(c => c.auto && !c.reviewed && !c.researchReport)
    expect(companies.length).toBeGreaterThanOrEqual(127)
    expect(new Set(companies.map(c => c.code)).size).toBe(companies.length)
    expect(audit.companies).toHaveLength(127)
    expect(companies.filter(c => c.metrics.some(([label]) => label === '上轮结论存档')).map(c => c.code).sort()).toEqual([...REVIEWED.keys()].sort())
    for (const row of audit.companies) {
      const company = companies.find(c => c.code === row.code)!
      expect(judgmentOf(company)).toContain(row.judgment)
      expect(company.metrics.find(([key]) => key === '价格锚点')?.[1]).toMatch(/\d{4}-\d{2}-\d{2}T/)
      expect(company.metrics.find(([key]) => key === '价格锚点')?.[1]).toContain('非交易所认证收盘')
      const reviewed = REVIEWED.get(row.code)
      expect(company.researchReport).toBe(reviewed ? `${reviewed}#hk-${row.code}` : `research/hk-2026-10-07/${row.code}.html`)
      expect(existsSync(resolve('public', company.researchReport!.split('#')[0]))).toBe(true)
      expect(company.discipline?.zone).toContain(reviewed ? '不是叫你到了就买' : '[MISSING]')
      expect(company.scenarios).toHaveLength(3)
      expect(company.ratioNote).toMatch(/不认证|未认证/)
      const report = readFileSync(resolve(directory, `${row.code}.md`), 'utf8')
      expect([...report.matchAll(/^## \d+ ·/gm)]).toHaveLength(15)
      expect(report).toContain(row.filing)
      expect(report.trim()).toMatch(/本报告仅供研究参考，不构成个人投资建议。$/)
      expect(row.certified).toBe(false)
    }
    expect(read('batches.json').every((b: { codes: string[] }) => b.codes.length >= 3 && b.codes.length <= 5)).toBe(true)
    expect(read('batches.json').flatMap((b: { codes: string[] }) => b.codes).sort()).toEqual(audit.companies.map((c: { code: string }) => c.code).sort())
    // 按恒生官方当期名单补入的 13 家（2026-11-27）均已有手工研究页；仍为程序化初筛的公司不编造情景价
    for (const code of ['03750', '02513', '00100', '00020', '09660', '01698', '09863', '09903', '01519', '02338', '03993', '06181', '09901']) {
      const c = companies.find(x => x.code === code)!
      expect(c.auto, code).toBeFalsy()
      expect(c.scenarios, code).toHaveLength(3)
      // 09660 地平线：2026-12-06 智能驾驶研究笔记补了 EV/S 情景（HK$1.74 / 3.10 / 5.34，未认证），其余仍不编造情景价
      if (REVIEWED.has(code)) expect(c.scenarios!.every(s => scenarioPriceText(s.price).includes('估值初稿')), code).toBe(true) // 宁德、洛钼港股 12-24 已复核
      else if (code === '09660') expect(c.scenarios!.map(s => scenarioPriceText(s.price))).toEqual(['HK$1.74（研究假设，未认证）', 'HK$3.10（研究假设，未认证）', 'HK$5.34（研究假设，未认证）'])
      else expect(c.scenarios!.every(s => scenarioPriceText(s.price).includes('[MISSING]')), code).toBe(true)
      expect(c.rating, code).not.toMatch(/^未估值/)
    }
    for (const c of screened) {
      expect(c.scenarios?.some(s => /\d/.test(scenarioPriceText(s.price)) && !/MISSING/.test(scenarioPriceText(s.price))) ?? false).toBe(false)
      // 程序化初筛自己不给评级；专题笔记有评级的（如 09880 优必选）显示笔记评级，库内评级留在 libraryRating
      expect(c.libraryRating ?? c.rating, c.code).toMatch(/^未估值/)
    }
  })

  it('extra.ts中的REIT/药明历史结论不会复活；财年、列序与处罚修正保留', () => {
    const find = (code: string) => companies.find(c => c.code === code)!
    expect(find('00823').rating).toBe('观察')
    expect(find('00823').metrics.find(([k]) => k.startsWith('上轮存档·原件财务核读'))?.[1]).toContain('DPU2.5361')
    expect(find('02269').headline).toContain('事实已复核')
    expect(find('02359').metrics.find(([k]) => k === '上轮结论存档')?.[1]).toContain('事实已复核') // 12-25 换了新结论，旧结论留档
    expect(find('00823').metrics.find(([k]) => k === '上轮结论存档')?.[1]).toContain('观察') // 12-26 换了新结论，旧结论留档
    expect(find('00241').metrics.find(([k]) => k.startsWith('上轮存档·财报期'))?.[1]).toContain('2026-03-31的全年')
    expect(find('02015').metrics.find(([k]) => k === '原件财务核读')?.[1]).toContain('2026放右')
    expect(find('09961').pitfalls?.join(' ')).toContain('罚款 35.21 亿')
    expect(find('09866').pitfalls?.join(' ')).toContain('交割后预期持股30%')
    expect(find('00939').metrics.find(([k]) => k === '上轮结论存档')?.[1]).toContain('实际4.62%') // 12-25 换了新结论，旧结论留档
  })

  it('数值草案不能冒充完整两方法估值，缺少价格者保持缺失', () => {
    const models = read('models.json')
    expect(Object.values(models).filter((m: any) => m.numericDraft)).toHaveLength(8)
    expect(models['00939'].bvpsCny).toBe(13.69)
    expect(models['01288'].bvpsCny).toBe(8.17)
    expect(models['00823'].nav).toBe(57.75)
    const auditRows = read('audit.json').companies as Array<{ code: string; judgment: string }>
    for (const row of auditRows) {
      const company = companies.find(c => c.code === row.code)!
      expect(judgmentOf(company)).toContain(row.judgment)
      const model = models[company.code]
      expect(model.certified).toBe(false)
      expect(model.independentMethodsClosed).toBe(false)
      const prices = company.scenarios?.map(s => Number((scenarioPriceText(s.price).match(/[0-9][0-9,]*(?:\.[0-9]+)?/) || [''])[0].replace(/,/g, '')))
      const allMissing = company.scenarios?.every(s => scenarioPriceText(s.price).includes('[MISSING]'))
      const allDraftIncreasing = company.scenarios?.every(s => scenarioPriceText(s.price).includes('估值初稿')) && prices![0] < prices![1] && prices![1] < prices![2]
      const unresolvedLoss = ['00881', '00960', '01997', '03323', '03690', '09888'].includes(company.code)
      expect(allMissing || allDraftIncreasing || unresolvedLoss).toBe(true)
      if (model.numericDraft) {
        expect(model.bear).toBeLessThan(model.base)
        expect(model.base).toBeLessThan(model.bull)
      }
    }
    for (const code of ['01958', '02015', '02238', '09866']) {
      expect(companies.find(c => c.code === code)?.rating).toBe('回避')
    }
    // 小鹏 H：港股估值层规则结果为回避，2026-12-06 智能驾驶笔记（9868.HK / XPEV）评为观察，公司库按笔记，原评级留在 libraryRating
    expect(companies.find(c => c.code === '09868')).toMatchObject({ rating: '观察', libraryRating: '回避' })
    for (const code of ['00881', '00960', '01997', '03323', '03690', '09888', '00823']) {
      expect(companies.find(c => c.code === code)?.rating).toBe('观察')
    }
  })
})
