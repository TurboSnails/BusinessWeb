import { describe, expect, it } from 'vitest'
import { labelFit, mapEntries, mapHeight, squarify, type Rect, type Tile } from './treemap'

const area = (r: Rect): number => r.w * r.h
const overlap = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}
const ratio = (r: Rect): number => Math.max(r.w / r.h, r.h / r.w)

function checkLayout<T>(tiles: Tile<T>[], rect: Rect, values: number[]): void {
  const total = values.reduce((s, v) => s + v, 0)
  tiles.forEach((t, i) => {
    expect(area(t)).toBeCloseTo((values[i] / total) * area(rect), 6)
    expect(t.x).toBeGreaterThanOrEqual(rect.x - 1e-9)
    expect(t.y).toBeGreaterThanOrEqual(rect.y - 1e-9)
    expect(t.x + t.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-9)
    expect(t.y + t.h).toBeLessThanOrEqual(rect.y + rect.h + 1e-9)
  })
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) expect(overlap(tiles[i], tiles[j])).toBeLessThan(1e-6)
  }
  expect(tiles.reduce((s, t) => s + area(t), 0)).toBeCloseTo(area(rect), 6)
}

describe('squarify', () => {
  it('论文里的例子：6×4 放 6,6,4,3,2,2,1，面积成比例、铺满、不重叠', () => {
    const values = [6, 6, 4, 3, 2, 2, 1]
    const rect = { x: 0, y: 0, w: 6, h: 4 }
    const tiles = squarify(values, v => v, rect)
    checkLayout(tiles, rect, values)
    // 前两块并排竖放在左侧，各 3×2
    expect(tiles[0]).toMatchObject({ x: 0, y: 0, w: 3, h: 2 })
    expect(tiles[1]).toMatchObject({ x: 0, y: 2, w: 3, h: 2 })
  })

  it('真实分布（一大多小）也铺满，长宽比比切片布局好', () => {
    const values = [31.5, 7.6, 5.5, 4.6, 4.3, 3.9, 3.7, 3, 3, 2.2, 2.1, 2.1, 2, 1.9, 1.5, 1.1, 1, 1, 0.9, 0.8, 0.7, 0.7, 0.6, 0.4, 0.3, 9.6]
    const rect = { x: 10, y: 20, w: 860, h: 380 }
    const tiles = squarify(values, v => v, rect)
    checkLayout(tiles, rect, values)
    const worstRatio = Math.max(...tiles.map(ratio))
    expect(worstRatio).toBeLessThan(8)
  })

  it('输入不必排序，结果顺序与输入一致', () => {
    const values = [1, 5, 3]
    const tiles = squarify(values.map((v, i) => ({ id: i, v })), d => d.v, { x: 0, y: 0, w: 9, h: 1 })
    expect(tiles.map(t => t.item.id)).toEqual([0, 1, 2])
    expect(area(tiles[1])).toBeCloseTo(5)
    expect(area(tiles[0])).toBeCloseTo(1)
  })

  it('零、负数、NaN 面积为 0，空输入或零尺寸不报错', () => {
    const tiles = squarify([4, 0, -1, Number.NaN, 4], v => v, { x: 0, y: 0, w: 4, h: 2 })
    expect(tiles.map(area)).toEqual([4, 0, 0, 0, 4])
    expect(squarify([], v => v, { x: 0, y: 0, w: 4, h: 2 })).toEqual([])
    expect(squarify([1, 2], v => v, { x: 0, y: 0, w: 0, h: 2 }).every(t => area(t) === 0)).toBe(true)
  })

  it('单块占满整个矩形', () => {
    expect(squarify([7], v => v, { x: 1, y: 2, w: 3, h: 4 })[0]).toMatchObject({ x: 1, y: 2, w: 3, h: 4 })
  })
})

describe('mapEntries', () => {
  it('前 25 大单独成块，其余合并为「其他」，按市值降序', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, value: i + 1 }))
    const entries = mapEntries(rows, r => r.value, 25)
    expect(entries).toHaveLength(26)
    expect(entries[0]).toMatchObject({ kind: 'row', value: 30 })
    const other = entries[25]
    expect(other.kind).toBe('other')
    if (other.kind === 'other') {
      expect(other.rows.map(r => r.value)).toEqual([5, 4, 3, 2, 1])
      expect(other.value).toBe(15)
    }
  })

  it('只多出 1 家时不合并；市值为 0 的不进地图', () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ value: i + 1 }))
    expect(mapEntries(rows, r => r.value, 25).every(e => e.kind === 'row')).toBe(true)
    expect(mapEntries([{ value: 0 }, { value: 2 }], r => r.value)).toHaveLength(1)
  })
})

describe('mapHeight / labelFit', () => {
  it('手机更高、桌面更扁，均有上下限', () => {
    expect(mapHeight(358)).toBe(394)
    expect(mapHeight(860)).toBe(378)
    expect(mapHeight(2000)).toBe(440)
    expect(mapHeight(200)).toBe(300)
  })

  it('块够大放代码加占比，较小只放代码，太小不放', () => {
    expect(labelFit({ w: 120, h: 60 }, 'NTRA')).toBe('full')
    expect(labelFit({ w: 44, h: 20 }, 'STX')).toBe('code')
    expect(labelFit({ w: 20, h: 12 }, 'STX')).toBe('none')
  })
})
