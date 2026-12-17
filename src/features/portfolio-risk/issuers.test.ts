import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { excludedIssuerPairs, issuerGroups, sanitizeIssuerGroups } from './issuers'
import raw from './issuers.json'

const read = (p: string) => JSON.parse(readFileSync(resolve(p), 'utf8'))
const ahRows: { aCode: string; hCode: string }[] = read('public/data/ths-tab-hk.json').ah.rows
const master: { id: string; related?: { id: string; rel: string; source: string }[] }[] = read('public/data/security-master.json').records
const ahPairs = new Set(ahRows.map(r => `cn:${r.aCode}|hk:${r.hCode}`))

describe('issuerGroups', () => {
  it('静态数据全部通过校验（无组被跳过）', () => {
    expect(issuerGroups).toHaveLength(raw.length)
    expect(issuerGroups.length).toBeGreaterThanOrEqual(200)
  })

  it('组内每市场只有一只；组间不重复；有出处', () => {
    const seen = new Set<string>()
    for (const g of issuerGroups) {
      const markets = g.keys.map(k => k.split(':')[0])
      expect(new Set(markets).size).toBe(markets.length)
      expect(g.source).not.toBe('')
      for (const k of g.keys) {
        expect(seen.has(k), k).toBe(false)
        seen.add(k)
      }
    }
  })

  it('A+H 组的 cn/hk 对必须在 ths-tab-hk.json 对照表里（不凭同名）', () => {
    for (const g of issuerGroups) {
      const cn = g.keys.find(k => k.startsWith('cn:'))
      const hk = g.keys.find(k => k.startsWith('hk:'))
      if (cn && hk) expect(ahPairs.has(`${cn}|${hk}`), g.name).toBe(true)
    }
    // 新上市关系须先核对身份，不能要求冻结映射包含日更文件今后新增的每行。
    expect(issuerGroups.some(g=>g.keys.includes('cn:601318') && g.keys.includes('hk:02318'))).toBe(true)
  })

  it('ADR+港股组：security-master 有对应 US+HK 关系且出处为 SEC 原件链接', () => {
    const rel = new Map<string, string>()
    for (const r of master) for (const x of r.related ?? []) if (x.rel === 'US+HK') rel.set(`${r.id}|${x.id}`, x.source)
    const adr = issuerGroups.filter(g => g.keys.some(k => k.startsWith('us:')))
    expect(adr.length).toBeGreaterThanOrEqual(15)
    for (const g of adr) {
      const us = g.keys.find(k => k.startsWith('us:'))!.slice(3)
      const hk = g.keys.find(k => k.startsWith('hk:'))!.slice(3)
      const src = rel.get(`HK.${hk}|US.${us}`)
      expect(src, g.name).toMatch(/^https:\/\/www\.sec\.gov\//)
      expect(g.source, g.name).toContain(src!)
    }
  })

  it('覆盖阿里巴巴、中芯国际、比亚迪、百济三地', () => {
    const find = (k: string) => issuerGroups.find(g => g.keys.includes(k))
    expect(find('us:BABA')?.keys).toContain('hk:09988')
    expect(find('cn:688981')?.keys).toContain('hk:00981')
    expect(find('cn:002594')?.keys).toContain('hk:01211')
    expect([...(find('us:ONC')?.keys ?? [])].sort()).toEqual(['cn:688235', 'hk:06160', 'us:ONC'])
  })

  it('拒绝非同一法人：中国联通、阿里健康、比亚迪电子、腾讯控股', () => {
    const all = issuerGroups.flatMap(g => g.keys)
    expect(all).not.toContain('cn:600050')
    expect(all).not.toContain('hk:00762')
    expect(all).not.toContain('hk:00241')
    expect(all).not.toContain('hk:00285')
    expect(all).not.toContain('hk:00700')
    expect(excludedIssuerPairs.some(e => e.keys.includes('cn:600050'))).toBe(true)
  })
})

describe('sanitizeIssuerGroups', () => {
  const g = (keys: unknown[], name = 'x', source = 's') => ({ name, keys, source })
  it('同市场多证券、非法键、单市场、无出处的组被跳过', () => {
    expect(sanitizeIssuerGroups([g(['cn:600519', 'cn:000001'])])).toEqual([])
    expect(sanitizeIssuerGroups([g(['cn:600519'])])).toEqual([])
    expect(sanitizeIssuerGroups([g(['cn:60051', 'hk:00700'])])).toEqual([])
    expect(sanitizeIssuerGroups([g(['sh:600519', 'hk:00700'])])).toEqual([])
    expect(sanitizeIssuerGroups([g(['cn:600519', 'hk:00700'], 'x', '')])).toEqual([])
  })
  it('共享同一 key 的冲突组全部拒绝，不先入为主；无冲突组保留', () => {
    const r = sanitizeIssuerGroups([g(['us:goog', 'hk:00001'], 'a'), g(['us:GOOGL', 'cn:600519'], 'b'), g(['us:BRK.B', 'hk:00002'], 'c')])
    expect(r.map(x => x.name)).toEqual(['c'])
    expect(r[0].keys[0]).toBe('us:BRK-B')
  })
  it('排除对子整组拒绝（含三地组内包含该对）', () => {
    expect(sanitizeIssuerGroups([g(['cn:600050', 'hk:00762'])])).toEqual([])
    expect(sanitizeIssuerGroups([g(['cn:600050', 'hk:00762', 'us:X'])])).toEqual([])
  })
  it('非数组输入得空', () => {
    expect(sanitizeIssuerGroups(null)).toEqual([])
  })
})
