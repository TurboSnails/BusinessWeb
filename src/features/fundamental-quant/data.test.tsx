import { readFileSync } from 'node:fs'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FQ_FILES, useEvidence, useForward, useScreen } from './data'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function serve(json: unknown, status = 200) {
  const fetcher = vi.fn(async () => new Response(JSON.stringify(json), { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

describe('按页签独立读取基本面量化数据', () => {
  it('合法截面经过共享读取器，进入历史模式后仍能浏览', async () => {
    const snapshot = JSON.parse(readFileSync('public/data/' + FQ_FILES.screen, 'utf8'))
    snapshot.status = 'partial'
    const fetcher = serve(snapshot)
    const { result } = renderHook(useScreen)
    await waitFor(() => expect(result.current.state).toBe('ok'))
    expect(result.current).toMatchObject({ notice: expect.stringContaining('历史研究') })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('只有正确的版本标记不足以获得研究判定', async () => {
    serve({ schema: 'fq-evidence-cn/1', generatedAt: '2026-12-05T00:00:00Z', items: [] })
    const { result } = renderHook(useEvidence)
    await waitFor(() => expect(result.current.state).toBe('error'))
    expect(result.current).toMatchObject({ message: expect.stringContaining('未通过') })
  })

  it('网络错误与校验失败分开提示', async () => {
    serve({}, 404)
    const { result } = renderHook(useForward)
    await waitFor(() => expect(result.current.state).toBe('error'))
    expect(result.current).toMatchObject({ message: undefined })
  })
})
