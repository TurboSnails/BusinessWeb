// 投资首页：作者示例默认收起，页内目录跳过去时展开。
import { cleanup, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InvestHub from './InvestHub'

beforeEach(() => { vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline')))) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('InvestHub 作者示例', () => {
  it.each([['', false], ['#invest-portfolio', true]])('地址 %s：展开为 %s，链接一直在页面里', (hash, open) => {
    render(<MemoryRouter initialEntries={['/invest' + hash]}><InvestHub /></MemoryRouter>)
    const box = document.querySelector<HTMLDetailsElement>('#invest-portfolio > details')!
    expect(box.open).toBe(open)
    expect(box.querySelector('a[href="/invest/my-plan"]')).toBeTruthy()
    expect(document.querySelector('nav[aria-label="投资快捷入口"]')!.closest('details')).toBeNull()
  })
})
