import { describe, expect, it } from 'vitest'
import { noteLinksFromIndex } from './industryCompanyLinks'

describe('产业格局公司链接：由 ⌘K 搜索索引生成公司笔记链接', () => {
  it('按 A 股 → 美股 → 港股先到先得，市场内按索引顺序；其余市场与残缺条目忽略', () => {
    const map = noteLinksFromIndex([
      { c: 'AAA', n: '同名公司', m: 'us' },
      { c: '000001', n: '同名公司', m: 'cn' },
      { c: '00700', n: '腾讯控股', m: 'hk' },
      { c: 'TSM', n: '台积电', m: 'adr' },
      { c: 'BBB', n: '美股甲', m: 'us' },
      { c: 'CCC', n: '美股甲', m: 'us' },
      { n: '缺代码', m: 'cn' },
    ])
    expect(map.get('同名公司')).toBe('/research-notes/cn/000001')
    expect(map.get('腾讯控股')).toBe('/research-notes/hk/00700')
    expect(map.get('美股甲')).toBe('/research-notes/us/BBB')
    expect(map.has('台积电')).toBe(false)
    expect(map.has('缺代码')).toBe(false)
  })

  it('代码做 URL 编码', () => {
    expect(noteLinksFromIndex([{ c: 'BRK.B', n: '伯克希尔', m: 'us' }, { c: 'A B', n: 'x', m: 'us' }]).get('x')).toBe('/research-notes/us/A%20B')
  })
})
