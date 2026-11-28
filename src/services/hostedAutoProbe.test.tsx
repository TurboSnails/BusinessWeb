// 线上页面（hostname 不是 localhost）打开 /valuation 与 /monitor（宏观温度里的 AI 解读卡）时，
// 没连上过本机服务的浏览器不访问 127.0.0.1（Chrome 本地网络访问会弹权限提示），点「连接本机服务」才探测。
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// hostedPage 在模块加载时按 location.hostname 判断，必须先于被测模块导入改掉
vi.hoisted(() => {
  const real = window.location
  Object.defineProperty(window, 'location', { configurable: true, value: { ...real, hostname: 'business-web.example', origin: 'https://business-web.example', href: 'https://business-web.example/' } })
})

import Valuation from '../pages/Valuation'
import AiInterpretation from '../features/macro/AiInterpretation'
import { BRIDGE_REMEMBER_KEY, hostedPage } from './localBridge'
// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import type { MacroSnapshot } from '../features/macro/indicators'
import type { CnKey } from '../features/macro/china'

const us = JSON.parse(readFileSync(resolve('public/data/macro-us.json'), 'utf8')) as MacroSnapshot
const cn = JSON.parse(readFileSync(resolve('public/data/macro-cn.json'), 'utf8')) as MacroSnapshot<CnKey>
const chrome = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/126.0 Safari/537.36'
const service = vi.fn(async (url: string) => ({
  ok: true, status: 200,
  json: async () => url.endsWith('/health') ? { ok: true, service: 'valuation', token: 't', bridgeVersion: '0.1.2', features: ['macro-interpret'] }
    : url.includes('/backends') ? [{ id: 'codex', installed: true, cliVersion: '1', canListModels: true }]
    : url.includes('/models') ? []
    : {},
}) as Response)
const localCalls = () => service.mock.calls.filter(([u]) => String(u).includes('127.0.0.1:8788'))

beforeEach(() => {
  localStorage.clear()
  service.mockClear()
  vi.stubGlobal('fetch', service)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(chrome)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
afterAll(() => localStorage.clear())

const pages = {
  '/valuation 估值工作台': () => render(<MemoryRouter><Valuation /></MemoryRouter>),
  '/monitor 宏观温度 AI 解读': () => render(<AiInterpretation us={us} cn={cn} />),
}

describe.each(Object.entries(pages))('%s（线上页面）', (_name, open) => {
  it('按线上页面运行', () => expect(hostedPage).toBe(true))

  it('没连上过：打开页面不请求本机服务，提示点「连接本机服务」', async () => {
    open()
    const btn = await screen.findByRole('button', { name: /连接本机服务/ })
    expect(screen.getByText(/线上页面不会自动访问你电脑上的本机服务/)).toBeTruthy()
    await new Promise(r => setTimeout(r, 50))
    expect(localCalls()).toEqual([])
    expect(btn).toBeTruthy()
  })

  it('点「连接本机服务」才探测；连上后记下，下次打开自动连接', async () => {
    const first = open()
    fireEvent.click(await screen.findByRole('button', { name: /连接本机服务/ }))
    await waitFor(() => expect(screen.getAllByText('本地服务已连接').length).toBeGreaterThan(0))
    expect(localCalls()[0]?.[0]).toBe('http://127.0.0.1:8788/api/valuation/health')
    expect(localStorage.getItem(BRIDGE_REMEMBER_KEY)).toBe('1')
    first.unmount()
    service.mockClear()
    open()
    await waitFor(() => expect(screen.getAllByText('本地服务已连接').length).toBeGreaterThan(0))
    expect(localCalls().length).toBeGreaterThan(0)
  })
})
