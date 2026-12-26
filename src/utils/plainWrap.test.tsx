import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { glueNumbers, hasLongRun } from './plainWrap'

describe('大白话卡片怎么换行', () => {
  it('数字和量词不拆开，文字本身不变', () => {
    const html = (text: string): string => renderToStaticMarkup(<>{glueNumbers(text)}</>)
    expect(html('大师们看的数据，8 条要小心')).toBe('大师们看的数据，<span class="nowrap-unit">8 条</span>要小心')
    expect(html('赚 2.50% 左右')).toBe('赚 <span class="nowrap-unit">2.50% 左</span>右')
    for (const unit of ['万亿元', '亿港元', '亿元', '万元', '美元', '分钟', '个百分点']) {
      expect(html(`约 2.50 ${unit}`)).toBe(`约 <span class="nowrap-unit">2.50 ${unit}</span>`)
    }
    expect(html('同花顺 12 月 25 日的名单')).toBe('同花顺 <span class="nowrap-unit">12 月 25 日</span>的名单')
    expect(html('这是 2026-10-14 的旧报告')).toBe('这是 <span class="nowrap-unit">2026-10-14</span> 的旧报告')
    expect(html('A 股五月卖出')).toBe('<span class="nowrap-unit">A 股</span>五月卖出')
    expect(html('SMH 每年多赚')).toBe('SMH 每年多赚')
  })
  it('一段放不下一行时改用普通换行', () => {
    expect(hasLongRun('这周剩下几天没有公司要发财报，最近一批在 1 月 6 日', 14)).toBe(true)
    expect(hasLongRun('电脑挑出 59 家，按最新财报看完，没有一家够便宜', 14)).toBe(false)
  })
})
