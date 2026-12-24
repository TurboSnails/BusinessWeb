// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ErrorBoundary from '../components/ErrorBoundary'
import { isChunkLoadError, reopen } from './reopen'

const shell = readFileSync('index.html', 'utf8').match(/<script id="reopen">([\s\S]*?)<\/script>/)![1]
const CHUNK = 'https://example.com/assets/Page-abc.js'
const html = () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })
const js = () => new Response('export {}', { status: 200, headers: { 'content-type': 'application/javascript' } })
const reload = vi.fn()
let calls: string[]
let online: boolean

/** 每次重新打开都相当于换了一个新页面：重新执行页面里的脚本，次数记在 sessionStorage */
function openPage(cached: () => Response = html) {
  calls = []
  const location = new URL('https://example.com/invest')
  const fetcher = async (url: string, { cache }: RequestInit) => {
    calls.push(`${cache} ${url}`)
    if (!online) throw new TypeError('Failed to fetch')
    return cache === 'force-cache' ? cached() : js()
  }
  new Function('fetch', 'location', shell)(fetcher, { href: location.href, reload })
}

beforeEach(() => { vi.useFakeTimers(); sessionStorage.clear(); reload.mockClear(); online = true; vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); delete window.__reopen; delete window.__started; document.getElementById('reopen-tip')?.remove() })

it('读到网页内容的文件换掉缓存后再重新打开；好文件不重复下载', async () => {
  openPage()
  expect(reopen(new TypeError(`Failed to fetch dynamically imported module: ${CHUNK}`))).toBe(true)
  await vi.advanceTimersByTimeAsync(10)
  expect(calls).toEqual([`force-cache ${CHUNK}`, `reload ${CHUNK}`, 'no-store https://example.com/invest'])
  expect(reload).toHaveBeenCalledTimes(1)
  openPage(js)
  reopen(new Error(CHUNK))
  await vi.advanceTimersByTimeAsync(3010)
  expect(calls).not.toContain(`reload ${CHUNK}`)
})

it('一分钟内最多三次，间隔逐次拉长；用户点按钮不受限制，过一分钟重新计数', async () => {
  for (const wait of [0, 3000, 8000]) {
    openPage()
    expect(reopen(new Error(CHUNK))).toBe(true)
    reload.mockClear()
    if (wait) { await vi.advanceTimersByTimeAsync(wait - 10); expect(reload).not.toHaveBeenCalled() }
    await vi.advanceTimersByTimeAsync(20)
    expect(reload).toHaveBeenCalledTimes(1)
  }
  openPage()
  expect(reopen(new Error(CHUNK))).toBe(false)
  expect(reopen(new Error(CHUNK), true)).toBe(true)
  openPage()
  vi.setSystemTime(Date.now() + 61_000)
  expect(reopen(new Error(CHUNK))).toBe(true)
})

it('断网时不刷新到浏览器错误页，连上后自动打开', async () => {
  openPage()
  online = false
  reopen(new Error(CHUNK))
  await vi.advanceTimersByTimeAsync(12_000)
  expect(reload).not.toHaveBeenCalled()
  online = true
  await vi.advanceTimersByTimeAsync(5_000)
  expect(reload).toHaveBeenCalledTimes(1)
})

it('入口文件读坏、应用没启动时，试满三次给出一句话和按钮；图片读不到不管', () => {
  sessionStorage.setItem('reopen', JSON.stringify({ n: 3, t: Date.now() }))
  openPage()
  const fail = (tag: string, src: string) => {
    const el = document.createElement(tag); el.setAttribute('src', src)
    document.body.append(el); fireEvent.error(el); el.remove()
  }
  fail('img', '/assets/a.png')
  expect(document.getElementById('reopen-tip')).toBeNull()
  fail('script', '/assets/index-a.js')
  expect(document.getElementById('reopen-tip')!.textContent).toBe('网站可能正在更新，过一分钟再打开。再试一次')
})

it('认得各浏览器的说法；页面写正在重新打开，试满后给按钮，别的错误不说成更新', () => {
  for (const text of ["'text/html' is not a valid JavaScript MIME type.", 'Importing a module script failed.', 'Unable to preload CSS for /assets/a.css']) expect(isChunkLoadError(new Error(text))).toBe(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Broken = ({ message }: { message: string }): never => { throw new Error(message) }
  window.__reopen = vi.fn(() => true)
  render(<ErrorBoundary><Broken message={`error loading dynamically imported module: ${CHUNK}`} /></ErrorBoundary>)
  expect(screen.getByRole('status').textContent).toBe('网站刚更新，正在重新打开…')
  expect(window.__reopen).toHaveBeenCalledWith([CHUNK], false)
  cleanup()
  window.__reopen = vi.fn(() => false)
  render(<ErrorBoundary><Broken message="Unable to preload CSS for /assets/a.css" /></ErrorBoundary>)
  expect(screen.getByRole('alert').textContent).toContain('网站可能正在更新')
  cleanup()
  render(<ErrorBoundary><Broken message="x is not a function" /></ErrorBoundary>)
  expect(screen.getByRole('alert').textContent).toContain('这一页出错了')
})

it('找不到的页面文件和数据文件返回 404，不再拿首页顶替', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
  const fallback = new RegExp(`^${rewrites.find(r => r.destination === '/index.html')!.source}$`)
  expect(['/assets/x.js', '/data/x.json', '/api/x'].some(path => fallback.test(path))).toBe(false)
  expect(fallback.test('/invest/my-plan')).toBe(true)
})
