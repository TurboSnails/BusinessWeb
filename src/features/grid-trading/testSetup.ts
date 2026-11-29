import { afterEach, beforeEach, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'

// public/data/*.json 的共享读取器有会话缓存；每个用例结束后清空，避免上一个用例的 mock 响应被下一个用例读到
afterEach(() => {
  resetDataJsonCache()
})

// 纯逻辑测试跑在 node 环境（没有 window），只有 jsdom 环境才做下面的浏览器设置
if (typeof window !== 'undefined') {
  const { cleanup } = await import('@testing-library/react')

  // jsdom 未实现滚动，页面挂载时调用 scrollTo 会刷出大量 "Not implemented" 噪音；需要断言的测试仍可自行 stub/spy
  window.scrollTo = (() => {}) as typeof window.scrollTo

  beforeEach(() => {
    vi.stubGlobal('localStorage', window.localStorage)
    vi.stubGlobal('sessionStorage', window.sessionStorage)
    vi.stubGlobal('Storage', window.Storage)
  })

  afterEach(() => {
    cleanup()
  })
}
