import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INVEST_GROUPS } from '../../data/siteMap'
import { LAB_STUDIES } from '../../pages/StrategyLab.data'
import { VERIFIED } from '../../pages/VerifiedStrategies.data'
import { MASTERS } from '../macro-masters/masters'
import { filterRows, NO_FILTERS } from '../research-registry/model'
import type { RegistryList } from '../research-registry/useRegistry'
import { catalog } from '../short-term-theme/strategyCatalog'
import { RANKING } from '../strategy-lab/data/strategy-ranking'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { buildCatalog, inView, matches } from './catalog'

// 与生成脚本共用解析器，不依赖被 git 忽略的构建产物。
// @ts-expect-error 脚本无声明文件
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'

const read = (file: string) => readFileSync(file, 'utf8')
const { rows }: RegistryList = buildRegistry(read('docs/research/LEDGER.md'), read('docs/research/short-term-studies.csv'), { fileExists: () => true })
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
})
