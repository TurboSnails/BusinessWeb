import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { withReadableName } from './readableNames'

const refs = (JSON.parse(readFileSync('public/data/company-refs.json', 'utf8')) as { items: Record<string, { n: string }> }).items
const zh = /[\u4e00-\u9fff]/

describe('公司库里每家公司的名字都有中文', () => {
  it('没有只剩英文的名字；新增公司要在 readableNames.ts 补一条', () => {
    expect(Object.entries(refs).filter(([, v]) => !zh.test(v.n)).map(([k, v]) => `${k} ${v.n}`)).toEqual([])
  })

  it('名字不能长到手机上折三行；英文还在，照样能搜', () => {
    const long = Object.values(refs).filter(v => [...v.n].reduce((w, ch) => w + (zh.test(ch) || /[（）]/.test(ch) ? 2 : 1), 0) > 40)
    expect(long.map(v => v.n)).toEqual([])
    expect(refs['us:BKNG'].n).toBe('缤客 Booking（订酒店）')
    expect(refs['us:PLTR'].n).toContain('Palantir')
  })

  it('已经带中文的名字不动，没登记的也不动', () => {
    const c = (code: string, name: string) => ({ market: 'us', code, name }) as Company
    expect(withReadableName(c('BKNG', '缤客')).name).toBe('缤客')
    expect(withReadableName(c('ZZZZ', 'Zed')).name).toBe('Zed')
    expect(withReadableName(c('PLTR', 'Palantir Technologies')).name).toBe('Palantir（数据软件）')
  })
})
