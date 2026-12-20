import { describe, expect, it } from 'vitest'
import { LAB_DIRECTIONS } from './aiLab'
import { LAB_DIRECTION_SUMMARIES } from './aiLabDirections'

describe('LAB_DIRECTION_SUMMARIES', () => {
  it('与 LAB_DIRECTIONS 的 slug / title / reason 顺序与内容一致', () => {
    expect(LAB_DIRECTION_SUMMARIES).toEqual(
      LAB_DIRECTIONS.map(({ slug, title, reason }) => ({ slug, title, reason })),
    )
  })
})
