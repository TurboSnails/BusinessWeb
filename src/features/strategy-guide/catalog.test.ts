import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INVEST_GROUPS } from '../../data/siteMap'
import { LAB_STUDIES } from '../../pages/StrategyLab.data'
import { VERIFIED } from '../../pages/VerifiedStrategies.data'
import { MASTERS } from '../macro-masters/masters'
import { filterRows, NO_FILTERS, type RegistryRow } from '../research-registry/model'
import type { RegistryList } from '../research-registry/useRegistry'
import { catalog } from '../short-term-theme/strategyCatalog'
import { RANKING } from '../strategy-lab/data/strategy-ranking'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { buildCatalog, inView, matches } from './catalog'
import { families } from './families'
import { shortEvidenceIssues, shortObservationSources } from './shortEvidence'

// 与生成脚本共用解析器，不依赖被 git 忽略的构建产物。
// @ts-expect-error 脚本无声明文件
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'

const read = (file: string) => readFileSync(file, 'utf8')
const { rows }: RegistryList = buildRegistry(read('docs/research/LEDGER.md'), read('docs/research/short-term-studies.csv'), { fileExists: existsSync })
const { presets } = JSON.parse(read('public/data/fundamental-quant/screen-cn.json'))
const entries = buildCatalog({ rows, presets })
const links = entries.flatMap(e => e.refs.map(r => r.to))
const search = (q: string) => entries.filter(e => matches(e, q))

describe('策略总览', () => {
  it('按实际行覆盖登记簿，不吞掉重复编号，不把短线变体重复计算', () => {
    expect(entries.flatMap(e => e.rows.map(r => r.key)).sort()).toEqual(rows.map(r => r.key).sort())
    expect(entries.filter(e => e.evidence === '待归组' && e.rows[0].date <= '2026-12-29')).toEqual([])
    expect(new Set(entries.map(e => e.title)).size).toBe(entries.length)
    for (const group of catalog) {
      const e = entries.find(r => r.title === group.title)!
      expect(e.rows.map(r => Number(r.id.slice(2)))).toEqual(group.sources)
      expect(e.tracking).toBe(group.level === '观察中')
    }
    expect(search('l093')).toHaveLength(1)
    expect(search('L-093')[0].rows.map(r => r.key)).toEqual(['L-093', 'L-093#2'])
    for (const key of ['L-093', 'L-093#2']) {
      expect(filterRows(rows, { ...NO_FILTERS, q: '=' + key }, null).map(r => r.key)).toEqual([key])
    }
  })
  it('所有研究专题、排名、原检验、监测与规则均能回到原页', () => {
    for (const study of LAB_STUDIES) expect(links, study.id).toContain('/invest/strategy-lab#' + study.id)
    for (const item of VERIFIED) expect(links).toContain('/invest/verified?tab=' + item.id)
    for (const record of MONITOR_RECORDS) expect(links).toContain('/invest/strategy-health?strategy=' + record.id)
    for (const rank of RANKING) expect(links).toContain('/invest/strategy-lab?tab=all#lab-rank-' + rank.id)
    expect(entries.filter(e => e.title.startsWith('A 股选股器'))).toHaveLength(presets.length)
    for (const row of rows.filter(r => r.verdict === '进行中')) expect(search(row.id).some(e => inView(e, '研究中'))).toBe(true)
    expect(search('L-092')[0].advice).toBe('暂不采用')
    expect(search('SPEC-CAP80')[0].advice).toBe('已归档')
  })
  it('区分来源，外部规则可查，旧名单保留原入口', () => {
    const book = read('src/pages/FirstBook.tsx')
    for (const link of links.filter(h => h.startsWith('/first-book/read/'))) {
      expect(book).toContain("file: '" + decodeURIComponent(link.slice('/first-book/read/'.length)) + "'")
    }
    for (const master of MASTERS) expect(search(master.name).some(e => inView(e, '外部方法'))).toBe(true)
    expect(search('Train Y1').some(e => e.source === '朋友')).toBe(true)
    expect(search('金融街小龙女').some(e => e.source === '博主')).toBe(true)
    expect(search('心法思道').some(e => e.source === '博主')).toBe(true)
    for (const link of INVEST_GROUPS.find(g => g.id === 'archived')!.links) expect(links).toContain(link.path)
  })
  it('未来登记立即可查，不自动推荐', () => {
    const item = { ...rows[0], key: 'L-9999', id: 'L-9999' }
    expect(buildCatalog({ rows: [...rows, item] }).find(e => matches(e, item.id))).toMatchObject({ advice: '核查资料', evidence: '待归组' })
  })

  it('候选明细可以查到对应策略，来源改变后撤下旧明细和观察建议', () => {
    expect(search('保留前推记账')).toEqual(search('L-038'))
    const stale = buildCatalog({ rows: rows.map(r => r.id === 'L-038' ? { ...r, sourceSha256: 'c'.repeat(64) } : r) })
    expect(stale.some(e => matches(e, 'turnover_vol_20d'))).toBe(true)
    expect(stale.some(e => matches(e, '保留前推记账'))).toBe(false)
    expect(stale.find(e => matches(e, 'L-038'))?.advice).toBe('核查资料')
  })

  it('风格轮动的历史与后续确认分开列出，原文变动时撤下分项、暂停观察建议', () => {
    const entry = search('L-042')[0]
    expect(entry.advice).toBe('只观察')
    const style = entry.rows.find(row => row.key === 'L-042')!
    expect(style.verdict).toBe('部分成立')
    expect(style.review?.breakdown?.parts).toHaveLength(4)
    expect(search('后续确认 · R1 取最强三条')).toContain(entry)
    const stale = buildCatalog({ rows: rows.map(row => row.key === 'L-042' ? { ...row, sourceSha256: 'b'.repeat(64) } : row) })
    const changed = stale.find(e => e.title === entry.title)!
    expect(changed.advice).toBe('核查资料')
    expect(changed.note).toContain('L-042')
    expect(changed.rows.find(row => row.key === 'L-042')?.review?.breakdown).toBeUndefined()
  })

  it('同批四合一的依据失效时，暂停整组观察建议，保留其他候选的原判', () => {
    const stale = buildCatalog({ rows: rows.map(r => r.id === 'L-043' ? { ...r, sourceSha256: 'c'.repeat(64) } : r) })
    const entry = stale.find(e => matches(e, 'L-038'))
    expect(entry?.advice).toBe('核查资料')
    expect(entry?.note).toContain('L-043')
    expect(entry?.rows.find(r => r.id === 'L-038')?.review?.breakdown?.parts).toHaveLength(3)
  })

  it('完整登记保留原建议，描述性研究可提供核查依据', () => {
    for (const family of families) expect(entries.find(entry => entry.title === family.title)?.advice, family.title).toBe(family.advice)
    const harbor = search('L-098')[0]
    expect(harbor.rows.find(row => row.id === 'L-111')?.verdict).toBe('未能归类')
    expect(harbor.originalPass).toBe(true)
    expect(search('L-093')[0]).toMatchObject({ advice: '只观察', originalPass: false })
    expect(search('L-152')[0].advice).toBe('只观察')
    expect(search('L-149')[0].advice).toBe('只观察')
    expect(search('L-030')[0].advice).toBe('暂不采用')
    expect(search('L-085')[0].advice).toBe('暂不采用')
    expect(search('L-007')[0].advice).toBe('只观察')
    expect(search('L-112')[0].advice).toBe('只观察')
    for (const e of entries.filter(e => e.rows.length && ['优先了解', '有条件参考'].includes(e.advice))) {
      expect(e.rows.every(r => r.verdict === '不通过'), e.title).toBe(false)
    }
  })

  it('按原编号只找出各自的管理期货研究，区分历史检验和当前建议', () => {
    const leveraged = search('L-055')
    expect(leveraged).toHaveLength(1)
    expect(leveraged[0]).toMatchObject({ advice: '暂不采用', originalPass: true })
    expect(leveraged[0].rows.map(row => row.key)).toEqual(['L-055'])
    expect(leveraged[0].refs.map(ref => ref.to)).toEqual(expect.arrayContaining(['/invest/verified?tab=mf', '/invest/verified?tab=refill']))
    expect(search('L-078')[0]).toMatchObject({ advice: '有条件参考', tracking: true })
    expect(search('L-086')[0]).toBe(search('L-078')[0])
  })

  it.each(['L-093', 'L-093#2'])('缺少 %s 时双低只供核查，另一条原登记仍保留', key => {
    const entry = buildCatalog({ rows: rows.filter(row => row.key !== key) }).find(entry => entry.title === '可转债双低轮动')!
    expect(entry.advice).toBe('核查资料')
    expect(entry.note).toContain(`缺少登记 ${key}`)
    expect(entry.rows.map(row => row.key)).toEqual([key === 'L-093' ? 'L-093#2' : 'L-093'])
    expect(entry.refs.some(ref => ref.to === '/invest/cbond-double-low-guide')).toBe(true)
  })

  it('缺少优先了解组依赖的复核行时只供核查', () => {
    const entry = buildCatalog({ rows: rows.filter(row => row.key !== 'L-156') }).find(entry => matches(entry, 'L-154'))!
    expect(search('L-154')[0].simulated).toBe(true)
    expect(entry).toMatchObject({ advice: '核查资料', simulated: false })
    expect(entry.note).toContain('缺少登记 L-156')
    expect(entry.evidence).not.toContain('作者模拟采用')
    expect(entry.rows.find(row => row.key === 'L-154')?.conclusion).toBe(rows.find(row => row.key === 'L-154')?.conclusion)
  })

  it('短线观察组缺少执行复核时，暂停本组并保留其他组', () => {
    const missing = buildCatalog({ rows: rows.filter(row => row.key !== 'L-326') })
    const entry = missing.find(e => matches(e, 'L-267'))!
    expect(entry).toMatchObject({ advice: '核查资料', tracking: false })
    expect(entry.note).toContain('缺少登记 L-326')
    expect(missing.find(e => matches(e, 'L-265'))).toMatchObject({ advice: '只观察', tracking: true })
  })

  it('短线观察组任一原研究、反例或复核变更后，暂停该组并保留登记', () => {
    const observations = catalog.filter(group => group.level === '观察中')
    for (const group of observations) {
      expect(shortObservationSources(group.sources[0])).toEqual(group.sources)
      expect(shortEvidenceIssues(rows, group.sources)).toEqual([])
      for (const id of group.sources) {
        const key = 'L-' + id
        const current = buildCatalog({ rows: rows.map(row => row.key === key ? { ...row, sourceSha256: 'c'.repeat(64) } : row) })
        const entry = current.find(e => e.title === group.title)!
        expect(entry, key).toMatchObject({ advice: '核查资料', tracking: false })
        expect(entry.note).toContain(key + ' 完整登记或明细与复核时不一致')
        expect(entry.rows.map(row => row.key)).toContain(key)
        const unaffected = observations.filter(other => other !== group)
        for (const other of unaffected) expect(current.find(e => e.title === other.title)?.advice).toBe('只观察')
      }
    }
  })

  it('短线观察组的已复核依据不可被增删、重号或其他研究顶替', () => {
    const sources = shortObservationSources(267)
    const unrelated = rows.find(row => row.key === 'L-270')!
    expect(shortEvidenceIssues(rows, [...sources, 270])).toContain('L-270 新增观察依据尚未复核')
    expect(shortEvidenceIssues(rows, sources.filter(id => id !== 351))).toContain('L-351 从观察组移除，需核对其影响')
    expect(shortEvidenceIssues(rows, [270])).toContain('L-270 观察组尚未复核')
    expect(shortEvidenceIssues(rows, [...sources, 351])).toContain('短线观察组包含重复依据')

    const original = rows.find(row => row.key === 'L-351')!
    const entries = buildCatalog({ rows: [...rows, { ...original, key: 'L-351#2' }] })
    const entry = entries.find(e => matches(e, 'L-267'))!
    expect(entry).toMatchObject({ advice: '核查资料', tracking: false })
    expect(entry.note).toContain('L-351 编号异常重复')
    const newRow = { ...unrelated, id: 'L-999', key: 'L-999' }
    expect(buildCatalog({ rows: [...rows, newRow] }).find(e => matches(e, 'L-267'))).toMatchObject({ advice: '只观察', tracking: true })
  })

  it('短线明细单独更正并重新生成登记后，原登记摘要不变也暂停观察', () => {
    const studies = read('docs/research/short-term-studies.csv')
    const changed = studies.replace(/^"L-351".*$/m, line => line.replace('未改变期指交易规则。', '该对照的执行时点需要另行核对。'))
    const revised: RegistryList = buildRegistry(read('docs/research/LEDGER.md'), changed, { fileExists: existsSync })
    const original = rows.find(row => row.key === 'L-351')!
    const updated = revised.rows.find(row => row.key === original.key)!
    expect(updated.conclusion).toBe(original.conclusion)
    expect(updated.verdict).toBe(original.verdict)
    expect(updated.sourceSha256).not.toBe(original.sourceSha256)
    const entry = buildCatalog(revised).find(e => matches(e, 'L-267'))!
    expect(entry).toMatchObject({ advice: '核查资料', tracking: false })
    expect(entry.note).toContain('L-351 完整登记或明细与复核时不一致')
  })

  it('重建索引后识别尚未加入目录的同组登记，只暂停对应观察组', () => {
    const ledger = read('docs/research/LEDGER.md')
    const studies = read('docs/research/short-term-studies.csv')
    const newLedgerRow = ledger.split('\n').find(line => line.startsWith('| L-351 |'))!.replace('| L-351 |', '| L-999 |')
    const newStudy = studies.split('\n').find(line => line.startsWith('"L-351",'))!.replace('"L-351",', '"L-999",')
    const reparse = (study: string): RegistryList => buildRegistry(ledger + '\n' + newLedgerRow, studies + '\n' + study, { fileExists: existsSync })
    const sameGroup = reparse(newStudy)
    const title = '春节六日做多中证 500、做空沪深 300'
    expect(sameGroup.rows.find(row => row.key === 'L-999')?.shortGroup).toBe(title)
    const entries = buildCatalog(sameGroup)
    expect(entries.find(e => e.title === title)).toMatchObject({ advice: '核查资料', tracking: false })
    expect(entries.find(e => e.title === title)?.note).toContain('L-999 新增观察依据尚未复核')
    expect(entries.find(e => matches(e, 'L-265'))?.advice).toBe('只观察')
    expect(entries.find(e => matches(e, 'L-999'))?.evidence).toBe('待归组')

    const otherGroup = reparse(newStudy.replace(title, '股指期货贴水、展期与替换 ETF'))
    expect(buildCatalog(otherGroup).find(e => e.title === title)?.advice).toBe('只观察')
  })

  it('复核缺失时只暂停依赖该复核的建议，原检验和前推不混为一谈', () => {
    const stale = buildCatalog({ rows: rows.filter(r => r.key !== 'L-157') })
    for (const id of ['L-078', 'L-093', 'L-098', 'L-152']) {
      const entry = stale.find(e => matches(e, id))!
      expect(entry.advice, id).toBe('核查资料')
      expect(entry.note).toContain('缺少登记 L-157')
    }
    const harbor = stale.find(e => matches(e, 'L-098'))!
    expect(harbor).toMatchObject({ simulated: false, originalPass: false })
    expect(harbor.evidence).not.toMatch(/作者模拟采用|含原检验通过项/)
    expect(harbor.rows.find(r => r.key === 'L-098')?.verdict).toBe('通过类')
    expect(harbor.refs.find(ref => ref.to === '/invest/verified?tab=hk-dividend')?.label).toContain(' · 原检验')
    expect(stale.find(e => matches(e, 'L-055'))?.advice).toBe('暂不采用')
    const revised = buildCatalog({ rows: rows.map(r => r.key === 'L-055' ? { ...r, sourceSha256: undefined } : r) })
    const unverified = revised.find(e => matches(e, 'L-055'))!
    expect(unverified).toMatchObject({ advice: '暂不采用', originalPass: false })
    expect(unverified.note).toContain('L-055 完整登记或明细与复核时不一致')
    expect(unverified.note).not.toContain('通过（历史）')
    expect(unverified.refs.find(ref => ref.to === '/invest/verified?tab=mf')?.label).toContain('核对原检验')
    const changed = buildCatalog({ rows: rows.map(r => r.key === 'L-086' ? { ...r, verdict: '不通过' } : r) })
    expect(search('L-078')[0]).toMatchObject({ simulated: true, originalPass: true })
    const refill = changed.find(e => matches(e, 'L-078'))!
    expect(refill).toMatchObject({ advice: '核查资料', simulated: false, originalPass: false })
    expect(refill.refs.find(ref => ref.to === '/invest/verified?tab=refill')?.label).toContain(' · 原检验')
    expect(changed.find(e => matches(e, 'L-098'))).toMatchObject({ advice: '有条件参考', originalPass: true })
  })

  it.each<[string, Partial<RegistryRow>]>([
    ['登记结论与原检验标记不一致', { verdict: '不通过' }],
    ['有登记警告', { warnings: ['登记表列数异常'] }],
  ])('原检验记录%s时撤下通过标记并保留原文', (reason, replacement) => {
    const entry = buildCatalog({ rows: rows.map(row => row.key === 'L-098' ? { ...row, ...replacement } : row) }).find(entry => matches(entry, 'L-098'))!
    expect(entry).toMatchObject({ advice: '核查资料', originalPass: false })
    expect(entry.note).toContain(reason)
    expect(entry.evidence).not.toContain('含原检验通过项')
    expect(entry.refs.find(ref => ref.to === '/invest/verified?tab=hk-dividend')?.label).toContain('核对原检验')
    expect(entry.rows.find(row => row.key === 'L-098')?.links).toEqual(rows.find(row => row.key === 'L-098')?.links)
  })

  it('同号附加行不继承原检验，异常重复时整组只供核查', () => {
    const original = rows.find(row => row.key === 'L-098')!
    const entry = buildCatalog({ rows: [...rows, { ...original, key: 'L-098#2' }] }).find(entry => matches(entry, original.id))!
    expect(entry).toMatchObject({ advice: '核查资料', originalPass: false })
    expect(entry.note).toContain('L-098 编号异常重复')
    expect(entry.rows.map(row => row.key)).toContain('L-098#2')
  })
})

describe('目录沿用复核后的前推结果', () => {
  const failed = {key: 'cbond', state:'failed', asOf:'2029-12-03', tracking:false, detail:'2029-12-03 前推不成立'} as const

  it('同号原检验仍保留，已终判项目不再因旧登记显示为跟踪中', () => {
    const groups = buildCatalog({rows}, undefined, {cbond:failed})
    const entry = groups.find(e => matches(e, 'L-093#2'))!
    expect(entry.rows.map(r => r.key)).toEqual(['L-093', 'L-093#2'])
    expect(entry).toMatchObject({advice:'暂不采用', tracking:false})
    expect(matches(entry, '前推不成立')).toBe(true)
    expect(entry.evidence).toContain('L-093#2 2029-12-03 前推不成立')
    expect(groups.find(e => matches(e, 'L-078'))!.advice).toBe('核查资料')
    expect(groups.find(e => matches(e, 'L-098'))!.advice).toBe('有条件参考')
    const mixed = groups.find(e => matches(e, 'L-137'))!
    expect(mixed.advice).toBe('只观察')
    expect(mixed.evidence).toContain('L-139 正在核对前推记录')
  })

  it('回补一项失败，暂停组合建议并保留另一项进度。同类独立试验分别列示', () => {
    const groups = buildCatalog({rows}, undefined, {
      refill:{...failed, key:'refill', tracking:true, detail:'谷底回补 · 前推不成立'},
      limitdown:{...failed, key:'limitdown'}, turbMf:{...failed, key:'turbMf', tracking:true, state:'pending', detail:'等待终判'},
    })
    expect(groups.find(e => matches(e, 'L-078'))).toMatchObject({advice:'暂不采用', tracking:true, originalPass:true})
    const separate = groups.find(e => matches(e, 'L-087'))!
    expect(separate).toMatchObject({advice:'只观察', tracking:true})
    expect(separate.evidence).toMatch(/L-087 .*前推不成立.*L-138 等待终判/)
  })

  it('复核通过也不自动升级，只有描述的结果收紧建议', () => {
    const groups = buildCatalog({rows}, undefined, {
      cbond:{...failed, state:'confirmed', detail:'前推确认'},
      refill:{...failed, key:'refill', state:'limited', detail:'仅描述'},
    })
    expect(groups.find(e => matches(e, 'L-093'))).toMatchObject({advice:'只观察', tracking:false})
    expect(groups.find(e => matches(e, 'L-078'))).toMatchObject({advice:'只观察', tracking:false})
  })
})
