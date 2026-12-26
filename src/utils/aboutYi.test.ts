import { expect, it } from 'vitest'
import { aboutYi } from './aboutYi'

it('大数取整到十亿，小数不抹成 0，缺数不编', () => {
  expect(aboutYi(2269.47)).toBe('约 2,270 亿')
  expect(aboutYi(2270.36)).toBe('约 2,270 亿')
  expect(aboutYi(39.04)).toBe('约 39 亿')
  expect(aboutYi(null)).toBe('—')
})
