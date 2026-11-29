import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { PUBLIC_SLICES, buildSlice } from './publicSlices.mjs'

describe('public slices', () => {
  it('us-market-volume.json 与完整文件里的 series.volume 完全一致', () => {
    const slice = PUBLIC_SLICES.find(s => s.to === 'data/us-market-volume.json')
    const full = JSON.parse(fs.readFileSync(path.resolve('public', slice.from), 'utf8'))
    const text = buildSlice(slice)
    expect(JSON.parse(text)).toEqual({ series: { volume: full.series.volume } })
    expect(Buffer.byteLength(text)).toBeLessThan(80 * 1024)
  })
  it('源文件缺失时不生成切片', () => {
    expect(buildSlice({ from: 'data/does-not-exist.json', to: 'x.json', pick: d => d })).toBeNull()
  })
})
